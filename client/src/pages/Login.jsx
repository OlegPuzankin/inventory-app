import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../App.jsx';
import { BoxIcon } from '../components/icons.jsx';

export default function Login() {
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    try {
      const { token, user } = await api('/auth/login', { method: 'POST', body: { username, password } });
      login(token, user);
    } catch (e) {
      setErr(e.message);
    }
  };

  return (
    <div className="login-wrap">
      <form className="card login" onSubmit={submit}>
        <h1 className="login-title"><BoxIcon size={30} /> Майно</h1>
        <p className="muted">Увійдіть, щоб продовжити</p>
        <label>Логін<input autoFocus value={username} onChange={(e) => setUsername(e.target.value)} /></label>
        <label>Пароль<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {err && <div className="error">{err}</div>}
        <button className="btn primary">Увійти</button>
      </form>
    </div>
  );
}
