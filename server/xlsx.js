// Import/export of the platoon inventory spreadsheet format (sheet "LIST" + "CAT").
import ExcelJS from 'exceljs';
import { db, ensureCategory, locationId, logActivity } from './db.js';

// Spreadsheet columns, in order. `match` is tested against the upper-cased header text.
export const COLUMNS = [
  { key: 'name', header: 'НАЗВА', match: (h) => h.startsWith('НАЗВА'), width: 24 },
  { key: 'category', header: 'КАТЕГОРІЯ', match: (h) => h.startsWith('КАТЕГОР'), width: 14 },
  { key: 'serial', header: 'SN', match: (h) => h === 'SN' || h.startsWith('S/N') || h.startsWith('СЕРІЙН'), width: 22 },
  { key: 'registered', header: 'ОБЛІК', match: (h) => h.startsWith('ОБЛІК'), width: 8 },
  { key: 'description', header: 'ОПИС', match: (h) => h.startsWith('ОПИС'), width: 32 },
  { key: 'location', header: 'ПОТОЧНЕ РОЗТАШ', match: (h) => h.startsWith('ПОТОЧНЕ') || h.startsWith('РОЗТАШ'), width: 16 },
  { key: 'responsible', header: 'ВІДПОВІД.', match: (h) => h.startsWith('ВІДПОВІД'), width: 12 },
  { key: 'moved_at', header: 'ДАТА ПЕРЕМ.', match: (h) => h.startsWith('ДАТА'), width: 12 },
  { key: 'quantity', header: 'К-сть', match: (h) => h.startsWith('К-СТЬ') || h.startsWith('КІЛЬК'), width: 7 },
  { key: 'kit_notes', header: 'Комплект, додаткові примітки', match: (h) => h.startsWith('КОМПЛЕКТ'), width: 45 },
  { key: 'comment', header: 'Коментар', match: (h) => h.startsWith('КОМЕНТАР'), width: 25 },
];

const isoDate = (d) => d.toISOString().slice(0, 10);

function cellText(v) {
  if (v == null) return '';
  if (v instanceof Date) return isoDate(v);
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map((t) => t.text).join('');
    if ('result' in v) return cellText(v.result);
    if (v.text != null) return cellText(v.text);
    if (v.error) return '';
  }
  return String(v).trim();
}

function parseDate(v) {
  if (v instanceof Date) return isoDate(v);
  if (v && typeof v === 'object' && 'result' in v) return parseDate(v.result);
  const s = cellText(v);
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{2,4})$/); // 23.06.2026
  if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}

/** Parses the first sheet into plain row objects + the category list (from a sheet named CAT, if present). */
export async function parseWorkbook(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('У файлі немає аркушів');

  // Locate the header row (first row that has a "НАЗВА" cell)
  let headerRow = null;
  ws.eachRow((row, n) => {
    if (!headerRow && row.values.some((v) => cellText(v).toUpperCase().startsWith('НАЗВА'))) headerRow = n;
  });
  if (!headerRow) throw new Error('На першому аркуші не знайдено рядок заголовків з колонкою «НАЗВА»');

  const colIndex = {};
  ws.getRow(headerRow).eachCell((cell, col) => {
    const h = cellText(cell.value).toUpperCase();
    const def = COLUMNS.find((c) => !colIndex[c.key] && c.match(h));
    if (def) colIndex[def.key] = col;
  });

  const rows = [];
  ws.eachRow((row, n) => {
    if (n <= headerRow) return;
    const get = (k) => (colIndex[k] ? row.getCell(colIndex[k]).value : null);
    const name = cellText(get('name'));
    if (!name) return; // blank separator rows
    const qty = Number(cellText(get('quantity')).replace(',', '.'));
    const reg = cellText(get('registered')).toUpperCase();
    rows.push({
      row: n,
      name,
      category: cellText(get('category')),
      serial: cellText(get('serial')),
      registered: ['ТАК', 'TAK', 'YES', 'Y', '1', '+', 'TRUE'].includes(reg) ? 1 : 0,
      description: cellText(get('description')),
      location: cellText(get('location')),
      responsible: cellText(get('responsible')),
      moved_at: parseDate(get('moved_at')),
      quantity: Number.isFinite(qty) && cellText(get('quantity')) !== '' ? qty : 1,
      kit_notes: cellText(get('kit_notes')),
      comment: cellText(get('comment')),
    });
  });

  const catSheet = wb.worksheets.find((w) => w.name.trim().toUpperCase() === 'CAT');
  const categories = [];
  catSheet?.eachRow((row) => row.eachCell((c) => { const t = cellText(c.value); if (t) categories.push(t); }));

  return { rows, categories, sheet: ws.name };
}

/** Inserts parsed rows. mode: 'append' | 'replace' (replace deletes all items first). */
export function importRows({ rows, categories }, user, mode = 'append') {
  db.exec('BEGIN');
  try {
    if (mode === 'replace') db.exec('DELETE FROM items'); // location folders are kept and reused by name
    categories.forEach(ensureCategory);
    const ins = db.prepare(`INSERT INTO items (name, category, serial, registered, description, folder_id, responsible, moved_at, quantity, kit_notes, comment)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
    for (const r of rows) {
      ensureCategory(r.category);
      const id = Number(ins.run(r.name, r.category, r.serial, r.registered, r.description, locationId(r.location),
        r.responsible, r.moved_at, r.quantity, r.kit_notes, r.comment).lastInsertRowid);
      logActivity(user, { id, name: r.name }, 'imported', `рядок xlsx ${r.row}`);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return { imported: rows.length };
}

/** Builds an .xlsx in the same layout as the source spreadsheet. */
export async function exportWorkbook() {
  const items = db.prepare(`SELECT i.*, f.name AS location FROM items i LEFT JOIN folders f ON f.id = i.folder_id
    ORDER BY i.category COLLATE NOCASE, i.name COLLATE NOCASE, i.serial`).all();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('LIST', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  ws.getRow(1).font = { bold: true };
  ws.autoFilter = { from: 'A1', to: { row: 1, column: COLUMNS.length } };
  for (const i of items) {
    ws.addRow({
      ...i,
      registered: i.registered ? 'ТАК' : 'НІ',
      moved_at: i.moved_at ? new Date(i.moved_at + 'T00:00:00Z') : null,
      location: i.location || '',
    });
  }
  ws.getColumn('moved_at').numFmt = 'yyyy-mm-dd';
  const cat = wb.addWorksheet('CAT');
  for (const { name } of db.prepare('SELECT name FROM categories ORDER BY id').all()) cat.addRow([name]);
  return wb.xlsx.writeBuffer();
}
