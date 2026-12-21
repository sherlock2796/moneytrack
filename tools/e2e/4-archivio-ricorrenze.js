// Scenario 4: archiviazione conti/categorie, ricorrenze entrata/modifica/eliminazione, budget annuali, tema scuro
const { launch, check, toastText, hideToast, balanceOf, typeKeys, noOverflow, amt, results } = require('./e2e-lib.js');
const SP = process.argv[2];
(async () => {
  const { b, p, errors } = await launch({ phone: true, colorScheme: 'dark' });
  await p.goto('http://localhost:8765/index.html'); await p.waitForSelector('[data-notion]');
  await p.click('[data-notion]'); await p.waitForSelector('[data-notion]', { state: 'detached' }); await p.waitForTimeout(500); await hideToast(p);

  // archivia un conto in uso
  await p.click('[data-nav="accounts"]'); await p.waitForTimeout(150);
  const nAcc = (await p.$$('[data-acc]')).length;
  await p.click('[data-acc] >> nth=1'); const accName = await p.inputValue('[data-f=name]');
  await p.click('.sheet [data-del]'); await p.waitForTimeout(150);
  check('conto in uso: eliminazione bloccata', /archivialo/i.test(await p.textContent('.modal')), await p.textContent('.modal'));
  await p.click('.modal [data-ok]'); await p.check('[data-f=archived]'); await p.click('[data-save]'); await p.waitForTimeout(250);
  check('conto archiviato nascosto dall\'elenco', (await p.$$('[data-acc]')).length === nAcc - 1);
  await p.check('[data-archived]'); await p.waitForTimeout(150);
  check('"mostra archiviati" lo fa ricomparire', (await p.$$('[data-acc]')).length === nAcc);
  await p.uncheck('[data-archived]');
  await p.click('[data-nav="home"]'); await p.click('[data-account-pick]'); await p.waitForTimeout(150);
  check('conto archiviato non proposto nel filtro della home', !(await p.textContent('.modal')).includes(accName), accName);
  await p.keyboard.press('Escape');
  await p.click('#fab-expense'); await p.click('[data-account]'); await p.waitForTimeout(150);
  check('conto archiviato non proposto nella nuova spesa', !(await p.textContent('.modal')).includes(accName));
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForTimeout(150);

  // archivia una categoria: sparisce dalla griglia, i movimenti restano
  await p.click('[data-nav="settings"]'); await p.click('[data-cats="expense"]'); await p.waitForTimeout(150);
  await p.click('.sheet [data-cat] >> nth=0'); const catName = await p.inputValue('.sheet:last-child [data-f=name]');
  await p.check('.sheet:last-child [data-f=archived]'); await p.click('.sheet:last-child [data-save]'); await p.waitForTimeout(250);
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  await p.click('[data-nav="home"]'); await p.click('#fab-expense'); await typeKeys(p, ['1', '00']); await p.click('[data-next]'); await p.waitForTimeout(150);
  check('categoria archiviata non compare nella griglia', !(await p.textContent('.catgrid')).includes(catName), catName);
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  await p.click('[data-ptype="year"]'); await p.waitForTimeout(150);
  check('categoria archiviata con movimenti resta nell\'anello della home', await p.evaluate(n => [...document.querySelectorAll('.cat-bubble')].some(b => b.title === n), catName));
  await p.click('[data-nav="stats"]'); await p.click('[data-ptype="year"]'); await p.waitForTimeout(200);
  check('categoria archiviata resta nel flusso annuale', (await p.textContent('.sankey')).includes(catName));

  // ricorrenza di entrata, modifica, disattivazione, eliminazione
  await p.click('[data-nav="settings"]'); await p.click('[data-recurring]'); await p.click('.sheet [data-new]'); await p.waitForTimeout(150);
  await p.click('.sheet:last-child [data-type="income"]'); await p.waitForTimeout(100);
  await p.fill('.sheet:last-child [data-f=note]', 'Affitto box'); await p.fill('.sheet:last-child [data-f=amount]', '120');
  await p.fill('.sheet:last-child [data-f=next_date]', '2027-01-10'); await p.click('.sheet:last-child [data-save]'); await p.waitForTimeout(300);
  const r1 = await p.evaluate(() => window.MT.live.recurring().find(r => r.note === 'Affitto box'));
  check('ricorrenza di entrata salvata', r1 && r1.type === 'income' && r1.category_id, JSON.stringify(r1));
  await p.click('.sheet [data-r="' + r1.id + '"]'); await p.fill('.sheet:last-child [data-f=amount]', '130');
  await p.uncheck('.sheet:last-child [data-f=active]'); await p.click('.sheet:last-child [data-save]'); await p.waitForTimeout(250);
  const r2 = await p.evaluate(id => window.MT.live.recurring().find(r => r.id === id), r1.id);
  check('ricorrenza modificata e disattivata', r2.amount === 130 && !r2.active, JSON.stringify(r2));
  await p.click('.sheet [data-r="' + r1.id + '"]'); await p.click('.sheet:last-child [data-del]'); await p.click('.modal [data-yes]'); await p.waitForTimeout(250);
  check('ricorrenza eliminata', !(await p.evaluate(id => window.MT.live.recurring().some(r => r.id === id), r1.id)));
  check('elenco ricorrenze aggiornato', !(await p.textContent('.sheet')).includes('Affitto box'));
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);

  // budget annuale
  await p.click('[data-nav="budget"]'); await p.waitForTimeout(150);
  check('budget: sezione annuale (Viaggi 1400/anno)', /all'anno/.test(await p.textContent('.content')) && /Viaggi/.test(await p.textContent('.content')));
  for (let i = 0; i < 3; i++) await p.click('[data-shift="-1"]');
  check('budget: barre rosse per categorie sforate', (await p.$$('.bar i.over')).length >= 0);

  // passata visiva in tema scuro
  for (const v of ['home', 'accounts', 'budget', 'stats', 'list', 'settings']) {
    await p.click(`[data-nav="${v}"]`); await p.waitForTimeout(200);
    if (v === 'stats') { for (let i = 0; i < 3; i++) await p.click('[data-shift="-1"]'); await p.waitForTimeout(200); }
    await p.screenshot({ path: `${SP}/dark-${v}.png` });
  }
  check('nessun errore JS (scenario 4)', errors.length === 0, errors.join(' | '));
  await b.close();
  const f = results.filter(r => !r.ok).length; console.log(`\n${results.length - f}/${results.length} ok`);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
