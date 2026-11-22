# Inventory App

A Sortly-style team inventory app: React (Vite) + Express + SQLite.

## Features
- Item fields mirror the platoon spreadsheet: НАЗВА, КАТЕГОРІЯ, SN, ОБЛІК, ОПИС, ПОТОЧНЕ РОЗТАШ,
  ВІДПОВІД., ДАТА ПЕРЕМ., К-сть, Комплект/примітки, Коментар (+ photo)
- Locations = folders (nestable); moving an item auto-stamps the move date
- Table/grid views, filters by category and ОБЛІК (ТАК/НІ), full-text search incl. SN
- Excel import (admin page or CLI) and export in the same layout; printable QR labels
- Per-item history + global activity log (who changed what)
- Users with roles: admin / editor / viewer

## Run (development)
```bash
npm install && npm run install:all
npm run dev          # web: http://localhost:5173  api: http://localhost:3001
```
First login: **admin / admin** — change it in Settings.

## Run (production, one process)
```bash
npm run build
npm start            # serves app + API on http://localhost:3001 (PORT env to change)
```
Requires Node 22.5+ (uses built-in `node:sqlite`).

## Importing the spreadsheet
```bash
cd server
npm run import -- "../temp_table/INVENTORY 3rd PLATOON.xlsx" --dry-run   # preview only
npm run import -- "../temp_table/INVENTORY 3rd PLATOON.xlsx"             # append
npm run import -- "file.xlsx" --replace                                   # wipe items, then import
```
Or use **Import / Export** in the app (admins). The first sheet is read; header names are matched,
so column order doesn't matter. A sheet named `CAT` adds categories.

## Data & backup
Everything lives in `server/data/` (`inventory.db` + `uploads/` photos).
Back up by copying that folder (or `sqlite3 inventory.db ".backup backup.db"` while running).
Set `DATA_DIR` env var to store it elsewhere.
