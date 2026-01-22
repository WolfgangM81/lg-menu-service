# lg-menu-service

Menu management microservice for LicenseGuard - provides hierarchical menu structure with user-specific preferences.

## Features

- **Hierarchical Menus**: Parent/child relationships with unlimited nesting
- **User Preferences**: Custom labels and sort orders per user
- **CRUD API**: Create, read, update, delete menu items
- **Drag & Drop**: Support for menu reorganization
- **Route Validation**: Ensures menu items link to valid routes
- **Admin Protection**: All mutations require admin role
- **Performance**: PostgreSQL backend with optimized queries

## API Endpoints

### Public (Authenticated Users)
- `GET /api/menu` - Get hierarchical menu tree with user preferences
- `GET /api/menu/flat` - Get flat menu list (admin only)

### Admin Only
- `POST /api/menu` - Create menu item
- `PUT /api/menu/:id` - Update menu item
- `DELETE /api/menu/:id` - Delete menu item
- `PATCH /api/menu/:id/toggle` - Toggle active state
- `POST /api/menu/preferences` - Update user preferences (drag & drop)
- `POST /api/menu/reset` - Reset preferences to default
- `POST /api/menu/validate-route` - Validate route href

## Environment Variables

```env
PORT=3005
NODE_ENV=production
DATABASE_URL=postgresql://admin:admin@postgres:5432/licenseguard
CORS_ORIGIN=http://localhost:82
JWT_SECRET=your-secret-key
```

## Database Schema

### menu_items
```sql
CREATE TABLE menu_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id UUID REFERENCES menu_items(id) ON DELETE CASCADE,
  module_key VARCHAR(100) NOT NULL,
  label_key VARCHAR(100) NOT NULL,
  label_default VARCHAR(255) NOT NULL,
  href VARCHAR(500),
  icon VARCHAR(50),
  sort_order INTEGER DEFAULT 0,
  is_active BOOLEAN DEFAULT true,
  required_permission JSONB,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  created_by UUID
);
```

### user_menu_preferences
```sql
CREATE TABLE user_menu_preferences (
  user_id UUID NOT NULL,
  menu_item_id UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  custom_label VARCHAR(255),
  custom_sort_order INTEGER,
  PRIMARY KEY (user_id, menu_item_id)
);
```

## Development

```bash
# Install dependencies
npm install

# Run in development mode
npm run dev

# Build
npm run build

# Start production
npm start

# Type checking
npm run typecheck
```

## Docker

```bash
# Build
docker build -t lg-menu-service .

# Run
docker run -p 3005:3005 \
  -e DATABASE_URL=postgresql://... \
  -e JWT_SECRET=secret \
  lg-menu-service
```

## Usage with @wolfgangm81/menu-registry

```typescript
import { MenuAPIClient } from '@wolfgangm81/menu-registry';

const client = new MenuAPIClient('http://localhost:3005', 'jwt-token');

// Get menu
const menu = await client.getMenuItems();

// Create item
await client.createMenuItem({
  module_key: 'custom',
  label_key: 'menu.custom.dashboard',
  label_default: 'Custom Dashboard',
  href: '/admin/custom/dashboard',
  icon: 'Settings',
  sort_order: 50,
});
```

## License

MIT
