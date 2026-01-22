import { Pool } from 'pg';
import { createApp } from './app';

// Database connection
const connectionString = process.env.DATABASE_URL || 'postgresql://admin:admin@postgres:5432/licenseguard';

export const db = new Pool({
  connectionString,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
});

// Test database connection
db.query('SELECT NOW()')
  .then(() => console.log('✓ Database connected'))
  .catch((err) => {
    console.error('✗ Database connection failed:', err);
    process.exit(1);
  });

// Create and start server
const app = createApp();
const PORT = process.env.PORT || 3005;

app.listen(PORT, () => {
  console.log(`lg-menu-service listening on port ${PORT}`);
  console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, closing server...');
  db.end(() => {
    console.log('Database pool closed');
    process.exit(0);
  });
});
