// Statistiche per Mese / Anno: riepilogo, flusso Entrate → Uscite/Risparmio → categorie (Sankey),
// andamento delle spese nel mese, barre mese per mese, storico per categoria
import { live, filterTx, sumBy, spentByCategory, byId } from '../store.js';
import { t } from '../i18n.js';
import { esc, money, num, fmtDate, round2, todayISO, pad, fromISO } from '../format.js';
import { barsSVG, sankeySVG, lineSVG } from '../charts.js';
import { range, shift, label, lastMonths } from '../periods.js';
import { ICON } from '../ui.js';
import { showList } from './list.js';

const ui = { period: { type: 'month', anchor: todayISO() }, category: null };

const monthsOfYear = y => Array.from({ length: 12 }, (_, i) => range({ type: 'month', anchor: `${y}-${pad(i + 1)}-01` }));
const daysIn = iso => { const d = fromISO(iso); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); };

// spesa cumulativa giorno per giorno (fino a uptoDay, poi null)
function cumulative(txs, from, nDays, uptoDay = nDays) {
  const perDay = new Array(nDays).fill(0);
  for (const x of txs) if (x.type === 'expense') { const d = Number(x.date.slice(8, 10)); if (d >= 1 && d <= nDays) perDay[d - 1] += Number(x.amount) || 0; }
  let acc = 0;
  return perDay.map((v, i) => { acc += v; return i < uptoDay ? round2(acc) : null; });
}

export function render(el) {
  const p = ui.period, r = range(p), isYear = p.type === 'year';
  const txs = filterTx({ from: r.from, to: r.to });
  const inc = sumBy(txs, 'income'), exp = sumBy(txs, 'expense'), net = round2(inc - exp);
  const catMap = byId('categories');
  const cats = [...spentByCategory(txs)].filter(([, v]) => v > 0).map(([id, v]) => {
    const c = catMap.get(id);
    return { id, name: `${c?.icon ? c.icon + ' ' : ''}${c?.name || t('category')}`, color: c?.color || '#9e9e9e', value: v };
  }).sort((a, b) => b.value - a.value);

  // mesi per le barre e lo storico: i 12 mesi dell'anno scelto, oppure gli ultimi 12 fino al mese scelto
  const months = isYear ? monthsOfYear(r.from.slice(0, 4)) : lastMonths(12, r.from);
  const groups = months.map(m => { const tx = filterTx({ from: m.from, to: m.to }); return { m, tx, inc: sumBy(tx, 'income'), exp: sumBy(tx, 'expense') }; });
  const active = groups.filter(g => g.tx.length), nActive = Math.max(1, active.length);
  const avgInc = round2(active.reduce((s, g) => s + g.inc, 0) / nActive), avgExp = round2(active.reduce((s, g) => s + g.exp, 0) / nActive);
  const expCats = live.categories('expense').filter(c => !c.archived);
  const catId = ui.category && expCats.some(c => c.id === ui.category) ? ui.category : (cats[0]?.id || expCats[0]?.id || null);
  const catSel = catId ? catMap.get(catId) : null;

  const savedLine = inc > 0 && net >= 0 ? t('saved_pct', { p: Math.round((net / inc) * 100) }) : net < 0 ? t('overspent') : '';
  el.innerHTML = `
    <div class="chips mb">${['month', 'year'].map(k => `<button class="chip ${p.type === k ? 'active' : ''}" data-ptype="${k}">${t(k)}</button>`).join('')}</div>
    <div class="periodbar">
      <button class="iconbtn" data-shift="-1" aria-label="←">${ICON.left}</button>
      <div class="label">${esc(label(p))}</div>
      <button class="iconbtn" data-shift="1" aria-label="→">${ICON.right}</button>
    </div>
    <div class="stat-tiles mb">
      <div class="tile"><div class="v income">${esc(money(inc))}</div><div class="k">${t('incomes')}</div></div>
      <div class="tile"><div class="v expense">${esc(money(exp))}</div><div class="k">${t('expenses')}</div></div>
      <div class="tile"><div class="v ${net >= 0 ? 'income' : 'expense'}">${esc(money(net, { sign: true }))}</div><div class="k">${t('net')}${savedLine ? ` · ${esc(savedLine)}` : ''}</div></div>
    </div>
    <div class="stats-grid">
      <div class="card span-all">
        <h3>${t('cash_flow')}</h3>
        ${inc > 0 || exp > 0 ? `<div class="sankey-wrap" data-chart="sankey"></div><div class="small muted mt">${t('tap_category')}</div>` : `<div class="empty">${t('no_data')}</div>`}
      </div>
      ${isYear ? '' : `<div class="card"><h3>${t('spending_trend')}</h3><div data-chart="trend"></div>
        <div class="legend"><span><i style="background:var(--expense)"></i>${t('this_month')}</span><span><i style="background:var(--text-2)"></i>${t('prev_month')}</span></div>
        <div class="small muted mt" data-trend-note></div></div>`}
      <div class="card">
        <h3>${isYear ? t('month_by_month') : t('monthly_chart')}</h3>
        <div data-chart="bars"></div>
        <div class="legend"><span><i style="background:var(--income)"></i>${t('incomes')}</span><span><i style="background:var(--expense)"></i>${t('expenses')}</span></div>
        <div class="stat-tiles mt">
          <div class="tile"><div class="v income">${esc(money(avgInc))}</div><div class="k">${t('avg_month')} · ${t('incomes')}</div></div>
          <div class="tile"><div class="v expense">${esc(money(avgExp))}</div><div class="k">${t('avg_month')} · ${t('expenses')}</div></div>
          <div class="tile"><div class="v ${avgInc - avgExp >= 0 ? 'income' : 'expense'}">${esc(money(round2(avgInc - avgExp), { sign: true }))}</div><div class="k">${t('avg_month')} · ${t('net')}</div></div>
        </div>
        <div class="small muted mt">${t('tap_month')}</div>
      </div>
      <div class="card">
        <h3>${t('category_history')}</h3>
        <div class="chips mb">${expCats.map(c => `<button class="chip ${c.id === catId ? 'active' : ''}" data-hcat="${c.id}">${esc(c.icon)} ${esc(c.name)}</button>`).join('')}</div>
        <div data-chart="cat"></div>
        ${catSel ? `<div class="small muted mt">${t('avg_month')}: <b>${esc(money(round2(groups.reduce((s, g) => s + (spentByCategory(g.tx).get(catSel.id) || 0), 0) / nActive)))}</b></div>` : ''}
      </div>
    </div>`;

  // i grafici si disegnano alla larghezza reale del contenitore (testo nitido, niente ridimensionamenti)
  const box = k => el.querySelector(`[data-chart="${k}"]`);
  const fmtShort = v => (v >= 1000 ? num(v / 1000, v % 1000 ? (v % 100 ? 2 : 1) : 0) + 'k' : num(v, 0));
  const sk = box('sankey');
  if (sk) sk.innerHTML = sankeySVG({ income: inc, expense: exp, cats }, { width: sk.clientWidth, fmt: v => money(v), lbl: { income: t('incomes'), expense: t('expenses'), savings: t('savings'), fromSavings: t('from_savings') } });
  const bars = box('bars');
  bars.innerHTML = barsSVG(groups.map(g => ({ key: g.m.from, active: !isYear && g.m.from === r.from, label: fmtDate(g.m.from, 'monthShort'), values: [{ v: g.inc, color: 'var(--income)', name: t('incomes') }, { v: g.exp, color: 'var(--expense)', name: t('expenses') }] })), { width: bars.clientWidth, height: 200, fmt: fmtShort });
  const catBox = box('cat');
  catBox.innerHTML = catSel ? barsSVG(groups.map(g => ({ key: g.m.from, active: !isYear && g.m.from === r.from, label: fmtDate(g.m.from, 'monthShort'), values: [{ v: spentByCategory(g.tx).get(catSel.id) || 0, color: catSel.color, name: catSel.name }] })), { width: catBox.clientWidth, height: 180, fmt: fmtShort }) : `<div class="muted small">${t('no_data')}</div>`;
  const trend = box('trend');
  if (trend) {
    const today = todayISO(), n = daysIn(r.from);
    const prev = range(shift(p, -1)), nPrev = daysIn(prev.from), nMax = Math.max(n, nPrev);
    const upto = today < r.from ? 0 : today > r.to ? n : Number(today.slice(8, 10));
    const cur = cumulative(txs, r.from, n, upto), prv = cumulative(filterTx({ from: prev.from, to: prev.to }), prev.from, nPrev);
    const padTo = a => a.concat(new Array(nMax - a.length).fill(null));
    trend.innerHTML = lineSVG([
      { values: padTo(prv), color: 'var(--text-2)', dashed: true, name: t('prev_month') },
      { values: padTo(cur), color: 'var(--expense)', name: t('this_month') },
    ], Array.from({ length: nMax }, (_, i) => String(i + 1)), { width: trend.clientWidth, height: 190, fmt: fmtShort });
    const d = Math.max(1, Math.min(upto || n, nPrev));
    if (upto > 0) el.querySelector('[data-trend-note]').textContent = t('trend_vs', { d, a: money(cur[d - 1] ?? 0), b: money(prv[d - 1] ?? 0) });
  }

  el.querySelectorAll('[data-ptype]').forEach(b => b.onclick = () => { ui.period = { type: b.dataset.ptype, anchor: r.from }; render(el); });
  el.querySelectorAll('[data-shift]').forEach(b => b.onclick = () => { ui.period = shift(ui.period, Number(b.dataset.shift)); render(el); });
  el.querySelectorAll('[data-hcat]').forEach(b => b.onclick = () => { ui.category = b.dataset.hcat; render(el); });
  // tocco su un mese → dettaglio di quel mese
  el.querySelectorAll('.bar-hit').forEach(b => b.addEventListener('click', () => { ui.period = { type: 'month', anchor: b.dataset.key }; render(el); window.scrollTo({ top: 0 }); }));
  // tocco su una categoria del flusso → movimenti di quella categoria nel periodo
  sk?.querySelectorAll('[data-cat]').forEach(x => x.addEventListener('click', () => showList({ type: 'expense', category: x.dataset.cat, from: r.from, to: r.to })));
}
