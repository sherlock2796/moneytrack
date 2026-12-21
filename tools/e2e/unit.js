// Test unitari: apre tools/test.html e legge il risultato
const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(); const p = await b.newPage();
  p.on('pageerror', e => console.log('ERR', e.message));
  await p.goto('http://localhost:8765/tools/test.html'); await p.waitForFunction(() => window.__result, null, { timeout: 5000 });
  const r = await p.evaluate(() => window.__result); console.log(`unit: ${r.pass} ok, ${r.fail} falliti`); if (r.fail) process.exitCode = 1;
  console.log(await p.evaluate(() => [...document.querySelectorAll('.ko')].map(e => e.textContent).join('\n')));
  await b.close(); })();
