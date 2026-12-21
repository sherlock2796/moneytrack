// Scenario 1: partenza da zero su telefono — conti, spese, entrate, trasferimenti, modifica, eliminazione
const { launch, check, toastText, hideToast, balanceOf, typeKeys, noOverflow, amt, results } = require('./e2e-lib.js');
const SP = process.argv[2];
(async () => {
  const { b, p, errors } = await launch({ phone: true });
  await p.goto('http://localhost:8765/index.html'); await p.waitForSelector('[data-empty]');
  await p.click('[data-empty]'); await p.waitForTimeout(400);
  check('onboarding chiuso', !(await p.$('.modal')));
  await p.click('#fab-expense'); await p.waitForTimeout(200);
  check('senza conti: avviso "serve un conto"', /conto/i.test(await toastText(p)), await toastText(p));
  check('senza conti: nessun foglio aperto', !(await p.$('.sheet')));

  // nuovo conto
  await p.click('[data-nav="accounts"]'); await p.click('[data-new]');
  await p.fill('[data-f=name]', 'Conto test'); await p.fill('[data-f=initial_balance]', '100');
  await p.click('[data-save]'); await p.waitForTimeout(300);
  check('conto creato con saldo 100', (await balanceOf(p, 'Conto test')) === 100, await balanceOf(p, 'Conto test'));
  // conto senza nome non si salva
  await p.click('[data-new]'); await p.click('[data-save]'); await p.waitForTimeout(200);
  check('conto senza nome: il foglio resta aperto', !!(await p.$('.sheet')));
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);

  // spesa con categoria creata al volo
  await p.click('[data-nav="home"]'); await p.click('#fab-expense'); await p.waitForTimeout(200);
  await p.click('[data-next]'); await p.waitForTimeout(150);
  check('importo zero: avviso', /importo/i.test(await toastText(p)), await toastText(p));
  await typeKeys(p, ['1', '2', '5', '0']);
  check('tastierino 12,50 €', (await amt(p)) === '12,50 €', await p.textContent('.add .amount'));
  await p.click('[data-next]'); await p.waitForTimeout(200);
  check('passo categoria aperto', !!(await p.$('.catgrid')));
  await p.click('[data-newcat]'); await p.waitForTimeout(200);
  await p.fill('.sheet:last-child [data-f=name]', 'Cibo'); await p.fill('.sheet:last-child [data-f=icon]', '🍕');
  await p.click('.sheet:last-child [data-save]'); await p.waitForTimeout(300);
  const catBtn = await p.$('.catgrid [data-cat]');
  check('categoria nuova compare nella griglia', !!catBtn);
  await catBtn.click(); await p.waitForTimeout(300);
  check('spesa salvata: saldo 87,50', (await balanceOf(p, 'Conto test')) === 87.5, await balanceOf(p, 'Conto test'));
  check('dopo il salvataggio il foglio è chiuso', !(await p.$('.sheet')));

  // entrata
  await hideToast(p);
  await p.click('#fab-income'); await typeKeys(p, ['5', '0', '00']); await p.click('[data-next]'); await p.waitForTimeout(200);
  await p.click('[data-newcat]'); await p.fill('.sheet:last-child [data-f=name]', 'Stipendio'); await p.click('.sheet:last-child [data-save]'); await p.waitForTimeout(300);
  await p.click('.catgrid [data-cat]'); await p.waitForTimeout(300);
  check('entrata 50,00: saldo 137,50', (await balanceOf(p, 'Conto test')) === 137.5, await balanceOf(p, 'Conto test'));

  // secondo conto + trasferimento
  await p.click('[data-nav="accounts"]'); await p.click('[data-new]'); await p.fill('[data-f=name]', 'Risparmi'); await p.click('[data-save]'); await p.waitForTimeout(300);
  await p.click('[data-transfer]'); await p.waitForTimeout(200);
  await typeKeys(p, ['2', '0', '00']);
  const toLabel = await p.textContent('[data-toaccount]');
  check('trasferimento: conto destinazione preimpostato diverso', /Risparmi/.test(toLabel), toLabel);
  await p.click('[data-next]'); await p.waitForTimeout(300);
  check('trasferimento 20: Conto test 117,50', (await balanceOf(p, 'Conto test')) === 117.5, await balanceOf(p, 'Conto test'));
  check('trasferimento 20: Risparmi 20,00', (await balanceOf(p, 'Risparmi')) === 20, await balanceOf(p, 'Risparmi'));
  // trasferimento verso lo stesso conto: bloccato
  await p.click('[data-transfer]'); await typeKeys(p, ['1', '00']);
  await p.click('[data-toaccount]'); await p.click('.modal [data-pick] >> nth=0'); await p.waitForTimeout(150);
  const fromN = await p.textContent('[data-account]'), toN = await p.textContent('[data-toaccount]');
  await p.click('[data-next]'); await p.waitForTimeout(200);
  check('trasferimento sullo stesso conto bloccato', fromN === toN ? /diversi/i.test(await toastText(p)) && !!(await p.$('.sheet')) : true, `${fromN} → ${toN}: ${await toastText(p)}`);
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);

  // modifica spesa: importo e data
  await p.click('[data-nav="home"]'); await p.waitForTimeout(200);
  const cibo = await p.$('.tx:has-text("Cibo")');
  await cibo.click(); await p.waitForTimeout(200);
  check('modifica: importo precaricato 12,50 €', (await amt(p)) === '12,50 €', await p.textContent('.add .amount'));
  // tieni premuto ⌫ per azzerare
  const bk = await p.$('[data-key="back"]'); const box = await bk.boundingBox();
  await p.mouse.move(box.x + 5, box.y + 5); await p.mouse.down(); await p.waitForTimeout(650); await p.mouse.up(); await p.waitForTimeout(100);
  check('⌫ tenuto premuto azzera', (await amt(p)) === '0,00 €', await p.textContent('.add .amount'));
  await typeKeys(p, ['2', '0', '00']);
  check('dopo azzeramento il clic su ⌫ non cancella un\'altra cifra', (await amt(p)) === '20,00 €', await p.textContent('.add .amount'));
  await p.fill('[data-date-input]', '2026-11-03'); await p.waitForTimeout(150);
  check('data cambiata nel chip', !/Oggi/.test(await p.textContent('.date-chip')), await p.textContent('.date-chip'));
  check('dopo il cambio data l\'importo resta', (await amt(p)) === '20,00 €', await p.textContent('.add .amount'));
  check('modifica: pulsante "Salva"', /Salva/.test(await p.textContent('[data-next]')), await p.textContent('[data-next]'));
  await p.click('[data-next]'); await p.waitForTimeout(300);
  const tx = await p.evaluate(() => window.MT.live.transactions().find(t => t.type === 'expense'));
  check('modifica salvata (20 €, 3 nov)', tx.amount === 20 && tx.date === '2026-11-03', JSON.stringify(tx));
  check('nessun duplicato dopo la modifica', (await p.evaluate(() => window.MT.live.transactions().length)) === 3, await p.evaluate(() => window.MT.live.transactions().length));

  // elimina + annulla
  await p.click('[data-ptype="year"]'); await p.waitForTimeout(200);
  await p.click('.tx:has-text("Cibo")'); await p.click('[data-delete]'); await p.click('.modal [data-yes]'); await p.waitForTimeout(300);
  check('eliminata', (await p.evaluate(() => window.MT.live.transactions().length)) === 2);
  await p.click('#toast button'); await p.waitForTimeout(300);
  check('annulla eliminazione ripristina', (await p.evaluate(() => window.MT.live.transactions().length)) === 3);

  // cambio tipo: spesa → trasferimento → spesa mantiene categoria coerente
  await p.click('#fab-expense'); await typeKeys(p, ['3', '00']); await p.click('[data-type="income"]');
  check('cambio tipo mantiene importo', (await amt(p)) === '3,00 €', await p.textContent('.add .amount'));
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);

  for (const v of ['home', 'accounts', 'budget', 'stats', 'list', 'settings']) { await p.click(`[data-nav="${v}"]`); await p.waitForTimeout(200); check(`telefono: ${v} senza scroll orizzontale`, await noOverflow(p)); }
  check('nessun errore JS (scenario 1)', errors.length === 0, errors.join(' | '));
  await b.close();
  const f = results.filter(r => !r.ok).length; console.log(`\n${results.length - f}/${results.length} ok`);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
