// Lista transazioni raggruppata per giorno (condivisa da Home e Lista), disegnata a pagine:
// con migliaia di movimenti disegnarli tutti insieme rallenta l'app
import { byId, sumBy } from '../store.js';
import { t } from '../i18n.js';
import { esc, money, fmtDate } from '../format.js';
import { openAdd } from './add.js';

export const TX_PAGE = 200;

// quante righe mostrare: almeno `limit`, senza spezzare l'ultimo giorno a metà
function cut(txs, limit) {
  let n = Math.min(limit, txs.length);
  while (n < txs.length && txs[n].date === txs[n - 1].date) n++;
  return n;
}

export function txListHTML(txs, limit = TX_PAGE) {
  if (!txs.length) return `<div class="empty">${t('no_transactions')}</div>`;
  const accs = byId('accounts'), cats = byId('categories');
  const shown = txs.slice(0, cut(txs, limit));
  const groups = new Map();
  for (const tx of shown) { if (!groups.has(tx.date)) groups.set(tx.date, []); groups.get(tx.date).push(tx); }
  let html = '';
  for (const [date, items] of groups) {
    const exp = sumBy(items, 'expense'), inc = sumBy(items, 'income');
    html += `<div class="tx-day"><span>${esc(fmtDate(date, 'day'))}</span><span>${inc ? `<span class="income">+${esc(money(inc))}</span> ` : ''}${exp ? `<span class="expense">−${esc(money(exp))}</span>` : ''}</span></div>`;
    for (const tx of items) {
      const c = cats.get(tx.category_id), a = accs.get(tx.account_id), to = accs.get(tx.to_account_id);
      const icon = tx.type === 'transfer' ? '↔️' : (c?.icon || '❓');
      const name = tx.type === 'transfer' ? `${esc(a?.name || '?')} → ${esc(to?.name || '?')}` : esc(c?.name || t('category'));
      const meta = [tx.note, tx.type !== 'transfer' ? a?.name : null].filter(Boolean).map(esc).join(' · ');
      const sign = !(Number(tx.amount) > 0) ? '' : tx.type === 'expense' ? '−' : tx.type === 'income' ? '+' : '';
      html += `<div class="tx" data-tx="${tx.id}">
        <div class="ico" style="${c ? `background:${esc(c.color)}22` : ''}">${icon}</div>
        <div class="main"><div class="name">${name}${tx.is_recurring ? `<span class="tag">↻</span>` : ''}</div><div class="meta">${meta}</div></div>
        <div class="amt ${tx.type}">${sign}${esc(money(tx.amount))}</div>
      </div>`;
    }
  }
  const rest = txs.length - shown.length;
  if (rest > 0) html += `<button class="btn block mt" data-more>${t('show_more', { n: Math.min(TX_PAGE, rest) })} <span class="muted small">(${shown.length}/${txs.length})</span></button>`;
  return html;
}

export function bindTxList(container, txs, limit = TX_PAGE) {
  container.querySelectorAll('[data-tx]').forEach(el => el.onclick = () => { const tx = txs.find(x => x.id === el.dataset.tx); if (tx) openAdd({ tx }); });
  const more = container.querySelector('[data-more]');
  if (more) more.onclick = () => {
    const box = more.closest('[data-list]') || container;
    const next = cut(txs, limit) + TX_PAGE;
    box.innerHTML = txListHTML(txs, next); bindTxList(box, txs, next);
  };
}
