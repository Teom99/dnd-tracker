// Finestra del Libro degli incantesimi. Vive su <body> (#spellbook-modal), così si apre sia dal
// combattimento sia dalla scheda. Stato di interfaccia tutto locale; le uniche scritture sono quelle
// del personaggio attivo (aggiungi/togli dalla scheda, preferiti), mai dal listener di sessione.
import { state } from '../utils/state.js';
import { icon } from './icons.js';
import {
  SCHOOLS, CLASSES, CAST_TYPES, levelLabel, spellName, otherName, filterSpells, facetCounts,
  groupSpells, textFor, formatDesc, sheetSpellIndex,
} from '../logic/spellBook.js';
import { sheetMatchesCombatant } from '../logic/sheetView.js';
import { askConfirm } from './dialogs.js';
import { loadSpellData, allSpells } from '../utils/spellData.js';
import { SpellBookStore } from '../data/SpellBookStore.js';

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
    addTo: (n) => `Aggiungi alla scheda di ${n}`, onSheet: 'Sulla scheda', removeFrom: 'Togli dalla scheda',
    chipSheet: 'Sulla mia scheda', favAll: 'Tutti', favOf: (n, c) => `Preferiti di ${n} (${c})`,
    favHint: 'Apri il libro dalla scheda di un personaggio per segnare i preferiti.', favGroup: 'Elenco',
    favAdd: 'Aggiungi ai preferiti', favDel: 'Togli dai preferiti',
    rmTitle: 'Togliere dalla scheda?', rmText: (sp, n) => `${sp} non sarà più tra gli incantesimi di ${n}.`, rmOk: 'Togli',
    writeErr: 'Scrittura non riuscita. Riprova.',
    added: 'Aggiunti', addedBy: (n) => (n ? `Aggiunto da ${n}` : 'Aggiunto a mano'),
    byline: (a, u) => `${a ? `Aggiunto da ${a}` : 'Aggiunto a mano'}${u && u !== a ? ` · modificato da ${u}` : ''}`,
    addSpell: 'Aggiungi incantesimo', editSpell: 'Modifica', delSpell: 'Elimina',
    noSession: 'Gli incantesimi aggiunti si condividono con la sessione: entra in una sessione per aggiungerne.',
    shareNote: 'Lo vedranno i giocatori di questa sessione.',
    fNew: 'Nuovo incantesimo', fEdit: 'Modifica incantesimo',
    fName: (l) => `Nome (${l})`, fNameOther: (l) => `Nome in ${l} (facoltativo)`, fLevel: 'Livello', fSchool: 'Scuola',
    fClasses: 'Classi', fCast: 'Tempo di lancio', fCastText: 'Tempo di lancio, a parole', fRange: 'Gittata', fComps: 'Componenti',
    fMat: 'Materiale', fDur: 'Durata', fDesc: 'Descrizione', fHigher: 'Ai livelli superiori (facoltativo)',
    langName: { it: 'italiano', en: 'inglese' },
    save: 'Salva', saving: 'Salvo…', cancel: 'Annulla', nameReq: 'Serve almeno il nome.', delTitle: 'Eliminare l\'incantesimo?',
    delText: 'Sparirà per tutti i giocatori della sessione.', delOk: 'Elimina',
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
    addTo: (n) => `Add to ${n}'s sheet`, onSheet: 'On the sheet', removeFrom: 'Remove from sheet',
    chipSheet: 'On my sheet', favAll: 'All', favOf: (n, c) => `${n}'s favorites (${c})`,
    favHint: 'Open the book from a character sheet to mark favorites.', favGroup: 'List',
    favAdd: 'Add to favorites', favDel: 'Remove from favorites',
    rmTitle: 'Remove from the sheet?', rmText: (sp, n) => `${sp} will no longer be among ${n}'s spells.`, rmOk: 'Remove',
    writeErr: 'The write failed. Try again.',
    added: 'Added', addedBy: (n) => (n ? `Added by ${n}` : 'Added by hand'),
    byline: (a, u) => `${a ? `Added by ${a}` : 'Added by hand'}${u && u !== a ? ` · edited by ${u}` : ''}`,
    addSpell: 'Add a spell', editSpell: 'Edit', delSpell: 'Delete',
    noSession: 'Added spells are shared with the session: join a session to add one.',
    shareNote: 'The players of this session will see it.',
    fNew: 'New spell', fEdit: 'Edit spell',
    fName: (l) => `Name (${l})`, fNameOther: (l) => `Name in ${l} (optional)`, fLevel: 'Level', fSchool: 'School',
    fClasses: 'Classes', fCast: 'Casting time', fCastText: 'Casting time, in words', fRange: 'Range', fComps: 'Components',
    fMat: 'Material', fDur: 'Duration', fDesc: 'Description', fHigher: 'At Higher Levels (optional)',
    langName: { it: 'Italian', en: 'English' },
    save: 'Save', saving: 'Saving…', cancel: 'Cancel', nameReq: 'A name is required.', delTitle: 'Delete the spell?',
    delText: 'It will disappear for all the players of the session.', delOk: 'Delete',
  },
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let _all = [];          // incantesimi SRD + personali
let _built = false;
let _opener = null;
let _lang = 'it';
let _groupBy = 'level';
let _sel = null;        // chiave del dettaglio aperto
let _failed = false;
let _loading = false;   // apertura in attesa del JSON
let _pendingKey = null; // dnd:open-spell arrivato mentre il libro si sta ancora caricando
let _starsShown = false;
let _sig = '';          // firma di scheda e preferiti dell'ultimo disegno della lista
const _busy = new Set();  // chiavi con una scrittura in corso (anti doppio clic)
let _debounce = null;
let _form = null;       // modulo "Aggiungi/Modifica" aperto: { id, lang, saving } (il testo vive nel DOM)
const _f = () => ({ q: '', classes: new Set(), levels: new Set(), schools: new Set(), castTypes: new Set(), conc: false, ritual: false, onSheet: false, favorites: false, custom: false });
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

const loadData = loadSpellData;
const mergeAll = (base) => { _all = allSpells(base); };

// Incantesimi SRD già caricati (per chi mostra i nomi), null se il JSON non è ancora arrivato.
export function loaded() { return allSpells(); }

// Il personaggio a cui il libro aggiunge e di cui segna i preferiti, oppure null.
// Dalla scheda: quella aperta. Dal combattimento: solo se la scheda aperta è quella del PROPRIO combattente
// (il master, o chi è rimasto con una scheda vecchia, non ha un personaggio attivo).
function activeCharacter() {
  const sheet = state.sheet;
  if (!sheet) return null;
  const from = modal()?.dataset.from;
  const ok = from === 'sheet'
    || (from === 'combat' && sheetMatchesCombatant({
      combatantCharId: state.snapshot?.combatants?.[state.myCombatantId]?.charId,
      sheetCharId: sheet._charId,
    }));
  if (!ok) return null;
  const data = state.sheetData || {};
  return { sheet, data, name: data.characterName || 'il personaggio' };
}

// Gli incantesimi aggiunti vivono nella sessione: senza una sessione attiva non si aggiungono né si modificano.
const inSession = () => !!(state.session?.code && state.snapshot);

// Chi firma un incantesimo: il proprio combattente, altrimenti la scheda, altrimenti il ruolo.
function authorName() {
  const snap = state.snapshot;
  const n = snap?.combatants?.[state.myCombatantId]?.name || state.sheetData?.characterName;
  if (typeof n === 'string' && n.trim()) return n.trim().slice(0, 80);
  return snap?.masterUid && snap.masterUid === state.myUid ? 'Master' : 'Giocatore';
}

const favKeys = (data) => new Set(Object.entries(data?.spellFavorites || {}).filter(([, v]) => v).map(([k]) => k));

// Contesto dei filtri che dipendono dalla scheda
function ctx() {
  const ch = activeCharacter();
  if (!ch) return {};
  return { onSheetKeys: new Set(sheetSpellIndex(ch.data, _all).keys()), favoriteKeys: favKeys(ch.data) };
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
          <div class="sb-listbar">
            <div class="sb-count" id="sb-count" role="status" aria-live="polite"></div>
            <button type="button" class="btn btn--sm" id="sb-add-custom" data-act="add-custom">${icon('plus', { size: 16 })}<span class="lbl"></span></button>
          </div>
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
    ${sec(tt.props, chip('flag', 'conc', `${icon('concentration', { size: 15 })}${tt.conc}`) + chip('flag', 'ritual', `${icon('ritual', { size: 15 })}${tt.rit}`) + chip('flag', 'custom', `${icon('quill', { size: 15 })}${tt.added}`))}
    <section class="sb-fsec"><h3 class="rule-head">${tt.group}</h3>
      <div class="sb-seg" role="group" aria-label="${tt.group}">
        ${[['level', tt.gLevel], ['school', tt.gSchool], ['class', tt.gClass], ['none', tt.gNone]].map(([v, l]) => `<button type="button" data-group="${v}" aria-pressed="false">${l}</button>`).join('')}
      </div></section>
    <div class="sb-fact"><button type="button" class="btn btn--sm btn--block" data-act="reset">${tt.reset}</button>
      <button type="button" class="btn btn--primary btn--sm btn--block sb-fapply" id="sb-filter-apply"></button></div>`;
  _favSig = null;
  paintFavSlot();
}

// ── preferiti e "sulla mia scheda": interruttore in testata ──────────────

let _favSig = null;

function paintFavSlot() {
  const slot = $('sb-fav-slot');
  if (!slot) return;
  const ch = activeCharacter(), tt = t();
  const sig = `${ch ? 1 : 0}|${_lang}`;
  const count = ch ? [...favKeys(ch.data)].filter((k) => _all.some((s) => s.key === k)).length : 0;
  if (sig !== _favSig) {
    _favSig = sig;
    slot.hidden = false;
    slot.innerHTML = ch
      ? `<div class="sb-seg sb-favseg" role="group" aria-label="${esc(tt.favGroup)}">
           <button type="button" data-fav="all" aria-pressed="true">${esc(tt.favAll)}</button>
           <button type="button" data-fav="fav" aria-pressed="false" id="sb-fav-on"></button>
         </div>
         <div class="sb-chips">${chip('flag', 'onSheet', `${icon('check', { size: 15 })}${esc(tt.chipSheet)}`)}</div>`
      : `<p class="sb-favhint">${esc(tt.favHint)}</p>`;
  }
  if (ch) {
    $('sb-fav-on').textContent = tt.favOf(ch.name, count);
    slot.querySelector('[data-fav="all"]').setAttribute('aria-pressed', String(!f.favorites));
    $('sb-fav-on').setAttribute('aria-pressed', String(!!f.favorites));
  }
}

function applyLang() {
  const tt = t();
  $('sb-title-text').textContent = tt.title;
  const q = $('sb-q');
  q.placeholder = tt.searchPh; q.setAttribute('aria-label', tt.search);
  $('sb-lang').setAttribute('aria-label', tt.lang);
  $('sb-lang').querySelectorAll('[data-lang]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === _lang)));
  $('sb-add-custom').querySelector('.lbl').textContent = tt.addSpell;
  const close = $('sb-close'); close.setAttribute('aria-label', tt.close); close.title = tt.close;
  $('sb-list').setAttribute('aria-label', tt.title);
}

// ── filtri ───────────────────────────────────────────────────────────────

function activeCount() {
  return f.classes.size + f.levels.size + f.schools.size + f.castTypes.size + (f.conc ? 1 : 0) + (f.ritual ? 1 : 0) + (f.onSheet ? 1 : 0) + (f.custom ? 1 : 0);
}

function syncFilters(visibleCount, cx) {
  paintFavSlot();
  const counts = facetCounts(_all, f, cx);
  const flagCount = (k) => filterSpells(_all, { ...f, [k]: true }, cx).length;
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

const starIcon = (on) => icon(on ? 'star' : 'star-outline', { size: 20 });
const starLabel = (on) => (on ? t().favDel : t().favAdd);

function rowHtml(s, cx, withStar) {
  const tt = t(), sch = SCHOOLS[s.school];
  const sub = otherName(s, _lang);
  const fav = !!cx.favoriteKeys?.has(s.key), onSheet = !!cx.onSheetKeys?.has(s.key);
  const flags = (s.custom ? `<span class="sb-flag">${icon('quill', { size: 15, title: tt.addedBy(s.createdByName) })}</span>` : '')
    + (withStar ? `<span class="sb-flag sb-mark">${icon('check', { size: 15, title: tt.onSheet })}</span>` : '')
    + (s.concentration ? `<span class="sb-flag">${icon('concentration', { size: 15, title: tt.concentration })}</span>` : '')
    + (s.ritual ? `<span class="sb-flag">${icon('ritual', { size: 15, title: tt.ritual })}</span>` : '');
  return `<div class="sb-item${withStar ? ' has-star' : ''}" data-key="${esc(s.key)}"${onSheet ? ' data-onsheet' : ''}>
  <button type="button" class="sb-row" data-key="${esc(s.key)}" style="--sb-school:${sch?.color || 'currentColor'}"${s.key === _sel ? ' aria-current="true"' : ''}>
    <span class="sb-ico">${sch ? icon('sch-' + s.school, { size: 22 }) : ''}</span>
    <span class="sb-name"><span class="sb-nm">${esc(spellName(s, _lang))}</span>${sub ? `<span class="sb-sub">${esc(sub)}</span>` : ''}</span>
    <span class="sb-meta"><span class="sb-lv">${esc(tt.levelShort(s.level))}</span><span class="sb-ct">${esc(castShort(s))}</span></span>
    <span class="sb-flags">${flags}</span>
  </button>${withStar ? `<button type="button" class="sb-star" data-star="${esc(s.key)}" data-on="${fav}" aria-pressed="${fav}" aria-label="${esc(starLabel(fav))}" title="${esc(starLabel(fav))}"><span class="ic">${starIcon(fav)}</span></button>` : ''}
  </div>`;
}

function renderList() {
  const tt = t();
  const ch = activeCharacter();
  if (!ch) { f.onSheet = false; f.favorites = false; }
  _starsShown = !!ch;
  const cx = ctx();
  _sig = ctxSig(cx);
  const list = filterSpells(_all, f, cx);
  const rows = $('sb-rows');
  $('sb-count').textContent = _failed ? '' : tt.n(list.length);
  if (_failed) {
    rows.innerHTML = `<div class="sb-empty"><p>${tt.failed}</p><button type="button" class="btn btn--sm" data-act="retry">${tt.retry}</button></div>`;
  } else if (!list.length) {
    rows.innerHTML = `<div class="sb-empty"><p>${tt.none}</p><button type="button" class="btn btn--sm" data-act="reset">${tt.reset}</button></div>`;
  } else {
    rows.innerHTML = groupSpells(list, _groupBy, _lang).map((g) =>
      `<section class="sb-group">${g.label ? `<h3 class="rule-head">${esc(g.label)}<span class="sb-gn">${g.spells.length}</span></h3>` : ''}${g.spells.map((sp) => rowHtml(sp, cx, !!ch)).join('')}</section>`).join('');
  }
  syncFilters(list.length, cx);
}

function markCurrent() {
  $('sb-rows').querySelectorAll('.sb-row').forEach((r) => {
    if (r.dataset.key === _sel) r.setAttribute('aria-current', 'true'); else r.removeAttribute('aria-current');
  });
}

// ── dettaglio ────────────────────────────────────────────────────────────

function renderDetail() {
  _form = null;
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
      ${s.custom ? `<p class="sb-byline">${icon('quill', { size: 15 })}<span>${esc(tt.byline(s.createdByName, s.updatedByName))}</span></p>` : ''}
      ${s.custom && inSession() ? `<div class="sb-actions sb-cactions">
        <button type="button" class="btn btn--sm" data-act="edit-custom">${icon('edit', { size: 16 })}<span class="lbl">${tt.editSpell}</span></button>
        <button type="button" class="btn btn--sm btn--danger" data-act="del-custom">${icon('trash', { size: 16 })}<span class="lbl">${tt.delSpell}</span></button>
      </div>` : ''}
      <div class="sb-actions" id="sb-actions" hidden></div>
      <dl class="sb-stats">
        ${stat(tt.castTime, esc(pick('castingTime') || (s.castType !== 'other' ? CAST_TYPES[s.castType]?.[_lang] || '' : '')))}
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
  paintActions();
}

// ── scheda e preferiti: segni, stelle e bottoni del dettaglio ────────────

const ctxSig = (cx) => `${[...(cx.onSheetKeys || [])].sort().join(',')}|${[...(cx.favoriteKeys || [])].sort().join(',')}`;

function setStar(btn, on) {
  if (btn.dataset.on === String(on)) return;
  btn.dataset.on = String(on);
  btn.setAttribute('aria-pressed', String(on));
  btn.setAttribute('aria-label', starLabel(on));
  btn.title = starLabel(on);
  const ic = btn.querySelector('.ic'); if (ic) ic.innerHTML = starIcon(on);
  const lbl = btn.querySelector('.lbl'); if (lbl) lbl.textContent = starLabel(on);
}

// Costruisce i bottoni una volta per dettaglio, poi ne aggiorna solo testo e attributi.
function paintActions() {
  const box = $('sb-actions');
  if (!box) return;
  const sp = _all.find((x) => x.key === _sel), ch = activeCharacter();
  if (!sp || !ch) { box.hidden = true; box.innerHTML = ''; return; }
  const tt = t(), key = sp.key;
  if (!box.firstElementChild) {
    box.innerHTML = `
      <button type="button" class="btn btn--sm sb-dstar" data-star="${esc(key)}" data-on="" aria-pressed="false"><span class="ic"></span><span class="lbl"></span></button>
      <button type="button" class="btn btn--sm" id="sb-add" data-act="add"><span class="ic"></span><span class="lbl"></span></button>
      <button type="button" class="btn btn--ghost btn--sm" id="sb-remove" data-act="remove"><span class="lbl"></span></button>`;
  }
  box.hidden = false;
  const idx = sheetSpellIndex(ch.data, _all).get(key);
  setStar(box.querySelector('.sb-dstar'), favKeys(ch.data).has(key));
  const add = $('sb-add'), rm = $('sb-remove'), busy = _busy.has(key);
  const state_ = idx ? 'on' : 'off';
  if (add.dataset.state !== state_) { add.dataset.state = state_; add.querySelector('.ic').innerHTML = idx ? icon('check', { size: 16 }) : icon('plus', { size: 16 }); }
  add.querySelector('.lbl').textContent = idx ? tt.onSheet : tt.addTo(ch.name);
  add.setAttribute('aria-disabled', String(!!idx));   // "Sulla scheda" non è un'azione, ma resta focalizzabile
  add.disabled = busy && !idx;
  rm.querySelector('.lbl').textContent = tt.removeFrom;
  rm.hidden = !idx;
  rm.disabled = busy;
}

function flashError() {
  const c = $('sb-count'), prev = c.textContent;
  c.textContent = t().writeErr;
  setTimeout(() => { if (c.textContent === t().writeErr) c.textContent = prev; }, 3500);
}

// Dopo una scrittura il bottone disabilitato ha perso il focus: lo riporto sul bottone ancora utile.
function refocusActions() {
  if (document.activeElement && document.activeElement !== document.body) return;
  const rm = $('sb-remove');
  const el = rm && !rm.hidden && !rm.disabled && $('sb-add')?.getAttribute('aria-disabled') === 'true' ? rm : $('sb-add');
  el?.focus({ preventScroll: true });
}

async function addToSheet(key) {
  const ch = activeCharacter(), sp = _all.find((x) => x.key === key);
  if (!ch || !sp || _busy.has(key)) return;
  if (sheetSpellIndex(ch.data, _all).has(key)) return;   // già sulla scheda: un secondo clic non duplica
  _busy.add(key); paintActions();
  const name = spellName(sp, _lang);
  try {
    if (sp.level === 0) await ch.sheet.addCantrip(name); else await ch.sheet.addSpell(sp.level, name);
  } catch (e) { console.error(e); flashError(); }
  finally { _busy.delete(key); paintActions(); refocusActions(); }
}

async function removeFromSheet(key) {
  const ch = activeCharacter(), sp = _all.find((x) => x.key === key);
  if (!ch || !sp || _busy.has(key) || !sheetSpellIndex(ch.data, _all).has(key)) return;
  _busy.add(key); paintActions();   // blocca il bottone anche mentre la conferma è aperta
  try {
    const ok = await askConfirm({ title: t().rmTitle, text: t().rmText(spellName(sp, _lang), ch.name), confirmLabel: t().rmOk, danger: true });
    if (!ok) return;
    const cur = activeCharacter();
    const idx = cur && sheetSpellIndex(cur.data, _all).get(key);   // ricontrolla: nel frattempo può essere cambiata
    if (!idx) return;
    if (idx.level === 0) await cur.sheet.removeCantrip(idx.id); else await cur.sheet.removeSpell(idx.level, idx.id);
  } catch (e) { console.error(e); flashError(); }
  finally { _busy.delete(key); paintActions(); refocusActions(); }
}

async function toggleFav(key) {
  const ch = activeCharacter();
  const bk = `fav:${key}`;
  if (!ch || _busy.has(bk)) return;
  _busy.add(bk);
  try { await ch.sheet.toggleSpellFavorite(key); }
  catch (e) { console.error(e); flashError(); }
  finally { _busy.delete(bk); }
}

function selectSpell(key, { focusDetail = false } = {}) {
  _sel = key;
  markCurrent();
  renderDetail();
  const fr = $('sb-detail').closest('.sb-frame');
  if (isMobile()) { fr.dataset.view = 'detail'; $('sb-dname')?.focus({ preventScroll: true }); }
  else if (focusDetail) $('sb-dname')?.focus();
}

// ── incantesimi aggiunti: modulo, modifica, eliminazione ─────────────────

function showNotice(text) {
  _form = null;
  $('sb-detail').innerHTML = `<button type="button" class="btn btn--sm sb-back" data-act="back">${icon('back', { size: 16 })}<span class="lbl">${esc(t().back)}</span></button>
    <div class="sb-placeholder" role="status">${icon('quill', { size: 40 })}<p>${esc(text)}</p></div>`;
  $('sb-detail').scrollTop = 0;
  if (isMobile()) frame().dataset.view = 'detail';
}

function openForm(spell) {
  if (!inSession()) { showNotice(t().noSession); return; }
  const lang = _lang, tt = T[lang], o = lang === 'it' ? 'en' : 'it';
  _form = { id: spell ? spell.key.slice('custom_'.length) : null, lang, saving: false };
  const L = spell?.[lang] || {}, O = spell?.[o] || {};
  const fld = (id, label, body) => `<div class="field"><label for="${id}">${esc(label)}</label>${body}</div>`;
  const txt = (id, val, max = 120, extra = '') => `<input class="input" type="text" id="${id}" name="${id}" maxlength="${max}" value="${esc(val || '')}" autocomplete="off"${extra}>`;
  const sel = (id, opts, cur) => `<select class="select" id="${id}" name="${id}">${opts.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const chk = (id, label, on) => `<label class="sb-check"><input type="checkbox" id="${id}" name="${id}"${on ? ' checked' : ''}><span>${esc(label)}</span></label>`;
  const cls = new Set(spell?.classes || []);
  $('sb-detail').innerHTML = `
    <button type="button" class="btn btn--sm sb-back" data-act="back">${icon('back', { size: 16 })}<span class="lbl">${esc(tt.back)}</span></button>
    <form class="sb-form" id="sb-form" novalidate aria-labelledby="sb-form-title">
      <h3 class="sb-dname" id="sb-form-title" tabindex="-1">${esc(spell ? tt.fEdit : tt.fNew)}</h3>
      <p class="sb-note">${icon('quill', { size: 15 })}<span>${esc(tt.shareNote)}</span></p>
      <div class="sb-grid2">
        ${fld('sf-name', tt.fName(tt.langName[lang]), txt('sf-name', L.name, 80, ' required'))}
        ${fld('sf-name2', tt.fNameOther(tt.langName[o]), txt('sf-name2', O.name, 80))}
        ${fld('sf-level', tt.fLevel, sel('sf-level', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [n, levelLabel(n, lang)]), spell?.level ?? 0))}
        ${fld('sf-school', tt.fSchool, sel('sf-school', Object.keys(SCHOOLS).map((k) => [k, SCHOOLS[k][lang]]), spell?.school || 'evocation'))}
      </div>
      <div class="field"><span class="sb-flabel" id="sf-cls-l">${esc(tt.fClasses)}</span>
        <div class="sb-chips" role="group" aria-labelledby="sf-cls-l">${Object.keys(CLASSES).map((k) =>
          `<button type="button" class="sb-chip" data-fc="${k}" aria-pressed="${cls.has(k)}">${esc(CLASSES[k][lang])}</button>`).join('')}</div></div>
      <div class="sb-grid2">
        ${fld('sf-cast', tt.fCast, sel('sf-cast', Object.keys(CAST_TYPES).map((k) => [k, CAST_TYPES[k][lang]]), spell?.castType || 'action'))}
        ${fld('sf-casttext', tt.fCastText, txt('sf-casttext', L.castingTime))}
        ${fld('sf-range', tt.fRange, txt('sf-range', L.range))}
        ${fld('sf-dur', tt.fDur, txt('sf-dur', L.duration))}
      </div>
      <div class="sb-checks">
        ${chk('sf-ritual', tt.ritual, spell?.ritual)}${chk('sf-conc', tt.concentration, spell?.concentration)}
        <span class="sb-flabel">${esc(tt.fComps)}</span>
        ${chk('sf-v', 'V', spell?.components?.v)}${chk('sf-s', 'S', spell?.components?.s)}${chk('sf-m', 'M', spell?.components?.m)}
      </div>
      ${fld('sf-mat', tt.fMat, txt('sf-mat', L.material))}
      ${fld('sf-desc', tt.fDesc, `<textarea class="input" id="sf-desc" name="sf-desc" rows="8" maxlength="8000">${esc(L.desc || '')}</textarea>`)}
      ${fld('sf-higher', tt.fHigher, `<textarea class="input" id="sf-higher" name="sf-higher" rows="3" maxlength="8000">${esc(L.higher || '')}</textarea>`)}
      <p class="sb-formerr" id="sf-err" role="alert"></p>
      <div class="sb-formact">
        <button type="submit" class="btn btn--primary" id="sf-save">${esc(tt.save)}</button>
        <button type="button" class="btn" data-act="form-cancel">${esc(tt.cancel)}</button>
      </div>
    </form>`;
  $('sb-detail').scrollTop = 0;
  if (isMobile()) frame().dataset.view = 'detail';
  $('sf-name').focus({ preventScroll: true });
}

function setFormBusy(on) {
  if (!_form) return;
  _form.saving = on;
  const b = $('sf-save');
  if (b) { b.disabled = on; b.textContent = on ? T[_form.lang].saving : T[_form.lang].save; }
  $('sb-form')?.querySelectorAll('input, select, textarea, button[data-fc], [data-act="form-cancel"]').forEach((el) => { el.disabled = on; });
}

// Tutto ciò che il modulo non mostra (attacco, tiro salvezza, danni, testi dell'altra lingua) si conserva.
function formPayload(base) {
  const lang = _form.lang, o = lang === 'it' ? 'en' : 'it', g = (id) => $(id).value;
  const lg = { name: g('sf-name').trim(), castingTime: g('sf-casttext').trim(), range: g('sf-range').trim(), duration: g('sf-dur').trim(), material: g('sf-mat').trim(), desc: g('sf-desc').trim(), higher: g('sf-higher').trim() };
  const other = { name: '', castingTime: '', range: '', duration: '', material: '', desc: '', higher: '', ...(base?.[o] || {}), name: g('sf-name2').trim() };
  const p = {
    level: Number(g('sf-level')), school: g('sf-school'),
    classes: [...document.querySelectorAll('#sb-form [data-fc][aria-pressed="true"]')].map((b) => b.dataset.fc),
    castType: g('sf-cast'), ritual: $('sf-ritual').checked, concentration: $('sf-conc').checked,
    components: { v: $('sf-v').checked, s: $('sf-s').checked, m: $('sf-m').checked },
    [lang]: lg, [o]: other,
  };
  if (base) {
    p.attack = !!base.attack;
    if (base.save) p.save = base.save;
    if (base.damageTypes?.length) p.damageTypes = base.damageTypes;
  }
  return p;
}

async function submitForm() {
  if (!_form || _form.saving) return;
  const err = $('sf-err');
  if (!$('sf-name').value.trim()) { err.textContent = T[_form.lang].nameReq; $('sf-name').focus(); return; }
  const code = state.session?.code;
  if (!inSession()) { showNotice(t().noSession); return; }
  err.textContent = '';
  const id = _form.id;
  const base = id ? _all.find((x) => x.key === `custom_${id}`) : null;
  const raw = id ? (state.customSpells?.[id] || {}) : {};
  const payload = formPayload(base);
  // `set` sostituisce il record: chi l'ha aggiunto non si perde nella modifica
  if (id) {
    if (typeof raw.createdByUid === 'string') payload.createdByUid = raw.createdByUid;
    if (typeof raw.createdByName === 'string') payload.createdByName = raw.createdByName;
  } else if (state.myUid) payload.createdByUid = state.myUid;
  setFormBusy(true);
  try {
    const newId = await new SpellBookStore(state.db, code).saveCustom(id, payload, authorName());
    if (!state.customSpells?.[newId]) {   // l'eco locale di Firebase non è ancora arrivata: la anticipo
      state.customSpells = { ...state.customSpells, [newId]: { ...payload, createdByName: payload.createdByName ?? authorName(), updatedByName: authorName() } };
      refreshCustom();
    }
    _form = null;
    const key = `custom_${newId}`;
    if (_all.some((x) => x.key === key)) {
      selectSpell(key);
      $('sb-rows').querySelector(`.sb-row[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest' });
    } else renderDetail();
  } catch (e) {
    console.error(e);
    setFormBusy(false);
    $('sf-err').textContent = T[_form?.lang || _lang].writeErr;
  }
}

function cancelForm() {
  if (!_form) return;
  const id = _form.id;
  _form = null;
  if (id && _all.some((x) => x.key === `custom_${id}`)) { selectSpell(`custom_${id}`); return; }
  renderDetail();
  if (isMobile()) frame().dataset.view = 'list';
}

async function deleteCustom(key) {
  const sp = _all.find((x) => x.key === key);
  const bk = `del:${key}`;
  if (!sp || !sp.custom || _busy.has(bk) || !inSession()) return;
  _busy.add(bk);
  const tt = t();
  try {
    const ok = await askConfirm({ title: tt.delTitle, text: tt.delText, confirmLabel: tt.delOk, danger: true });
    if (!ok || !inSession()) return;
    const id = key.slice('custom_'.length);
    await new SpellBookStore(state.db, state.session.code).removeCustom(id);
    if (state.customSpells?.[id]) {   // l'eco locale non è ancora arrivata
      const { [id]: _gone, ...rest } = state.customSpells;
      state.customSpells = rest;
      refreshCustom();
    }
  } catch (e) { console.error(e); flashError(); }
  finally { _busy.delete(bk); }
}

// ── apertura / chiusura ──────────────────────────────────────────────────

function frame() { return modal()?.querySelector('.sb-frame'); }

export async function open({ spellKey, from } = {}) {
  const m = modal();
  if (!m) return;
  if (!_built) { readPrefs(); build(); init(); }
  if (state.ui.spellbookOpen) {
    if (_loading) { if (spellKey) _pendingKey = spellKey; return; }   // si mostra appena il libro è caricato
    if (spellKey && _all.some((s) => s.key === spellKey)) selectSpell(spellKey);
    return;
  }
  _opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  state.ui.spellbookOpen = true;
  m.dataset.from = from || '';
  m.classList.remove('hidden');
  frame().dataset.view = 'list';
  frame().dataset.filters = '';
  if (!_all.length) { $('sb-rows').innerHTML = `<div class="sb-empty"><p>${t().loading}</p></div>`; renderDetail(); }
  _loading = true;
  try {
    const base = await loadData();
    _failed = false;
    mergeAll(base);
  } catch {
    _failed = true;
  }
  _loading = false;
  const pending = _pendingKey; _pendingKey = null;
  if (!state.ui.spellbookOpen) return;   // chiuso mentre caricava
  if (pending) spellKey = pending;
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
  // Su telefono niente autofocus sulla ricerca: farebbe comparire la tastiera sopra il libro
  const target = spellKey && isMobile() ? $('sb-dname') : isMobile() ? $('sb-close') : $('sb-q');
  (target || $('sb-close')).focus({ preventScroll: true });
}

export function close() {
  const m = modal();
  if (!m || !state.ui.spellbookOpen) { m?.classList.add('hidden'); return; }
  state.ui.spellbookOpen = false;
  m.classList.add('hidden');
  const o = _opener; _opener = null;
  _pendingKey = null;
  const visible = (el) => el && document.contains(el) && el.getClientRects().length > 0;
  // L'elemento che l'ha aperto può essere sparito (un link ridisegnato, il popover chiuso): ripiego sul
  // bottone del menu della barra di combattimento se si vede, altrimenti non forzo il focus.
  const back = visible(o) ? o : (visible($('btn-menu')) ? $('btn-menu') : null);
  try { back?.focus({ preventScroll: true }); } catch { /* ignora */ }
}

// Ridisegna la lista conservando scroll e focus (ricerca e filtri stanno già in `f` e nel campo).
function redrawList() {
  const list = $('sb-list'), sc = list.scrollTop;
  const had = document.activeElement, hadKey = had?.closest?.('.sb-item')?.dataset.key, hadStar = had?.classList?.contains('sb-star');
  const idx = hadKey ? [...$('sb-rows').querySelectorAll('.sb-item')].findIndex((x) => x.dataset.key === hadKey) : -1;
  renderList();
  list.scrollTop = sc;
  if (hadKey) {   // il focus era su una riga: resta sulla stessa, o sulla vicina se la riga è uscita dal filtro
    const items = [...$('sb-rows').querySelectorAll('.sb-item')];
    const item = items.find((x) => x.dataset.key === hadKey) || items[Math.min(idx, items.length - 1)];
    (item?.querySelector(hadStar ? '.sb-star' : '.sb-row') || item?.querySelector('.sb-row') || $('sb-fav-on'))?.focus({ preventScroll: true });
  }
}

// Gli incantesimi aggiunti sono cambiati (li passa il listener di sessione, solo se il JSON è diverso):
// ricalcola l'elenco unito e ridisegna senza perdere ricerca, filtri, scroll e dettaglio aperto.
// Senza libro costruito, o senza SRD ancora caricati, non fa nulla: open() unisce da sé.
export function refreshCustom() {
  if (!_built) return;
  const all = allSpells();
  if (!all) return;
  const sig = (list) => new Map(list.filter((x) => x.custom).map((x) => [x.key, JSON.stringify(x)]));
  const before = sig(_all), after = sig(all);
  _all = all;
  if (!state.ui.spellbookOpen || _failed || _loading) return;
  const same = before.size === after.size && [...after].every(([k, v]) => before.get(k) === v);
  if (same) return;
  redrawList();
  if (_form) return;   // chi sta scrivendo non perde il modulo
  if (_sel && _sel.startsWith('custom_')) {
    if (!after.has(_sel)) {   // eliminato da qualcuno: si torna alla lista
      _sel = null;
      renderDetail();
      if (isMobile()) frame().dataset.view = 'list';
    } else if (before.get(_sel) !== after.get(_sel)) {
      const d = $('sb-detail'), sc = d.scrollTop;
      renderDetail();
      d.scrollTop = sc;
    }
  }
}

// Arriva un nuovo snapshot della scheda: aggiorna stelle, segni "sulla scheda", interruttore e bottoni del
// dettaglio toccando solo attributi e classi. La lista si ridisegna (conservando lo scroll) solo se un
// filtro dipende dalla scheda e preferiti o incantesimi della scheda sono davvero cambiati, o se è
// comparso/sparito il personaggio attivo.
export function refreshMarks() {
  if (!state.ui.spellbookOpen || !_built || _failed || !_all.length) return;
  const ch = activeCharacter();
  const cx = ctx(), sig = ctxSig(cx);
  const dependent = f.onSheet || f.favorites;
  if (!!ch !== _starsShown || (dependent && sig !== _sig)) {
    redrawList();
  } else if (sig !== _sig) {
    _sig = sig;
    $('sb-rows').querySelectorAll('.sb-item').forEach((it) => {
      it.toggleAttribute('data-onsheet', !!cx.onSheetKeys?.has(it.dataset.key));
      const st = it.querySelector('.sb-star');
      if (st) setStar(st, !!cx.favoriteKeys?.has(it.dataset.key));
    });
    syncFilters(filterSpells(_all, f, cx).length, cx);
  } else {
    paintFavSlot();   // anche solo il nome del personaggio può essere cambiato
  }
  paintActions();
}

// ── eventi ───────────────────────────────────────────────────────────────

function resetFilters() {
  const fav = f.favorites;   // "Preferiti" è una vista, non un filtro: Azzera non la spegne
  f = _f();
  f.favorites = fav;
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
    _lang = tgt.dataset.lang; savePrefs(); applyLang(); buildFilters(); renderList();
    if (!_form) renderDetail();   // il modulo aperto resta nella lingua in cui è nato
    return;
  }
  if (tgt.dataset.fc) { tgt.setAttribute('aria-pressed', String(tgt.getAttribute('aria-pressed') !== 'true')); return; }
  if (tgt.dataset.act === 'add-custom') { openForm(null); return; }
  if (tgt.dataset.act === 'form-cancel') { cancelForm(); return; }
  if (tgt.dataset.act === 'edit-custom') { const sp = _all.find((x) => x.key === _sel); if (sp?.custom) openForm(sp); return; }
  if (tgt.dataset.act === 'del-custom') { if (_sel) deleteCustom(_sel); return; }
  if (tgt.dataset.fav) { f.favorites = tgt.dataset.fav === 'fav'; renderList(); $('sb-list').scrollTop = 0; return; }
  if (tgt.dataset.star) { toggleFav(tgt.dataset.star); return; }
  if (tgt.dataset.act === 'add') { if (_sel) addToSheet(_sel); return; }
  if (tgt.dataset.act === 'remove') { if (_sel) removeFromSheet(_sel); return; }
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
  if (tgt.dataset.act === 'back') { if (_form) cancelForm(); frame().dataset.view = 'list'; $('sb-rows').querySelector('.sb-row[aria-current]')?.focus({ preventScroll: true }); return; }
  if (tgt.classList.contains('sb-row')) selectSpell(tgt.dataset.key);
}

function focusables() {
  return [...modal().querySelectorAll('button, input, [href], select, textarea, [tabindex]:not([tabindex="-1"])')]
    .filter((el) => !el.disabled && el.getClientRects().length > 0);
}

function onKey(e) {
  if (!state.ui.spellbookOpen) return;
  if (document.querySelector('.sheet-dialog')) return;   // una conferma aperta sopra il libro si gestisce da sé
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
  m.addEventListener('submit', (e) => { e.preventDefault(); submitForm(); });
  document.addEventListener('keydown', onKey, true);
}
