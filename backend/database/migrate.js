import { initDatabase, closeDatabase } from '../src/config/database.js';
import env from '../src/config/env.js';

try {
  initDatabase(env.RESOLVED_DATABASE_PATH);
  console.log(`Database migrations completed successfully: ${env.RESOLVED_DATABASE_PATH}`);
  closeDatabase();
  process.exit(0);
} catch (err) {
  console.error('Database migration failed:', err);
  process.exit(1);
}
