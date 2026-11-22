import { useEffect, useState } from 'react';
import { actionLabel, api, when } from '../api.js';
import { Combo } from '../components/ui.jsx';

export default function Activity() {
  const [rows, setRows] = useState([]);
  const [user, setUser] = useState('');
  useEffect(() => { api('/activity?limit=500').then(setRows); }, []);

  const users = [...new Set(rows.map((r) => r.user_name))].sort();
  const shown = user ? rows.filter((r) => r.user_name === user) : rows;

  return (
    <>
      <div className="page-head">
        <h2>Журнал дій</h2>
        <div className="toolbar">
          <div className="toolbar-combo">
            <Combo value={user} onChange={setUser} options={[{ value: '', label: 'Усі користувачі' }, ...users]} />
          </div>
        </div>
      </div>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Коли</th><th>Користувач</th><th>Дія</th><th>Позиція</th><th>Деталі</th></tr></thead>
          <tbody>
            {shown.map((a) => (
              <tr key={a.id}>
                <td className="nowrap">{when(a.created_at)}</td>
                <td>{a.user_name}</td>
                <td><span className={`badge ${a.action}`}>{actionLabel(a.action)}</span></td>
                <td><b>{a.item_name}</b></td>
                <td className="muted">{a.details}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <p className="muted pad">Поки що немає дій.</p>}
      </div>
    </>
  );
}
