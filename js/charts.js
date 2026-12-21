// Grafici SVG: anello per categoria, barre mensili
import { esc, money, num } from './format.js';

// slices: [{id, value, color}] — ritorna markup svg (senza centro)
export function donutSVG(slices, { size = 300, thickness = 34 } = {}) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  const r = (size - thickness) / 2, cx = size / 2, cy = size / 2;
  const C = 2 * Math.PI * r;
  let acc = 0, parts = '';
  if (total <= 0) {
    parts = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--surface-2)" stroke-width="${thickness}"/>`;
  } else {
    for (const s of slices) {
      if (s.value <= 0) continue;
      const frac = s.value / total;
      const len = frac * C; const gap = slices.length > 1 ? Math.min(3, len * 0.1) : 0;
      const offset = C * 0.25 - acc * C; // parte dalle 12
      parts += `<circle class="donut-slice" data-cat="${esc(s.id)}" cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${esc(s.color)}" stroke-width="${thickness}"
        stroke-dasharray="${Math.max(0, len - gap)} ${C - Math.max(0, len - gap)}" stroke-dashoffset="${offset}"><title>${esc(s.title || '')}</title></circle>`;
      acc += frac;
    }
  }
  return `<svg viewBox="0 0 ${size} ${size}">${parts}</svg>`;
}

// posizioni delle bolle-categoria attorno all'anello (percentuali del contenitore)
export function ringPositions(n, radiusPct = 50) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const ang = -Math.PI / 2 + (i / n) * 2 * Math.PI;
    out.push({ x: 50 + radiusPct * Math.cos(ang), y: 50 + radiusPct * Math.sin(ang) });
  }
  return out;
}

// bars: [{label, values:[{v,color}]}] — barre raggruppate
export function barsSVG(groups, { width = 640, height = 220, fmt = (v) => num(v, 0) } = {}) {
  const padL = 44, padR = 8, padT = 14, padB = 26;
  const W = width - padL - padR, H = height - padT - padB;
  const { max: nice, ticks } = niceScale(Math.max(0, ...groups.flatMap(g => g.values.map(v => v.v))));
  const gw = W / groups.length;
  let s = `<svg class="chart" viewBox="0 0 ${width} ${height}" font-size="11" font-family="inherit">`;
  // griglia
  for (let i = 0; i <= ticks; i++) {
    const y = padT + H - (H * i) / ticks;
    s += `<line x1="${padL}" x2="${width - padR}" y1="${y}" y2="${y}" stroke="var(--line)" stroke-width="1"/>`;
    s += `<text x="${padL - 6}" y="${y + 4}" text-anchor="end" fill="var(--text-2)">${esc(fmt((nice * i) / ticks))}</text>`;
  }
  groups.forEach((g, gi) => {
    const n = g.values.length; const bw = Math.min(22, (gw - 8) / n);
    const x0 = padL + gi * gw + (gw - bw * n) / 2;
    if (g.active) s += `<rect x="${padL + gi * gw + 1}" y="${padT}" width="${gw - 2}" height="${H}" rx="4" fill="var(--surface-2)"/>`;
    g.values.forEach((v, vi) => {
      const h = (v.v / nice) * H; const x = x0 + vi * bw, y = padT + H - h;
      s += `<rect x="${x}" y="${y}" width="${Math.max(1, bw - 2)}" height="${h}" rx="3" fill="${esc(v.color)}"><title>${esc(g.label)}${v.name ? ' · ' + esc(v.name) : ''}: ${esc(money(v.v))}</title></rect>`;
    });
    s += `<text x="${padL + gi * gw + gw / 2}" y="${height - 8}" text-anchor="middle" fill="${g.active ? 'var(--text)' : 'var(--text-2)'}" ${g.active ? 'font-weight="700"' : ''}>${esc(g.label)}</text>`;
    // zona cliccabile per tutto il gruppo (più grande delle barre), con tooltip riepilogativo
    if (g.key) s += `<rect class="bar-hit" data-key="${esc(g.key)}" x="${padL + gi * gw}" y="${padT}" width="${gw}" height="${H + padB}" fill="transparent"><title>${esc([g.label, ...g.values.map(v => `${v.name || ''}${v.name ? ': ' : ''}${money(v.v)}`)].join('\n'))}</title></rect>`;
  });
  return s + '</svg>';
}

// scala "tonda" per l'asse y: passo 1/2/2,5/5 × 10^k, da 3 a 5 tacche (es. 5.000 → 0, 2k, 4k, 6k)
export function niceScale(v, target = 4) {
  if (!(v > 0)) v = 100;                       // nessun dato: asse 0–100 invece di tacche frazionarie
  const raw = Math.max(v / target, 1);         // passo minimo 1 €: le etichette sono senza decimali
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * p).find(x => x >= raw);
  const ticks = Math.max(1, Math.ceil(v / step - 1e-9));
  return { max: step * ticks, step, ticks };
}

// ---- misura del testo (canvas) per posizionare le etichette senza sovrapposizioni ----
let measureCtx = null;
export function textWidth(str, size = 12, weight = 400) {
  try {
    if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
    measureCtx.font = `${weight} ${size}px ${getComputedStyle(document.body).fontFamily}`;
    return measureCtx.measureText(String(str)).width;
  } catch { return String(str).length * size * 0.58; }
}
function fitText(str, size, weight, maxW) {
  if (textWidth(str, size, weight) <= maxW) return str;
  let s = String(str);
  while (s.length > 1 && textWidth(s + '…', size, weight) > maxW) s = s.slice(0, -1);
  return s.trimEnd() + '…';
}

// ---- Sankey: Entrate → Uscite / Risparmio → categorie di spesa ----
// data: { income, expense, cats: [{ id, name, color, value }] (ordinate per valore) }
// lbl:  { income, expense, savings, fromSavings } · fmt: formattazione importi
// Se le uscite superano le entrate, la differenza entra da un nodo "dai risparmi".
export function sankeySVG(data, { width = 360, lbl, fmt = (v) => num(v) } = {}) {
  const income = Math.max(0, data.income || 0), expense = Math.max(0, data.expense || 0);
  const cats = (data.cats || []).filter(c => c.value > 0);
  if (income <= 0 && expense <= 0) return '';
  const W = Math.max(280, Math.round(width));
  const fs = W < 480 ? 11 : 12.5, nodeW = 8, pad = 4, slotMin = Math.round(fs + 6), gap1 = 10, top = 6;
  const savings = Math.max(0, income - expense), deficit = Math.max(0, expense - income);
  const total = Math.max(income, expense);
  const pct = v => (total > 0 ? ` (${Math.round((v / total) * 100)}%)` : '');

  // colonna destra: etichetta "nome importo", larghezza misurata (max ~46% della larghezza)
  const amountW = Math.max(0, ...cats.map(c => textWidth(fmt(c.value), fs, 400)));
  const labelCap = Math.round(W * (W < 480 ? 0.47 : 0.4));
  const rightW = cats.length ? Math.min(labelCap, Math.max(...cats.map(c => textWidth(c.name, fs, 600))) + 6 + amountW) : 0;
  // colonna centrale: etichette a sinistra del nodo (nome / importo su due righe)
  const midNodes = [expense > 0 && { k: 'exp', name: lbl.expense, v: expense }, savings > 0 && { k: 'sav', name: lbl.savings, v: savings }].filter(Boolean);
  const midLabelW = Math.max(...midNodes.map(n => Math.max(textWidth(n.name, fs, 600), textWidth(fmt(n.v), fs, 400)))) + 10;
  const x0 = fs + 8;                                   // spazio per l'etichetta verticale delle entrate
  const x2 = cats.length ? W - rightW - 6 - nodeW : W - nodeW;
  const x1 = cats.length ? Math.max(x0 + nodeW + midLabelW + 8, x0 + (x2 - x0) * 0.42) : x2;

  // scala (px per €): le categorie piccole occupano almeno slotMin; si itera finché tutto sta in H
  const n = cats.length;
  // altezza: proporzionata alla larghezza, e abbastanza alta perché le categorie piccole non schiaccino le grandi
  const H = Math.round(Math.max(200, W * (W < 480 ? 0.7 : 0.42), n * (slotMin + pad) * 1.5));
  let k = (H - (midNodes.length > 1 ? gap1 : 0)) / total;
  for (let i = 0; i < 6 && n; i++) {
    const used = cats.reduce((s, c) => s + Math.max(c.value * k, slotMin), 0) + pad * (n - 1);
    if (used <= H + 0.5) break;
    const big = cats.filter(c => c.value * k >= slotMin);
    const smallN = n - big.length, bigSum = big.reduce((s, c) => s + c.value, 0);
    if (!bigSum) break;
    k = Math.min(k, (H - pad * (n - 1) - smallN * slotMin) / bigSum);
  }
  const hh = v => Math.max(v * k, v > 0 ? 1.5 : 0);

  let links = '', nodes = '', labels = '';
  const band = (xa, ya0, ya1, xb, yb0, yb1, color, op, title, attrs = '') => {
    const mx = (xa + xb) / 2;
    links += `<path class="sk-link" ${attrs} d="M${xa},${ya0} C${mx},${ya0} ${mx},${yb0} ${xb},${yb0} L${xb},${yb1} C${mx},${yb1} ${mx},${ya1} ${xa},${ya1} Z" fill="${esc(color)}" fill-opacity="${op}"><title>${esc(title)}</title></path>`;
  };
  const node = (x, y, h, color, title, attrs = '') => {
    nodes += `<rect class="sk-node" ${attrs} x="${x}" y="${y}" width="${nodeW}" height="${Math.max(h, 1.5)}" rx="2" fill="${esc(color)}"><title>${esc(title)}</title></rect>`;
  };
  const pill = (xRight, yc, lines) => { // etichetta con sfondo, allineata a destra
    const lh = fs + 3, w = Math.max(...lines.map(l => textWidth(l.t, fs, l.w))) + 8, h = lines.length * lh + 4;
    labels += `<rect x="${xRight - w}" y="${yc - h / 2}" width="${w}" height="${h}" rx="5" fill="var(--surface)" fill-opacity=".88"/>`;
    lines.forEach((l, i) => { labels += `<text x="${xRight - 4}" y="${yc - h / 2 + 2 + lh * (i + 0.5)}" dy=".35em" text-anchor="end" font-weight="${l.w}" fill="${l.muted ? 'var(--text-2)' : 'var(--text)'}">${esc(l.t)}</text>`; });
  };
  const vLabel = (x, y, h, name, v) => { // etichetta verticale a sinistra del nodo
    const full = `${name} · ${fmt(v)}`;
    const txt = textWidth(full, fs, 600) <= h - 4 ? full : textWidth(name, fs, 600) <= h - 4 ? name : '';
    if (txt) labels += `<text transform="translate(${x - 5},${y + h / 2}) rotate(-90)" text-anchor="middle" font-weight="600" fill="var(--text)">${esc(txt)}</text>`;
  };

  // colonna 0: entrate (+ eventuale "dai risparmi")
  const yInc = top, hInc = hh(income);
  const yDef = top + (income > 0 ? hInc + gap1 : 0), hDef = hh(deficit);
  if (income > 0) { node(x0, yInc, hInc, 'var(--income)', `${lbl.income}: ${fmt(income)}`); vLabel(x0, yInc, hInc, lbl.income, income); }
  if (deficit > 0) { node(x0, yDef, hDef, 'var(--transfer)', `${lbl.fromSavings}: ${fmt(deficit)}`); vLabel(x0, yDef, hDef, lbl.fromSavings, deficit); }
  // colonna 1: uscite e risparmio
  const yExp = top, hExp = hh(expense);
  const ySav = top + (expense > 0 ? hExp + gap1 : 0), hSav = hh(savings);
  if (expense > 0) {
    const fromInc = Math.min(income, expense);
    if (fromInc > 0) band(x0 + nodeW, yInc, yInc + hh(fromInc), x1, yExp, yExp + hh(fromInc), 'var(--expense)', 0.16, `${lbl.income} → ${lbl.expense}: ${fmt(fromInc)}`);
    if (deficit > 0) band(x0 + nodeW, yDef, yDef + hDef, x1, yExp + hh(fromInc), yExp + hExp, 'var(--transfer)', 0.22, `${lbl.fromSavings} → ${lbl.expense}: ${fmt(deficit)}`);
    node(x1, yExp, hExp, 'var(--expense)', `${lbl.expense}: ${fmt(expense)}${pct(expense)}`);
  }
  if (savings > 0) {
    band(x0 + nodeW, yInc + hh(expense), yInc + hInc, x1, ySav, ySav + hSav, 'var(--primary)', 0.16, `${lbl.income} → ${lbl.savings}: ${fmt(savings)}`);
    node(x1, ySav, hSav, 'var(--primary)', `${lbl.savings}: ${fmt(savings)}${pct(savings)}`);
  }
  // colonna 2: categorie (slot minimo per l'etichetta, nodo centrato nello slot)
  let cy = top, sy = yExp;
  for (const c of cats) {
    const h = hh(c.value), slot = Math.max(h, slotMin), ny = cy + (slot - h) / 2;
    const title = `${c.name}: ${fmt(c.value)}${expense > 0 ? ` (${Math.round((c.value / expense) * 100)}%)` : ''}`;
    const attrs = `data-cat="${esc(c.id)}"`;
    band(x1 + nodeW, sy, sy + h, x2, ny, ny + h, c.color, 0.42, title, attrs);
    node(x2, ny, h, c.color, title, attrs);
    const amt = fmt(c.value), name = fitText(c.name, fs, 600, rightW - 6 - textWidth(amt, fs, 400));
    labels += `<text class="sk-label" ${attrs} x="${x2 + nodeW + 6}" y="${cy + slot / 2}" dy=".35em"><tspan font-weight="600" fill="var(--text)">${esc(name)}</tspan><tspan fill="var(--text-2)" dx="6">${esc(amt)}</tspan><title>${esc(title)}</title></text>`;
    sy += h; cy += slot + pad;
  }
  // etichette della colonna centrale (sopra le bande)
  if (expense > 0) pill(x1 - 4, yExp + hExp / 2, hExp >= 2 * fs + 12 ? [{ t: lbl.expense, w: 600 }, { t: fmt(expense), w: 400, muted: true }] : [{ t: `${lbl.expense} ${fmt(expense)}`, w: 600 }]);
  if (savings > 0) pill(x1 - 4, ySav + hSav / 2, hSav >= 2 * fs + 12 ? [{ t: lbl.savings, w: 600 }, { t: fmt(savings), w: 400, muted: true }] : [{ t: `${lbl.savings} ${fmt(savings)}`, w: 600 }]);

  const Htot = Math.ceil(Math.max(cy - pad, yDef + (deficit > 0 ? hDef : 0), ySav + hSav, yInc + hInc) + top);
  return `<svg class="chart sankey" viewBox="0 0 ${W} ${Htot}" width="${W}" height="${Htot}" font-size="${fs}" font-family="inherit">${links}${nodes}${labels}</svg>`;
}

// ---- linee cumulative (es. spesa progressiva del mese vs mese precedente) ----
// series: [{ values: [n|null…], color, dashed, name }] · xLabels: etichette asse x (stessa lunghezza)
export function lineSVG(series, xLabels, { width = 360, height = 200, fmt = (v) => num(v, 0), tipFmt = (v) => money(v) } = {}) {
  const W = Math.max(260, Math.round(width)), Hh = height;
  const padL = 46, padR = 10, padT = 10, padB = 22;
  const iw = W - padL - padR, ih = Hh - padT - padB, n = xLabels.length;
  const { max, ticks } = niceScale(Math.max(0, ...series.flatMap(s => s.values.filter(v => v != null))));
  const X = i => padL + (n > 1 ? (iw * i) / (n - 1) : iw / 2), Y = v => padT + ih - (v / max) * ih;
  let s = `<svg class="chart" viewBox="0 0 ${W} ${Hh}" font-size="11" font-family="inherit">`;
  for (let i = 0; i <= ticks; i++) {
    const y = padT + ih - (ih * i) / ticks;
    s += `<line x1="${padL}" x2="${W - padR}" y1="${y}" y2="${y}" stroke="var(--line)" stroke-width="1"/><text x="${padL - 6}" y="${y + 4}" text-anchor="end" fill="var(--text-2)">${esc(fmt((max * i) / ticks))}</text>`;
  }
  const step = Math.max(1, Math.ceil(n / 7));
  xLabels.forEach((l, i) => { if (i % step === 0 || i === n - 1) s += `<text x="${X(i)}" y="${Hh - 6}" text-anchor="middle" fill="var(--text-2)">${esc(l)}</text>`; });
  for (const se of series) {
    const pts = se.values.map((v, i) => (v == null ? null : `${X(i).toFixed(1)},${Y(v).toFixed(1)}`)).filter(Boolean);
    if (pts.length) s += `<polyline points="${pts.join(' ')}" fill="none" stroke="${esc(se.color)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" ${se.dashed ? 'stroke-dasharray="5 4" opacity=".75"' : ''}/>`;
    const last = se.values.map((v, i) => [v, i]).filter(([v]) => v != null).pop();
    if (last && !se.dashed) s += `<circle cx="${X(last[1])}" cy="${Y(last[0])}" r="4" fill="${esc(se.color)}" stroke="var(--surface)" stroke-width="2"/>`;
  }
  // zone di hover per giorno: tooltip con i valori di tutte le serie
  const cw = n > 1 ? iw / (n - 1) : iw;
  xLabels.forEach((l, i) => {
    const tip = [l, ...series.filter(se => se.values[i] != null).map(se => `${se.name}: ${tipFmt(se.values[i])}`)].join('\n');
    s += `<rect class="hit" x="${X(i) - cw / 2}" y="${padT}" width="${cw}" height="${ih}" fill="transparent"><title>${esc(tip)}</title></rect>`;
  });
  return s + '</svg>';
}
