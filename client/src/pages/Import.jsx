import { useEffect, useState } from 'react';
import { api, day, downloadXlsx } from '../api.js';
import { Combo } from '../components/ui.jsx';

export default function Import() {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [mode, setMode] = useState('append');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [categories, setCategories] = useState([]);
  const [newCat, setNewCat] = useState('');

  const loadCats = () => api('/categories').then(setCategories);
  useEffect(() => { loadCats(); }, []);

  const send = async (query) => {
    const form = new FormData();
    form.append('file', file);
    return api(`/import?${query}`, { method: 'POST', form });
  };

  const pick = async (f) => {
    setFile(f); setPreview(null); setMsg(null);
    if (!f) return;
    const form = new FormData();
    form.append('file', f);
    try { setPreview(await api('/import?preview=1', { method: 'POST', form })); }
    catch (e) { setMsg({ ok: false, text: e.message }); }
  };

  const run = async () => {
    if (mode === 'replace' && !confirm('Режим заміни ВИДАЛЯЄ всі поточні позиції перед імпортом. Продовжити?')) return;
    setBusy(true);
    try {
      const r = await send(`mode=${mode}`);
      setMsg({ ok: true, text: `Імпортовано позицій: ${r.imported}.` });
      setPreview(null); setFile(null); loadCats();
    } catch (e) { setMsg({ ok: false, text: e.message }); }
    setBusy(false);
  };

  const addCat = async (e) => {
    e.preventDefault();
    await api('/categories', { method: 'POST', body: { name: newCat } });
    setNewCat(''); loadCats();
  };
  const delCat = async (name) => {
    if (!confirm(`Прибрати категорію «${name}» зі списку? Позиції збережуть своє значення.`)) return;
    await api(`/categories/${encodeURIComponent(name)}`, { method: 'DELETE' });
    loadCats();
  };

  return (
    <>
      <h2>Імпорт / Експорт</h2>
      <section className="card">
        <h3>Імпорт з Excel</h3>
        <p className="muted">
          Читається перший аркуш. Рядок заголовків має містити: НАЗВА, КАТЕГОРІЯ, SN, ОБЛІК, ОПИС, ПОТОЧНЕ РОЗТАШ, ВІДПОВІД.,
          ДАТА ПЕРЕМ., К-сть, Комплект…, Коментар. Розташування створюються автоматично; аркуш CAT додає категорії.
        </p>
        <div className="toolbar">
          <input type="file" accept=".xlsx" onChange={(e) => pick(e.target.files[0])} style={{ maxWidth: 360 }} />
          <div className="toolbar-combo wide">
            <Combo value={mode} onChange={setMode}
              options={[{ value: 'append', label: 'Додати до наявних позицій' }, { value: 'replace', label: 'Замінити всі позиції' }]} />
          </div>
          <button className="btn primary" disabled={!preview || busy} onClick={run}>
            {busy ? 'Імпорт…' : preview ? `Імпортувати (${preview.count})` : 'Імпортувати'}
          </button>
        </div>
        {msg && <div className={msg.ok ? 'success mt' : 'error mt'}>{msg.text}</div>}
        {preview && (
          <div className="table-wrap mt">
            <p className="muted">Аркуш «{preview.sheet}» — позицій: {preview.count}. Перші 10:</p>
            <table>
              <thead><tr><th>Рядок</th><th>Назва</th><th>Категорія</th><th>SN</th><th>Облік</th><th>Розташування</th><th>Дата</th><th>К-сть</th></tr></thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.row}>
                    <td>{r.row}</td><td>{r.name}</td><td>{r.category}</td><td className="mono">{r.serial}</td>
                    <td>{r.registered ? 'ТАК' : 'НІ'}</td><td>{r.location}</td><td>{day(r.moved_at)}</td><td>{r.quantity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h3>Експорт</h3>
        <p className="muted">Завантажити всі позиції у .xlsx з тією ж структурою колонок (аркуші LIST + CAT).</p>
        <button className="btn" onClick={downloadXlsx}>Експорт в Excel</button>
      </section>

      <section className="card narrow">
        <h3>Категорії</h3>
        <div className="chips">
          {categories.map((c) => (
            <span key={c.name} className="chip">
              {c.name} <small>{c.count}</small>
              {c.count === 0 && <button className="chip-x" onClick={() => delCat(c.name)} title="Прибрати">✕</button>}
            </span>
          ))}
        </div>
        <form className="toolbar" onSubmit={addCat}>
          <input value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="Нова категорія" required style={{ maxWidth: 220 }} />
          <button className="btn">Додати</button>
        </form>
      </section>
    </>
  );
}
