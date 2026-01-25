# lg-menu-service - Claude AI Guidelines

**Version:** 1.0.0
**Last Updated:** 2026-01-25
**Maintainer:** Development Team

---

## Project Overview

**Service Name:** lg-menu-service
**Purpose:** Hierarchical menu management and permission-based filtering
**Type:** Backend Microservice (Node.js/Express)
**Port:** 3005
**Database:** PostgreSQL (shared)

---

## 📚 Documentation Maintenance Responsibilities

**CRITICAL: Claude must maintain these documents when making changes!**

### When Modifying Service Code

**If you change:**
- **API endpoints** → Update `ARCHITECTURE.md` (API Endpoints table)
- **Database schema** → Update `ARCHITECTURE.md` (Database Schema diagram)
- **Menu filtering logic** → Update `ARCHITECTURE.md` (Business Logic section)
- **Service communication** → Update `ARCHITECTURE.md` (Communication Plan diagrams)
- **Dependencies** → Update `ARCHITECTURE.md` (Dependencies) and `../../../docs/DEPENDENCIES.md`

### When Modifying lg-menu-registry Package

**If you modify `lg-menu-registry`:**
- Update this service's `ARCHITECTURE.md` (Dependencies section)
- Update `../../packages/lg-menu-registry/README.md`
- Update `../../../docs/DEPENDENCIES.md` (Package Dependency Graph)

### Documentation Update Checklist

After ANY code change:
1. [ ] Check if `ARCHITECTURE.md` needs updates
2. [ ] Check if `CLAUDE.md` needs updates
3. [ ] Check if `README.md` needs updates
4. [ ] Commit documentation WITH code changes (same commit)

**Example Commit Message:**
```
feat(menu-service): Add bulk menu creation endpoint

- Add POST /menu/bulk endpoint
- Update ARCHITECTURE.md: API Endpoints table
- Update ARCHITECTURE.md: Bulk creation sequence diagram
- Add unit tests
```

---

## Development Workflow

### Local Development

```bash
# Navigate to service
cd repos/services/lg-menu-service

# Build and restart (from project root)
cd /Users/wolfgang/Projects/lg-development
docker-compose up -d --build menu-service

# View logs
docker logs -f lg-backend-menu

# Test endpoint
curl http://api.lg.local/menu/health
```

---

## API Guidelines

### Route Conventions
- All routes prefixed with `/menu`
- Authentication required for all routes
- Admin role required for POST, PUT, DELETE

### Hierarchical Data Format

**Menu Tree Response:**
```json
{
  "menu": [
    {
      "id": "uuid",
      "title": "Dashboard",
      "path": "/dashboard",
      "children": []
    },
    {
      "id": "uuid",
      "title": "Users",
      "path": "/users",
      "children": [
        {
          "id": "uuid",
          "title": "User List",
          "path": "/users/list",
          "children": []
        }
      ]
    }
  ]
}
```

---

## Business Logic

### Menu Filtering Algorithm

```javascript
function filterMenuByPermissions(allMenuItems, userPermissions) {
  return allMenuItems.filter(item => {
    const requiredPerms = getRequiredPermissions(item.id);

    // If no permissions required, show menu item
    if (requiredPerms.length === 0) return true;

    // Check if user has ALL required permissions
    return requiredPerms.every(perm =>
      userPermissions.some(userPerm =>
        userPerm.resource === perm.resource &&
        userPerm.action === perm.action
      )
    );
  });
}
```

### Tree Building

```javascript
function buildMenuTree(flatMenuItems) {
  const rootItems = flatMenuItems.filter(item => !item.parent_id);

  return rootItems.map(root => ({
    ...root,
    children: findChildren(root.id, flatMenuItems)
  })).sort((a, b) => a.order - b.order);
}

function findChildren(parentId, allItems) {
  const children = allItems.filter(item => item.parent_id === parentId);

  return children.map(child => ({
    ...child,
    children: findChildren(child.id, allItems)
  })).sort((a, b) => a.order - b.order);
}
```

---

## Shared Packages

### lg-menu-registry

```javascript
const { defaultMenuItems, validateMenu } = require('@wolfgangm81/lg-menu-registry');

// Use default menu structure
const menus = defaultMenuItems;

// Validate menu structure
const isValid = validateMenu(menuData);
```

---

## Service Communication

### Calling Permissions Service

```javascript
const axios = require('axios');

async function getUserPermissions(userId) {
  const response = await axios.get(
    `http://permissions-service:3003/permissions/user/${userId}`,
    {
      headers: {
        'Authorization': req.headers.authorization
      }
    }
  );

  return response.data.permissions;
}
```

---

## Environment Variables

### Required

- `DATABASE_URL` - PostgreSQL connection string
- `PERMISSIONS_SERVICE_URL` - Permissions service URL (default: http://permissions-service:3003)

### Optional

- `PORT` - Service port (default: 3005)

---

## Best Practices

### Menu Ordering
- Use multiples of 10 for order values (10, 20, 30...)
- Allows easy insertion of new items between existing ones

### Permission Checks
- Cache user permissions for 5 minutes
- Always filter menu server-side (never trust client)

---

## Troubleshooting

### "Menu items not showing"

**Check:**
```bash
# Verify user has permissions
curl http://api.lg.local/permissions/user/<userId>

# Check menu_permissions table
docker exec lg-infra-postgres psql -U licenseguard -d licenseguard \
  -c "SELECT * FROM menu_permissions WHERE menu_id='<menu-id>';"
```

---

## Related Documentation

- **[ARCHITECTURE.md](./ARCHITECTURE.md)** - Technical architecture
- **[lg-menu-registry](../../packages/lg-menu-registry/README.md)** - Menu definitions package

---

**Last Review:** 2026-01-25
