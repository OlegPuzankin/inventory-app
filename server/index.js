import express from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { db, JWT_SECRET, ROLES, logActivity, ensureCategory, today } from './db.js';
import { parseWorkbook, importRows, exportWorkbook } from './xlsx.js';

const app = express();
app.use(express.json({ limit: '1mb' }));

const wrap = (fn) => (req, res, next) => {
  try { fn(req, res, next); } catch (e) { next(e); }
};

// ---------- auth ----------
const publicUser = (u) => ({ id: u.id, username: u.username, name: u.name, role: u.role });

function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  try {
    const { id } = jwt.verify(token, JWT_SECRET);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!user) throw new Error();
    req.user = publicUser(user);
    next();
  } catch {
    res.status(401).json({ error: 'Потрібен вхід' });
  }
}
const canEdit = (req, res, next) => (req.user.role === 'viewer' ? res.status(403).json({ error: 'Обліковий запис лише для перегляду' }) : next());
// Managing locations and deleting items: admin + editor ("редактор advanced"), not basic users
const canManage = (req, res, next) => (['admin', 'editor'].includes(req.user.role) ? next() : res.status(403).json({ error: 'Недостатньо прав: потрібен редактор advanced' }));
const isAdmin = (req, res, next) => (req.user.role !== 'admin' ? res.status(403).json({ error: 'Лише для адміністраторів' }) : next());

app.post('/api/auth/login', wrap((req, res) => {
  const { username, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username || ''));
  if (!user || !bcrypt.compareSync(String(password || ''), user.password_hash))
    return res.status(401).json({ error: 'Невірний логін або пароль' });
  const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '30d' });
  res.json({ token, user: publicUser(user) });
}));

app.use('/api', auth);

app.get('/api/auth/me', (req, res) => res.json(req.user));

app.post('/api/auth/password', wrap((req, res) => {
  const { current, next: newPw } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(String(current || ''), user.password_hash)) return res.status(400).json({ error: 'Поточний пароль невірний' });
  if (!newPw || String(newPw).length < 6) return res.status(400).json({ error: 'Новий пароль має містити щонайменше 6 символів' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(String(newPw), 10), user.id);
  res.json({ ok: true });
}));

// ---------- users (admin) ----------
app.get('/api/users', isAdmin, (req, res) => {
  res.json(db.prepare('SELECT id, username, name, role, created_at FROM users ORDER BY name').all());
});
app.post('/api/users', isAdmin, wrap((req, res) => {
  const { username, name, password, role = 'basic' } = req.body || {};
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'Невідома роль' });
  if (!username || !name || !password || password.length < 6)
    return res.status(400).json({ error: 'Потрібні логін, ім’я та пароль (щонайменше 6 символів)' });
  try {
    const r = db.prepare('INSERT INTO users (username, name, password_hash, role) VALUES (?,?,?,?)')
      .run(username.trim(), name.trim(), bcrypt.hashSync(password, 10), role);
    res.json({ id: Number(r.lastInsertRowid) });
  } catch (e) {
    res.status(400).json({ error: /UNIQUE/.test(e.message) ? 'Такий логін уже існує' : e.message });
  }
}));
app.put('/api/users/:id', isAdmin, wrap((req, res) => {
  const id = Number(req.params.id);
  const { name, role, password } = req.body || {};
  if (role && !ROLES.includes(role)) return res.status(400).json({ error: 'Невідома роль' });
  if (id === req.user.id && role && role !== 'admin') return res.status(400).json({ error: 'Не можна зняти роль адміністратора із себе' });
  if (name) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, id);
  if (role) db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
  if (password) {
    if (password.length < 6) return res.status(400).json({ error: 'Пароль має містити щонайменше 6 символів' });
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(password, 10), id);
  }
  res.json({ ok: true });
}));
app.delete('/api/users/:id', isAdmin, wrap((req, res) => {
  if (Number(req.params.id) === req.user.id) return res.status(400).json({ error: 'Не можна видалити себе' });
  db.prepare('DELETE FROM users WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
}));

// ---------- folders ----------
app.get('/api/folders', (req, res) => {
  res.json(db.prepare(`
    SELECT f.*, (SELECT COUNT(*) FROM items i WHERE i.folder_id = f.id) AS item_count
    FROM folders f ORDER BY f.name COLLATE NOCASE`).all());
});
app.post('/api/folders', canManage, wrap((req, res) => {
  const { name, parent_id = null } = req.body || {};
  if (!name?.trim()) return res.status(400).json({ error: 'Потрібна назва' });
  const r = db.prepare('INSERT INTO folders (name, parent_id) VALUES (?,?)').run(name.trim(), parent_id || null);
  res.json({ id: Number(r.lastInsertRowid) });
}));
app.put('/api/folders/:id', canManage, wrap((req, res) => {
  const id = Number(req.params.id);
  const { name, parent_id } = req.body || {};
  if (name !== undefined) db.prepare('UPDATE folders SET name = ? WHERE id = ?').run(name.trim(), id);
  if (parent_id !== undefined) {
    // prevent cycles
    let p = parent_id;
    while (p) {
      if (p === id) return res.status(400).json({ error: 'Не можна перемістити розташування саме в себе' });
      p = db.prepare('SELECT parent_id FROM folders WHERE id = ?').get(p)?.parent_id;
    }
    db.prepare('UPDATE folders SET parent_id = ? WHERE id = ?').run(parent_id || null, id);
  }
  res.json({ ok: true });
}));
app.delete('/api/folders/:id', canManage, wrap((req, res) => {
  // Move contents up to the parent folder, then delete
  const id = Number(req.params.id);
  const f = db.prepare('SELECT * FROM folders WHERE id = ?').get(id);
  if (!f) return res.status(404).json({ error: 'Не знайдено' });
  db.prepare('UPDATE items SET folder_id = ? WHERE folder_id = ?').run(f.parent_id, id);
  db.prepare('UPDATE folders SET parent_id = ? WHERE parent_id = ?').run(f.parent_id, id);
  db.prepare('DELETE FROM folders WHERE id = ?').run(id);
  res.json({ ok: true });
}));

// ---------- items ----------
const ITEM_FIELDS = ['name', 'category', 'serial', 'registered', 'description', 'folder_id', 'responsible', 'moved_at', 'quantity', 'kit_notes', 'comment'];
const FIELD_LABELS = {
  name: 'назва', category: 'категорія', serial: 'SN', registered: 'облік', description: 'опис',
  responsible: 'відповідальний', moved_at: 'дата перем.', quantity: 'к-сть', kit_notes: 'комплект', comment: 'коментар',
};

function cleanItem(body) {
  const out = {};
  for (const k of ITEM_FIELDS) if (body[k] !== undefined) out[k] = body[k];
  if ('quantity' in out) out.quantity = Math.max(0, Number(out.quantity) || 0);
  if ('registered' in out) out.registered = out.registered === true || out.registered === 1 || out.registered === '1' ? 1 : 0;
  if ('folder_id' in out) out.folder_id = out.folder_id ? Number(out.folder_id) : null;
  if ('moved_at' in out) out.moved_at = /^\d{4}-\d{2}-\d{2}$/.test(out.moved_at || '') ? out.moved_at : null;
  for (const k of ['name', 'category', 'serial', 'description', 'responsible', 'kit_notes', 'comment'])
    if (k in out) out[k] = String(out[k] ?? '').trim();
  return out;
}

const folderName = (fid) => (fid ? db.prepare('SELECT name FROM folders WHERE id = ?').get(fid)?.name : 'Без розташування');

app.get('/api/items', (req, res) => {
  const { folder, q, category, registered, responsible, all } = req.query;
  const where = [];
  const params = [];
  const filtered = q || category || registered !== undefined || responsible || all;
  if (q) {
    where.push(`(i.name LIKE ? OR i.serial LIKE ? OR i.description LIKE ? OR i.kit_notes LIKE ? OR i.comment LIKE ?
      OR i.category LIKE ? OR i.responsible LIKE ?)`);
    params.push(...Array(7).fill(`%${q}%`));
  }
  if (category) { where.push('i.category = ?'); params.push(category); }
  if (registered !== undefined) { where.push('i.registered = ?'); params.push(registered === '1' ? 1 : 0); }
  if (responsible) { where.push('i.responsible = ?'); params.push(responsible); }
  if (!filtered) {
    if (folder) { where.push('i.folder_id = ?'); params.push(Number(folder)); }
    else where.push('i.folder_id IS NULL');
  }
  const sql = `SELECT i.*, f.name AS folder_name FROM items i LEFT JOIN folders f ON f.id = i.folder_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY i.name COLLATE NOCASE, i.serial`;
  res.json(db.prepare(sql).all(...params));
});

app.get('/api/items/:id', (req, res) => {
  const item = db.prepare('SELECT i.*, f.name AS folder_name FROM items i LEFT JOIN folders f ON f.id = i.folder_id WHERE i.id = ?')
    .get(Number(req.params.id));
  item ? res.json(item) : res.status(404).json({ error: 'Не знайдено' });
});

app.post('/api/items', canEdit, wrap((req, res) => {
  const data = cleanItem(req.body || {});
  if (!data.name) return res.status(400).json({ error: 'Потрібна назва' });
  if (!data.moved_at) data.moved_at = today();
  ensureCategory(data.category);
  const keys = Object.keys(data);
  const r = db.prepare(`INSERT INTO items (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => data[k]));
  const id = Number(r.lastInsertRowid);
  logActivity(req.user, { id, name: data.name }, 'created', `К-сть ${data.quantity ?? 1}${data.serial ? ', SN ' + data.serial : ''}`);
  res.json({ id });
}));

app.put('/api/items/:id', canEdit, wrap((req, res) => {
  const id = Number(req.params.id);
  const before = db.prepare('SELECT * FROM items WHERE id = ?').get(id);
  if (!before) return res.status(404).json({ error: 'Не знайдено' });
  const data = cleanItem(req.body || {});
  const changed = (k) => k in data && String(before[k] ?? '') !== String(data[k] ?? '');
  // Moving to another location stamps the move date, unless the user set it explicitly
  if (changed('folder_id') && !changed('moved_at')) data.moved_at = today();
  ensureCategory(data.category);
  const keys = Object.keys(data);
  if (!keys.length) return res.json({ ok: true });
  db.prepare(`UPDATE items SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`)
    .run(...keys.map((k) => data[k]), id);
  const changes = keys.filter(changed);
  if (changes.length) {
    const moved = changes.includes('folder_id');
    const details = changes.filter((k) => !(moved && k === 'moved_at')).map((k) => {
      if (k === 'folder_id') return `${folderName(before.folder_id)} → ${folderName(data.folder_id)}`;
      if (['kit_notes', 'comment', 'description'].includes(k)) return `${FIELD_LABELS[k]}: змінено`;
      if (k === 'registered') return `облік: ${before.registered ? 'ТАК' : 'НІ'} → ${data.registered ? 'ТАК' : 'НІ'}`;
      return `${FIELD_LABELS[k]}: ${before[k] || '—'} → ${data[k] || '—'}`;
    }).join('; ');
    const onlyMove = changes.every((k) => k === 'folder_id' || k === 'moved_at') && moved;
    logActivity(req.user, { id, name: data.name || before.name }, onlyMove ? 'moved' : 'updated', details);
  }
  res.json({ ok: true });
}));

// Move all or part of an item's quantity to another location.
// Partial move: source keeps the remainder; the moved part merges into an identical row at the
// destination if one exists, otherwise a new row is created there.
const SAME_ITEM_COLS = ['name', 'category', 'serial', 'registered', 'description', 'responsible', 'kit_notes', 'comment'];
app.post('/api/items/:id/move', canEdit, wrap((req, res) => {
  const id = Number(req.params.id);
  const item = db.prepare('SELECT * FROM items WHERE id = ?').get(id);
  if (!item) return res.status(404).json({ error: 'Не знайдено' });
  const dest = req.body?.folder_id ? Number(req.body.folder_id) : null;
  if (dest && !db.prepare('SELECT id FROM folders WHERE id = ?').get(dest)) return res.status(400).json({ error: 'Розташування не знайдено' });
  if ((item.folder_id ?? null) === dest) return res.status(400).json({ error: 'Позиція вже в цьому розташуванні' });
  const qty = req.body?.quantity === undefined ? item.quantity : Number(req.body.quantity);
  if (!(qty > 0) || qty > item.quantity) return res.status(400).json({ error: `Кількість має бути від 1 до ${item.quantity}` });

  const route = `${folderName(item.folder_id)} → ${folderName(dest)}`;
  db.exec('BEGIN');
  try {
    let targetId = id;
    if (qty === item.quantity) {
      db.prepare("UPDATE items SET folder_id = ?, moved_at = ?, updated_at = datetime('now') WHERE id = ?").run(dest, today(), id);
      logActivity(req.user, item, 'moved', `${route}${item.quantity > 1 ? ` (усі ${item.quantity})` : ''}`);
    } else {
      db.prepare("UPDATE items SET quantity = quantity - ?, updated_at = datetime('now') WHERE id = ?").run(qty, id);
      const twin = db.prepare(`SELECT id FROM items WHERE folder_id IS ? AND id != ? AND ${SAME_ITEM_COLS.map((c) => `${c} = ?`).join(' AND ')}`)
        .get(dest, id, ...SAME_ITEM_COLS.map((c) => item[c]));
      if (twin) {
        targetId = twin.id;
        db.prepare("UPDATE items SET quantity = quantity + ?, moved_at = ?, updated_at = datetime('now') WHERE id = ?").run(qty, today(), twin.id);
      } else {
        targetId = Number(db.prepare(`INSERT INTO items (${SAME_ITEM_COLS.join(',')}, folder_id, quantity, moved_at)
          VALUES (${SAME_ITEM_COLS.map(() => '?').join(',')}, ?, ?, ?)`).run(...SAME_ITEM_COLS.map((c) => item[c]), dest, qty, today()).lastInsertRowid);
      }
      const details = `${route}: ${qty} з ${item.quantity}`;
      logActivity(req.user, item, 'moved', `${details}, залишилось ${item.quantity - qty}`);
      logActivity(req.user, { id: targetId, name: item.name }, 'moved', `${details}${twin ? ' (додано до наявних)' : ''}`);
    }
    db.exec('COMMIT');
    res.json({ ok: true, id: targetId });
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}));

app.post('/api/items/:id/adjust', canEdit, wrap((req, res) => {
  const id = Number(req.params.id);
  const delta = Number(req.body?.delta);
  const item = db.prepare('SELECT * FROM items WHERE id = ?').get(id);
  if (!item) return res.status(404).json({ error: 'Не знайдено' });
  if (!delta) return res.status(400).json({ error: 'Потрібна зміна кількості' });
  const qty = Math.max(0, item.quantity + delta);
  db.prepare("UPDATE items SET quantity = ?, updated_at = datetime('now') WHERE id = ?").run(qty, id);
  const note = req.body?.note ? ` — ${req.body.note}` : '';
  logActivity(req.user, item, delta > 0 ? 'added' : 'removed', `${delta > 0 ? '+' : ''}${delta} (${item.quantity} → ${qty})${note}`);
  res.json({ quantity: qty });
}));

app.delete('/api/items/:id', canManage, wrap((req, res) => {
  const item = db.prepare('SELECT * FROM items WHERE id = ?').get(Number(req.params.id));
  if (!item) return res.status(404).json({ error: 'Не знайдено' });
  db.prepare('DELETE FROM items WHERE id = ?').run(item.id);
  logActivity(req.user, item, 'deleted', item.serial ? `SN ${item.serial}` : '');
  res.json({ ok: true });
}));

// ---------- categories, lookups, stats, activity ----------
app.get('/api/categories', (req, res) => {
  res.json(db.prepare(`SELECT c.name, (SELECT COUNT(*) FROM items i WHERE i.category = c.name) AS count
    FROM categories c ORDER BY c.id`).all());
});
app.post('/api/categories', canEdit, wrap((req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Потрібна назва' });
  ensureCategory(name);
  res.json({ ok: true });
}));
app.delete('/api/categories/:name', isAdmin, wrap((req, res) => {
  db.prepare('DELETE FROM categories WHERE name = ?').run(req.params.name);
  res.json({ ok: true });
}));

// distinct values for autocomplete
app.get('/api/lookups', (req, res) => {
  res.json({
    responsible: db.prepare("SELECT DISTINCT responsible AS v FROM items WHERE responsible != '' ORDER BY 1").all().map((r) => r.v),
  });
});

app.get('/api/stats', (req, res) => {
  res.json({
    ...db.prepare('SELECT COUNT(*) AS items, COALESCE(SUM(quantity),0) AS total_quantity, COALESCE(SUM(registered = 0),0) AS unregistered FROM items').get(),
    locations: db.prepare('SELECT COUNT(*) AS n FROM folders').get().n,
    by_category: db.prepare(`SELECT CASE WHEN category = '' THEN '—' ELSE category END AS name, COUNT(*) AS items, SUM(quantity) AS quantity
      FROM items GROUP BY 1 ORDER BY 3 DESC`).all(),
    by_location: db.prepare(`SELECT COALESCE(f.name, 'Без розташування') AS name, i.folder_id AS id, COUNT(*) AS items, SUM(i.quantity) AS quantity
      FROM items i LEFT JOIN folders f ON f.id = i.folder_id GROUP BY i.folder_id ORDER BY 4 DESC`).all(),
  });
});

app.get('/api/activity', (req, res) => {
  const { item, limit = 100 } = req.query;
  const rows = item
    ? db.prepare('SELECT * FROM activity WHERE item_id = ? ORDER BY id DESC LIMIT ?').all(Number(item), Number(limit))
    : db.prepare('SELECT * FROM activity ORDER BY id DESC LIMIT ?').all(Math.min(Number(limit), 1000));
  res.json(rows);
});

// ---------- Excel import / export ----------
app.get('/api/export.xlsx', wrap(async (req, res) => {
  const buf = await exportWorkbook();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="inventory-${today()}.xlsx"`);
  res.send(Buffer.from(buf));
}));

const xlsxUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
app.post('/api/import', isAdmin, xlsxUpload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Файл не завантажено' });
    const parsed = await parseWorkbook(req.file.buffer);
    if (req.query.preview === '1') return res.json({ sheet: parsed.sheet, count: parsed.rows.length, rows: parsed.rows.slice(0, 10) });
    res.json(importRows(parsed, req.user, req.query.mode === 'replace' ? 'replace' : 'append'));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------- serve built client in production ----------
const dist = path.resolve(import.meta.dirname, '../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Server error' });
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`Inventory API on http://localhost:${PORT}`));
