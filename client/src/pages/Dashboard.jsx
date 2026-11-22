import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { actionLabel, api, num, when } from '../api.js';
import { LocationIcon } from '../components/icons.jsx';

export default function Dashboard() {
  const [stats, setStats] = useState(null);
  const [activity, setActivity] = useState([]);

  useEffect(() => {
    api('/stats').then(setStats);
    api('/activity?limit=10').then(setActivity);
  }, []);

  if (!stats) return null;
  const maxCat = Math.max(1, ...stats.by_category.map((c) => c.quantity));
  return (
    <>
      <h2>Огляд</h2>
      <div className="stats">
        <Stat label="Позицій (рядків)" value={num(stats.items)} to="/items?all=1" />
        <Stat label="Загальна кількість" value={num(stats.total_quantity)} />
        <Stat label="Розташувань" value={num(stats.locations)} to="/items" />
        <Stat label="Облік: НІ" value={num(stats.unregistered)} warn={stats.unregistered > 0} to="/items?registered=0" />
      </div>
      <div className="two-col">
        <section className="card">
          <h3>За категоріями</h3>
          <ul className="bars">
            {stats.by_category.map((c) => (
              <li key={c.name}>
                <Link to={c.name === '—' ? '/items?all=1' : `/items?category=${encodeURIComponent(c.name)}`} className="bar-row">
                  <span className="bar-label">{c.name}</span>
                  <span className="bar-track"><span className="bar-fill" style={{ width: `${(c.quantity / maxCat) * 100}%` }} /></span>
                  <span className="bar-value">{num(c.quantity)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <h3 className="mt">За розташуванням</h3>
          <ul className="list">
            {stats.by_location.map((l) => (
              <li key={l.name}>
                <Link to={l.id ? `/items?folder=${l.id}` : '/items'} className="row-link">
                  <span className="grow loc-name"><LocationIcon size={16} /> {l.name}</span>
                  <span className="muted">{l.items} рядк. · к-сть {num(l.quantity)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <section className="card">
          <h3>Останні дії</h3>
          {activity.length === 0 ? <p className="muted">Поки що немає дій.</p> : (
            <ul className="list">
              {activity.map((a) => (
                <li key={a.id} className="activity">
                  <span><b>{a.user_name}</b> {actionLabel(a.action)} <b>{a.item_name}</b></span>
                  <small className="muted">{a.details && `${a.details} · `}{when(a.created_at)}</small>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

function Stat({ label, value, warn, to }) {
  const body = (<><div className="stat-value">{value}</div><div className="muted">{label}</div></>);
  return to ? <Link to={to} className={`card stat ${warn ? 'warn' : ''}`}>{body}</Link> : <div className="card stat">{body}</div>;
}
