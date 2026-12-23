// Interfaccia della schermata di combattimento: applica state.ui al DOM
// tramite attributi data-* su #view-combat (il CSS fa il resto) e lega i
// comandi che aprono/chiudono menu e pannelli. Non ricostruisce markup:
// i nodi di ogni comando sono quelli di index.html, spostati di posto.
import { fogView } from '../logic/fog.js';
import { state } from '../utils/state.js';
import { icon } from './icons.js';
import { holdInert } from '../utils/inertHold.js';
import { monsterByKey } from '../utils/monsterData.js';
import { renderStatBlock } from './MonsterSheet.js';
import { detailStillValid, readDensity, saveDensity, sheetAfterPatch, readActionBarPref } from '../logic/combatChrome.js';

const view = () => document.getElementById('view-combat');

const DRAWER_TITLES = { detail: 'Dettaglio', log: 'Diario eventi', notes: 'Cronache', monster: 'Scheda mostro' };

// Il pannello "Dettaglio" mostra una sola card: tutte le altre si nascondono
// con una regola CSS generata qui. Funziona anche dopo che la lista viene
// ricostruita da un render (le card sono ricreate ma il selettore resta valido).
function _applyDetailStyle() {
  let el = document.getElementById('detail-style');
  if (!el) { el = document.createElement('style'); el.id = 'detail-style'; document.head.appendChild(el); }
  const id = state.ui.detailId;
  // gli id sono push-key Firebase: si interpola solo se hanno forma sicura
  el.textContent = (state.ui.drawer === 'detail' && id && /^[-\w]+$/.test(id))
    ? `#view-combat[data-drawer="detail"] .fight-card:not([data-combatant-id="${id}"]) { display: none; }`
    : '';
}

const DEFAULT_UI = () => ({ tool: 'move', menuOpen: false, drawer: null, detailId: null, spellsOpen: false, moreOpen: false, initSheet: 'closed', diceOpen: false, spellbookOpen: false, bestiaryOpen: false, notesOpen: false, monsterKey: null, barTab: 'all', barLive: false, plotOpen: false });

// <el data-icon="nome" [data-icon-size="24"]> → SVG inserito in testa al contenuto
export function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]:not([data-icon-done])').forEach((el) => {
    const size = parseInt(el.dataset.iconSize, 10) || 18;
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon, { size }));
    el.dataset.iconDone = '1';
  });
}

// Scheda mostro: si ridisegna solo quando cambia la chiave (mai a ogni snapshot).
let _paneKey = null;
function _renderMonsterPane() {
  const body = document.getElementById('monster-pane-body');
  if (!body) return;
  const key = state.ui.drawer === 'monster' ? state.ui.monsterKey : null;
  if (key === _paneKey) return;
  const m = key ? monsterByKey(key) : null;
  if (key && !m) return;   // dati non ancora caricati: riprova al prossimo apply
  _paneKey = key;
  body.innerHTML = m ? renderStatBlock(m, { compact: true, showName: false }) : '';
  const sc = body.closest('.panel-scroll');
  if (sc) sc.scrollTop = 0;   // la scheda nuova si legge dall'inizio
}

// Idempotente, nessun innerHTML. Va chiamata dopo ogni modifica di state.ui
// e in coda al listener di sessione.
let _plotRelease = null;
const POPOVERS = [['menuOpen', 'topbar-more', '#btn-menu'], ['spellsOpen', 'spells-pop', '[data-action="dock-spells"]'], ['moreOpen', 'dock-more', '[data-action="dock-more"]'], ['diceOpen', 'dice-pop', '#btn-dice, #btn-ab-dice'], ['notesOpen', 'notes-pop', '[data-action="dock-notes"]']];

export function apply() {
  const v = view();
  if (!v) return;
  const ui = state.ui;
  // Il combattente aperto nel dettaglio può essere stato rimosso da un altro client
  const veiled = !state.session?.isMaster || state.fogPreview ? fogView(state.snapshot) : null;
  if (ui.drawer === 'detail' && (!detailStillValid(ui.detailId, state.snapshot?.combatants) || veiled?.hidden.has(ui.detailId))) {
    ui.drawer = null;
    ui.detailId = null;
  }
  v.dataset.tool = ui.tool;
  v.dataset.menu = ui.menuOpen ? 'open' : '';
  v.dataset.drawer = ui.drawer ?? '';
  v.dataset.spells = ui.spellsOpen ? 'open' : '';
  v.dataset.more = ui.moreOpen ? 'open' : '';
  v.dataset.notes = ui.notesOpen ? 'open' : '';
  v.dataset.dice = ui.diceOpen ? 'open' : '';
  v.dataset.initSheet = ui.initSheet;
  // Trame a schermo intero sopra la mappa: niente focus, puntatore o tastiera arrivano sotto
  v.dataset.plot = ui.plotOpen ? 'open' : '';
  // titolare dell'inert come le finestre a velo: un solo conteggio, nessuno cancella l'inert dell'altro
  if (ui.plotOpen && !_plotRelease) _plotRelease = holdInert(v);
  else if (!ui.plotOpen && _plotRelease) { _plotRelease(); _plotRelease = null; }
  // Un popover chiuso con il fuoco dentro (es. clic fuori): il fuoco torna al suo bottone, non si perde sul body
  for (const [flag, pop, trigger] of POPOVERS) {
    if (ui[flag] || !document.getElementById(pop)?.contains(document.activeElement)) continue;
    [...document.querySelectorAll(trigger)].find(b => b.offsetParent)?.focus();
  }
  const handle = document.getElementById('turn-pill');
  if (handle) {
    const open = ui.initSheet !== 'closed';
    handle.setAttribute('aria-expanded', String(open));
    handle.setAttribute('aria-label', open ? "Chiudi l'iniziativa" : "Apri l'iniziativa");
  }
  const density = readDensity();
  v.dataset.density = density;
  document.querySelectorAll('#init-density [data-density]').forEach(b => {
    const on = b.dataset.density === density;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  // barLive: la barra azioni è davvero in vista (preferenza accesa + giocatore con scheda collegata), la decide app.js
  v.dataset.actionBar = ui.barLive ? 'on' : 'off';
  const barBtn = document.getElementById('btn-toggle-action-bar');
  if (barBtn) {
    const on = readActionBarPref() === 'on';
    barBtn.setAttribute('aria-checked', String(on));
    const lbl = barBtn.querySelector('.lbl');
    const txt = on ? 'Barra azioni: accesa' : 'Barra azioni: spenta';
    if (lbl && lbl.textContent !== txt) lbl.textContent = txt;
  }
  document.querySelectorAll('#grid-tools [data-tool]').forEach(b => {
    const on = b.dataset.tool === ui.tool;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
  document.getElementById('btn-menu')?.setAttribute('aria-expanded', String(ui.menuOpen));
  document.getElementById('btn-dice')?.setAttribute('aria-expanded', String(ui.diceOpen));
  document.getElementById('btn-ab-dice')?.setAttribute('aria-expanded', String(ui.diceOpen));
  const title = document.getElementById('drawer-title');
  const wanted = ui.drawer === 'monster' ? (monsterByKey(ui.monsterKey)?.name ?? DRAWER_TITLES.monster) : (DRAWER_TITLES[ui.drawer] ?? '');
  if (title && title.textContent !== wanted) title.textContent = wanted;
  _applyDetailStyle();
  _renderMonsterPane();
}

export function set(patch) {
  const initSheet = sheetAfterPatch(state.ui.initSheet, patch);
  Object.assign(state.ui, patch, { initSheet });
  apply();
}

export function reset() {
  state.ui = DEFAULT_UI();
  apply();
}

// L'evento può aver già fatto ridisegnare il suo bersaglio (es. un rombo del popover: la scrittura
// su Firebase scatta i listener in modo sincrono e il popover viene ricostruito prima che questo
// gestore giri): e.target è allora staccato dal DOM e closest() fallirebbe, scambiando un clic
// dentro per un clic fuori. Il percorso dell'evento è fissato alla partenza e resta valido.
const inPath = (e, selector) => e.composedPath().some(n => n.matches?.(selector));

export function init() {
  hydrateIcons();

  document.addEventListener('click', (e) => {
    const menu = document.getElementById('topbar-more');
    if (!menu) return;
    if (e.target.closest('#btn-menu')) { set({ menuOpen: !state.ui.menuOpen }); return; }
    if (state.ui.menuOpen) {
      // Una voce (bottone) chiude il menu; il select della progressione e l'esterno no/sì
      if (inPath(e, '#topbar-more button')) set({ menuOpen: false });
      else if (!inPath(e, '#topbar-more')) set({ menuOpen: false });
    }
    const dens = e.target.closest('#init-density [data-density]');
    if (dens) {
      saveDensity(dens.dataset.density);
      apply();
      // La lista dell'iniziativa si ridisegna con la nuova densità
      document.dispatchEvent(new CustomEvent('dnd:rerender-grid'));
      return;
    }
    // Clic fuori dal popover incantesimi lo chiude (il bottone del dock lo alterna da sé)
    if (state.ui.spellsOpen && !inPath(e, '#spells-pop, [data-action="dock-spells"]')) set({ spellsOpen: false });
    // Note personali: il bottone del dock le alterna, la X e il clic fuori le chiudono
    if (inPath(e, '#btn-notes-close')) { set({ notesOpen: false }); return; }
    if (state.ui.notesOpen && !inPath(e, '#notes-pop, [data-action="dock-notes"]')) set({ notesOpen: false });
    // "Altro" del dock (telefono): stesso comportamento del popover incantesimi
    if (state.ui.moreOpen && !inPath(e, '#dock-more, [data-action="dock-more"]')) set({ moreOpen: false });
    // Vassoio dei dadi: il bottone in topbar lo alterna, la X e il clic fuori lo chiudono
    if (inPath(e, '#btn-dice, #btn-ab-dice')) { set({ diceOpen: !state.ui.diceOpen, menuOpen: false }); return; }
    if (inPath(e, '#dice-pop [data-dice="close"]')) { set({ diceOpen: false }); return; }
    if (state.ui.diceOpen && !inPath(e, '#dice-pop, #btn-dice, #btn-ab-dice')) set({ diceOpen: false });
    // Foglio dell'iniziativa (telefono): la maniglia (#turn-pill) la gestisce InitSheet.js (tocco e
    // trascinamento); X chiude, il velo (solo a pieno) riporta a metà
    if (e.target.closest('#btn-init-close')) { set({ initSheet: 'closed' }); return; }
    if (e.target.closest('#sheet-dim')) { set({ initSheet: 'half' }); return; }
    if (e.target.closest('#btn-drawer-close')) { set({ drawer: null, detailId: null }); return; }
    if (e.target.closest('#btn-open-notes')) set({ drawer: 'notes', menuOpen: false });
    else if (e.target.closest('#btn-open-log')) set({ drawer: 'log', menuOpen: false });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (state.ui.spellbookOpen || state.ui.bestiaryOpen || state.ui.plotOpen) return;   // Esc lo gestisce il libro, il bestiario o l'editor delle Trame
    // Esc mentre si scrive (cronaca, campo azione, iniziativa) non deve far sparire il pannello su cui si sta lavorando
    if (e.target?.matches?.('input, textarea, select, [contenteditable]')) return;
    // Il popover sparisce col suo contenuto: il fuoco torna al bottone che lo apre (primo visibile)
    const close = (patch, trigger) => { set(patch); [...document.querySelectorAll(trigger)].find(b => b.offsetParent)?.focus(); };
    if (state.ui.menuOpen) close({ menuOpen: false }, '#btn-menu');
    else if (state.ui.diceOpen) close({ diceOpen: false }, '#btn-dice, #btn-ab-dice');
    else if (state.ui.spellsOpen) close({ spellsOpen: false }, '[data-action="dock-spells"]');
    else if (state.ui.notesOpen) close({ notesOpen: false }, '[data-action="dock-notes"]');
    else if (state.ui.moreOpen) close({ moreOpen: false }, '[data-action="dock-more"]');
    else if (state.ui.initSheet !== 'closed') set({ initSheet: 'closed' });
    else if (state.ui.drawer) set({ drawer: null, detailId: null });
  });

  apply();
}
