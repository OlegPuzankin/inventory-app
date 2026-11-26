import { createContext, useContext, useEffect, useState } from 'react';
import { Routes, Route, Navigate, NavLink, useNavigate } from 'react-router-dom';
import { api, getToken, roleLabel, setToken } from './api.js';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Items from './pages/Items.jsx';
import Activity from './pages/Activity.jsx';
import Users from './pages/Users.jsx';
import Settings from './pages/Settings.jsx';
import Import from './pages/Import.jsx';
import { ActivityIcon, BoxIcon, DashboardIcon, ImportIcon, LocationIcon, LogoutIcon, SettingsIcon, UsersIcon } from './components/icons.jsx';

const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

export default function App() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!getToken()) return setReady(true);
    api('/auth/me').then(setUser).catch(() => {}).finally(() => setReady(true));
  }, []);

  const login = (token, u) => { setToken(token); setUser(u); };
  const logout = () => { setToken(null); setUser(null); };
  const canEdit = user && user.role !== 'viewer';
  // locations + deleting: admin and "редактор advanced" only
  const canManage = user && (user.role === 'admin' || user.role === 'editor');

  if (!ready) return null;

  return (
    <AuthCtx.Provider value={{ user, login, logout, canEdit, canManage }}>
      <Routes>
        <Route path="/login" element={user ? <Navigate to="/" /> : <Login />} />
        <Route path="/*" element={user ? <Shell /> : <Navigate to="/login" />} />
      </Routes>
    </AuthCtx.Provider>
  );
}

function Shell() {
  const { user, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('inv_sidebar') === 'collapsed'; } catch { return false; }
  });
  const toggleSidebar = () => {
    setCollapsed((c) => {
      try { localStorage.setItem('inv_sidebar', c ? 'open' : 'collapsed'); } catch {}
      return !c;
    });
  };
  const [q, setQ] = useState('');
  const navigate = useNavigate();

  const search = (e) => {
    e.preventDefault();
    navigate(q.trim() ? `/items?q=${encodeURIComponent(q.trim())}` : '/items');
  };

  return (
    <div className={`shell ${collapsed ? 'collapsed' : ''}`}>
      <aside className={`sidebar ${menuOpen ? 'open' : ''}`} onClick={() => setMenuOpen(false)}>
        <div className="brand">
          <span className="ico"><BoxIcon size={22} /></span><span className="lbl">Майно</span>
          <button className="collapse-btn" onClick={(e) => { e.stopPropagation(); toggleSidebar(); }}
            title={collapsed ? 'Розгорнути панель' : 'Згорнути панель'} aria-label="Згорнути/розгорнути панель">
            {collapsed ? '»' : '«'}
          </button>
        </div>
        <nav>
          <Nav to="/" end ico={<DashboardIcon />} label="Огляд" />
          <Nav to="/items" ico={<LocationIcon />} label="Майно" />
          <Nav to="/activity" ico={<ActivityIcon />} label="Журнал дій" />
          {user.role === 'admin' && <Nav to="/import" ico={<ImportIcon />} label="Імпорт / Експорт" />}
          {user.role === 'admin' && <Nav to="/users" ico={<UsersIcon />} label="Користувачі" />}
          <Nav to="/settings" ico={<SettingsIcon />} label="Налаштування" />
        </nav>
        <div className="sidebar-foot">
          <div className="me lbl">
            <strong>{user.name}</strong>
            <span className="muted">{roleLabel(user.role)}</span>
          </div>
          <button className="btn ghost sm" onClick={logout} title="Вийти">
            <span className="lbl">Вийти</span><span className="ico-only"><LogoutIcon size={16} /></span>
          </button>
        </div>
      </aside>
      {menuOpen && <div className="scrim" onClick={() => setMenuOpen(false)} />}
      <main>
        <header className="topbar">
          <button className="btn ghost icon menu-btn" onClick={() => setMenuOpen(true)} aria-label="Меню">☰</button>
          <form onSubmit={search} className="search">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Пошук: назва, SN, примітки, категорія…" />
          </form>
        </header>
        <div className="content">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/items" element={<Items />} />
            <Route path="/activity" element={<Activity />} />
            {user.role === 'admin' && <Route path="/users" element={<Users />} />}
            {user.role === 'admin' && <Route path="/import" element={<Import />} />}
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </div>
      </main>
    </div>
  );
}

function Nav({ to, end, ico, label }) {
  return (
    <NavLink to={to} end={end} title={label}>
      <span className="ico">{ico}</span><span className="lbl">{label}</span>
    </NavLink>
  );
}
