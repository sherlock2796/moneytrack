// Esegue tutti i test: node tools/e2e/run.js
// Avvia un piccolo server statico sulla cartella del progetto (porta 8765) e lancia, uno dopo l'altro,
// i test unitari (tools/test.html) e gli scenari end-to-end con Playwright (Chromium).
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');
const root = path.resolve(__dirname, '../..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(f).pipe(res);
});
server.on('error', e => { console.error('Porta 8765 occupata?', e.message); process.exit(2); });
// il server gira in questo processo: gli scenari vanno lanciati in modo asincrono, altrimenti non risponderebbe
const run = (file, tmp) => new Promise(res => spawn(process.execPath, [file, tmp], { stdio: 'inherit' }).on('exit', code => res(code)));
server.listen(8765, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moneytrack-e2e-'));
  const only = process.argv[2];
  const files = ['unit.js', ...fs.readdirSync(__dirname).filter(f => /^\d-.*\.js$/.test(f)).sort()].filter(f => !only || f.includes(only));
  const summary = [];
  for (const f of files) {
    console.log(`\n=== ${f}`);
    summary.push([f, (await run(path.join(__dirname, f), tmp)) === 0]);
  }
  server.close();
  console.log('\n=== Riepilogo'); for (const [f, ok] of summary) console.log(`${ok ? 'OK  ' : 'FAIL'} ${f}`);
  process.exit(summary.every(([, ok]) => ok) ? 0 : 1);
});
