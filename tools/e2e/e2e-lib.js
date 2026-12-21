// Helper comuni per gli scenari end-to-end (Playwright)
const { chromium, devices } = require('playwright');
const results = [];
process.on('beforeExit', () => { if (results.some(r => !r.ok)) process.exitCode = 1; });
exports.results = results;
exports.check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ' — ' + detail}`); };
exports.launch = async ({ phone = true, locale = 'it-IT', colorScheme = 'light' } = {}) => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ locale, colorScheme, ...(phone ? devices['iPhone 13'] : { viewport: { width: 1400, height: 900 } }), deviceScaleFactor: 1, acceptDownloads: true });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !/supabase|Failed to load resource/i.test(m.text())) errors.push('console: ' + m.text()); });
  return { b, ctx, p, errors };
};
exports.toastText = p => p.evaluate(() => document.getElementById('toast').classList.contains('show') ? document.getElementById('toast').textContent : '');
exports.hideToast = p => p.evaluate(() => document.getElementById('toast').classList.remove('show'));
exports.balanceOf = (p, name) => p.evaluate(n => { const a = window.MT.live.accounts().find(x => x.name === n); return a ? import('/js/store.js').then(m => m.accountBalance(a.id)) : null; }, name);
exports.typeKeys = async (p, ks) => { for (const k of ks) await p.click(`[data-key="${k}"]`); };
exports.noOverflow = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
exports.amt = async p => (await p.textContent('.add .amount')).replace(/\s/g, ' ').trim();
