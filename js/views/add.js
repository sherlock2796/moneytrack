// Inserimento / modifica transazione con tastierino "stile bancomat" (le cifre entrano dai centesimi)
import { live, upsert, remove, restore, byId, subscribe } from '../store.js';
import { editCategory } from './categories.js';
import { t } from '../i18n.js';
import { openSheet, openModal, closeLayer, sheetHead, toast, confirm, ICON } from '../ui.js';
import { esc, money, todayISO, fmtDate, atmKey, centsToAmount, amountToCents } from '../format.js';
import { scheduleSync } from '../sync.js';

export function openAdd(opts = {}) {
  const tx = opts.tx || null;
  const accs = live.accounts().filter(a => !a.archived);
  if (!accs.length && !tx) { toast(t('account_required')); return; }
  const s = {
    type: tx?.type || opts.type || 'expense',
    cents: tx ? amountToCents(tx.amount) : '',
    categoryId: tx?.category_id || opts.categoryId || null,
    accountId: tx?.account_id || opts.accountId || accs[0]?.id || null,
    toAccountId: tx?.to_account_id || accs.find(a => a.id !== (opts.accountId || accs[0]?.id))?.id || null,
    date: tx?.date || opts.date || todayISO(),
    note: tx?.note || '',
    isRecurring: !!tx?.is_recurring,
    step: 'keypad',
  };
  const el = openSheet('', { full: true, onClose: () => document.removeEventListener('keydown', onKey) });
  const draw = () => { el.innerHTML = view(s, tx); bind(); };

  function bind() {
    el.querySelector('[data-back]')?.addEventListener('click', () => { s.step = 'keypad'; draw(); });
    el.querySelectorAll('[data-type]').forEach(b => b.onclick = () => { s.type = b.dataset.type; if (s.type !== 'transfer') { const c = byId('categories').get(s.categoryId); if (c && c.type !== s.type) s.categoryId = null; } draw(); });
    el.querySelectorAll('[data-key]').forEach(b => b.onclick = () => { if (b.dataset.held) { delete b.dataset.held; return; } key(b.dataset.key); });
    // tenendo premuto ⌫ si azzera l'importo
    const bk = el.querySelector('[data-key="back"]');
    if (bk) {
      let tm;
      bk.addEventListener('pointerdown', () => { tm = setTimeout(() => { bk.dataset.held = '1'; key('clear'); }, 500); });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => bk.addEventListener(ev, () => clearTimeout(tm)));
    }
    el.querySelector('[data-next]')?.addEventListener('click', next);
    el.querySelector('[data-pickcat]')?.addEventListener('click', () => { s.step = 'category'; draw(); });
    el.querySelector('[data-newcat]')?.addEventListener('click', () => editCategory(null, s.type));
    el.querySelector('[data-account]')?.addEventListener('click', () => pickAccount('accountId'));
    el.querySelector('[data-toaccount]')?.addEventListener('click', () => pickAccount('toAccountId'));
    // l'input data (invisibile) copre tutto il chip: il tocco apre il selettore nativo su ogni piattaforma
    const dateInp = el.querySelector('[data-date-input]');
    dateInp?.addEventListener('change', () => { if (dateInp.value) { s.date = dateInp.value; draw(); } });
    // su desktop (Chrome/Edge/Firefox) il clic sull'input invisibile mette solo il focus sui campi gg/mm/aaaa
    // senza aprire il calendario: lo apriamo esplicitamente con showPicker()
    dateInp?.addEventListener('click', () => {
      if (typeof dateInp.showPicker !== 'function' || !matchMedia('(pointer: fine)').matches) return;
      try { dateInp.showPicker(); } catch { /* già aperto o non consentito */ }
    });
    const note = el.querySelector('[data-note]'); note?.addEventListener('input', () => { s.note = note.value; });
    note?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); next(); } });
    el.querySelector('[data-recurring]')?.addEventListener('change', e => { s.isRecurring = e.target.checked; });
    el.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { s.categoryId = b.dataset.cat; save(); });
    el.querySelector('[data-delete]')?.addEventListener('click', async () => {
      if (!(await confirm(t('confirm_delete'), { okLabel: t('delete'), danger: true }))) return;
      await remove('transactions', tx.id); closeLayer(el); scheduleSync();
      toast(t('deleted'), { action: t('undo'), onAction: () => restore('transactions', tx.id) });
    });
  }

  function key(k) {
    s.cents = atmKey(s.cents, k);
    const amtEl = el.querySelector('.amount'), nx = el.querySelector('[data-next]');
    if (amtEl) { amtEl.textContent = amountText(s.cents); amtEl.classList.toggle('zero', !s.cents); nx.innerHTML = nextLabel(s, tx); }
  }

  // tastiera fisica (PC): cifre, Backspace, Canc = azzera, Invio = avanti
  function onKey(e) {
    if (!el.isConnected || s.step !== 'keypad' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.getElementById('overlay')?.lastElementChild !== el) return; // c'è un popup sopra (es. scelta conto)
    if (e.target.closest?.('input, textarea, select')) return; // si sta scrivendo la nota
    if (/^\d$/.test(e.key)) key(e.key);
    else if (e.key === 'Backspace') key('back');
    else if (e.key === 'Delete') key('clear');
    else if (e.key === 'Enter') next();
    else return;
    e.preventDefault();
  }
  document.addEventListener('keydown', onKey);

  function next() {
    if (!centsToAmount(s.cents)) { toast(t('amount_required')); return; }
    // categoria già scelta (es. toccando una bolla in home, o in modifica): si salva subito, la si può cambiare dal chip
    if (s.type === 'transfer' || s.categoryId) { save(); return; }
    s.step = 'category'; draw();
  }

  function pickAccount(field) {
    const m = openModal(`<div class="title">${t(field === 'accountId' ? (s.type === 'transfer' ? 'from_account' : 'account') : 'to_account')}</div>
      ${accs.map(a => `<div class="list-item" data-pick="${a.id}"><div class="ico">${esc(a.icon)}</div><div class="main"><div class="name">${esc(a.name)}</div></div>${a.id === s[field] ? ICON.check : ''}</div>`).join('')}`);
    m.querySelectorAll('[data-pick]').forEach(x => x.onclick = () => { s[field] = x.dataset.pick; closeLayer(m); draw(); });
  }

  async function save() {
    const v = centsToAmount(s.cents);
    if (!v) { toast(t('amount_required')); s.step = 'keypad'; draw(); return; }
    if (s.type !== 'transfer' && !s.categoryId) { toast(t('category_required')); return; }
    if (s.type === 'transfer' && (!s.toAccountId || s.toAccountId === s.accountId)) { toast(t('same_account')); return; }
    const row = {
      id: tx?.id, type: s.type, amount: v, date: s.date,
      category_id: s.type === 'transfer' ? null : s.categoryId,
      account_id: s.accountId, to_account_id: s.type === 'transfer' ? s.toAccountId : null,
      note: s.note.trim(), is_recurring: s.isRecurring, recurring_id: tx?.recurring_id || null,
    };
    const saved = await upsert('transactions', row);
    closeLayer(el); scheduleSync();
    if (!tx) toast(t('saved'), { action: t('undo'), onAction: () => remove('transactions', saved.id) });
  }

  draw();
  const unsub = subscribe(w => { if (!document.body.contains(el)) { unsub(); return; } if (w === 'data' && s.step === 'category') draw(); });
  return el;
}

function amountText(cents) { return money(centsToAmount(cents)); }
function nextLabel(s, tx) {
  if (s.type === 'transfer' || s.categoryId) return t('save');
  return t('choose_category') + ' →';
}

function view(s, tx) {
  const accs = byId('accounts');
  const cat = s.categoryId ? byId('categories').get(s.categoryId) : null;
  const title = tx ? t('edit_transaction') : t(s.type === 'expense' ? 'new_expense' : s.type === 'income' ? 'new_income' : 'new_transfer');
  const del = tx ? `<button class="iconbtn" data-delete aria-label="${t('delete')}">${ICON.trash}</button>` : '';
  if (s.step === 'category') {
    const cats = live.categories(s.type).filter(c => !c.archived);
    return `<div class="add">
      <div class="sheet-head"><button class="iconbtn" data-back>${ICON.back}</button><div class="title">${t('choose_category')}</div><div class="${s.type}" style="font-weight:700">${esc(money(centsToAmount(s.cents)))}</div></div>
      <div class="catgrid">${cats.map(c => `<button data-cat="${c.id}" class="${c.id === s.categoryId ? 'active' : ''}" style="--c:${esc(c.color)};--c-bg:${esc(c.color)}22"><div class="ico">${esc(c.icon)}</div><div class="nm">${esc(c.name)}</div></button>`).join('')}<button data-newcat style="opacity:.75"><div class="ico" style="background:var(--surface-2);border-style:dashed;border-color:var(--text-2)">＋</div><div class="nm">${t('new_category')}</div></button></div>
      ${cats.length ? '' : `<div class="empty">${t('no_data')}</div>`}
    </div>`;
  }
  const types = ['expense', 'income', 'transfer'].map(k => `<button data-type="${k}" class="${k} ${s.type === k ? 'active' : ''}">${t(k)}</button>`).join('');
  const acc = accs.get(s.accountId), toAcc = accs.get(s.toAccountId);
  const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '00', '0', 'back'];
  return `<div class="add">
    ${sheetHead(title, del)}
    <div class="typebar">${types}</div>
    <div class="amount ${s.type} ${s.cents ? '' : 'zero'}">${esc(amountText(s.cents))}</div>
    <div class="selectors">
      <button class="chip set" data-account>${esc(acc?.icon || '')} ${esc(acc?.name || t('account'))}</button>
      ${s.type === 'transfer' ? `<span class="muted" style="align-self:center">→</span><button class="chip set" data-toaccount>${esc(toAcc?.icon || '')} ${esc(toAcc?.name || t('to_account'))}</button>` : ''}
      <label class="chip set date-chip">${ICON.calendar.replace('<svg', '<svg style="width:16px;height:16px;vertical-align:-3px"')} ${esc(fmtDate(s.date, 'day'))}<input type="date" data-date-input value="${s.date}" max="2099-12-31"></label>
      ${s.type !== 'transfer' && cat ? `<button class="chip set" data-pickcat style="--c:${esc(cat.color)}">${esc(cat.icon)} ${esc(cat.name)} ▾</button>` : ''}
    </div>
    <div class="field"><input data-note placeholder="${t('note_placeholder')}" value="${esc(s.note)}" maxlength="120"></div>
    <label class="row small muted" style="margin-bottom:6px"><input type="checkbox" data-recurring ${s.isRecurring ? 'checked' : ''} style="width:auto"> ${t('recurring_label')}</label>
    <div class="keypad">
      ${keys.map(k => `<button data-key="${k}" class="${k === 'back' ? 'op' : ''}" ${k === 'back' ? `aria-label="${t('delete')}"` : ''}>${k === 'back' ? ICON.backspace : k}</button>`).join('')}
      <button data-next class="ok ${s.type}" style="grid-column: 1 / -1">${nextLabel(s, tx)}</button>
    </div>
  </div>`;
}
