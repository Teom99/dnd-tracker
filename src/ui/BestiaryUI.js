// Finestra del Bestiario 2024 (#bestiary-modal): stessa cornice a libro aperto del Libro degli incantesimi
// (classi .sb-*), con id propri 'bx-*'. Stato tutto locale, nessuna scrittura su Firebase: il riquadro
// "Aggiungi allo scontro" lo monta chi ascolta 'dnd:bestiary-detail' dentro #bx-add-slot.
import { addedLog } from '../logic/fog.js';
import { revealFog } from '../views/fog.js';
import { state } from '../utils/state.js';
import { attr as esc } from '../utils/sanitize.js';
import { icon } from './icons.js';
import { MONSTER_TYPES, SIZES, SIZE_LABELS, crLabel, filterMonsters, facetCounts, groupByCr, buildCreatureEntries } from '../logic/bestiary.js';
import { loadMonsterData, allMonsters } from '../utils/monsterData.js';
import { renderStatBlock } from './MonsterSheet.js';
import { showNotification } from './UI.js';

const MOBILE = '(max-width: 720px)';
const LINK = (href, txt) => `<a href="${href}" target="_blank" rel="noopener">${txt}</a>`;
const CC = 'https://creativecommons.org/licenses/by/4.0/', SRD = 'https://www.dndbeyond.com/srd', OPEN5E = 'https://open5e.com';
const ATTRIBUTION = `Contiene materiale del ${LINK(SRD, 'System Reference Document 5.2.1')} di Wizards of the Coast LLC, licenza ${LINK(CC, 'CC-BY-4.0')}, tramite ${LINK(OPEN5E, 'open5e')}.`;

const T = {
  title: 'Bestiario', search: 'Cerca un mostro', searchPh: matchMedia('(hover: hover)').matches ? 'Cerca (premi /)' : 'Cerca', filters: 'Filtri',
  cr: 'Grado di sfida', from: 'Da', to: 'A', types: 'Tipo', sizes: 'Taglia', reset: 'Azzera filtri',
  none: 'Nessun mostro corrisponde', failed: 'Impossibile caricare il bestiario.', retry: 'Riprova',
  loading: 'Apertura del bestiario…', pick: 'Scegli un mostro dalla lista.', back: 'Indietro', close: 'Chiudi',
  addTitle: 'Aggiungi allo scontro', addName: 'Nome', addHp: 'PF', addQty: 'Quantità', addGo: 'Aggiungi allo scontro',
  less: 'Una in meno', more: 'Una in più', addFail: 'Impossibile aggiungere al combattimento.',
  showN: (n) => `Mostra ${n} mostri`, n: (n) => (n === 1 ? '1 mostro' : `${n} mostri`),
};

let _all = [];
let _built = false;
let _filtersBuilt = false;
let _opener = null;
let _sel = null;
let _failed = false;
let _loading = false;
let _pendingKey = null;
let _debounce = null;
let _downOnVeil = false;
const _f = () => ({ q: '', crMin: null, crMax: null, types: new Set(), sizes: new Set() });
let f = _f();

const $ = (id) => document.getElementById(id);
const modal = () => $('bestiary-modal');
const frame = () => modal()?.querySelector('.sb-frame');
const isMobile = () => window.matchMedia(MOBILE).matches;
const filt = () => ({ q: f.q, crMin: f.crMin ?? undefined, crMax: f.crMax ?? undefined, types: [...f.types], sizes: [...f.sizes] });
const sizeName = (s) => SIZE_LABELS[s] || s;
const typeName = (k) => MONSTER_TYPES[k]?.name || k;

function build() {
  modal().innerHTML = `
    <div class="modal-frame sb-frame" data-view="list" data-filters="">
      <div class="sb-pages">
        <div class="sb-page sb-page--left">
          <div class="sb-head">
            <h2 id="bestiary-title" class="sb-title">${icon('dragon', { size: 22 })}<span>${T.title}</span></h2>
            <label class="sb-search">${icon('search', { size: 16 })}<input type="text" id="bx-q" autocomplete="off" spellcheck="false" placeholder="${T.searchPh}" aria-label="${T.search}"></label>
            <button type="button" id="bx-filter-open" class="sb-ribbon sb-filter-open" aria-controls="bx-filters" aria-expanded="false">${icon('filter', { size: 16 })}<span class="lbl"></span></button>
          </div>
          <aside class="sb-filters" id="bx-filters"></aside>
          <section class="sb-list" id="bx-list" aria-label="${T.title}">
            <div class="sb-listbar"><div class="sb-count" id="bx-count" role="status" aria-live="polite"></div></div>
            <div id="bx-rows"></div>
          </section>
        </div>
        <div class="sb-page sb-page--right">
          <div class="sb-tools">
            <button type="button" id="bx-close" class="btn btn--ghost btn--sm btn--icon" aria-label="${T.close}" title="${T.close}">${icon('close')}</button>
          </div>
          <section class="sb-detail" id="bx-detail"></section>
          <footer class="sb-foot">${ATTRIBUTION}</footer>
        </div>
      </div>
    </div>`;
  _built = true;
  buildFilters();
  _filtersBuilt = false;   // scheletro vuoto: i GS veri si costruiscono a dati caricati
}

const chip = (facet, value, label) =>
  `<button type="button" class="sb-chip" data-f="${facet}" data-v="${esc(value)}" aria-pressed="false">${label}<span class="sb-chip-n"></span></button>`;

function buildFilters() {
  _filtersBuilt = _all.length > 0;
  const crs = [...new Set(_all.map((m) => m.cr))].sort((a, b) => a - b);
  const opts = `<option value="">—</option>${crs.map((c) => `<option value="${c}">${esc(crLabel(c))}</option>`).join('')}`;
  const sec = (title, body) => `<section class="sb-fsec"><h3 class="rule-head">${title}</h3><div class="sb-chips">${body}</div></section>`;
  $('bx-filters').innerHTML = `
    <div class="sb-fhead"><h3 class="rule-head">${T.filters}</h3><button type="button" class="btn btn--ghost btn--sm btn--icon" id="bx-filter-close" aria-label="${T.close}" title="${T.close}">${icon('close')}</button></div>
    <section class="sb-fsec"><h3 class="rule-head">${T.cr}</h3>
      <div class="bx-crrange">
        <label>${T.from}<select id="bx-crmin">${opts}</select></label>
        <label>${T.to}<select id="bx-crmax">${opts}</select></label>
      </div></section>
    ${sec(T.types, Object.keys(MONSTER_TYPES).map((k) => chip('types', k, `${icon(MONSTER_TYPES[k].icon, { size: 15 })}${esc(typeName(k))}`)).join(''))}
    ${sec(T.sizes, SIZES.map((k) => chip('sizes', k, esc(sizeName(k)))).join(''))}
    <div class="sb-fact"><button type="button" class="btn btn--sm btn--block" data-act="reset">${T.reset}</button>
      <button type="button" class="btn btn--primary btn--sm btn--block sb-fapply" id="bx-filter-apply"></button></div>`;
}

function setFilters(open) {
  frame().dataset.filters = open ? 'open' : '';
  $('bx-filter-open')?.setAttribute('aria-expanded', String(open));
}

const activeCount = () => f.types.size + f.sizes.size + (f.crMin != null ? 1 : 0) + (f.crMax != null ? 1 : 0);

function syncFilters(visible) {
  const counts = facetCounts(_all, filt());
  modal().querySelectorAll('.sb-chip[data-f]').forEach((b) => {
    const on = f[b.dataset.f].has(b.dataset.v), n = counts[b.dataset.f]?.[b.dataset.v] || 0;
    b.setAttribute('aria-pressed', String(on));
    b.classList.toggle('is-empty', n === 0 && !on);
    // Minuscola: open5e dà i Minuscoli come Piccoli, il conteggio è sempre 0
    if (b.dataset.f === 'sizes') b.hidden = n === 0 && !on;
    b.querySelector('.sb-chip-n').textContent = n;
  });
  const n = activeCount();
  $('bx-filter-open').querySelector('.lbl').textContent = `${T.filters}${n ? ` (${n})` : ''}`;
  $('bx-filter-apply').textContent = T.showN(visible);
  $('bx-filters').querySelector('[data-act="reset"]').disabled = !n && !f.q;
  const mn = $('bx-crmin'), mx = $('bx-crmax');
  mn.value = f.crMin == null ? '' : String(f.crMin);
  mx.value = f.crMax == null ? '' : String(f.crMax);
}

function rowHtml(m) {
  return `<div class="sb-item" data-key="${esc(m.key)}">
  <button type="button" class="sb-row" data-key="${esc(m.key)}" style="--sb-school:var(--c-heading)"${m.key === _sel ? ' aria-current="true"' : ''}>
    <span class="sb-ico">${icon(MONSTER_TYPES[m.type]?.icon || 'monster', { size: 22, title: typeName(m.type) })}</span>
    <span class="sb-name"><span class="sb-nm">${esc(m.name)}</span><span class="sb-sub">${esc(sizeName(m.size))} · ${esc(typeName(m.type))}</span></span>
    <span class="sb-meta"><span class="sb-lv bx-cr">GS ${esc(crLabel(m.cr))}</span></span>
    <span class="sb-flags"></span>
  </button></div>`;
}

function renderList() {
  const list = filterMonsters(_all, filt());
  const rows = $('bx-rows');
  $('bx-count').textContent = _failed ? '' : T.n(list.length);
  if (_failed) rows.innerHTML = `<div class="sb-empty"><p>${T.failed}</p><button type="button" class="btn btn--sm" data-act="retry">${T.retry}</button></div>`;
  else if (!list.length) rows.innerHTML = `<div class="sb-empty"><p>${T.none}</p><button type="button" class="btn btn--sm" data-act="reset">${T.reset}</button></div>`;
  else rows.innerHTML = groupByCr(list).map((g) =>
    `<section class="sb-group"><h3 class="rule-head">GS ${esc(g.label)}<span class="sb-gn">${g.monsters.length}</span></h3>${g.monsters.map(rowHtml).join('')}</section>`).join('');
  syncFilters(list.length);
}

function markCurrent() {
  $('bx-rows').querySelectorAll('.sb-row').forEach((r) => {
    if (r.dataset.key === _sel) r.setAttribute('aria-current', 'true'); else r.removeAttribute('aria-current');
  });
}

function renderDetail() {
  const el = $('bx-detail');
  const m = _all.find((x) => x.key === _sel);
  if (!m) { el.innerHTML = `<div class="sb-placeholder">${icon('dragon', { size: 40 })}<p>${T.pick}</p></div>`; return; }
  el.innerHTML = `
    <button type="button" class="btn btn--sm sb-back" data-act="back">${icon('back', { size: 16 })}<span class="lbl">${T.back}</span></button>
    <article class="sb-article">
      <header class="sb-dhead">
        <span class="sb-ico sb-ico--lg" style="--sb-school:var(--c-heading)">${icon(MONSTER_TYPES[m.type]?.icon || 'monster', { size: 34 })}</span>
        <div><h3 class="sb-dname" id="bx-dname" tabindex="-1">${esc(m.name)}</h3></div>
      </header>
      ${renderStatBlock(m, { showName: false })}
      <div id="bx-add-slot"></div>
    </article>`;
  el.scrollTop = 0;
  document.dispatchEvent(new CustomEvent('dnd:bestiary-detail', { detail: { monsterKey: m.key } }));
}

function selectMonster(key, { focusDetail = false } = {}) {
  _sel = key;
  markCurrent();
  renderDetail();
  if (isMobile()) { frame().dataset.view = 'detail'; $('bx-dname')?.focus({ preventScroll: true }); }
  else if (focusDetail) $('bx-dname')?.focus();
}

export async function open({ monsterKey } = {}) {
  const m = modal();
  if (!m) return;
  if (!_built) { build(); init(); }
  if (state.ui.bestiaryOpen) {
    if (_loading) { if (monsterKey) _pendingKey = monsterKey; return; }
    if (monsterKey && _all.some((x) => x.key === monsterKey)) { setFilters(false); selectMonster(monsterKey); }
    return;
  }
  _opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  state.ui.bestiaryOpen = true;
  m.classList.remove('hidden');
  frame().dataset.view = 'list';
  setFilters(false);
  if (!_all.length) { $('bx-rows').innerHTML = `<div class="sb-empty"><p>${T.loading}</p></div>`; renderDetail(); }
  _loading = true;
  try { await loadMonsterData(); _all = allMonsters(); _failed = false; } catch { _failed = true; }
  _loading = false;
  const pending = _pendingKey; _pendingKey = null;
  if (!state.ui.bestiaryOpen) return;   // chiuso mentre caricava
  if (pending) monsterKey = pending;
  if (!_failed) {
    if (!_filtersBuilt) buildFilters();
    if (monsterKey && !_all.some((x) => x.key === monsterKey)) monsterKey = null;
    if (monsterKey) _sel = monsterKey;
  }
  $('bx-q').value = f.q;
  renderList();
  renderDetail();
  if (_sel && !_failed) {
    $('bx-rows').querySelector(`.sb-row[data-key="${CSS.escape(_sel)}"]`)?.scrollIntoView({ block: 'nearest' });
    if (monsterKey && isMobile()) frame().dataset.view = 'detail';
  }
  const target = monsterKey && isMobile() ? $('bx-dname') : isMobile() ? $('bx-close') : $('bx-q');
  (target || $('bx-close')).focus({ preventScroll: true });
}

export function close() {
  const m = modal();
  if (!m) return;
  if (!state.ui.bestiaryOpen) { m.classList.add('hidden'); return; }
  state.ui.bestiaryOpen = false;
  m.classList.add('hidden');
  _pendingKey = null;
  const o = _opener; _opener = null;
  const visible = (el) => el && document.contains(el) && el.getClientRects().length > 0;
  const back = visible(o) ? o : (visible($('btn-menu')) ? $('btn-menu') : null);
  try { back?.focus({ preventScroll: true }); } catch { /* ignora */ }
}

function resetFilters() {
  f = _f();
  $('bx-q').value = '';
  renderList();
  $('bx-list').scrollTop = 0;
  (isMobile() && frame().dataset.filters === 'open' ? $('bx-filter-apply') : $('bx-q'))?.focus({ preventScroll: true });
}

function onClick(e) {
  const m = modal();
  if (e.target === m) { const ok = _downOnVeil; _downOnVeil = false; if (ok) close(); return; }
  const tgt = e.target.closest('button');
  if (!tgt || !m.contains(tgt)) return;
  if (tgt.id === 'bx-close') { close(); return; }
  if (tgt.id === 'bx-filter-open') {
    const o = frame().dataset.filters !== 'open';
    setFilters(o);
    if (o && isMobile()) $('bx-filter-close').focus();
    return;
  }
  if (tgt.id === 'bx-filter-close' || tgt.id === 'bx-filter-apply') { setFilters(false); $('bx-filter-open').focus(); return; }
  if (tgt.dataset.f) {
    const set = f[tgt.dataset.f];
    if (set.has(tgt.dataset.v)) set.delete(tgt.dataset.v); else set.add(tgt.dataset.v);
    renderList(); $('bx-list').scrollTop = 0; return;
  }
  if (tgt.dataset.act === 'reset') { resetFilters(); return; }
  if (tgt.dataset.act === 'retry') {
    $('bx-rows').innerHTML = `<div class="sb-empty"><p>${T.loading}</p></div>`;
    if (_loading) return;
    _loading = true;
    loadMonsterData().then(() => { _all = allMonsters(); _failed = false; if (!_filtersBuilt) buildFilters(); renderList(); renderDetail(); })
      .catch(() => { _failed = true; renderList(); }).finally(() => { _loading = false; });
    return;
  }
  if (tgt.dataset.act === 'back') { frame().dataset.view = 'list'; $('bx-rows').querySelector('.sb-row[aria-current]')?.focus({ preventScroll: true }); return; }
  if (tgt.classList.contains('sb-row')) selectMonster(tgt.dataset.key);
}

const focusables = () => [...modal().querySelectorAll('button, input, [href], select, textarea, [tabindex]:not([tabindex="-1"])')]
  .filter((el) => !el.disabled && el.getClientRects().length > 0);

function onKey(e) {
  if (!state.ui.bestiaryOpen) return;
  if (document.querySelector('.sheet-dialog')) return;
  const m = modal();
  if (e.key === 'Escape') {
    e.stopPropagation();
    if (e.target?.matches?.('input, textarea, select')) { e.target.blur(); return; }
    if (frame().dataset.filters === 'open') { setFilters(false); $('bx-filter-open').focus(); return; }
    close();
    return;
  }
  if (e.key === 'Tab') {
    const els = focusables();
    if (!els.length) return;
    const first = els[0], last = els[els.length - 1];
    if (!m.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    return;
  }
  if (e.key === '/' && !e.target?.matches?.('input, textarea, select') && !e.ctrlKey && !e.metaKey) {
    e.preventDefault(); setFilters(false); $('bx-q').focus(); $('bx-q').select(); return;
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const rows = [...$('bx-rows').querySelectorAll('.sb-row')];
    if (!rows.length) return;
    const cur = rows.indexOf(document.activeElement);
    if (cur === -1 && document.activeElement !== $('bx-q')) return;
    e.preventDefault();
    const next = cur === -1 ? (e.key === 'ArrowDown' ? 0 : -1) : cur + (e.key === 'ArrowDown' ? 1 : -1);
    if (next < 0) { $('bx-q').focus(); return; }
    rows[Math.min(next, rows.length - 1)].focus();
  }
}

function onInput(e) {
  if (e.target.id !== 'bx-q') return;
  clearTimeout(_debounce);
  _debounce = setTimeout(() => { f.q = $('bx-q').value; renderList(); $('bx-list').scrollTop = 0; }, 120);
}

function onChange(e) {
  if (e.target.id !== 'bx-crmin' && e.target.id !== 'bx-crmax') return;
  const v = e.target.value === '' ? null : Number(e.target.value);
  if (e.target.id === 'bx-crmin') f.crMin = v; else f.crMax = v;
  renderList(); $('bx-list').scrollTop = 0;
}

// Riquadro "Aggiungi allo scontro" (solo master, con una sessione in corso), dentro #bx-add-slot.
function mountAddBox(key) {
  const slot = $('bx-add-slot');
  const m = _all.find((x) => x.key === key);
  if (!slot) return;
  slot.replaceChildren();
  if (!m || !state.session?.isMaster || !(state.session.code && state.snapshot)) return;
  slot.innerHTML = `
    <h3 class="rule-head">${T.addTitle}</h3>
    <div class="bx-add">
      <label class="bx-add-f bx-add-name">${T.addName}<input type="text" id="bx-add-name" autocomplete="off" maxlength="60"></label>
      <label class="bx-add-f">${T.addHp}<input type="number" id="bx-add-hp" min="1" step="1" inputmode="numeric"></label>
      <div class="bx-add-f">${T.addQty}
        <div class="bx-qty">
          <button type="button" class="btn btn--sm btn--icon" data-qty="-1" aria-label="${T.less}" title="${T.less}">−</button>
          <input type="number" id="bx-add-qty" min="1" max="20" step="1" inputmode="numeric" aria-label="${T.addQty}">
          <button type="button" class="btn btn--sm btn--icon" data-qty="1" aria-label="${T.more}" title="${T.more}">+</button>
        </div></div>
      <button type="button" class="btn btn--primary" id="bx-add-go">${T.addGo}</button>
    </div>`;
  const reset = () => { $('bx-add-name').value = m.name; $('bx-add-hp').value = m.hp; $('bx-add-qty').value = 1; };
  reset();
  const qty = $('bx-add-qty');
  const clamp = () => { const n = Math.floor(Number(qty.value)); qty.value = Number.isFinite(n) ? Math.min(20, Math.max(1, n)) : 1; };
  slot.querySelectorAll('[data-qty]').forEach((b) => b.addEventListener('click', () => { clamp(); qty.value = Number(qty.value) + Number(b.dataset.qty); clamp(); }));
  qty.addEventListener('change', clamp);
  const go = $('bx-add-go');
  go.addEventListener('click', async () => {
    if (go.disabled) return;
    go.disabled = true;
    let entries = null;
    try {
      entries = buildCreatureEntries({ monster: m, name: $('bx-add-name').value, hp: $('bx-add-hp').value, qty: qty.value, ownerUid: state.myUid,
        existingNames: Object.values(state.snapshot?.combatants || {}).map((c) => c && c.name) });
      await state.combatantManager.addMany(entries);
      revealFog();
    } catch { entries = null; showNotification(T.addFail, 'error'); }
    if (entries) {
      // l'aggiunta è riuscita: un errore del diario non deve dire il contrario
      const base = $('bx-add-name').value.trim() || m.name;
      const text = entries.length > 1 ? `Il master ha aggiunto ${entries.length} ${base}` : `Il master ha aggiunto ${entries[0].name}`;
      try { await state.session.addLogEvent(addedLog(state.snapshot, text), 'turn'); } catch { /* diario non scritto */ }
      showNotification(text, 'info');
      reset();
    }
    go.disabled = false;
  });
}

export function init() {
  const m = modal();
  if (!m || m._bxBound) return;
  m._bxBound = true;
  m.addEventListener('mousedown', (e) => { _downOnVeil = e.target === m; });
  m.addEventListener('click', onClick);
  m.addEventListener('input', onInput);
  m.addEventListener('change', onChange);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('dnd:bestiary-detail', (e) => mountAddBox(e.detail?.monsterKey));
}
