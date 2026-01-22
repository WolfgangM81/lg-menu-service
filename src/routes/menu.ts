import { Router, Response } from 'express';
import { z } from 'zod';
import { db } from '../index';
import { authenticate, requireAdmin, AuthRequest } from '../middleware/auth';

// AppError class (moved from errorHandler)
export class AppError extends Error {
  constructor(public message: string, public statusCode: number = 500) {
    super(message);
    this.name = 'AppError';
  }
}

export const menuRouter = Router();

// Types
interface MenuItem {
  id: string;
  parent_id: string | null;
  module_key: string;
  label_key: string;
  label_default: string;
  custom_label?: string | null; // Added for user-specific override
  href: string | null;
  icon: string | null;
  sort_order: number;
  is_active: boolean;
  required_permission: { moduleKey: string; action: string } | null;
  children?: MenuItem[];
}

// Validation schemas
const CreateMenuItemSchema = z.object({
  parentId: z.string().uuid().optional().nullable(),
  moduleKey: z.string().min(1).max(100),
  labelKey: z.string().min(1).max(100),
  labelDefault: z.string().min(1).max(255),
  href: z.string().max(500).optional().nullable(),
  icon: z.string().max(50).optional().nullable(),
  sortOrder: z.number().int().min(0).max(1000).optional().default(0),
  requiredPermission: z
    .object({
      moduleKey: z.string(),
      action: z.enum(['create', 'read', 'update', 'delete']),
    })
    .optional()
    .nullable(),
});

const UpdateMenuItemSchema = CreateMenuItemSchema.partial();

// Helper: Build menu tree from flat list
function buildMenuTree(items: MenuItem[]): MenuItem[] {
  const itemMap = new Map<string, MenuItem>();
  const roots: MenuItem[] = [];

  // First pass: create map
  items.forEach((item) => {
    itemMap.set(item.id, { ...item, children: [] });
  });

  // Second pass: build tree
  items.forEach((item) => {
    const node = itemMap.get(item.id)!;
    if (item.parent_id && itemMap.has(item.parent_id)) {
      const parent = itemMap.get(item.parent_id)!;
      parent.children = parent.children || [];
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  });

  // Sort all nodes by sort_order (including roots and children)
  const sortNodes = (nodes: MenuItem[]) => {
    nodes.sort((a, b) => a.sort_order - b.sort_order);
    nodes.forEach((node) => {
      if (node.children && node.children.length > 0) {
        sortNodes(node.children);
      }
    });
  };

  // Sort roots AND children
  sortNodes(roots);
  return roots;
}

// Registered route prefixes (could be made dynamic later)
const REGISTERED_ROUTE_PREFIXES = [
  '/admin/user/',
  '/admin/permissions/',
  '/admin/license-guard/',
];

// Helper: Validate route
async function validateRoute(href: string | null | undefined): Promise<{ valid: boolean; error?: string }> {
  if (!href) {
    // NULL href is valid (used for group headers)
    return { valid: true };
  }

  // Check if route matches a registered prefix
  const matchesPrefix = REGISTERED_ROUTE_PREFIXES.some((p) => href.startsWith(p));
  if (!matchesPrefix) {
    return {
      valid: false,
      error: `Route "${href}" does not match any registered module prefix. Valid prefixes: ${REGISTERED_ROUTE_PREFIXES.join(', ')}`,
    };
  }

  return { valid: true };
}

// GET /api/user/menu - Get all menu items (hierarchical) with user preferences
menuRouter.get('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.id;

    const result = await db.query<MenuItem>(
      `SELECT
        m.id, m.parent_id, m.module_key, m.label_key,
        COALESCE(p.custom_label, m.label_default) as label_default,
        p.custom_label,
        m.href, m.icon,
        COALESCE(p.custom_sort_order, m.sort_order) as sort_order,
        m.is_active, m.required_permission
      FROM menu_items m
      LEFT JOIN user_menu_preferences p ON m.id = p.menu_item_id AND p.user_id = $1
      WHERE m.is_active = true
      ORDER BY sort_order, m.label_default`,
      [userId]
    );

    const tree = buildMenuTree(result.rows);

    // Prevent caching to ensure fresh menu data after changes
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    res.json({
      success: true,
      data: tree,
    });
  } catch (error) {
    console.error('Error fetching menu items:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch menu items',
    });
  }
});

// GET /api/user/menu/flat - Get all menu items (flat list, for admin management)
menuRouter.get('/flat', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    const result = await db.query<MenuItem>(
      `SELECT
        m.id, m.parent_id, m.module_key, m.label_key, m.label_default,
        p.custom_label,
        m.href, m.icon,
        COALESCE(p.custom_sort_order, m.sort_order) as sort_order,
        m.is_active, m.required_permission,
        m.created_at, m.updated_at
      FROM menu_items m
      LEFT JOIN user_menu_preferences p ON m.id = p.menu_item_id AND p.user_id = $1
      ORDER BY m.module_key, sort_order, m.label_default`,
      [userId]
    );

    // Prevent caching to ensure fresh menu data after changes
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    res.json({
      success: true,
      data: result.rows,
    });
  } catch (error) {
    console.error('Error fetching menu items:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch menu items',
    });
  }
});

// POST /api/user/menu - Create new menu item (Admin only)
menuRouter.post('/', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const data = CreateMenuItemSchema.parse(req.body);

    // Validate route if href is provided
    const routeValidation = await validateRoute(data.href);
    if (!routeValidation.valid) {
      return res.status(400).json({
        success: false,
        error: 'Invalid route',
        message: routeValidation.error,
      });
    }

    // Check for duplicate href (if href is provided)
    if (data.href) {
      const existing = await db.query(
        'SELECT id FROM menu_items WHERE module_key = $1 AND href = $2',
        [data.moduleKey, data.href]
      );
      if (existing.rows.length > 0) {
        return res.status(409).json({
          success: false,
          error: 'Duplicate entry',
          message: `Menu item with href "${data.href}" already exists in module "${data.moduleKey}"`,
        });
      }
    }

    // Validate parent exists if parentId is provided
    if (data.parentId) {
      const parent = await db.query('SELECT id FROM menu_items WHERE id = $1', [data.parentId]);
      if (parent.rows.length === 0) {
        return res.status(400).json({
          success: false,
          error: 'Invalid parent',
          message: `Parent menu item with id "${data.parentId}" does not exist`,
        });
      }
    }

    const result = await db.query<MenuItem>(
      `INSERT INTO menu_items (
        parent_id, module_key, label_key, label_default,
        href, icon, sort_order, required_permission, created_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *`,
      [
        data.parentId || null,
        data.moduleKey,
        data.labelKey,
        data.labelDefault,
        data.href || null,
        data.icon || null,
        data.sortOrder,
        data.requiredPermission ? JSON.stringify(data.requiredPermission) : null,
        req.user?.id || null,
      ]
    );

    res.status(201).json({
      success: true,
      data: result.rows[0],
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        error: 'Validation error',
        details: error.errors,
      });
    }
    console.error('Error creating menu item:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to create menu item',
    });
  }
});

// PUT /api/user/menu/:id - Update menu item (Admin only)
menuRouter.put('/:id', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const data = UpdateMenuItemSchema.parse(req.body);

    // Check if item exists
    const existing = await db.query('SELECT * FROM menu_items WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Not found',
        message: `Menu item with id "${id}" does not exist`,
      });
    }

    // Validate route if href is being updated
    if (data.href !== undefined) {
      const routeValidation = await validateRoute(data.href);
      if (!routeValidation.valid) {
        return res.status(400).json({
          success: false,
          error: 'Invalid route',
          message: routeValidation.error,
        });
      }
    }

    // Build dynamic update query
    const updates: string[] = [];
    const values: any[] = [];
    let paramIndex = 1;

    if (data.parentId !== undefined) {
      updates.push(`parent_id = $${paramIndex++}`);
      values.push(data.parentId);
    }
    if (data.moduleKey !== undefined) {
      updates.push(`module_key = $${paramIndex++}`);
      values.push(data.moduleKey);
    }
    if (data.labelKey !== undefined) {
      updates.push(`label_key = $${paramIndex++}`);
      values.push(data.labelKey);
    }
    if (data.labelDefault !== undefined) {
      updates.push(`label_default = $${paramIndex++}`);
      values.push(data.labelDefault);
    }
    if (data.href !== undefined) {
      updates.push(`href = $${paramIndex++}`);
      values.push(data.href);
    }
    if (data.icon !== undefined) {
      updates.push(`icon = $${paramIndex++}`);
      values.push(data.icon);
    }
    if (data.sortOrder !== undefined) {
      updates.push(`sort_order = $${paramIndex++}`);
      values.push(data.sortOrder);
    }
    if (data.requiredPermission !== undefined) {
      updates.push(`required_permission = $${paramIndex++}`);
      values.push(data.requiredPermission ? JSON.stringify(data.requiredPermission) : null);
    }

    if (updates.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'No updates provided',
      });
    }

    values.push(id);
    const result = await db.query<MenuItem>(
      `UPDATE menu_items SET ${updates.join(', ')} WHERE id = $${paramIndex} RETURNING *`,
      values
    );

    res.json({
      success: true,
      data: result.rows[0],
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        error: 'Validation error',
        details: error.errors,
      });
    }
    console.error('Error updating menu item:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update menu item',
    });
  }
});

// DELETE /api/user/menu/:id - Delete menu item (Admin only)
menuRouter.delete('/:id', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;

    // Check if item exists
    const existing = await db.query('SELECT * FROM menu_items WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Not found',
        message: `Menu item with id "${id}" does not exist`,
      });
    }

    // Check if item has children
    const children = await db.query('SELECT id FROM menu_items WHERE parent_id = $1', [id]);
    if (children.rows.length > 0) {
      return res.status(400).json({
        success: false,
        error: 'Has children',
        message: `Cannot delete menu item with children. Delete children first or use cascade delete.`,
      });
    }

    await db.query('DELETE FROM menu_items WHERE id = $1', [id]);

    res.json({
      success: true,
      message: 'Menu item deleted successfully',
    });
  } catch (error) {
    console.error('Error deleting menu item:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to delete menu item',
    });
  }
});

// PATCH /api/user/menu/:id/toggle - Toggle menu item active state (Admin only)
menuRouter.patch('/:id/toggle', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;

    const result = await db.query<MenuItem>(
      `UPDATE menu_items SET is_active = NOT is_active WHERE id = $1 RETURNING *`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Not found',
        message: `Menu item with id "${id}" does not exist`,
      });
    }

    res.json({
      success: true,
      data: result.rows[0],
    });
  } catch (error) {
    console.error('Error toggling menu item:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to toggle menu item',
    });
  }
});

// POST /api/user/menu/preferences - Update user menu preferences (Admin only for parentId changes)
menuRouter.post('/preferences', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) throw new AppError('Unauthorized', 401);

    const preferencesSchema = z.array(z.object({
      menuItemId: z.string().uuid(),
      sortOrder: z.number().int(),
      customLabel: z.string().max(255).optional().nullable(),
      parentId: z.string().uuid().optional().nullable(),
    }));

    const preferences = preferencesSchema.parse(req.body);

    // Using a transaction for batch update
    await db.query('BEGIN');
    try {
      // First, update global menu structure (parent_id changes)
      // This affects ALL users, not just the current user
      for (const pref of preferences) {
        if (pref.parentId !== undefined) {
          // Validate parent exists if parentId is provided
          if (pref.parentId) {
            const parent = await db.query('SELECT id FROM menu_items WHERE id = $1', [pref.parentId]);
            if (parent.rows.length === 0) {
              throw new AppError(`Parent menu item with id "${pref.parentId}" does not exist`, 400);
            }
          }

          // Update parent_id in menu_items table (global change)
          await db.query(
            'UPDATE menu_items SET parent_id = $1, updated_at = NOW() WHERE id = $2',
            [pref.parentId || null, pref.menuItemId]
          );
        }
      }

      // Second, update user-specific preferences (custom labels and sort order)
      // Clear existing preferences for this user
      await db.query('DELETE FROM user_menu_preferences WHERE user_id = $1', [userId]);

      for (const pref of preferences) {
        await db.query(
          'INSERT INTO user_menu_preferences (user_id, menu_item_id, custom_sort_order, custom_label) VALUES ($1, $2, $3, $4)',
          [userId, pref.menuItemId, pref.sortOrder, pref.customLabel || null]
        );
      }

      await db.query('COMMIT');
    } catch (e) {
      await db.query('ROLLBACK');
      throw e;
    }

    res.json({ success: true, message: 'Preferences updated' });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ success: false, error: 'Validation error', details: error.errors });
    }
    if (error instanceof AppError) {
      return res.status(error.statusCode).json({ success: false, error: error.message });
    }
    console.error('Error updating menu preferences:', error);
    res.status(500).json({ success: false, error: 'Failed to update preferences' });
  }
});

// POST /api/user/menu/reset - Reset menu preferences to default (Admin only)
menuRouter.post('/reset', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) throw new AppError('Unauthorized', 401);

    // Delete all user-specific menu preferences
    await db.query('DELETE FROM user_menu_preferences WHERE user_id = $1', [userId]);

    res.json({ success: true, message: 'Menu preferences reset to default' });
  } catch (error) {
    if (error instanceof AppError) {
      return res.status(error.statusCode).json({ success: false, error: error.message });
    }
    console.error('Error resetting menu preferences:', error);
    res.status(500).json({ success: false, error: 'Failed to reset preferences' });
  }
});

// POST /api/user/menu/validate-route - Validate a route (Admin only)
menuRouter.post('/validate-route', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const { href } = req.body;

    if (!href || typeof href !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'Missing href parameter',
      });
    }

    const validation = await validateRoute(href);

    res.json({
      success: true,
      data: {
        href,
        valid: validation.valid,
        error: validation.error,
        registeredPrefixes: REGISTERED_ROUTE_PREFIXES,
      },
    });
  } catch (error) {
    console.error('Error validating route:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to validate route',
    });
  }
});
