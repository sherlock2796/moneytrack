// Scenario sync: due dispositivi (telefono A, PC B) con un server Supabase finto condiviso
const fs = require('fs');
const { chromium, devices } = require('playwright');
const { check, results } = require('./e2e-lib.js');
const makeServer = require('./fake-server.js');
const SP = process.argv[2];
const srv = makeServer();
const FAKE = fs.readFileSync(__dirname + '/fake-supabase.js', 'utf8');

async function device(b, name, opts) {
  const ctx = await b.newContext({ locale: 'it-IT', ...opts });
  await ctx.route('**/lib/supabase.js', r => r.fulfill({ contentType: 'application/javascript', body: FAKE }));
  await ctx.exposeFunction('__sb', j => JSON.stringify(srv.handle(j)));
  const p = await ctx.newPage(); p.errors = [];
  p.on('pageerror', e => p.errors.push(name + ' pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error') p.errors.push(name + ' console: ' + m.text()); });
  await p.goto('http://localhost:8765/index.html'); await p.waitForTimeout(1000);
  return { ctx, p };
}
const sync = p => p.evaluate(async () => { const m = await import('/js/sync.js'); const ok = await m.sync(); return ok || m.syncState.message; });
const login = async p => { await p.click('[data-nav="settings"]'); await p.waitForTimeout(200); await p.fill('[data-email]', 'leo@test.it'); await p.fill('[data-password]', 'segreta1'); await p.click('[data-login]'); await p.waitForTimeout(1500); };
const txs = p => p.evaluate(() => window.MT.live.transactions());
const findTx = (p, note) => p.evaluate(n => window.MT.state.transactions.find(t => t.note === n || t.id === n) || null, note);
const addTx = (p, note, amount = 10) => p.evaluate(async ([n, a]) => { const s = await import('/js/store.js'); const acc = s.live.accounts()[0], c = s.live.categories('expense')[0]; return (await s.upsert('transactions', { type: 'expense', amount: a, date: '2026-12-20', category_id: c.id, account_id: acc.id, note: n })).id; }, [note, amount]);
const editTx = (p, note, patch) => p.evaluate(async ([n, pt]) => { const s = await import('/js/store.js'); const t = s.state.transactions.find(x => x.note === n || x.id === n); await s.upsert('transactions', { ...t, ...pt }); }, [note, patch]);
const idOf = (p, note) => p.evaluate(n => window.MT.state.transactions.find(t => t.note === n).id, note);
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const b = await chromium.launch();
  const A = await device(b, 'A', { ...devices['iPhone 13'] });
  const B = await device(b, 'B', { viewport: { width: 1400, height: 900 } });

  // A: importa Notion, poi accede → carica tutto sul server
  await A.p.click('[data-notion]'); await A.p.waitForSelector('[data-notion]', { state: 'detached' }); await A.p.waitForTimeout(500);
  await login(A.p);
  check('A: login riuscito', await A.p.evaluate(() => !!document.querySelector('[data-logout]')));
  await sync(A.p);
  check('server: 345 transazioni caricate da A', srv.userTx().length === 345, srv.userTx().length);
  check('server: righe con user_id', srv.userTx().every(r => r.user_id));

  // B: nuovo dispositivo, accede → scarica tutto
  await B.p.click('[data-login]'); await B.p.waitForTimeout(300); // "Ho già un account: accedi"
  await login(B.p); await sync(B.p);
  check('B: scarica 345 transazioni', (await txs(B.p)).length === 345, (await txs(B.p)).length);
  check('B: stesso saldo di A', await A.p.evaluate(() => import('/js/store.js').then(m => m.totalBalance(true))) === await B.p.evaluate(() => import('/js/store.js').then(m => m.totalBalance(true))));

  // modifica ed eliminazione si propagano
  const dent = await idOf(A.p, 'Dentista');
  await editTx(A.p, dent, { amount: 80 }); await sleep(20); await sync(A.p); await sync(B.p);
  check('modifica da A arriva su B', (await findTx(B.p, dent)).amount === 80, (await findTx(B.p, dent)).amount);
  const pizza = await addTx(B.p, 'pizza PC', 15); await sync(B.p); await sync(A.p);
  check('nuova spesa da B arriva su A', !!(await findTx(A.p, 'pizza PC')));
  await A.p.evaluate(async () => { const s = await import('/js/store.js'); const t = s.state.transactions.find(x => x.note === 'pizza PC'); await s.remove('transactions', t.id); });
  await sync(A.p); await sync(B.p);
  check('eliminazione da A arriva su B', (await findTx(B.p, 'pizza PC'))?.deleted === true);

  // impostazione sincronizzata (budget)
  await A.p.evaluate(async () => { const m = await import('/js/sync.js'); await m.setSyncedSetting('budget_total', 1800); });
  await sync(A.p); await sync(B.p);
  check('budget totale da A arriva su B', (await B.p.evaluate(() => window.MT.state.settings.budget_total)) === 1800, await B.p.evaluate(() => window.MT.state.settings.budget_total));

  // CASO 1: spesa segnata sul telefono OFFLINE, nel frattempo il PC modifica e sincronizza
  await A.ctx.setOffline(true);
  await addTx(A.p, 'spesa offline telefono', 7); await sleep(30);
  await addTx(B.p, 'spesa PC dopo', 9); await sync(B.p);
  await A.ctx.setOffline(false); await sleep(100); await sync(A.p); await sync(B.p);
  check('spesa offline del telefono arriva sul server', srv.userTx().some(r => r.note === 'spesa offline telefono'));
  check('CASO 1: spesa offline del telefono arriva sul PC', !!(await findTx(B.p, 'spesa offline telefono')), 'il PC non la vede');

  // CASO 2: stessa spesa modificata su entrambi; la modifica più recente (PC) deve vincere ovunque
  await A.ctx.setOffline(true);
  const aff = await idOf(A.p, 'Affitto');
  await editTx(A.p, aff, { amount: 11 }); await sleep(30);
  await editTx(B.p, aff, { amount: 22 }); await sync(B.p);
  await A.ctx.setOffline(false); await sleep(100); await sync(A.p); await sync(B.p);
  const a2 = (await findTx(A.p, aff)).amount, b2 = (await findTx(B.p, aff)).amount, s2 = srv.tables.transactions.get(aff).amount;
  check('CASO 2: conflitto → tutti uguali (vince la modifica più recente: 22)', a2 === 22 && b2 === 22 && s2 === 22, `telefono ${a2} · PC ${b2} · server ${s2}`);

  // CASO 3: ricorrenza scaduta generata su entrambi i dispositivi → nessun doppione
  await A.p.evaluate(async () => { const s = await import('/js/store.js'); await s.upsert('recurring', { type: 'expense', amount: 30, category_id: s.live.categories('expense')[0].id, account_id: s.live.accounts()[0].id, note: 'Palestra', frequency: 'monthly', next_date: '2026-11-05', active: true }); });
  await sync(A.p); await sync(B.p);
  await A.p.evaluate(async () => { const r = await import('/js/recurring.js'); await r.processDue(); });
  await B.p.evaluate(async () => { const r = await import('/js/recurring.js'); await r.processDue(); });
  await sync(A.p); await sync(B.p); await sync(A.p);
  const gym = srv.userTx().filter(r => r.note === 'Palestra' && !r.deleted).length;
  check('CASO 3: ricorrenza generata su due dispositivi senza doppioni', gym === 2, gym);

  // CASO 4: nuovo dispositivo con dati locali mai sincronizzati → scelta "usa i dati del cloud"
  const C = await device(b, 'C', { viewport: { width: 1000, height: 800 } });
  await C.p.click('[data-empty]'); await C.p.waitForTimeout(300);
  await C.p.evaluate(async () => { const s = await import('/js/store.js'); await s.upsert('accounts', { name: 'Locale', icon: '💳', initial_balance: 5, include_in_total: true }); });
  await login(C.p);
  check('CASO 4: compare la scelta "dati del cloud / unisci"', !!(await C.p.$('.modal [data-cloud]')));
  if (await C.p.$('.modal [data-cloud]')) { await C.p.click('.modal [data-cloud]'); await C.p.waitForTimeout(1500); }
  const cTx = (await txs(C.p)).length, aTx = (await txs(A.p)).length;
  check('CASO 4: C ha esattamente i dati del cloud', cTx === aTx && !(await C.p.evaluate(() => window.MT.live.accounts().some(a => a.name === 'Locale'))), `${cTx} vs ${aTx}`);

  // logout
  await B.p.click('[data-nav="settings"]'); await B.p.click('[data-logout]'); await B.p.waitForTimeout(300);
  check('logout: torna il modulo di accesso', !!(await B.p.$('[data-login]')));
  check('logout: i dati locali restano', (await txs(B.p)).length > 300);

  const s0 = srv.stats(); await sync(A.p); const s1 = srv.stats();
  console.log(`   una sync senza novità (≈350 movimenti): ${s1.requests - s0.requests} richieste, ${Math.round((s1.bytes - s0.bytes) / 1024)} KB`);
  console.log(`   server: ${srv.stats().requests} richieste, ${Math.round(srv.stats().bytes / 1024)} KB scaricati`);
  const errs = [...A.p.errors, ...B.p.errors, ...C.p.errors];
  check('nessun errore JS (sync)', errs.length === 0, errs.join(' | '));
  await b.close();
  const f = results.filter(r => !r.ok).length; console.log(`\n${results.length - f}/${results.length} ok`);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
