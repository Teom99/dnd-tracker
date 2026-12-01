// Finestra del Libro degli incantesimi (sola consultazione). Vive su <body> (#spellbook-modal),
// così si apre sia dal combattimento sia dalla scheda. Stato di interfaccia tutto locale:
// nessuna scrittura Firebase e nessun ridisegno dal listener di sessione.
import { state } from '../utils/state.js';
import { icon } from './icons.js';
import {
  SCHOOLS, CLASSES, CAST_TYPES, levelLabel, spellName, otherName, filterSpells, facetCounts,
  groupSpells, sanitizeCustomSpell, textFor, formatDesc,
} from '../logic/spellBook.js';

const PREFS_KEY = 'dnd-spellbook';
const MOBILE = '(max-width: 720px)';
const ATTRIBUTION = 'Contiene materiale del System Reference Document 5.2.1 di Wizards of the Coast LLC, licenza CC-BY-4.0';

const T = {
  it: {
    title: 'Libro degli incantesimi', search: 'Cerca un incantesimo', searchPh: 'Cerca (premi /)',
    filters: 'Filtri', cls: 'Classe', lvl: 'Livello', sch: 'Scuola', cast: 'Tempo di lancio', props: 'Proprietà',
    conc: 'Concentrazione', rit: 'Rituale', group: 'Raggruppa per', reset: 'Azzera filtri',
    gLevel: 'Livello', gSchool: 'Scuola', gClass: 'Classe', gNone: 'Nessuno',
    none: 'Nessun incantesimo corrisponde', failed: 'Impossibile caricare il libro.', retry: 'Riprova',
    loading: 'Apertura del libro…', pick: 'Scegli un incantesimo dalla lista.', back: 'Indietro', close: 'Chiudi',
    showN: (n) => `Mostra ${n} incantesimi`, n: (n) => (n === 1 ? '1 incantesimo' : `${n} incantesimi`),
    castTime: 'Tempo di lancio', range: 'Gittata', comps: 'Componenti', dur: 'Durata', save: 'Tiro salvezza',
    attack: 'Attacco', damage: 'Tipi di danno', atkVal: 'Tiro per colpire', higher: 'Ai livelli superiori',
    cantripUp: 'Trucchetto potenziato', textIn: 'Testo in inglese', lang: 'Lingua',
    ritual: 'Rituale', concentration: 'Concentrazione',
    abil: { str: 'Forza', dex: 'Destrezza', con: 'Costituzione', int: 'Intelligenza', wis: 'Saggezza', cha: 'Carisma' },
    dmg: { acid: 'acido', bludgeoning: 'contundente', cold: 'freddo', fire: 'fuoco', force: 'forza', lightning: 'fulmine', necrotic: 'necrotico', piercing: 'perforante', poison: 'veleno', psychic: 'psichico', radiant: 'radioso', slashing: 'tagliente', thunder: 'tuono' },
    subtitle: (sch, lvl) => (lvl === 0 ? `Trucchetto di ${sch.toLowerCase()}` : `${sch} di ${lvl}° livello`),
    levelShort: (l) => (l === 0 ? 'Trucc.' : `${l}°`),
  },
  en: {
    title: 'Spell Book', search: 'Search a spell', searchPh: 'Search (press /)',
    filters: 'Filters', cls: 'Class', lvl: 'Level', sch: 'School', cast: 'Casting time', props: 'Properties',
    conc: 'Concentration', rit: 'Ritual', group: 'Group by', reset: 'Clear filters',
    gLevel: 'Level', gSchool: 'School', gClass: 'Class', gNone: 'None',
    none: 'No spell matches', failed: 'The book could not be loaded.', retry: 'Retry',
    loading: 'Opening the book…', pick: 'Choose a spell from the list.', back: 'Back', close: 'Close',
    showN: (n) => `Show ${n} spells`, n: (n) => (n === 1 ? '1 spell' : `${n} spells`),
    castTime: 'Casting time', range: 'Range', comps: 'Components', dur: 'Duration', save: 'Saving throw',
    attack: 'Attack', damage: 'Damage types', atkVal: 'Attack roll', higher: 'At Higher Levels',
    cantripUp: 'Cantrip Upgrade', textIn: 'Text in Italian', lang: 'Language',
    ritual: 'Ritual', concentration: 'Concentration',
    abil: { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' },
    dmg: { acid: 'acid', bludgeoning: 'bludgeoning', cold: 'cold', fire: 'fire', force: 'force', lightning: 'lightning', necrotic: 'necrotic', piercing: 'piercing', poison: 'poison', psychic: 'psychic', radiant: 'radiant', slashing: 'slashing', thunder: 'thunder' },
    subtitle: (sch, lvl) => (lvl === 0 ? `${sch} cantrip` : `Level ${lvl} ${sch}`),
    levelShort: (l) => (l === 0 ? 'Cantrip' : `Lv ${l}`),
  },
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let _data = null;       // promise del JSON (in cache)
let _all = [];          // incantesimi SRD + personali
let _built = false;
let _opener = null;
let _lang = 'it';
let _groupBy = 'level';
let _sel = null;        // chiave del dettaglio aperto
let _failed = false;
let _debounce = null;
const _f = () => ({ q: '', classes: new Set(), levels: new Set(), schools: new Set(), castTypes: new Set(), conc: false, ritual: false });
let f = _f();

const $ = (id) => document.getElementById(id);
const modal = () => $('spellbook-modal');
const isMobile = () => window.matchMedia(MOBILE).matches;
const t = () => T[_lang];

function readPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    if (p.lang === 'en' || p.lang === 'it') _lang = p.lang;
    if (['level', 'school', 'class', 'none'].includes(p.groupBy)) _groupBy = p.groupBy;
  } catch { /* storage assente o JSON rotto: restano i default */ }
}
function savePrefs() {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify({ lang: _lang, groupBy: _groupBy })); } catch { /* ignora */ }
}

function loadData() {
  if (!_data) {
    _data = fetch(new URL('../../data/spells-2024.json', import.meta.url))
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((j) => j.spells)
      .catch((e) => { _data = null; throw e; });
  }
  return _data;
}

function mergeAll(base) {
  const custom = Object.entries(state.customSpells || {}).map(([id, r]) => sanitizeCustomSpell(id, r)).filter(Boolean);
  _all = [...base, ...custom];
}

// ── struttura (una volta) ────────────────────────────────────────────────

function build() {
  const m = modal();
  m.innerHTML = `
    <div class="modal-frame sb-frame" data-view="list" data-filters="">
      <header class="sb-head rule-double">
        <h2 id="spellbook-title" class="sb-title">${icon('spellbook', { size: 22 })}<span id="sb-title-text"></span></h2>
        <label class="sb-search">${icon('search', { size: 16 })}<input type="text" id="sb-q" autocomplete="off" spellcheck="false"></label>
        <div class="sb-lang" role="group" id="sb-lang">
          <button type="button" data-lang="it" aria-pressed="false">IT</button>
          <button type="button" data-lang="en" aria-pressed="false">EN</button>
        </div>
        <button type="button" id="sb-filter-open" class="btn btn--sm sb-filter-open" aria-controls="sb-filters">${icon('filter', { size: 16 })}<span class="lbl"></span></button>
        <button type="button" id="sb-close" class="btn btn--ghost btn--sm btn--icon">${icon('close')}</button>
      </header>
      <div class="sb-body">
        <aside class="sb-filters" id="sb-filters"></aside>
        <section class="sb-list" id="sb-list" aria-label="Incantesimi">
          <div class="sb-count" id="sb-count" role="status" aria-live="polite"></div>
          <div id="sb-rows"></div>
        </section>
        <section class="sb-detail" id="sb-detail"></section>
      </div>
      <footer class="sb-foot rule-double--top">${esc(ATTRIBUTION)}</footer>
    </div>`;
  _built = true;
  buildFilters();
  applyLang();
}

const chip = (facet, value, label, extra = '') =>
  `<button type="button" class="sb-chip" data-f="${facet}" data-v="${esc(value)}" aria-pressed="false"${extra}>${label}<span class="sb-chip-n"></span></button>`;

function buildFilters() {
  const L = _lang, tt = t();
  const sec = (title, body) => `<section class="sb-fsec"><h3 class="rule-head">${title}</h3><div class="sb-chips">${body}</div></section>`;
  $('sb-filters').innerHTML = `
    <div class="sb-fhead"><h3 class="rule-head">${tt.filters}</h3><button type="button" class="btn btn--ghost btn--sm btn--icon" id="sb-filter-close" aria-label="${tt.close}" title="${tt.close}">${icon('close')}</button></div>
    <div class="sb-fslot" id="sb-fav-slot" hidden></div>
    ${sec(tt.cls, Object.keys(CLASSES).map((k) => chip('classes', k, esc(CLASSES[k][L]))).join(''))}
    ${sec(tt.lvl, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => chip('levels', n, n === 0 ? esc(levelLabel(0, L)) : String(n))).join(''))}
    ${sec(tt.sch, Object.keys(SCHOOLS).map((k) => chip('schools', k, `${icon('sch-' + k, { size: 15 })}${esc(SCHOOLS[k][L])}`, ` style="--sb-school:${SCHOOLS[k].color}"`)).join(''))}
    ${sec(tt.cast, Object.keys(CAST_TYPES).map((k) => chip('castTypes', k, esc(CAST_TYPES[k][L]))).join(''))}
    ${sec(tt.props, chip('flag', 'conc', `${icon('concentration', { size: 15 })}${tt.conc}`) + chip('flag', 'ritual', `${icon('ritual', { size: 15 })}${tt.rit}`))}
    <section class="sb-fsec"><h3 class="rule-head">${tt.group}</h3>
      <div class="sb-seg" role="group" aria-label="${tt.group}">
        ${[['level', tt.gLevel], ['school', tt.gSchool], ['class', tt.gClass], ['none', tt.gNone]].map(([v, l]) => `<button type="button" data-group="${v}" aria-pressed="false">${l}</button>`).join('')}
      </div></section>
    <div class="sb-fact"><button type="button" class="btn btn--sm btn--block" data-act="reset">${tt.reset}</button>
      <button type="button" class="btn btn--primary btn--sm btn--block sb-fapply" id="sb-filter-apply"></button></div>`;
}

function applyLang() {
  const tt = t();
  $('sb-title-text').textContent = tt.title;
  const q = $('sb-q');
  q.placeholder = tt.searchPh; q.setAttribute('aria-label', tt.search);
  $('sb-lang').setAttribute('aria-label', tt.lang);
  $('sb-lang').querySelectorAll('[data-lang]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === _lang)));
  const close = $('sb-close'); close.setAttribute('aria-label', tt.close); close.title = tt.close;
  $('sb-list').setAttribute('aria-label', tt.title);
}

// ── filtri ───────────────────────────────────────────────────────────────

function activeCount() {
  return f.classes.size + f.levels.size + f.schools.size + f.castTypes.size + (f.conc ? 1 : 0) + (f.ritual ? 1 : 0);
}

function syncFilters(visibleCount) {
  const counts = facetCounts(_all, f, {});
  const flagCount = (k) => filterSpells(_all, { ...f, [k]: true }, {}).length;
  $('sb-filters').querySelectorAll('.sb-chip').forEach((b) => {
    const facet = b.dataset.f, v = b.dataset.v;
    let on, n;
    if (facet === 'flag') { on = f[v]; n = flagCount(v); }
    else {
      const key = facet === 'levels' ? Number(v) : v;
      on = f[facet].has(key); n = counts[facet]?.[key] || 0;
    }
    b.setAttribute('aria-pressed', String(on));
    b.classList.toggle('is-empty', n === 0 && !on);
    b.querySelector('.sb-chip-n').textContent = n;
  });
  $('sb-filters').querySelectorAll('[data-group]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.group === _groupBy)));
  const tt = t(), n = activeCount();
  const fo = $('sb-filter-open');
  fo.querySelector('.lbl').textContent = `${tt.filters}${n ? ` (${n})` : ''}`;
  $('sb-filter-apply').textContent = tt.showN(visibleCount);
  $('sb-filters').querySelector('[data-act="reset"]').disabled = !n && !f.q;
}

// ── lista ────────────────────────────────────────────────────────────────

function castShort(s) {
  return s.castType === 'other' ? (s[_lang]?.castingTime || s[_lang === 'it' ? 'en' : 'it']?.castingTime || CAST_TYPES.other[_lang]) : CAST_TYPES[s.castType]?.[_lang] || '';
}

function rowHtml(s) {
  const tt = t(), sch = SCHOOLS[s.school];
  const sub = otherName(s, _lang);
  const flags = (s.concentration ? `<span class="sb-flag">${icon('concentration', { size: 15, title: tt.concentration })}</span>` : '')
    + (s.ritual ? `<span class="sb-flag">${icon('ritual', { size: 15, title: tt.ritual })}</span>` : '');
  return `<button type="button" class="sb-row" data-key="${esc(s.key)}" style="--sb-school:${sch?.color || 'currentColor'}"${s.key === _sel ? ' aria-current="true"' : ''}>
    <span class="sb-ico">${sch ? icon('sch-' + s.school, { size: 22 }) : ''}</span>
    <span class="sb-name"><span class="sb-nm">${esc(spellName(s, _lang))}</span>${sub ? `<span class="sb-sub">${esc(sub)}</span>` : ''}</span>
    <span class="sb-meta"><span class="sb-lv">${esc(tt.levelShort(s.level))}</span><span class="sb-ct">${esc(castShort(s))}</span></span>
    <span class="sb-flags">${flags}</span>
  </button>`;
}

function renderList() {
  const tt = t();
  const list = filterSpells(_all, f, {});
  const rows = $('sb-rows');
  $('sb-count').textContent = _failed ? '' : tt.n(list.length);
  if (_failed) {
    rows.innerHTML = `<div class="sb-empty"><p>${tt.failed}</p><button type="button" class="btn btn--sm" data-act="retry">${tt.retry}</button></div>`;
  } else if (!list.length) {
    rows.innerHTML = `<div class="sb-empty"><p>${tt.none}</p><button type="button" class="btn btn--sm" data-act="reset">${tt.reset}</button></div>`;
  } else {
    rows.innerHTML = groupSpells(list, _groupBy, _lang).map((g) =>
      `<section class="sb-group">${g.label ? `<h3 class="rule-head">${esc(g.label)}<span class="sb-gn">${g.spells.length}</span></h3>` : ''}${g.spells.map(rowHtml).join('')}</section>`).join('');
  }
  syncFilters(list.length);
}

function markCurrent() {
  $('sb-rows').querySelectorAll('.sb-row').forEach((r) => {
    if (r.dataset.key === _sel) r.setAttribute('aria-current', 'true'); else r.removeAttribute('aria-current');
  });
}

// ── dettaglio ────────────────────────────────────────────────────────────

function renderDetail() {
  const el = $('sb-detail'), tt = t();
  const s = _all.find((x) => x.key === _sel);
  if (!s) { el.innerHTML = `<div class="sb-placeholder">${icon('spellbook', { size: 40 })}<p>${tt.pick}</p></div>`; return; }
  const sch = SCHOOLS[s.school];
  const tx = textFor(s, _lang);
  const L = s[_lang], O = s[_lang === 'it' ? 'en' : 'it'];
  const pick = (k) => L?.[k] || O?.[k] || '';
  const sub = otherName(s, _lang);
  const classes = (s.classes || []).map((c) => CLASSES[c]?.[_lang] || c).sort((a, b) => a.localeCompare(b, _lang)).join(', ');
  const comps = [s.components?.v && 'V', s.components?.s && 'S', s.components?.m && 'M'].filter(Boolean).join(', ');
  const mat = pick('material');
  const stat = (label, val) => (val ? `<div class="sb-stat"><dt>${esc(label)}</dt><dd>${val}</dd></div>` : '');
  const saveVal = s.save ? esc(tt.abil[s.save] || s.save) : '';
  const dmg = (s.damageTypes || []).map((d) => esc(tt.dmg[d] || d)).join(', ');
  const desc = tx.lang === _lang ? s[_lang]?.desc : s[tx.lang]?.desc;
  const higher = s[tx.lang]?.higher || s[tx.lang === 'it' ? 'en' : 'it']?.higher || '';
  el.innerHTML = `
    <button type="button" class="btn btn--sm sb-back" data-act="back">${icon('back', { size: 16 })}<span class="lbl">${tt.back}</span></button>
    <article class="sb-article" style="--sb-school:${sch?.color || 'currentColor'}">
      <header class="sb-dhead">
        <span class="sb-ico sb-ico--lg">${sch ? icon('sch-' + s.school, { size: 34 }) : ''}</span>
        <div><h3 class="sb-dname" id="sb-dname" tabindex="-1">${esc(spellName(s, _lang))}</h3>
          ${sub ? `<div class="sb-dsub">${esc(sub)}</div>` : ''}</div>
      </header>
      <p class="sb-kind">${esc(tt.subtitle(sch?.[_lang] || s.school, s.level))}${classes ? ` · ${esc(classes)}` : ''}</p>
      <div class="sb-tags">
        ${s.concentration ? `<span class="sb-tag">${icon('concentration', { size: 14 })}${tt.concentration}</span>` : ''}
        ${s.ritual ? `<span class="sb-tag">${icon('ritual', { size: 14 })}${tt.ritual}</span>` : ''}
        ${tx.fallback ? `<span class="sb-tag sb-tag--note">${tt.textIn}</span>` : ''}
      </div>
      <dl class="sb-stats">
        ${stat(tt.castTime, esc(pick('castingTime')))}
        ${stat(tt.range, esc(pick('range')))}
        ${stat(tt.comps, esc(comps) + (mat ? ` <span class="sb-mat">(${esc(mat)})</span>` : ''))}
        ${stat(tt.dur, esc(pick('duration')))}
        ${stat(s.save ? tt.save : tt.attack, s.save ? saveVal : (s.attack ? tt.atkVal : ''))}
        ${stat(tt.damage, dmg)}
      </dl>
      <div class="sb-desc">${formatDesc(desc || '')}</div>
      ${higher ? `<h4 class="rule-head sb-hh">${s.level === 0 ? tt.cantripUp : tt.higher}</h4><div class="sb-desc">${formatDesc(higher)}</div>` : ''}
    </article>`;
  el.scrollTop = 0;
}

function selectSpell(key, { focusDetail = false } = {}) {
  _sel = key;
  markCurrent();
  renderDetail();
  const fr = $('sb-detail').closest('.sb-frame');
  if (isMobile()) { fr.dataset.view = 'detail'; $('sb-dname')?.focus({ preventScroll: true }); }
  else if (focusDetail) $('sb-dname')?.focus();
}

// ── apertura / chiusura ──────────────────────────────────────────────────

function frame() { return modal()?.querySelector('.sb-frame'); }

export async function open({ spellKey, from } = {}) {
  const m = modal();
  if (!m) return;
  if (!_built) { readPrefs(); build(); init(); }
  if (state.ui.spellbookOpen) { if (spellKey && _all.some((s) => s.key === spellKey)) selectSpell(spellKey); return; }
  _opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  state.ui.spellbookOpen = true;
  m.dataset.from = from || '';
  m.classList.remove('hidden');
  frame().dataset.view = 'list';
  frame().dataset.filters = '';
  if (!_all.length) { $('sb-rows').innerHTML = `<div class="sb-empty"><p>${t().loading}</p></div>`; renderDetail(); }
  try {
    const base = await loadData();
    _failed = false;
    mergeAll(base);
  } catch {
    _failed = true;
  }
  if (!state.ui.spellbookOpen) return;   // chiuso mentre caricava
  if (!_failed) {
    if (spellKey && !_all.some((s) => s.key === spellKey)) spellKey = null;
    if (spellKey) _sel = spellKey;
  }
  $('sb-q').value = f.q;
  renderList();
  renderDetail();
  if (_sel && !_failed) {
    const row = $('sb-rows').querySelector(`.sb-row[data-key="${CSS.escape(_sel)}"]`);
    row?.scrollIntoView({ block: 'nearest' });
    if (spellKey && isMobile()) frame().dataset.view = 'detail';
  }
  const target = spellKey && isMobile() ? $('sb-dname') : $('sb-q');
  (target || $('sb-close')).focus({ preventScroll: true });
}

export function close() {
  const m = modal();
  if (!m || !state.ui.spellbookOpen) { m?.classList.add('hidden'); return; }
  state.ui.spellbookOpen = false;
  m.classList.add('hidden');
  const o = _opener; _opener = null;
  if (o && document.contains(o)) { try { o.focus({ preventScroll: true }); } catch { /* ignora */ } }
}

// Segna di nuovo stelle e "sulla scheda" senza ricostruire nulla (riempita da Task 6).
export function refreshMarks() {}

// ── eventi ───────────────────────────────────────────────────────────────

function resetFilters() {
  f = _f();
  $('sb-q').value = '';
  renderList();
  $('sb-list').scrollTop = 0;
}

function onClick(e) {
  const m = modal();
  if (e.target === m) { close(); return; }
  const tgt = e.target.closest('button');
  if (!tgt || !m.contains(tgt)) return;
  if (tgt.id === 'sb-close') { close(); return; }
  if (tgt.id === 'sb-filter-open') { frame().dataset.filters = 'open'; $('sb-filter-close').focus(); return; }
  if (tgt.id === 'sb-filter-close' || tgt.id === 'sb-filter-apply') { frame().dataset.filters = ''; $('sb-filter-open').focus(); return; }
  if (tgt.dataset.lang) {
    if (tgt.dataset.lang === _lang) return;
    _lang = tgt.dataset.lang; savePrefs(); applyLang(); buildFilters(); renderList(); renderDetail();
    return;
  }
  if (tgt.dataset.group) { _groupBy = tgt.dataset.group; savePrefs(); renderList(); return; }
  if (tgt.dataset.f) {
    const { f: facet, v } = tgt.dataset;
    if (facet === 'flag') f[v] = !f[v];
    else {
      const key = facet === 'levels' ? Number(v) : v;
      if (f[facet].has(key)) f[facet].delete(key); else f[facet].add(key);
    }
    renderList();
    $('sb-list').scrollTop = 0;
    return;
  }
  if (tgt.dataset.act === 'reset') { resetFilters(); return; }
  if (tgt.dataset.act === 'retry') {
    $('sb-rows').innerHTML = `<div class="sb-empty"><p>${t().loading}</p></div>`;
    loadData().then((b) => { _failed = false; mergeAll(b); renderList(); renderDetail(); }).catch(() => { _failed = true; renderList(); });
    return;
  }
  if (tgt.dataset.act === 'back') { frame().dataset.view = 'list'; $('sb-rows').querySelector('.sb-row[aria-current]')?.focus({ preventScroll: true }); return; }
  if (tgt.classList.contains('sb-row')) selectSpell(tgt.dataset.key);
}

function focusables() {
  return [...modal().querySelectorAll('button, input, [href], select, textarea, [tabindex]:not([tabindex="-1"])')]
    .filter((el) => !el.disabled && el.getClientRects().length > 0);
}

function onKey(e) {
  if (!state.ui.spellbookOpen) return;
  const m = modal();
  if (e.key === 'Escape') {
    e.stopPropagation();
    if (e.target?.matches?.('input, textarea, select')) { e.target.blur(); return; }
    if (frame().dataset.filters === 'open') { frame().dataset.filters = ''; $('sb-filter-open').focus(); return; }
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
    e.preventDefault(); frame().dataset.filters = ''; $('sb-q').focus(); $('sb-q').select(); return;
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const rows = [...$('sb-rows').querySelectorAll('.sb-row')];
    if (!rows.length) return;
    const cur = rows.indexOf(document.activeElement);
    if (cur === -1 && document.activeElement !== $('sb-q')) return;
    e.preventDefault();
    const next = cur === -1 ? (e.key === 'ArrowDown' ? 0 : -1) : cur + (e.key === 'ArrowDown' ? 1 : -1);
    if (next < 0) { $('sb-q').focus(); return; }
    rows[Math.min(next, rows.length - 1)].focus();
  }
}

function onInput(e) {
  if (e.target.id !== 'sb-q') return;
  clearTimeout(_debounce);
  _debounce = setTimeout(() => { f.q = $('sb-q').value; renderList(); $('sb-list').scrollTop = 0; }, 120);
}

export function init() {
  const m = modal();
  if (!m || m._sbBound) return;
  m._sbBound = true;
  m.addEventListener('click', onClick);
  m.addEventListener('input', onInput);
  document.addEventListener('keydown', onKey, true);
}
