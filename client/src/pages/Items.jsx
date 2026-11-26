import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { actionLabel, api, day, downloadXlsx, num, when } from '../api.js';
import { useAuth } from '../App.jsx';
import { Combo, FolderSelect, ItemForm, Modal, RegBadge } from '../components/ui.jsx';
import { CopyIcon, EditIcon, HistoryIcon, LocationIcon, MoveIcon, TrashIcon } from '../components/icons.jsx';

export default function Items() {
  const { canEdit, canManage } = useAuth();
  const mobile = useMedia('(max-width: 700px)'); // phones: cards instead of the table
  const [params, setParams] = useSearchParams();
  const folderId = params.get('folder') ? Number(params.get('folder')) : null;
  const q = params.get('q') || '';
  const category = params.get('category') || '';
  const registered = params.get('registered'); // '1' | '0' | null
  const all = params.get('all') === '1';
  const filtered = Boolean(q || category || registered !== null || all);

  const [folders, setFolders] = useState([]);
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  // modal: { type: 'new' | 'edit' | 'copy' | 'move' | 'folder' | 'rename' | 'moveFolder', item? }
  const [modal, setModal] = useState(null);
  const close = () => setModal(null);

  const load = useCallback(() => {
    const qs = new URLSearchParams();
    if (q) qs.set('q', q);
    if (category) qs.set('category', category);
    if (registered !== null) qs.set('registered', registered);
    if (all) qs.set('all', '1');
    if (!filtered && folderId) qs.set('folder', folderId);
    api('/items?' + qs).then(setItems);
    api('/folders').then(setFolders);
    api('/categories').then(setCategories);
  }, [q, category, registered, all, folderId, filtered]);
  useEffect(load, [load]);

  const byId = useMemo(() => Object.fromEntries(folders.map((f) => [f.id, f])), [folders]);
  const current = folderId ? byId[folderId] : null;
  const crumbs = [];
  for (let f = current; f; f = byId[f.parent_id]) crumbs.unshift(f);
  const subfolders = filtered ? [] : folders.filter((f) => (f.parent_id ?? null) === folderId);

  const goFolder = (id) => setParams(id ? { folder: id } : {});
  const toggle = (key, value) => setParams(params.get(key) === value ? {} : { [key]: value });
  const saved = () => { close(); load(); };

  const deleteFolder = async () => {
    if (!confirm(`Видалити розташування «${current.name}»? Його позиції та вкладені розташування буде переміщено на рівень вище.`)) return;
    await api(`/folders/${current.id}`, { method: 'DELETE' });
    goFolder(current.parent_id);
  };
  // quick ±1 quantity change; updates the row in place without reloading the list
  const [busyQty, setBusyQty] = useState(null);
  const adjustQty = async (i, delta) => {
    if (busyQty) return;
    setBusyQty(i.id);
    try {
      const { quantity } = await api(`/items/${i.id}/adjust`, { method: 'POST', body: { delta } });
      setItems((list) => list.map((x) => (x.id === i.id ? { ...x, quantity } : x)));
    } catch (e) {
      alert(e.message);
    } finally {
      setBusyQty(null);
    }
  };

  const deleteItem = async (i) => {
    if (!confirm(`Видалити «${i.name}»${i.serial ? ` (SN ${i.serial})` : ''}? Цю дію неможливо скасувати.`)) return false;
    await api(`/items/${i.id}`, { method: 'DELETE' });
    load();
    return true;
  };

  const totalQty = items.reduce((s, i) => s + i.quantity, 0);

  // column sorting: click a header → ascending, again → descending, third time → off
  const [sort, setSort] = useState(() => {
    try { return JSON.parse(localStorage.getItem('inv_sort')) || null; } catch { return null; }
  });
  const applySort = (next) => {
    setSort(next);
    try { localStorage.setItem('inv_sort', JSON.stringify(next)); } catch {}
  };
  const sortBy = (key) => applySort(sort?.key !== key ? { key, dir: 1 } : sort.dir === 1 ? { key, dir: -1 } : null);
  const sortedItems = useMemo(() => {
    if (!sort) return items;
    const col = COLUMNS.find((c) => c.key === sort.key);
    if (!col) return items;
    return [...items].sort((a, b) => {
      const va = col.value(a), vb = col.value(b);
      const ea = va === '' || va == null, eb = vb === '' || vb == null;
      if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1; // empty values always last
      const r = typeof va === 'number' ? va - vb : collator.compare(va, vb);
      return r * sort.dir || collator.compare(a.name, b.name);
    });
  }, [items, sort]);
  const Th = ({ k, className = '' }) => {
    const col = COLUMNS.find((c) => c.key === k);
    const active = sort?.key === k;
    return (
      <th className={`sortable ${className} ${active ? 'sorted' : ''}`} onClick={() => sortBy(k)}
        title="Сортувати" aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
        {col.label}<span className="sort-ind">{active ? (sort.dir === 1 ? '▲' : '▼') : '↕'}</span>
      </th>
    );
  };
  const showLocation = filtered;

  // optional grouping of rows with the same name (e.g. many KOL7V with different SN)
  const [grouped, setGrouped] = useState(() => {
    try { return localStorage.getItem('inv_grouped') === '1'; } catch { return false; }
  });
  const [expanded, setExpanded] = useState(() => new Set());
  const toggleGrouped = () => setGrouped((g) => {
    try { localStorage.setItem('inv_grouped', g ? '0' : '1'); } catch {}
    return !g;
  });
  const toggleGroup = (key) => setExpanded((prev) => {
    const next = new Set(prev);
    next.has(key) ? next.delete(key) : next.add(key);
    return next;
  });
  const groups = useMemo(() => {
    const map = new Map();
    for (const i of sortedItems) {
      const key = i.name.trim().toLowerCase();
      if (!map.has(key)) map.set(key, { key, name: i.name, items: [] });
      map.get(key).items.push(i);
    }
    const common = (list, f) => (list.every((x) => f(x) === f(list[0])) ? f(list[0]) : null);
    return [...map.values()].map((g) => ({
      ...g,
      quantity: g.items.reduce((t, i) => t + i.quantity, 0),
      category: common(g.items, (i) => i.category || ''),
      registered: common(g.items, (i) => (i.registered ? 1 : 0)),
      responsible: common(g.items, (i) => i.responsible || ''),
      location: common(g.items, (i) => i.folder_name || '—'),
      locations: new Set(g.items.map((i) => i.folder_id)).size,
      serials: g.items.filter((i) => i.serial).length,
      moved_at: g.items.reduce((m, i) => (i.moved_at && i.moved_at > (m || '') ? i.moved_at : m), null),
    }));
  }, [sortedItems]);
  const expandAll = () => setExpanded(new Set(groups.filter((g) => g.items.length > 1).map((g) => g.key)));
  const multiGroups = groups.filter((g) => g.items.length > 1).length;

  const renderRow = (i, child = false) => (
    <tr key={i.id} className={`clickable ${child ? 'child-row' : ''}`} onClick={() => setModal({ type: 'view', item: i })}>
      <td className="name-col">{child ? <span className="child-mark" aria-hidden="true" /> : null}<b>{i.name}</b>{i.description && <div className="muted small">{i.description}</div>}</td>
      <td>{i.category}</td>
      <td className="mono">{i.serial}</td>
      <td><RegBadge item={i} /></td>
      <td className="num qty-cell">
        {canEdit ? (
          <div className="qty-ctl" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="qty-btn" title="Зменшити на 1" aria-label="Зменшити на 1"
              disabled={i.quantity <= 0 || busyQty === i.id} onClick={() => adjustQty(i, -1)}>−</button>
            <span className="qty-val">{num(i.quantity)}</span>
            <button type="button" className="qty-btn" title="Збільшити на 1" aria-label="Збільшити на 1"
              disabled={busyQty === i.id} onClick={() => adjustQty(i, 1)}>+</button>
          </div>
        ) : num(i.quantity)}
      </td>
      {showLocation && <td>{i.folder_name || '—'}</td>}
      <td>{i.responsible}</td>
      <td className="nowrap">{day(i.moved_at)}</td>
      <td className="muted small notes-cell" title={[i.kit_notes, i.comment].filter(Boolean).join('\n')}>
        {[i.kit_notes, i.comment].filter(Boolean).join(' · ')}
      </td>
      <td className="actions-col">
        <div className="row-actions" onClick={(e) => e.stopPropagation()}>
          <IconBtn label="Історія" onClick={() => setModal({ type: 'history', item: i })}><HistoryIcon /></IconBtn>
          {canEdit && <>
            <IconBtn label="Редагувати" onClick={() => setModal({ type: 'edit', item: i })}><EditIcon /></IconBtn>
            <IconBtn label="Перемістити" onClick={() => setModal({ type: 'move', item: i })}><MoveIcon /></IconBtn>
            <IconBtn label="Дублювати" onClick={() => setModal({ type: 'copy', item: i })}><CopyIcon /></IconBtn>
            {canManage && <IconBtn label="Видалити" danger onClick={() => deleteItem(i)}><TrashIcon /></IconBtn>}
          </>}
        </div>
      </td>
    </tr>
  );

  // ---- phone layout: one card per item ----
  const openItem = (i) => setModal({ type: 'view', item: i });
  const onKeyOpen = (fn) => (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } };
  const qtyBig = (i) => (canEdit ? (
    <div className="qty-ctl big" onClick={(e) => e.stopPropagation()}>
      <button type="button" className="qty-btn" aria-label="Зменшити на 1"
        disabled={i.quantity <= 0 || busyQty === i.id} onClick={() => adjustQty(i, -1)}>−</button>
      <span className="qty-val">{num(i.quantity)}</span>
      <button type="button" className="qty-btn" aria-label="Збільшити на 1"
        disabled={busyQty === i.id} onClick={() => adjustQty(i, 1)}>+</button>
    </div>
  ) : <span className="qty-val big">{num(i.quantity)}</span>);

  const renderCard = (i, child = false) => (
    <div key={i.id} className={`item-card ${child ? 'child' : ''}`} role="button" tabIndex={0}
      onClick={() => openItem(i)} onKeyDown={onKeyOpen(() => openItem(i))}>
      <div className="ic-main">
        <div className="ic-name">{i.name}</div>
        {i.description && <div className="ic-desc">{i.description}</div>}
        <Meta parts={[i.category, i.serial && <span className="mono">SN {i.serial}</span>]} />
        <Meta parts={[
          showLocation && i.folder_name && <><LocationIcon size={13} />{i.folder_name}</>,
          i.responsible,
          i.moved_at && day(i.moved_at),
        ]} />
      </div>
      <div className="ic-side">
        <RegBadge item={i} />
        {qtyBig(i)}
      </div>
    </div>
  );

  const renderGroupCard = (g) => {
    if (g.items.length === 1) return renderCard(g.items[0]);
    const open = expanded.has(g.key);
    return (
      <Fragment key={'g:' + g.key}>
        <div className={`item-card group ${open ? 'open' : ''}`} role="button" tabIndex={0} aria-expanded={open}
          onClick={() => toggleGroup(g.key)} onKeyDown={onKeyOpen(() => toggleGroup(g.key))}>
          <div className="ic-main">
            <div className="ic-name">
              <span className="caret" aria-hidden="true">{open ? '▾' : '▸'}</span>{g.name}
              <span className="group-count">{g.items.length} рядк.</span>
            </div>
            <Meta parts={[
              g.category === null ? 'різні категорії' : g.category,
              g.serials > 0 && `${g.serials} SN`,
              showLocation && (g.location ?? `${g.locations} розташ.`),
            ]} />
          </div>
          <div className="ic-side">
            {g.registered === null ? <span className="muted small">змішано</span> : <RegBadge item={{ registered: g.registered }} />}
            <span className="group-qty big" title="Загальна кількість у групі">{num(g.quantity)}</span>
          </div>
        </div>
        {open && <div className="group-children">{g.items.map((i) => renderCard(i, true))}</div>}
      </Fragment>
    );
  };

  const sortOptions = [
    { value: '', label: 'Без сортування' },
    ...COLUMNS.filter((c) => c.key !== 'notes' && (c.key !== 'location' || showLocation)).map((c) => ({ value: c.key, label: c.label })),
  ];

  return (
    <>
      <div className="page-head">
        <div className="crumbs">
          {filtered ? (
            <h2>
              {q && <>Пошук: «{q}»</>}
              {category && <>Категорія: {category}</>}
              {registered === '1' && <>Облік: ТАК</>}
              {registered === '0' && <>Облік: НІ</>}
              {all && <>Усі позиції</>}
              <button className="btn ghost sm" onClick={() => setParams({})}>✕ Скинути</button>
            </h2>
          ) : (
            <h2>
              <a onClick={() => goFolder(null)}>Розташування</a>
              {crumbs.map((c) => <span key={c.id}> / <a onClick={() => goFolder(c.id)}>{c.name}</a></span>)}
            </h2>
          )}
        </div>
        <div className="toolbar">
          <button className={`btn ${grouped ? 'toggle-on' : 'ghost'}`} onClick={toggleGrouped} aria-pressed={grouped}
            title="Об’єднати рядки з однаковою назвою">Групувати</button>
          {grouped && multiGroups > 0 && (expanded.size > 0
            ? <button className="btn ghost" onClick={() => setExpanded(new Set())}>Згорнути все</button>
            : <button className="btn ghost" onClick={expandAll}>Розгорнути все</button>)}
          <button className="btn ghost" onClick={downloadXlsx}>Експорт в Excel</button>
          {canManage && !filtered && <button className="btn" onClick={() => setModal({ type: 'folder' })}>+ Розташування</button>}
          {canEdit && <button className="btn primary" onClick={() => setModal({ type: 'new' })}>+ Позиція</button>}
        </div>
      </div>

      {current && canManage && !filtered && (
        <div className="folder-actions">
          <button className="btn ghost sm" onClick={() => setModal({ type: 'rename' })}>Перейменувати розташування</button>
          <button className="btn ghost sm" onClick={() => setModal({ type: 'moveFolder' })}>Перемістити розташування</button>
          <button className="btn ghost sm danger" onClick={deleteFolder}>Видалити розташування</button>
        </div>
      )}

      <div className="chips">
        <button className={`chip ${all ? 'on' : ''}`} onClick={() => toggle('all', '1')}>Усі позиції</button>
        <button className={`chip ${registered === '1' ? 'on' : ''}`} onClick={() => toggle('registered', '1')}>Облік: ТАК</button>
        <button className={`chip ${registered === '0' ? 'on warn' : ''}`} onClick={() => toggle('registered', '0')}>Облік: НІ</button>
        <span className="chip-sep" />
        {categories.filter((c) => c.count > 0).map((c) => (
          <button key={c.name} className={`chip ${category === c.name ? 'on' : ''}`} onClick={() => toggle('category', c.name)}>
            {c.name} <small>{c.count}</small>
          </button>
        ))}
      </div>

      <div className="summary muted">
        {subfolders.length > 0 && `${subfolders.length} розташ. · `}{items.length} поз. · загальна к-сть {num(totalQty)}
      </div>

      {subfolders.length > 0 && (
        <div className="grid folders-grid">
          {subfolders.map((f) => (
            <div key={f.id} className="card tile folder" onClick={() => goFolder(f.id)}>
              <div className="folder-icon"><LocationIcon size={26} /></div>
              <div className="tile-body">
                <div className="tile-title">{f.name}</div>
                <small className="muted">{f.item_count} поз.{folders.some((x) => x.parent_id === f.id) && ` · ${folders.filter((x) => x.parent_id === f.id).length} вкладених`}</small>
              </div>
            </div>
          ))}
        </div>
      )}

      {subfolders.length === 0 && items.length === 0 && (
        <div className="empty card">
          <p>{filtered ? 'Нічого не знайдено.' : 'Тут немає позицій.'}</p>
          {canEdit && !filtered && <button className="btn primary" onClick={() => setModal({ type: 'new' })}>Додати позицію</button>}
        </div>
      )}

      {items.length > 0 && mobile && (
        <>
          <div className="sort-bar">
            <span className="muted small">Сортувати</span>
            <div className="sort-combo">
              <Combo value={sort?.key || ''} options={sortOptions}
                onChange={(key) => applySort(key ? { key, dir: sort?.key === key ? sort.dir : 1 } : null)} />
            </div>
            {sort && (
              <button type="button" className="btn icon" onClick={() => applySort({ ...sort, dir: -sort.dir })}
                aria-label={sort.dir === 1 ? 'За зростанням' : 'За спаданням'} title="Змінити напрямок">
                {sort.dir === 1 ? '▲' : '▼'}
              </button>
            )}
          </div>
          <div className="cards">
            {grouped ? groups.map(renderGroupCard) : sortedItems.map((i) => renderCard(i))}
          </div>
        </>
      )}

      {items.length > 0 && !mobile && (
        <div className="card table-wrap">
          <table className="items-table">
            <thead>
              <tr>
                <Th k="name" className="name-col" /><Th k="category" /><Th k="serial" /><Th k="registered" /><Th k="quantity" className="num" />
                {showLocation && <Th k="location" />}<Th k="responsible" /><Th k="moved_at" /><Th k="notes" />
                <th className="actions-col" />
              </tr>
            </thead>
            <tbody>
              {!grouped && sortedItems.map((i) => renderRow(i))}
              {grouped && groups.map((g) => {
                if (g.items.length === 1) return renderRow(g.items[0]);
                const open = expanded.has(g.key);
                return (
                  <Fragment key={'g:' + g.key}>
                    <tr className={`clickable group-row ${open ? 'open' : ''}`} onClick={() => toggleGroup(g.key)}>
                      <td className="name-col">
                        <span className="caret" aria-hidden="true">{open ? '▾' : '▸'}</span>
                        <b>{g.name}</b> <span className="group-count">{g.items.length} рядк.</span>
                      </td>
                      <td>{g.category ?? <span className="muted">різні</span>}</td>
                      <td className="muted small nowrap">{g.serials ? `${g.serials} SN` : ''}</td>
                      <td>{g.registered === null ? <span className="muted small">змішано</span> : <RegBadge item={{ registered: g.registered }} />}</td>
                      <td className="num qty-cell">
                        {canEdit ? (
                          <div className="qty-ctl">
                            <span className="qty-btn-ph" aria-hidden="true" />
                            <span className="qty-val group-qty" title="Загальна кількість у групі">{num(g.quantity)}</span>
                            <span className="qty-btn-ph" aria-hidden="true" />
                          </div>
                        ) : <span className="group-qty">{num(g.quantity)}</span>}
                      </td>
                      {showLocation && <td>{g.location ?? <span className="muted">{g.locations} розташ.</span>}</td>}
                      <td>{g.responsible ?? <span className="muted">різні</span>}</td>
                      <td className="nowrap">{day(g.moved_at)}</td>
                      <td />
                      <td className="actions-col" />
                    </tr>
                    {open && g.items.map((i) => renderRow(i, true))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {modal?.type === 'new' && <ItemForm folders={folders} defaultFolder={filtered ? null : folderId} onClose={close} onSaved={saved} />}
      {modal?.type === 'history' && (
        <Modal title={`Історія: ${modal.item.name}${modal.item.serial ? ` (${modal.item.serial})` : ''}`} onClose={close} wide>
          <ItemHistory itemId={modal.item.id} limit={200} tall />
        </Modal>
      )}
      {modal?.type === 'view' && (
        <ItemView item={modal.item} canEdit={canEdit} canDelete={canManage} onClose={close}
          onAction={(type) => (type === 'remove' ? deleteItem(modal.item).then((done) => done && close()) : setModal({ type, item: modal.item }))} />
      )}
      {modal?.type === 'edit' && <ItemForm item={modal.item} folders={folders} onClose={close} onSaved={saved} />}
      {modal?.type === 'copy' && (
        <ItemForm title="Дублювати позицію" item={{ ...modal.item, id: undefined, serial: '' }} folders={folders} onClose={close} onSaved={saved} />
      )}
      {modal?.type === 'move' && (
        <MoveModal title={`Перемістити «${modal.item.name}»${modal.item.serial ? ` (${modal.item.serial})` : ''} до…`} folders={folders}
          initial={modal.item.folder_id} maxQty={modal.item.quantity} onClose={close}
          onSave={async (folder_id, quantity) => { await api(`/items/${modal.item.id}/move`, { method: 'POST', body: { folder_id, quantity } }); saved(); }} />
      )}
      {modal?.type === 'folder' && (
        <NameModal title={current ? `Нове розташування всередині «${current.name}»` : 'Нове розташування'} onClose={close}
          onSave={async (name) => { await api('/folders', { method: 'POST', body: { name, parent_id: folderId } }); saved(); }} />
      )}
      {modal?.type === 'rename' && (
        <NameModal title="Перейменувати розташування" initial={current.name} onClose={close}
          onSave={async (name) => { await api(`/folders/${current.id}`, { method: 'PUT', body: { name } }); saved(); }} />
      )}
      {modal?.type === 'moveFolder' && (
        <MoveModal title={`Перемістити «${current.name}» до…`} folders={folders} exclude={current.id} initial={current.parent_id} onClose={close}
          onSave={async (parent_id) => { await api(`/folders/${current.id}`, { method: 'PUT', body: { parent_id } }); saved(); }} />
      )}
    </>
  );
}

const collator = new Intl.Collator(['uk', 'en'], { numeric: true, sensitivity: 'base' });
const COLUMNS = [
  { key: 'name', label: 'Назва', value: (i) => i.name },
  { key: 'category', label: 'Категорія', value: (i) => i.category },
  { key: 'serial', label: 'SN', value: (i) => i.serial },
  { key: 'registered', label: 'Облік', value: (i) => (i.registered ? 'ТАК' : 'НІ') },
  { key: 'quantity', label: 'К-сть', value: (i) => i.quantity },
  { key: 'location', label: 'Розташування', value: (i) => i.folder_name || '' },
  { key: 'responsible', label: 'Відповідальний', value: (i) => i.responsible },
  { key: 'moved_at', label: 'Дата перем.', value: (i) => i.moved_at || '' },
  { key: 'notes', label: 'Комплект / примітки', value: (i) => [i.kit_notes, i.comment].filter(Boolean).join(' ') },
];

// true while the media query matches; follows window resizes / rotation
function useMedia(query) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const update = () => setMatches(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [query]);
  return matches;
}

// "a · b · c" line on item cards; empty parts are skipped
function Meta({ parts }) {
  const shown = parts.filter(Boolean);
  if (!shown.length) return null;
  return (
    <div className="ic-meta">
      {shown.map((p, k) => <Fragment key={k}>{k > 0 && <span className="dot">·</span>}<span className="ic-part">{p}</span></Fragment>)}
    </div>
  );
}

function IconBtn({ label, danger, primary, large, onClick, children }) {
  const cls = ['icon-btn', danger && 'danger', primary && 'primary', large && 'large'].filter(Boolean).join(' ');
  return (
    <button type="button" className={cls} title={label} aria-label={label} onClick={onClick}>
      {children}
    </button>
  );
}

export function NameModal({ title, initial = '', onSave, onClose }) {
  const [name, setName] = useState(initial);
  const [err, setErr] = useState('');
  return (
    <Modal title={title} onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onSave(name).catch((e) => setErr(e.message)); }}>
        <label className="full">Назва<input autoFocus required value={name} onChange={(e) => setName(e.target.value)} /></label>
        {err && <div className="error full">{err}</div>}
        <div className="actions full"><button className="btn primary">Зберегти</button></div>
      </form>
    </Modal>
  );
}

export function MoveModal({ title, folders, exclude, initial, maxQty, onSave, onClose }) {
  const [target, setTarget] = useState(initial ?? null);
  const [qty, setQty] = useState(maxQty ?? 1);
  const [err, setErr] = useState('');
  const split = maxQty >= 2; // ask how many to move only when there is more than one unit
  const submit = (e) => {
    e.preventDefault();
    setErr('');
    if ((target ?? null) === (initial ?? null)) return setErr('Оберіть інше розташування');
    const n = Number(qty);
    if (split && !(n > 0 && n <= maxQty)) return setErr(`Кількість має бути від 1 до ${num(maxQty)}`);
    onSave(target, split ? n : undefined).catch((e) => setErr(e.message));
  };
  return (
    <Modal title={title} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="full">Куди<FolderSelect value={target} onChange={setTarget} folders={folders} exclude={exclude} /></label>
        {split && (
          <label className="full">Кількість для переміщення
            <div className="qty-move">
              <input type="number" min="1" max={maxQty} step="any" value={qty} onChange={(e) => setQty(e.target.value)} />
              <span className="muted">з {num(maxQty)}</span>
              <button type="button" className="btn sm ghost" onClick={() => setQty(maxQty)}>Усі</button>
            </div>
            {Number(qty) > 0 && Number(qty) < maxQty && (
              <small className="muted">Залишиться тут: {num(maxQty - Number(qty))}. Переміщені одиниці стануть окремим рядком у новому розташуванні.</small>
            )}
          </label>
        )}
        {err && <div className="error full">{err}</div>}
        <div className="actions full"><button className="btn primary">Перемістити</button></div>
      </form>
    </Modal>
  );
}

function ItemHistory({ itemId, limit, tall }) {
  const [history, setHistory] = useState(null);
  useEffect(() => { api(`/activity?item=${itemId}&limit=${limit}`).then(setHistory); }, [itemId, limit]);
  if (!history) return <p className="muted small">Завантаження…</p>;
  if (history.length === 0) return <p className="muted small">Історії немає.</p>;
  return (
    <ul className={`list history ${tall ? 'tall' : ''}`}>
      {history.map((a) => (
        <li key={a.id} className="activity">
          <span><b>{a.user_name}</b> <span className={`badge ${a.action}`}>{actionLabel(a.action)}</span>{a.details && <span className="muted"> {a.details}</span>}</span>
          <small className="muted">{when(a.created_at)}</small>
        </li>
      ))}
    </ul>
  );
}

function ItemView({ item, canEdit, canDelete, onClose, onAction }) {

  const fields = [
    ['Категорія', item.category],
    ['SN', item.serial && <span className="mono">{item.serial}</span>],
    ['Облік', <RegBadge item={item} />],
    ['Кількість', num(item.quantity)],
    ['Розташування', item.folder_name],
    ['Відповідальний', item.responsible],
    ['Дата переміщення', item.moved_at && day(item.moved_at)],
    ['Оновлено', when(item.updated_at)],
  ];

  return (
    <Modal title={item.name} onClose={onClose} wide>
      {item.description && <p className="lead">{item.description}</p>}
      <dl className="facts">
        {fields.map(([k, v]) => (
          <div key={k} className="fact"><dt>{k}</dt><dd>{v || '—'}</dd></div>
        ))}
      </dl>
      {item.kit_notes && <><h4>Комплект, додаткові примітки</h4><div className="notes">{item.kit_notes}</div></>}
      {item.comment && <><h4>Коментар</h4><div className="notes">{item.comment}</div></>}
      <h4>Історія</h4>
      <ItemHistory itemId={item.id} limit={20} />
      {canEdit && (
        <div className="actions view-actions">
          {canDelete && <IconBtn label="Видалити" danger large onClick={() => onAction('remove')}><TrashIcon size={20} /></IconBtn>}
          <span className="grow" />
          <IconBtn label="Дублювати" large onClick={() => onAction('copy')}><CopyIcon size={20} /></IconBtn>
          <IconBtn label="Перемістити" large onClick={() => onAction('move')}><MoveIcon size={20} /></IconBtn>
          <IconBtn label="Редагувати" large primary onClick={() => onAction('edit')}><EditIcon size={20} /></IconBtn>
        </div>
      )}
    </Modal>
  );
}
