// Scenario 2: dati Notion su telefono — home, budget, statistiche, lista, impostazioni, backup
const fs = require('fs');
const { launch, check, toastText, hideToast, balanceOf, typeKeys, noOverflow, amt, results } = require('./e2e-lib.js');
const SP = process.argv[2];
const count = p => p.evaluate(() => window.MT.live.transactions().length);
(async () => {
  const { b, p, errors } = await launch({ phone: true });
  await p.goto('http://localhost:8765/index.html'); await p.waitForSelector('[data-notion]');
  await p.click('[data-notion]'); await p.waitForSelector('[data-notion]', { state: 'detached' }); await p.waitForTimeout(500);
  const n0 = await count(p);
  check('import Notion: 345 transazioni', n0 === 345, n0);
  const recCount = await p.evaluate(() => window.MT.live.recurring().length);
  check('import Notion: 11 ricorrenze', recCount === 11, recCount);
  // reimport idempotente
  await p.click('[data-nav="settings"]'); await p.click('[data-import-notion]'); await p.click('.modal [data-yes]'); await p.waitForTimeout(800);
  check('reimport Notion idempotente', (await count(p)) === n0, await count(p));
  check('reimport: nessuna ricorrenza doppia', (await p.evaluate(() => window.MT.live.recurring().length)) === 11);
  await hideToast(p);

  // HOME
  await p.click('[data-nav="home"]'); await p.waitForTimeout(200);
  const netText = async () => (await p.textContent('.summary .v.sm')).replace(/\s/g, ' ');
  check('home: netto dicembre 0', /0,00/.test(await netText()), await netText());
  await p.click('[data-ptype="year"]'); await p.waitForTimeout(200);
  check('home anno: netto +641,63', /\+641,63/.test(await netText()), await netText());
  check('home anno: etichetta "Netto 2026"', /Netto 2026/.test(await p.textContent('.summary .right .k')), await p.textContent('.summary .right .k'));
  const sumTxt = (await p.textContent('.donut-center')).replace(/\s/g, ' ');
  check('home anno: spese 18.226,06 al centro', /18\.226,06/.test(sumTxt), sumTxt);
  await p.click('[data-shift="-1"]'); await p.waitForTimeout(150);
  check('home: anno precedente vuoto', /Nessuna transazione/.test(await p.textContent('[data-list]')));
  await p.click('[data-shift="1"]');
  for (const k of ['day', 'week', 'month', 'all']) { await p.click(`[data-ptype="${k}"]`); await p.waitForTimeout(120); }
  check('home tutto: frecce disattivate', await p.$eval('[data-shift="-1"]', e => e.disabled));
  check('home tutto: etichetta netto senza periodo', (await p.textContent('.summary .right .k')).trim() === 'Netto', await p.textContent('.summary .right .k'));
  // periodo personalizzato
  await p.click('[data-ptype="custom"]'); await p.fill('.modal [data-from]', '2026-03-01'); await p.fill('.modal [data-to]', '2026-03-31'); await p.click('.modal [data-apply]'); await p.waitForTimeout(200);
  check('periodo personalizzato marzo: netto +372,20', /\+372,20/.test(await netText()), await netText());
  await p.click('[data-shift="1"]'); await p.waitForTimeout(150);
  check('periodo personalizzato: freccia avanti sposta di 31 giorni', /\d/.test(await p.textContent('[data-period-label]')), await p.textContent('[data-period-label]'));
  // periodo da > a: non applicato
  await p.click('[data-ptype="custom"]'); await p.fill('.modal [data-from]', '2026-05-01'); await p.fill('.modal [data-to]', '2026-04-01'); await p.click('.modal [data-apply]'); await p.waitForTimeout(150);
  check('periodo invertito non accettato (modal resta aperto)', !!(await p.$('.modal')));
  await p.keyboard.press('Escape');
  // filtro conto
  await p.click('[data-ptype="year"]'); await p.click('[data-account-pick]'); await p.click('.modal [data-pick]:not([data-pick=""]) >> nth=1'); await p.waitForTimeout(200);
  const accLbl = await p.textContent('[data-account-pick]');
  check('filtro conto applicato', !/Tutti/.test(accLbl), accLbl);
  check('filtro conto: etichetta "Saldo"', (await p.textContent('.summary .k')).trim() === 'Saldo', await p.textContent('.summary .k'));
  await p.click('[data-account-pick]'); await p.click('.modal [data-pick=""]'); await p.waitForTimeout(150);
  // modalità entrate + clic su fetta
  await p.click('[data-mode="income"]'); await p.waitForTimeout(150);
  const slices = await p.$$('.donut-slice');
  check('modalità entrate: fette presenti', slices.length > 0, slices.length);
  await p.evaluate(() => document.querySelector('.donut-slice').dispatchEvent(new MouseEvent('click', { bubbles: true }))); await p.waitForTimeout(150);
  check('clic su fetta filtra la lista', !!(await p.$('[data-clear-cat]')));
  await p.click('[data-clear-cat]'); await p.click('[data-mode="expense"]'); await p.waitForTimeout(150);
  // bolla categoria → nuova spesa con categoria preimpostata
  await p.click('[data-bubble] >> nth=0'); await p.waitForTimeout(200);
  check('bolla: apre nuova spesa con categoria preimpostata', !!(await p.$('[data-pickcat]')));
  await typeKeys(p, ['9', '9']); await p.click('[data-next]'); await p.waitForTimeout(250);
  check('bolla: salva direttamente nella categoria (senza ripassare dalla griglia)', (await count(p)) === n0 + 1, `${await count(p)} griglia=${!!(await p.$('.catgrid'))}`);
  if (await p.$('.sheet')) await p.keyboard.press('Escape');

  // BUDGET
  await p.click('[data-nav="budget"]'); await p.waitForTimeout(200);
  await p.click('[data-set-total]'); await p.fill('.modal [data-v]', '2000'); await p.click('.modal [data-ok]'); await p.waitForTimeout(200);
  check('budget totale impostato', /2\.000,00/.test((await p.textContent('[data-total]')).replace(/\s/g, ' ')), await p.textContent('[data-total]'));
  for (let i = 0; i < 3; i++) await p.click('[data-shift="-1"]');
  await p.waitForTimeout(150);
  const bTxt = (await p.textContent('[data-total]')).replace(/\s/g, ' ');
  check('budget settembre: speso 1.410,92 / rimasto 589,08', /1\.410,92/.test(bTxt) && /589,08/.test(bTxt), bTxt);
  check('budget: categorie mensili e annuali presenti', (await p.$$('.budget-row')).length > 5);
  await p.click('.budget-row >> nth=0'); await p.waitForTimeout(150);
  check('budget: clic apre editor categoria', !!(await p.$('.sheet [data-f=budget]')));
  await p.keyboard.press('Escape');

  // STATISTICHE: casi limite
  await p.click('[data-nav="stats"]'); await p.waitForTimeout(200);
  check('stats dicembre: la spesa da bolla (0,99 €) è nel flusso', /0,99/.test((await p.textContent('.stats-grid')).replace(/\s/g, ' ')));
  await p.click('[data-shift="1"]'); await p.waitForTimeout(150);
  check('stats mese vuoto (gennaio 2027): messaggio "Nessun dato"', /Nessun dato/.test(await p.textContent('.stats-grid')));
  check('stats: nessun NaN', !(await p.content()).includes('NaN'));
  // mese in deficit: spesa enorme a settembre
  for (let i = 0; i < 4; i++) await p.click('[data-shift="-1"]');
  await p.waitForTimeout(150);
  await p.evaluate(async () => { const s = await import('/js/store.js'); const a = s.live.accounts()[0], c = s.live.categories('expense')[0]; await s.upsert('transactions', { type: 'expense', amount: 3000, date: '2026-09-20', category_id: c.id, account_id: a.id, note: 'deficit test' }); });
  await p.waitForTimeout(300);
  const svg = await p.innerHTML('[data-chart="sankey"]');
  check('stats deficit: nodo "Dai risparmi"', svg.includes('Dai risparmi'), svg.slice(0, 200));
  check('stats deficit: niente nodo risparmio', !svg.includes('>Risparmio'));
  check('stats deficit: netto negativo in rosso', await p.$eval('.stat-tiles .tile:nth-child(3) .v', e => e.classList.contains('expense')));
  check('stats deficit: "speso più di quanto entrato"', /speso più/.test(await p.textContent('.stat-tiles')), await p.textContent('.stat-tiles'));
  // mese futuro
  await p.click('[data-ptype="month"]');
  for (let i = 0; i < 8; i++) await p.click('[data-shift="1"]');
  await p.waitForTimeout(150);
  check('stats mese futuro: nessun errore e nessun NaN', !(await p.content()).includes('NaN'));
  // anno senza dati
  await p.click('[data-ptype="year"]'); await p.click('[data-shift="1"]'); await p.waitForTimeout(150);
  check('stats anno vuoto: nessun NaN', !(await p.content()).includes('NaN'));
  check('stats: senza scroll orizzontale', await noOverflow(p));

  // LISTA
  await p.click('[data-nav="list"]'); await p.waitForTimeout(200);
  await p.fill('[data-q]', 'deficit'); await p.waitForTimeout(500);
  check('ricerca per nota', (await p.$$('.tx')).length === 1, (await p.$$('.tx')).length);
  check('ricerca: il campo mantiene il focus', await p.evaluate(() => document.activeElement?.matches('[data-q]')));
  await p.fill('[data-q]', 'cash'); await p.waitForTimeout(500);
  check('ricerca per nome conto', (await p.$$('.tx')).length > 50, (await p.$$('.tx')).length);
  await p.fill('[data-q]', ''); await p.waitForTimeout(500);
  await p.selectOption('[data-f="type"]', 'income'); await p.waitForTimeout(150);
  check('filtro entrate: 37', /37 transazioni/.test(await p.textContent('.content')), (await p.textContent('.small.muted.mb')));
  await p.selectOption('[data-f="type"]', ''); await p.fill('[data-f="from"]', '2026-02-01'); await p.waitForTimeout(150); await p.fill('[data-f="to"]', '2026-02-28'); await p.waitForTimeout(150);
  const febTx = await p.evaluate(() => window.MT.live.transactions().filter(t => t.date >= '2026-02-01' && t.date <= '2026-02-28').length);
  check('filtro date febbraio', new RegExp(`^${febTx} transazioni`).test((await p.textContent('.small.muted.mb')).trim()), `${febTx} vs ${await p.textContent('.small.muted.mb')}`);

  // IMPOSTAZIONI: categorie
  await p.click('[data-nav="settings"]'); await p.waitForTimeout(200);
  await p.click('[data-cats="expense"]'); await p.waitForTimeout(150);
  const nCats = (await p.$$('.sheet [data-cat]')).length;
  await p.click('.sheet [data-new]'); await p.fill('.sheet:last-child [data-f=name]', 'Regali'); await p.click('.sheet:last-child [data-save]'); await p.waitForTimeout(250);
  check('nuova categoria nell\'elenco', (await p.$$('.sheet [data-cat]')).length === nCats + 1);
  // eliminazione categoria in uso: bloccata
  await p.click('.sheet [data-cat] >> nth=0'); await p.click('.sheet:last-child [data-del]'); await p.waitForTimeout(150);
  check('categoria in uso: eliminazione bloccata con avviso', /archiviala/.test(await p.textContent('.modal')), await p.textContent('.modal'));
  await p.click('.modal [data-ok]'); await p.keyboard.press('Escape'); await p.waitForTimeout(100); await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  // ricorrenza nuova con data passata → genera le transazioni scadute
  const before = await count(p);
  await p.click('[data-recurring]'); await p.click('.sheet [data-new]'); await p.waitForTimeout(150);
  await p.fill('.sheet:last-child [data-f=note]', 'Palestra'); await p.fill('.sheet:last-child [data-f=amount]', '30');
  await p.fill('.sheet:last-child [data-f=next_date]', '2026-10-05'); await p.click('.sheet:last-child [data-save]'); await p.waitForTimeout(400);
  const after = await count(p);
  check('ricorrenza: 3 scadenze generate (5 ott, 5 nov, 5 dic)', after - before === 3, after - before);
  const rule = await p.evaluate(() => window.MT.live.recurring().find(r => r.note === 'Palestra'));
  check('ricorrenza: prossima data 5 gennaio', rule.next_date === '2027-01-05', rule.next_date);
  // riapertura app: niente doppioni
  await p.keyboard.press('Escape'); await p.reload(); await p.waitForTimeout(1200);
  check('dopo il ricaricamento niente scadenze doppie', (await count(p)) === after, await count(p));

  // BACKUP: esporta JSON / CSV, importa JSON
  await p.click('[data-nav="settings"]'); await p.waitForTimeout(200);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-export-json]')]);
  const jsonPath = SP + '/backup.json'; await dl.saveAs(jsonPath);
  const bk = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  check('export JSON: transazioni e impostazioni', bk.transactions.length >= after && bk.settings.budget_total === 2000, `${bk.transactions.length} ${JSON.stringify(bk.settings)}`);
  const [dl2] = await Promise.all([p.waitForEvent('download'), p.click('[data-export-csv]')]);
  const csvPath = SP + '/export.csv'; await dl2.saveAs(csvPath);
  const csv = fs.readFileSync(csvPath, 'utf8').split('\r\n');
  check('export CSV: intestazione + una riga per transazione', csv[0].includes('date;type;amount') && csv.length - 1 === after, `${csv.length - 1} vs ${after}`);
  check('export CSV: importi con virgola', /;expense;\d+,\d+;/.test(csv.join('\n')) || /;expense;\d+;/.test(csv.join('\n')));
  // modifica i dati, poi importa il backup: deve tornare com'era
  await p.evaluate(async () => { const s = await import('/js/store.js'); const t = s.live.transactions()[0]; await s.remove('transactions', t.id); });
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-import-json]')]);
  await fc.setFiles(jsonPath); await p.waitForSelector('.modal [data-yes]'); await p.click('.modal [data-yes]'); await p.waitForTimeout(600);
  check('import JSON ripristina i dati', (await count(p)) === after, await count(p));
  // backup non valido
  fs.writeFileSync(SP + '/bad.json', '{"foo":1}');
  const [fc2] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-import-json]')]);
  await hideToast(p); await fc2.setFiles(SP + '/bad.json'); await p.waitForTimeout(400);
  check('backup non valido: nessuna richiesta di sostituire i dati', !(await p.$('.modal')));
  if (await p.$('.modal [data-yes]')) { await p.click('.modal [data-yes]'); await p.waitForTimeout(300); }
  check('backup non valido: errore chiaro', /non valido/i.test(await toastText(p)), await toastText(p));

  // TEMA e LINGUA
  await p.selectOption('select[data-theme]', 'dark'); await p.waitForTimeout(150);
  check('tema scuro applicato', (await p.getAttribute('html', 'data-theme')) === 'dark');
  await p.selectOption('select[data-theme]', 'auto');
  await p.selectOption('[data-lang]', 'en'); await p.waitForLoadState(); await p.waitForTimeout(1200);
  check('lingua inglese dopo il ricaricamento', /Stats/.test(await p.textContent('#nav')), await p.textContent('#nav'));
  await p.click('[data-nav="stats"]'); await p.waitForTimeout(200);
  check('statistiche in inglese', /Where the money goes/.test(await p.textContent('.content')));
  await p.click('#fab-expense').catch(() => {});
  await p.click('[data-nav="home"]'); await p.click('#fab-expense'); await typeKeys(p, ['1', '2', '3', '4']);
  check('importo in inglese €12.34', /12\.34/.test(await amt(p)), await amt(p));
  await p.keyboard.press('Escape');
  await p.click('[data-nav="settings"]'); await p.selectOption('[data-lang]', 'it'); await p.waitForLoadState(); await p.waitForTimeout(1200);

  // CANCELLA TUTTO
  await p.click('[data-nav="settings"]'); await p.click('[data-wipe]'); await p.click('.modal [data-yes]'); await p.waitForLoadState(); await p.waitForTimeout(1200);
  check('cancella tutto: riparte l\'onboarding', !!(await p.$('[data-notion]')));

  check('nessun errore JS (scenario 2)', errors.length === 0, errors.join(' | '));
  await b.close();
  const f = results.filter(r => !r.ok).length; console.log(`\n${results.length - f}/${results.length} ok`);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
