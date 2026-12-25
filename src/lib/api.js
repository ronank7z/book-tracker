export async function api(path, opts = {}) {
  const res = await fetch(path, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export const todayStr = (d = new Date()) => {
  const x = new Date(d);
  x.setMinutes(x.getMinutes() - x.getTimezoneOffset());
  return x.toISOString().slice(0, 10);
};
export const fmtMinutes = (m) => (!m ? '0m' : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60 ? (m % 60) + 'm' : ''}`.trim());
export const fmtNum = (n) => Number(n || 0).toLocaleString('en-US');
export const stars = (r) => '★'.repeat(r) + '☆'.repeat(5 - r);
export const STATUS_LABEL = { want: 'Want to read', reading: 'Reading', finished: 'Finished', dropped: 'Dropped' };
export const SRC_LABELS = { 'google-books': 'Google Books', openlibrary: 'OpenLibrary', goodreads: 'Goodreads', amazon: 'Amazon' };
