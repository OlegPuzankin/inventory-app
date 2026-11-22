import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';

export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="btn ghost icon" onClick={onClose} aria-label="Закрити">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

// Builds "Parent / Child" labels for every folder (location)
export function folderPaths(folders) {
  const byId = Object.fromEntries(folders.map((f) => [f.id, f]));
  const label = (f) => (f.parent_id && byId[f.parent_id] ? label(byId[f.parent_id]) + ' / ' : '') + f.name;
  return folders.map((f) => ({ id: f.id, label: label(f) })).sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Styled dropdown that replaces native select/datalist (their popups ignore the page font).
 * options: array of strings or { value, label }.
 * free=true  → text input with suggestions (any value allowed)
 * free=false → pick one of the options
 */
export function Combo({ value, onChange, options, free = false, placeholder = '', autoFocus }) {
  const opts = useMemo(() => options.map((o) => (typeof o === 'object' ? o : { value: o, label: String(o) })), [options]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [hi, setHi] = useState(0);
  const [typed, setTyped] = useState(false);
  const box = useRef(null);
  const listRef = useRef(null);

  const selected = opts.find((o) => o.value === value);
  const text = free ? value ?? '' : open ? query : selected?.label ?? '';
  const needle = (free ? (typed ? value ?? '' : '') : query).toLowerCase();
  const shown = needle ? opts.filter((o) => o.label.toLowerCase().includes(needle)) : opts;

  useEffect(() => {
    if (!open) return;
    const away = (e) => !box.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);
  useEffect(() => { listRef.current?.children[hi]?.scrollIntoView({ block: 'nearest' }); }, [hi, open]);

  const openList = () => {
    setQuery('');
    setTyped(false);
    setHi(Math.max(0, opts.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const pick = (o) => { onChange(o.value); setOpen(false); };

  const onKey = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return openList();
      const d = e.key === 'ArrowDown' ? 1 : -1;
      setHi((h) => (shown.length ? (h + d + shown.length) % shown.length : 0));
    } else if (e.key === 'Enter' && open && shown[hi]) {
      e.preventDefault();
      pick(shown[hi]);
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation(); // keep the surrounding modal open
      e.nativeEvent.stopImmediatePropagation();
      setOpen(false);
    } else if (e.key === 'Tab') setOpen(false);
  };

  return (
    <div className={`combo ${open ? 'open' : ''}`} ref={box}>
      <input
        value={text}
        placeholder={free ? placeholder : selected ? '' : placeholder}
        autoFocus={autoFocus}
        readOnly={!free && !open}
        onFocus={() => !free && !open && openList()}
        onMouseDown={() => !open && openList()}
        onChange={(e) => {
          if (free) onChange(e.target.value); else setQuery(e.target.value);
          setTyped(true);
          setHi(0);
          setOpen(true);
        }}
        onKeyDown={onKey}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
      />
      <span className="combo-caret" aria-hidden="true" />
      {open && shown.length > 0 && (
        <ul className="combo-list" ref={listRef} role="listbox" onClick={(e) => e.preventDefault()}>
          {shown.map((o, i) => (
            <li key={String(o.value)} role="option" aria-selected={o.value === value}
              className={`${i === hi ? 'hi' : ''} ${o.value === value ? 'sel' : ''}`}
              onMouseEnter={() => setHi(i)}
              onMouseDown={(e) => { e.preventDefault(); pick(o); }}>
              {o.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function FolderSelect({ value, onChange, folders, exclude }) {
  const options = [
    { value: null, label: '— Без розташування —' },
    ...folderPaths(folders).filter((f) => f.id !== exclude).map((f) => ({ value: f.id, label: f.label })),
  ];
  return <Combo value={value ?? null} onChange={onChange} options={options} />;
}

const EMPTY = {
  name: '', category: '', serial: '', registered: 1, description: '', folder_id: null,
  responsible: '', moved_at: new Date().toISOString().slice(0, 10), quantity: 1, kit_notes: '', comment: '',
};

export function ItemForm({ item, title, folders, defaultFolder, onSaved, onClose }) {
  const [f, setF] = useState(() => {
    const base = { ...EMPTY, folder_id: defaultFolder ?? null, ...item };
    for (const k of Object.keys(base)) if (base[k] === null && k !== 'folder_id') base[k] = '';
    return base;
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [categories, setCategories] = useState([]);
  const [lookups, setLookups] = useState({ responsible: [] });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  useEffect(() => {
    api('/categories').then(setCategories);
    api('/lookups').then(setLookups);
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const body = { ...f };
      // let the server stamp the move date when location changes, unless the user edited the date
      if (item?.id && body.folder_id !== item.folder_id && body.moved_at === (item.moved_at || '')) delete body.moved_at;
      if (item?.id) await api(`/items/${item.id}`, { method: 'PUT', body });
      else await api('/items', { method: 'POST', body });
      onSaved();
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  };

  return (
    <Modal title={title || (item?.id ? 'Редагувати позицію' : 'Нова позиція')} onClose={onClose} wide>
      <form onSubmit={submit} className="form">
        <label className="full">Назва<input autoFocus required value={f.name} onChange={set('name')} /></label>
        <label>Категорія
          <Combo free value={f.category} onChange={(v) => setF({ ...f, category: v })} options={categories.map((c) => c.name)} placeholder="DRONES, FPV…" />
        </label>
        <label>Серійний номер (SN)<input value={f.serial} onChange={set('serial')} /></label>
        <label>Облік
          <Combo value={f.registered ? 1 : 0} onChange={(v) => setF({ ...f, registered: v })} options={[{ value: 1, label: 'ТАК' }, { value: 0, label: 'НІ' }]} />
        </label>
        <label>Кількість<input type="number" step="any" min="0" value={f.quantity} onChange={set('quantity')} /></label>
        <label className="full">Опис<input value={f.description} onChange={set('description')} /></label>
        <label>Поточне розташування<FolderSelect value={f.folder_id} onChange={(v) => setF({ ...f, folder_id: v })} folders={folders} /></label>
        <label>Відповідальний
          <Combo free value={f.responsible} onChange={(v) => setF({ ...f, responsible: v })} options={lookups.responsible} />
        </label>
        <label className="full">Дата переміщення<input type="date" value={f.moved_at || ''} onChange={set('moved_at')} /></label>
        <label className="full">Комплект, додаткові примітки<textarea rows={3} value={f.kit_notes} onChange={set('kit_notes')} /></label>
        <label className="full">Коментар<input value={f.comment} onChange={set('comment')} /></label>
        {err && <div className="error full">{err}</div>}
        <div className="actions full">
          <button type="button" className="btn ghost" onClick={onClose}>Скасувати</button>
          <button className="btn primary" disabled={busy}>{busy ? 'Збереження…' : 'Зберегти'}</button>
        </div>
      </form>
    </Modal>
  );
}

export function RegBadge({ item }) {
  return item.registered
    ? <span className="badge reg-yes" title="Облік: ТАК">ТАК</span>
    : <span className="badge reg-no" title="Облік: НІ">НІ</span>;
}
