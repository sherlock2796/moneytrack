// Scenario 3: PC — tastiera, larghezze, offline, prestazioni, login senza rete
const { launch, check, toastText, hideToast, typeKeys, noOverflow, amt, results } = require('./e2e-lib.js');
const SP = process.argv[2];
(async () => {
  const { b, ctx, p, errors } = await launch({ phone: false });
  await p.goto('http://localhost:8765/index.html'); await p.waitForSelector('[data-notion]');
  await p.click('[data-notion]'); await p.waitForSelector('[data-notion]', { state: 'detached' }); await p.waitForTimeout(500); await hideToast(p);

  // tastiera fisica
  await p.click('#fab-expense'); await p.waitForTimeout(150);
  await p.keyboard.type('1999'); await p.keyboard.press('Backspace');
  check('PC: 1999 ⌫ → 1,99 €', (await amt(p)) === '1,99 €', await amt(p));
  await p.keyboard.press('Delete');
  check('PC: Canc azzera', (await amt(p)) === '0,00 €', await amt(p));
  await p.keyboard.type('0007');
  check('PC: zeri iniziali ignorati → 0,07 €', (await amt(p)) === '0,07 €', await amt(p));
  // popup sopra il foglio: i tasti non devono cambiare l'importo
  await p.click('[data-account]'); await p.waitForTimeout(150); await p.keyboard.type('5');
  check('PC: con il popup conto aperto la tastiera non scrive nell\'importo', (await amt(p)) === '0,07 €', await amt(p));
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  check('PC: Esc chiude solo il popup', !!(await p.$('.sheet')));
  // Invio su un pulsante del tastierino focalizzato: niente doppio inserimento
  await p.click('[data-key="5"]');
  await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  check('PC: Invio dopo clic su "5" → 0,75 € e passo categoria', !!(await p.$('.catgrid')), await p.$('.add .amount') ? await amt(p) : 'grid');
  await p.keyboard.type('3'); 
  await p.click('[data-back]'); await p.waitForTimeout(100);
  check('PC: nel passo categoria i tasti non cambiano l\'importo', (await amt(p)) === '0,75 €', await amt(p));
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  await p.keyboard.type('9');
  check('PC: dopo la chiusura del foglio nessun errore', errors.length === 0, errors.join('|'));

  // larghezze
  for (const w of [320, 360, 390, 600, 768, 999, 1000, 1280, 1920]) {
    await p.setViewportSize({ width: w, height: 900 }); await p.waitForTimeout(300);
    for (const v of ['home', 'stats', 'list', 'accounts', 'budget', 'settings']) {
      await p.click(`[data-nav="${v}"]`); await p.waitForTimeout(120);
      if (v === 'stats') {
        await p.click('[data-ptype="year"]'); await p.waitForTimeout(150);
        const sk = await p.evaluate(() => { const s = document.querySelector('.sankey'); const c = s?.closest('.card'); return s ? [s.getBoundingClientRect().right, c.getBoundingClientRect().right] : null; });
        check(`larghezza ${w}: diagramma a flussi dentro la sua scheda`, sk && sk[0] <= sk[1] + 0.5, JSON.stringify(sk));
      }
      const ok = await noOverflow(p);
      if (!ok) check(`larghezza ${w}: ${v} senza scroll orizzontale`, false, await p.evaluate(() => document.documentElement.scrollWidth));
    }
  }
  check('larghezze: nessuno scroll orizzontale in nessuna pagina', !results.some(r => /scroll orizzontale/.test(r.name) && !r.ok));

  // prestazioni con 10.000 transazioni
  await p.setViewportSize({ width: 1400, height: 900 });
  const tIns = await p.evaluate(async () => {
    const s = await import('/js/store.js'); const accs = s.live.accounts(), cats = s.live.categories('expense'), inc = s.live.categories('income');
    const rows = []; const t0 = performance.now();
    for (let i = 0; i < 10000; i++) { const d = new Date(2023, 0, 1 + (i % 1400)); const iso = d.toISOString().slice(0, 10); const isInc = i % 15 === 0;
      rows.push({ type: isInc ? 'income' : 'expense', amount: Math.round(Math.random() * 10000) / 100, date: iso, category_id: (isInc ? inc : cats)[i % (isInc ? inc.length : cats.length)].id, account_id: accs[i % accs.length].id, note: 'perf ' + i }); }
    await s.upsertMany('transactions', rows); return Math.round(performance.now() - t0);
  });
  console.log(`   inseriti 10.000 movimenti in ${tIns} ms`);
  const timeView = async (v, extra) => { await p.click('[data-nav="settings"]'); await p.waitForTimeout(100);
    const t0 = Date.now(); await p.click(`[data-nav="${v}"]`); if (extra) await extra(); await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))); return Date.now() - t0; };
  const tHome = await timeView('home');
  await p.click('[data-ptype="all"]');
  const tHomeAll = await (async () => { const t0 = Date.now(); await p.click('[data-ptype="year"]'); await p.click('[data-ptype="all"]'); await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))); return Date.now() - t0; })();
  const tStats = await timeView('stats');
  const tList = await timeView('list');
  console.log(`   tempi con ~10.350 movimenti: home ${tHome} ms · home "Tutto" ${tHomeAll} ms · statistiche ${tStats} ms · lista ${tList} ms`);
  // lista a pagine: "Mostra altri"
  const rows0 = await p.$$eval('#content .tx', e => e.length);
  check('lista a pagine: prima pagina ~200 righe', rows0 >= 200 && rows0 < 260, rows0);
  await p.click('[data-more]'); await p.waitForTimeout(200);
  const rows1 = await p.$$eval('#content .tx', e => e.length);
  check('"Mostra altri" aggiunge altre righe', rows1 >= rows0 + 200, `${rows0} → ${rows1}`);
  await p.click('#content .tx >> nth=300'); await p.waitForTimeout(150);
  check('riga della seconda pagina apribile', !!(await p.$('.sheet .add')));
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  check('prestazioni: home < 500 ms', tHome < 500, tHome);
  check('prestazioni: home "Tutto" < 1000 ms', tHomeAll < 1000, tHomeAll);
  check('prestazioni: statistiche < 800 ms', tStats < 800, tStats);
  check('prestazioni: lista < 800 ms', tList < 800, tList);
  const tKey = await p.evaluate(async () => { const t0 = performance.now(); document.querySelector('#fab-expense').click(); await new Promise(r => setTimeout(r, 0)); for (let i = 0; i < 20; i++) document.querySelector('[data-key="5"]').click(); return Math.round(performance.now() - t0); });
  check('prestazioni: tastierino reattivo (20 tasti < 100 ms)', tKey < 100, tKey);
  await p.keyboard.press('Escape');

  // login senza rete / validazione
  await p.click('[data-nav="settings"]'); await p.waitForTimeout(150);
  if (await p.$('[data-login]')) {
    await p.click('[data-login]'); check('login vuoto: messaggio', /email e password/i.test(await toastText(p)), await toastText(p));
    await p.fill('[data-email]', 'abc'); await p.fill('[data-password]', '123456'); await p.click('[data-login]');
    check('login email non valida: messaggio', /email non valido/i.test(await toastText(p)), await toastText(p));
  } else console.log('   (login non mostrato: Supabase non configurato)');

  // offline: il service worker deve servire l'app
  await p.goto('http://localhost:8765/index.html'); await p.waitForTimeout(1500);
  const swReady = await p.evaluate(async () => { const r = await navigator.serviceWorker?.ready; return !!r?.active; });
  check('service worker attivo', swReady);
  await ctx.setOffline(true);
  await p.reload(); await p.waitForTimeout(1500);
  check('offline: l\'app si apre con i dati', (await p.evaluate(() => window.MT?.live.transactions().length || 0)) > 10000, await p.evaluate(() => window.MT?.live.transactions().length || 0));
  await p.click('#fab-expense'); await typeKeys(p, ['1', '00']); await p.click('[data-next]'); await p.click('.catgrid [data-cat] >> nth=0'); await p.waitForTimeout(300);
  check('offline: si può registrare una spesa', !(await p.$('.sheet')));
  await ctx.setOffline(false);

  check('nessun errore JS (scenario 3)', errors.length === 0, errors.join(' | '));
  await b.close();
  const f = results.filter(r => !r.ok).length; console.log(`\n${results.length - f}/${results.length} ok`);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
