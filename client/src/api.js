const TOKEN_KEY = 'inv_token';
export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

export async function api(path, { method = 'GET', body, form } = {}) {
  const headers = { Authorization: `Bearer ${getToken() || ''}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch('/api' + path, {
    method,
    headers,
    body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  if (res.status === 401 && path !== '/auth/login') {
    setToken(null);
    window.location.href = '/login';
    throw new Error('Сесія завершилась');
  }
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new Error(data?.error || 'Помилка запиту');
  return data;
}

export async function downloadXlsx() {
  const res = await fetch('/api/export.xlsx', { headers: { Authorization: `Bearer ${getToken()}` } });
  const blob = await res.blob();
  const name = `inventory-${new Date().toISOString().slice(0, 10)}.xlsx`;
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  a.click();
  URL.revokeObjectURL(a.href);
}

export const num = (n) => Number(n || 0).toLocaleString('uk-UA', { maximumFractionDigits: 2 });
export const when = (s) => new Date(s.replace(' ', 'T') + 'Z').toLocaleString('uk-UA');
export const day = (s) => (s ? new Date(s + 'T00:00:00').toLocaleDateString('uk-UA') : '—');

const ACTIONS = {
  created: 'створено', updated: 'змінено', moved: 'переміщено', deleted: 'видалено',
  imported: 'імпортовано', added: 'додано', removed: 'списано',
};
export const actionLabel = (a) => ACTIONS[a] || a;
const ROLES = { admin: 'адміністратор', editor: 'редактор advanced', basic: 'базовий користувач', viewer: 'перегляд' };
export const roleLabel = (r) => ROLES[r] || r;
