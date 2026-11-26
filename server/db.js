import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

export const DATA_DIR = process.env.DATA_DIR || path.resolve(import.meta.dirname, 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'inventory.db'));
db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`);

// Migration from the first (generic) item schema: rebuild items if it lacks the new columns.
const itemCols = db.prepare("SELECT name FROM pragma_table_info('items')").all().map((c) => c.name);
if (itemCols.length && !itemCols.includes('serial')) {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM items').get();
  db.exec(n ? 'ALTER TABLE items RENAME TO items_old_schema' : 'DROP TABLE items');
}

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'basic' CHECK (role IN ('admin','editor','basic','viewer')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Folders = locations (ПОТОЧНЕ РОЗТАШ.)
CREATE TABLE IF NOT EXISTS folders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  parent_id INTEGER REFERENCES folders(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE
);
-- Columns mirror the "LIST" sheet of INVENTORY 3rd PLATOON.xlsx
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,                       -- НАЗВА
  category TEXT NOT NULL DEFAULT '',        -- КАТЕГОРІЯ
  serial TEXT NOT NULL DEFAULT '',          -- SN
  registered INTEGER NOT NULL DEFAULT 0,    -- ОБЛІК (ТАК=1 / НІ=0)
  description TEXT NOT NULL DEFAULT '',     -- ОПИС
  folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL, -- ПОТОЧНЕ РОЗТАШ.
  responsible TEXT NOT NULL DEFAULT '',     -- ВІДПОВІД.
  moved_at TEXT,                            -- ДАТА ПЕРЕМ. (YYYY-MM-DD)
  quantity REAL NOT NULL DEFAULT 1,         -- К-сть
  kit_notes TEXT NOT NULL DEFAULT '',       -- Комплект, додаткові примітки
  comment TEXT NOT NULL DEFAULT '',         -- Коментар
  photo TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_items_folder ON items(folder_id);
CREATE INDEX IF NOT EXISTS idx_items_category ON items(category);
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER,
  item_name TEXT NOT NULL,
  user_id INTEGER,
  user_name TEXT NOT NULL,
  action TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_activity_item ON activity(item_id);
`);

// Migration: older DBs have a users.role CHECK without 'basic'. SQLite can't alter a CHECK,
// so rebuild the table (nothing references users via foreign keys).
const usersSql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get()?.sql || '';
if (!usersSql.includes("'basic'")) {
  db.exec(`
    BEGIN;
    CREATE TABLE users_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'basic' CHECK (role IN ('admin','editor','basic','viewer')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT INTO users_new (id, username, name, password_hash, role, created_at)
      SELECT id, username, name, password_hash, role, created_at FROM users;
    DROP TABLE users;
    ALTER TABLE users_new RENAME TO users;
    COMMIT;`);
}

export const ROLES = ['admin', 'editor', 'basic', 'viewer'];

// First run: create default admin
const { n } = db.prepare('SELECT COUNT(*) AS n FROM users').get();
if (n === 0) {
  db.prepare('INSERT INTO users (username, name, password_hash, role) VALUES (?,?,?,?)')
    .run('admin', 'Administrator', bcrypt.hashSync('admin', 10), 'admin');
  console.log('Created default user  admin / admin  — change the password after first login!');
}

// JWT secret persisted next to the DB
const secretFile = path.join(DATA_DIR, '.jwt_secret');
if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(48).toString('hex'), { mode: 0o600 });
export const JWT_SECRET = process.env.JWT_SECRET || fs.readFileSync(secretFile, 'utf8');

export function logActivity(user, item, action, details = '') {
  db.prepare('INSERT INTO activity (item_id, item_name, user_id, user_name, action, details) VALUES (?,?,?,?,?,?)')
    .run(item?.id ?? null, item?.name ?? '', user.id, user.name, action, details);
}

export function ensureCategory(name) {
  if (name) db.prepare('INSERT OR IGNORE INTO categories (name) VALUES (?)').run(name);
}

// Find a top-level location folder by name, creating it if needed
export function locationId(name) {
  if (!name) return null;
  const f = db.prepare('SELECT id FROM folders WHERE name = ? COLLATE NOCASE AND parent_id IS NULL').get(name);
  return f ? f.id : Number(db.prepare('INSERT INTO folders (name) VALUES (?)').run(name).lastInsertRowid);
}

export const today = () => new Date().toISOString().slice(0, 10);
