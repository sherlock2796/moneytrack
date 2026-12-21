// Server Supabase in memoria (RLS per user_id, timestamp restituiti in formato Postgres)
module.exports = function makeServer() {
  const tables = { accounts: new Map(), categories: new Map(), transactions: new Map(), recurring: new Map(), settings: new Map() };
  const users = { 'leo@test.it': { id: '00000000-0000-4000-8000-000000000001', email: 'leo@test.it', password: 'segreta1' } };
  const pg = v => (v ? new Date(v).toISOString().replace('Z', '+00:00') : v);
  let requests = 0, bytes = 0;
  function handle(json) {
    const q = JSON.parse(json); requests++;
    if (q.op === 'signin') { const u = users[q.email]; return u && u.password === q.password ? { user: { id: u.id, email: u.email } } : { error: { message: 'Invalid login credentials' } }; }
    const T = tables[q.table]; if (!T) return { data: null, error: { message: 'no table ' + q.table } };
    if (!q.user) return { data: [], error: null };
    if (q.op === 'upsert') {
      for (const r of q.rows) {
        if (r.user_id && r.user_id !== q.user) return { error: { message: 'RLS violation' } };
        const key = q.table === 'settings' ? r.user_id + ':' + r.key : r.id;
        T.set(key, { ...r, user_id: q.user });
      }
      return { error: null, data: null };
    }
    let rows = [...T.values()].filter(r => r.user_id === q.user);
    for (const [op, c, v] of q.filters) {
      if (op === 'gte') rows = rows.filter(r => (c.endsWith('_at') ? Date.parse(r[c]) >= Date.parse(v) : r[c] >= v));
      if (op === 'eq') rows = rows.filter(r => r[c] === v);
      if (op === 'in') { const s = new Set(v); rows = rows.filter(r => s.has(r[c])); }
    }
    for (const [c, asc] of [...q.orders].reverse()) rows.sort((a, b) => { const x = c.endsWith('_at') ? Date.parse(a[c]) : a[c], y = c.endsWith('_at') ? Date.parse(b[c]) : b[c]; return (x < y ? -1 : x > y ? 1 : 0) * (asc ? 1 : -1); });
    if (q.range) rows = rows.slice(q.range[0], q.range[1] + 1);
    if (q.limit != null) rows = rows.slice(0, q.limit);
    const cols = q.cols === '*' ? null : q.cols.split(',').map(s => s.trim());
    const data = rows.map(r => { const o = cols ? Object.fromEntries(cols.map(c => [c, r[c]])) : { ...r }; if (o.updated_at) o.updated_at = pg(o.updated_at); return o; });
    const out = { data, error: null }; bytes += JSON.stringify(out).length; return out;
  }
  return { tables, handle, stats: () => ({ requests, bytes }), userTx: () => [...tables.transactions.values()] };
};
