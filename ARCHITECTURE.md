# lg-menu-service - Architecture

**Version:** 1.0.0
**Last Updated:** 2026-01-25
**Port:** 3005
**Type:** Backend Microservice

---

## Overview

The Menu Service manages hierarchical menu structures for the LicenseGuard platform. It handles menu item CRUD operations, permission-based filtering, menu ordering, and dynamic menu generation based on user roles.

---

## Service Architecture

```mermaid
graph TB
    subgraph "lg-menu-service"
        API[Express API Layer<br/>Port: 3005]
        Routes[Route Handlers<br/>/menu/*]
        Controllers[Business Logic<br/>Menu CRUD, Filtering]
        Models[Data Models<br/>MenuItem]
        DB[Database Layer<br/>Knex.js]
    end

    subgraph "Dependencies"
        MenuRegistry[lg-menu-registry<br/>Menu Definitions]
        BackendCommon[lg-backend-common<br/>Middleware & Utils]
        Types[lg-types<br/>Type Definitions]
    end

    subgraph "External Services"
        Postgres[(PostgreSQL)]
        PermService[Permissions Service<br/>:3003]
    end

    Client[HTTP Client] --> API
    API --> Routes
    Routes --> Controllers
    Controllers --> Models
    Models --> DB

    Controllers -.uses.-> MenuRegistry
    Controllers -.uses.-> BackendCommon
    Models -.uses.-> Types

    DB --> Postgres
    Controllers --> PermService

    style API fill:#68a063,color:#fff
    style MenuRegistry fill:#f1e05a
    style BackendCommon fill:#f1e05a
    style Types fill:#3178c6,color:#fff
    style Postgres fill:#336791,color:#fff
```

---

## Database Schema

```mermaid
erDiagram
    MENU_ITEMS {
        uuid id PK
        string title
        string icon
        string path
        uuid parent_id FK
        int order
        boolean is_active
        json metadata
        timestamp created_at
        timestamp updated_at
    }

    MENU_PERMISSIONS {
        uuid menu_id FK
        uuid permission_id FK
    }

    MENU_ITEMS ||--o{ MENU_ITEMS : "parent-child"
    MENU_ITEMS ||--o{ MENU_PERMISSIONS : "requires"
```

### Table: menu_items

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | uuid | PRIMARY KEY | Menu item identifier |
| title | varchar(100) | NOT NULL | Display title |
| icon | varchar(50) | NULL | Icon name (e.g., "user", "settings") |
| path | varchar(255) | NULL | Route path (e.g., "/users") |
| parent_id | uuid | FK to menu_items | Parent menu item (NULL for root) |
| order | integer | NOT NULL, DEFAULT 0 | Display order |
| is_active | boolean | DEFAULT true | Visibility toggle |
| metadata | jsonb | NULL | Additional menu data |
| created_at | timestamp | NOT NULL | Creation timestamp |
| updated_at | timestamp | NOT NULL | Last update timestamp |

### Table: menu_permissions

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| menu_id | uuid | FK to menu_items, PK | Menu item |
| permission_id | uuid | FK to permissions, PK | Required permission |

---

## API Endpoints

### Menu Retrieval

#### GET /menu

**Description:** Get user's accessible menu items (filtered by permissions)

**Headers:**
```
Authorization: Bearer <JWT_TOKEN>
```

**Query Parameters:**
- `includeInactive` (boolean, default: false) - Include inactive menu items

**Response (200):**
```json
{
  "menu": [
    {
      "id": "uuid",
      "title": "Dashboard",
      "icon": "dashboard",
      "path": "/dashboard",
      "order": 0,
      "children": []
    },
    {
      "id": "uuid",
      "title": "Users",
      "icon": "users",
      "path": "/users",
      "order": 1,
      "children": [
        {
          "id": "uuid",
          "title": "User List",
          "icon": "list",
          "path": "/users/list",
          "order": 0,
          "children": []
        }
      ]
    }
  ]
}
```

---

### Menu Management (Admin)

#### POST /menu

**Description:** Create a new menu item

**Headers:**
```
Authorization: Bearer <JWT_TOKEN>
```

**Request:**
```json
{
  "title": "Settings",
  "icon": "settings",
  "path": "/settings",
  "parentId": null,
  "order": 10,
  "permissionIds": ["uuid1", "uuid2"]
}
```

**Response (201):**
```json
{
  "id": "uuid",
  "title": "Settings",
  "icon": "settings",
  "path": "/settings",
  "parentId": null,
  "order": 10,
  "isActive": true,
  "createdAt": "2026-01-25T10:30:00Z"
}
```

---

#### PUT /menu/:id

**Description:** Update menu item

**Headers:**
```
Authorization: Bearer <JWT_TOKEN>
```

**Request:**
```json
{
  "title": "System Settings",
  "order": 20
}
```

**Response (200):**
```json
{
  "id": "uuid",
  "title": "System Settings",
  "order": 20,
  "updatedAt": "2026-01-25T10:35:00Z"
}
```

---

#### DELETE /menu/:id

**Description:** Delete menu item (and all children)

**Headers:**
```
Authorization: Bearer <JWT_TOKEN>
```

**Response (204):** No content

---

### Health Check

#### GET /menu/health

**Response (200):**
```json
{
  "status": "healthy",
  "timestamp": "2026-01-25T10:30:00Z",
  "database": "connected"
}
```

---

## Communication Plan

### Inbound Communication

```mermaid
sequenceDiagram
    participant Client
    participant Traefik
    participant MenuSvc
    participant PermSvc
    participant Postgres

    Client->>Traefik: GET /menu
    Traefik->>MenuSvc: Forward request
    MenuSvc->>MenuSvc: Validate JWT
    MenuSvc->>PermSvc: GET /permissions/user/:id
    PermSvc-->>MenuSvc: User permissions
    MenuSvc->>Postgres: Query all menu items
    Postgres-->>MenuSvc: Menu data
    MenuSvc->>MenuSvc: Filter by permissions
    MenuSvc->>MenuSvc: Build hierarchy
    MenuSvc-->>Traefik: Filtered menu tree
    Traefik-->>Client: JSON response
```

### Outbound Communication

| Target Service | Endpoint | Purpose | Frequency |
|----------------|----------|---------|-----------|
| lg-permissions-service | GET /permissions/user/:id | Get user permissions | Every menu request |
| PostgreSQL | N/A | Menu data persistence | Every operation |

---

## Business Logic

### Menu Filtering Algorithm

**Pseudocode:**
```
function filterMenu(allMenuItems, userPermissions):
  filteredItems = []

  for each menuItem in allMenuItems:
    requiredPerms = getRequiredPermissions(menuItem.id)

    if requiredPerms is empty OR userHasPermissions(userPermissions, requiredPerms):
      filteredItems.add(menuItem)

  return filteredItems
```

### Hierarchical Tree Building

**Pseudocode:**
```
function buildTree(flatMenuItems):
  rootItems = items where parent_id is NULL

  for each rootItem in rootItems:
    rootItem.children = findChildren(rootItem.id, flatMenuItems)
    sortByOrder(rootItem.children)

  sortByOrder(rootItems)
  return rootItems

function findChildren(parentId, allItems):
  children = items where parent_id = parentId

  for each child in children:
    child.children = findChildren(child.id, allItems)
    sortByOrder(child.children)

  return children
```

---

## Dependencies

### npm Packages

| Package | Version | Purpose |
|---------|---------|---------|
| express | ^4.18.0 | Web framework |
| @wolfgangm81/lg-menu-registry | ^1.0.0 | Menu definitions |
| @wolfgangm81/lg-backend-common | ^1.0.0 | Shared utilities |
| @wolfgangm81/lg-types | ^1.0.0 | Type definitions |
| knex | ^3.0.0 | SQL query builder |
| pg | ^8.11.0 | PostgreSQL client |
| axios | ^1.6.0 | HTTP client (for permissions service) |

---

## Performance

### Response Times (Target)

| Endpoint | Target | Actual (avg) |
|----------|--------|--------------|
| GET /menu | < 100ms | ~80ms |
| POST /menu | < 150ms | ~120ms |
| PUT /menu/:id | < 100ms | ~90ms |

### Optimization Strategies

1. **Database Indexing:**
   - Index on `parent_id` for fast hierarchical queries
   - Index on `order` for fast sorting

2. **Permission Caching:**
   - Cache user permissions for 5 minutes
   - Reduces calls to permissions service

3. **Menu Caching (Future):**
   - Cache full menu tree per user role
   - Invalidate on menu changes

---

## Error Handling

### Error Codes

| Code | HTTP Status | Description |
|------|-------------|-------------|
| MENU_NOT_FOUND | 404 | Menu item does not exist |
| INVALID_PARENT | 400 | Parent menu item not found |
| CIRCULAR_REFERENCE | 400 | Menu hierarchy would create cycle |
| PERMISSION_DENIED | 403 | User lacks permission |

---

## Deployment

### Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| PORT | No | 3005 | Service port |
| DATABASE_URL | Yes | - | PostgreSQL connection string |
| PERMISSIONS_SERVICE_URL | Yes | http://permissions-service:3003 | Permissions service URL |

---

## Related Documentation

- [System Architecture](../../../docs/ARCHITECTURE.md)
- [CLAUDE.md](./CLAUDE.md) - AI development guidelines
- [lg-menu-registry Package](../../packages/lg-menu-registry/README.md)

---

**Maintainer:** LicenseGuard Development Team
**Last Review:** 2026-01-25
