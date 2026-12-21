// Sincronizzazione con Supabase (offline-first, last-write-wins)
import { state, emit, upsertMany, setSetting } from './store.js';
import * as db from './db.js';
import { CONFIG } from './config.js';
import { nowISO } from './format.js';

export const syncState = { status: 'idle', message: '', user: null, configured: false };

let client = null;
let clientKey = '';

function creds() {
  const url = (state.settings.supabase_url || CONFIG.supabaseUrl || '').trim();
  const key = (state.settings.supabase_key || CONFIG.supabaseKey || '').trim();
  return { url, key };
}

export function getClient() {
  const { url, key } = creds();
  syncState.configured = !!(url && key && window.supabase);
  if (!syncState.configured) { client = null; return null; }
  const k = url + '|' + key;
  if (client && clientKey === k) return client;
  client = window.supabase.createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
  clientKey = k;
  client.auth.onAuthStateChange((_ev, session) => { syncState.user = session?.user || null; emit('auth'); if (session) scheduleSync(500); });
  return client;
}

export async function initAuth() {
  const c = getClient(); if (!c) return null;
  const { data } = await c.auth.getSession();
  syncState.user = data.session?.user || null;
  return syncState.user;
}

export async function signIn(email, password) {
  const c = getClient(); if (!c) throw new Error('not configured');
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw error; syncState.user = data.user; emit('auth'); return data.user;
}
export async function signUp(email, password) {
  const c = getClient(); if (!c) throw new Error('not configured');
  const { data, error } = await c.auth.signUp({ email, password });
  if (error) throw error; syncState.user = data.user; emit('auth'); return data;
}
// true se il cloud contiene già dati dell'utente (usato al login per evitare doppioni)
export async function cloudHasData() {
  const c = getClient(); if (!c || !syncState.user) return false;
  const res = await Promise.all(['transactions', 'accounts', 'categories'].map(tb => c.from(tb).select('id').limit(1)));
  for (const r of res) { if (r.error) throw r.error; if (r.data && r.data.length) return true; }
  return false;
}

// scarta i dati locali (mai sincronizzati) e riparte dal cloud
export async function resetLocalAndPull() {
  await db.clearData();
  for (const tb of TABLES) state[tb] = [];
  state.settings.last_sync = null;
  emit('data');
  return sync();
}

export async function signOut() {
  const c = getClient(); if (!c) return;
  await c.auth.signOut(); syncState.user = null; emit('auth');
}

const ts = s => (s ? Date.parse(s) : 0);
const TABLES = db.TABLES;

let syncing = false, pending = false, timer = null, held = false;
export function scheduleSync(delay = 2000) {
  if (!syncState.configured || !syncState.user) return;
  clearTimeout(timer); timer = setTimeout(() => sync().catch(() => {}), delay);
}
// sospende la sync (es. al login, finché l'utente non sceglie se unire i dati locali o usare quelli del cloud)
export function holdSync(on) { held = !!on; }

export async function sync() {
  const c = getClient();
  if (!c || !syncState.user || held) return false;
  if (!navigator.onLine) { syncState.status = 'offline'; emit('sync'); return false; }
  if (syncing) { pending = true; return false; }
  syncing = true; syncState.status = 'busy'; syncState.message = ''; emit('sync');
  try {
    // prima si scarica (le versioni più recenti sul server sostituiscono le modifiche locali più vecchie),
    // poi si carica: così vince sempre la modifica più recente e i dispositivi non divergono
    await pull(c);
    await push(c);
    syncState.status = 'ok'; await setSetting('last_sync', nowISO());
  } catch (e) {
    console.error('sync', e); syncState.status = 'error'; syncState.message = e.message || String(e);
  } finally {
    syncing = false; emit('sync');
    if (pending) { pending = false; scheduleSync(1000); }
  }
  return syncState.status === 'ok';
}

async function push(c) {
  const uid = syncState.user.id;
  const outbox = await db.outboxAll();
  if (!outbox.length) return;
  for (const table of TABLES) {
    const items = outbox.filter(o => o.table === table);
    if (!items.length) continue;
    const ids = new Set(items.map(o => o.id));
    const rows = state[table].filter(r => ids.has(r.id)).map(r => ({ ...r, user_id: uid }));
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await c.from(table).upsert(rows.slice(i, i + 200), { onConflict: 'id' });
      if (error) throw error;
    }
    // una riga modificata di nuovo mentre la si inviava resta in coda per la prossima sync
    const sent = new Map(rows.map(r => [r.id, r.updated_at]));
    const cur = new Map(state[table].map(r => [r.id, r.updated_at]));
    await db.outboxRemove(items.filter(o => !sent.has(o.id) || cur.get(o.id) === sent.get(o.id)).map(o => o.key));
  }
  // impostazioni sincronizzate
  const sItems = outbox.filter(o => o.table === 'settings');
  if (sItems.length) {
    const rows = sItems.map(o => ({ user_id: uid, key: o.id, value: state.settings[o.id] ?? null, updated_at: state.settings[o.id + '_updated_at'] || nowISO() }));
    const { error } = await c.from('settings').upsert(rows, { onConflict: 'user_id,key' });
    if (error) throw error;
    await db.outboxRemove(sItems.map(o => o.key));
  }
}

// Scaricamento: si confronta l'elenco completo (id + data di modifica) e si scaricano solo le righe mancanti
// o più recenti. Non si usa un "cursore" sulla data di modifica: le date le scrive il dispositivo, e una spesa
// segnata offline (data vecchia) caricata più tardi sfuggirebbe agli altri dispositivi.
const PAGE = 1000, IN_CHUNK = 100;
async function fetchAll(c, table, cols) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await c.from(table).select(cols).order('id').range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < PAGE) return out;
  }
}

async function pull(c) {
  const outbox = new Set((await db.outboxAll()).map(o => o.key));
  const superseded = [];
  for (const table of TABLES) {
    const index = await fetchAll(c, table, 'id,updated_at');
    const local = new Map(state[table].map(r => [r.id, r]));
    const need = index.filter(s => { const l = local.get(s.id); return !l || ts(s.updated_at) > ts(l.updated_at); }).map(s => s.id);
    if (!need.length) continue;
    let rows = [];
    if (need.length > 300) { const set = new Set(need); rows = (await fetchAll(c, table, '*')).filter(r => set.has(r.id)); }
    else for (let i = 0; i < need.length; i += IN_CHUNK) {
      const { data, error } = await c.from(table).select('*').in('id', need.slice(i, i + IN_CHUNK));
      if (error) throw error;
      rows.push(...(data || []));
    }
    // ricontrollo al momento di applicare: una modifica locale fatta durante la sync non va sovrascritta
    const now = new Map(state[table].map(r => [r.id, r]));
    const toApply = rows.map(r => normalize(table, r)).filter(r => { const l = now.get(r.id); return !l || ts(r.updated_at) > ts(l.updated_at); });
    if (!toApply.length) continue;
    await upsertMany(table, toApply, { keepTimestamp: true, noOutbox: true, silent: true });
    // modifiche locali in coda ma più vecchie di quelle del server: superate, non vanno più inviate
    for (const r of toApply) if (outbox.has(table + ':' + r.id)) superseded.push(table + ':' + r.id);
  }
  // impostazioni sincronizzate (vince la più recente)
  const { data: srows, error } = await c.from('settings').select('*');
  if (error) throw error;
  for (const s of srows || []) {
    const localTs = state.settings[s.key + '_updated_at'];
    if (ts(s.updated_at) > ts(localTs)) {
      state.settings[s.key] = s.value; state.settings[s.key + '_updated_at'] = s.updated_at;
      await db.setSetting(s.key, s.value); await db.setSetting(s.key + '_updated_at', s.updated_at);
      if (outbox.has('settings:' + s.key)) superseded.push('settings:' + s.key);
    }
  }
  if (superseded.length) await db.outboxRemove(superseded);
  emit('data');
}

function normalize(table, r) {
  const o = { ...r }; delete o.user_id;
  if ('amount' in o) o.amount = Number(o.amount);
  if ('initial_balance' in o) o.initial_balance = Number(o.initial_balance);
  if ('budget' in o) o.budget = Number(o.budget);
  if (o.date && o.date.length > 10) o.date = o.date.slice(0, 10);
  if (o.next_date && o.next_date.length > 10) o.next_date = o.next_date.slice(0, 10);
  return o;
}

// impostazione sincronizzata (es. budget_total)
export async function setSyncedSetting(key, value) {
  const now = nowISO();
  await setSetting(key, value); await setSetting(key + '_updated_at', now);
  await db.outboxAdd('settings', key);
  scheduleSync();
}

window.addEventListener('online', () => scheduleSync(300));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleSync(300); });
