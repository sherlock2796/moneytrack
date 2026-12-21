// Finto supabase-js per i test: le chiamate vanno a window.__sb (un server in memoria nel processo Node del test)
(function () {
  function builder(client, table) {
    const q = { table, op: 'select', cols: '*', filters: [], orders: [], range: null, limit: null, rows: null };
    const b = {
      select(cols = '*') { if (q.op !== 'upsert') q.op = 'select'; q.cols = cols; return b; },
      upsert(rows, opts = {}) { q.op = 'upsert'; q.rows = Array.isArray(rows) ? rows : [rows]; return b; },
      gte(c, v) { q.filters.push(['gte', c, v]); return b; },
      eq(c, v) { q.filters.push(['eq', c, v]); return b; },
      in(c, v) { q.filters.push(['in', c, v]); return b; },
      order(c, o = {}) { q.orders.push([c, o.ascending !== false]); return b; },
      range(a, z) { q.range = [a, z]; return b; },
      limit(n) { q.limit = n; return b; },
      then(res, rej) { return window.__sb(JSON.stringify({ ...q, user: client._user ? client._user.id : null })).then(r => JSON.parse(r)).then(res, rej); },
    };
    return b;
  }
  window.supabase = {
    createClient() {
      const listeners = [];
      const client = {
        _user: null,
        auth: {
          async getSession() { const s = JSON.parse(localStorage.getItem('fake-sb') || 'null'); client._user = s ? s.user : null; return { data: { session: s } }; },
          async signInWithPassword({ email, password }) {
            const r = JSON.parse(await window.__sb(JSON.stringify({ op: 'signin', email, password })));
            if (r.error) return { data: {}, error: r.error };
            const session = { user: r.user }; localStorage.setItem('fake-sb', JSON.stringify(session)); client._user = r.user;
            listeners.forEach(f => f('SIGNED_IN', session)); return { data: { user: r.user, session }, error: null };
          },
          async signUp(o) { return client.auth.signInWithPassword(o); },
          async signOut() { localStorage.removeItem('fake-sb'); client._user = null; listeners.forEach(f => f('SIGNED_OUT', null)); return { error: null }; },
          onAuthStateChange(cb) { listeners.push(cb); return { data: { subscription: { unsubscribe() {} } } }; },
        },
        from(table) { return builder(client, table); },
      };
      return client;
    },
  };
})();
