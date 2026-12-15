import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import env from '../config/env.js';
import logger from '../utils/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(__dirname, '../../database/migrations');

let dbInstance = null;
let currentDbPath = null;

export function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory not found: ${migrationsDir}`);
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all();
  const applied = new Set(appliedRows.map((r) => r.version));

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    db.exec('BEGIN');
    try {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
        file,
        new Date().toISOString()
      );
      db.exec('COMMIT');
      logger.info('Applied SQLite migration', { version: file });
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

export function initDatabase(dbPath = env.RESOLVED_DATABASE_PATH) {
  if (dbInstance && currentDbPath === dbPath) {
    return dbInstance;
  }

  if (dbInstance) {
    closeDatabase();
  }

  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') {
    try {
      db.exec('PRAGMA journal_mode = WAL;');
    } catch (err) {
      logger.warn('Could not enable WAL mode, continuing with default journal mode', {
        error: err.message,
      });
    }
  }
  db.exec('PRAGMA synchronous = NORMAL;');

  runMigrations(db);

  dbInstance = db;
  currentDbPath = dbPath;
  return dbInstance;
}

export function getDatabase() {
  if (!dbInstance) {
    return initDatabase();
  }
  return dbInstance;
}

export function isDatabaseHealthy() {
  try {
    const db = getDatabase();
    const row = db.prepare('SELECT 1 AS ok').get();
    return Boolean(row && row.ok === 1);
  } catch {
    return false;
  }
}

export function closeDatabase() {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch (err) {
      logger.warn('Error closing SQLite database', { error: err.message });
    }
    dbInstance = null;
    currentDbPath = null;
  }
}
