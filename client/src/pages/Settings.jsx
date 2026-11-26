import { useState } from 'react';
import { api, roleLabel } from '../api.js';
import { useAuth } from '../App.jsx';
import { LogoutIcon } from '../components/icons.jsx';

export default function Settings() {
  const { user, logout } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    try {
      await api('/auth/password', { method: 'POST', body: { current, next } });
      setMsg({ ok: true, text: 'Пароль змінено.' });
      setCurrent(''); setNext('');
    } catch (e) { setMsg({ ok: false, text: e.message }); }
  };

  return (
    <>
      <h2>Налаштування</h2>
      <section className="card narrow">
        <h3>Обліковий запис</h3>
        <div className="account-row">
          <p><b>{user.name}</b> <span className="muted">({user.username}, {roleLabel(user.role)})</span></p>
          <button type="button" className="btn" onClick={logout}><LogoutIcon size={16} /> Вийти</button>
        </div>
        <form className="form" onSubmit={submit}>
          <label className="full">Поточний пароль<input type="password" required value={current} onChange={(e) => setCurrent(e.target.value)} /></label>
          <label className="full">Новий пароль<input type="password" required minLength={6} value={next} onChange={(e) => setNext(e.target.value)} /></label>
          {msg && <div className={`full ${msg.ok ? 'success' : 'error'}`}>{msg.text}</div>}
          <div className="actions full"><button className="btn primary">Змінити пароль</button></div>
        </form>
      </section>
    </>
  );
}
