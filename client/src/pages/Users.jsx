import { useEffect, useState } from 'react';
import { api, roleLabel, when } from '../api.js';
import { useAuth } from '../App.jsx';
import { Combo, Modal } from '../components/ui.jsx';

const ROLES = {
  admin: 'Адміністратор — усе, включно з користувачами',
  editor: 'Редактор advanced — усі дії з позиціями та розташуваннями, включно з видаленням',
  basic: 'Базовий користувач — створення, редагування, переміщення позицій; без видалення і без розташувань',
  viewer: 'Перегляд — лише читання',
};

export default function Users() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState([]);
  const [edit, setEdit] = useState(null); // {} for new
  const load = () => api('/users').then(setUsers);
  useEffect(() => { load(); }, []);

  const remove = async (u) => {
    if (!confirm(`Видалити користувача «${u.username}»?`)) return;
    await api(`/users/${u.id}`, { method: 'DELETE' }).catch((e) => alert(e.message));
    load();
  };

  return (
    <>
      <div className="page-head">
        <h2>Користувачі</h2>
        <div className="toolbar"><button className="btn primary" onClick={() => setEdit({})}>+ Користувач</button></div>
      </div>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Ім'я</th><th>Логін</th><th>Роль</th><th>Створено</th><th /></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.name}</td>
                <td>{u.username}</td>
                <td><span className="badge">{roleLabel(u.role)}</span></td>
                <td className="muted nowrap">{when(u.created_at)}</td>
                <td className="right nowrap">
                  <button className="btn ghost sm" onClick={() => setEdit(u)}>Редагувати</button>
                  {u.id !== me.id && <button className="btn ghost sm danger" onClick={() => remove(u)}>Видалити</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && <UserForm user={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </>
  );
}

function UserForm({ user, onClose, onSaved }) {
  const isNew = !user.id;
  const [f, setF] = useState({ username: '', name: '', role: 'basic', password: '', ...user });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    try {
      if (isNew) await api('/users', { method: 'POST', body: f });
      else await api(`/users/${user.id}`, { method: 'PUT', body: { name: f.name, role: f.role, password: f.password || undefined } });
      onSaved();
    } catch (e) { setErr(e.message); }
  };

  return (
    <Modal title={isNew ? 'Новий користувач' : `Редагувати ${user.username}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="full">Повне ім'я<input autoFocus required value={f.name} onChange={set('name')} /></label>
        {isNew && <label className="full">Логін<input required value={f.username} onChange={set('username')} /></label>}
        <label className="full">Роль
          <Combo value={f.role} onChange={(v) => setF({ ...f, role: v })}
            options={Object.entries(ROLES).map(([value, label]) => ({ value, label }))} />
        </label>
        <label className="full">{isNew ? 'Пароль' : 'Новий пароль (залиште порожнім, щоб не змінювати)'}
          <input type="password" required={isNew} minLength={6} value={f.password} onChange={set('password')} />
        </label>
        {err && <div className="error full">{err}</div>}
        <div className="actions full">
          <button type="button" className="btn ghost" onClick={onClose}>Скасувати</button>
          <button className="btn primary">Зберегти</button>
        </div>
      </form>
    </Modal>
  );
}
