// Usage: node import-xlsx.js <file.xlsx> [--replace] [--dry-run]
import fs from 'node:fs';
import { db } from './db.js';
import { parseWorkbook, importRows } from './xlsx.js';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('Usage: npm run import -- <file.xlsx> [--replace] [--dry-run]');
  process.exit(1);
}
const parsed = await parseWorkbook(fs.readFileSync(file));
console.log(`Sheet "${parsed.sheet}": ${parsed.rows.length} items, categories: ${parsed.categories.join(', ') || '—'}`);
if (args.includes('--dry-run')) {
  console.table(parsed.rows.map(({ row, name, category, serial, registered, location, moved_at, quantity }) =>
    ({ row, name, category, serial, registered, location, moved_at, quantity })));
  process.exit(0);
}
const admin = db.prepare("SELECT id, name FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").get();
const r = importRows(parsed, { id: admin.id, name: `${admin.name} (import)` }, args.includes('--replace') ? 'replace' : 'append');
console.log(`Imported ${r.imported} items${args.includes('--replace') ? ' (replaced existing)' : ''}.`);
