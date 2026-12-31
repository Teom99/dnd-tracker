// Foglio dell'iniziativa (telefono in verticale, ≤760px): maniglia #turn-pill dentro #panel-init, trascinabile
// a tre altezze (chiuso, metà, pieno). Locale: nessuna scrittura su Firebase. Le decisioni
// (aggancio, soglia, tocco) stanno in logic/touchGestures.js; qui solo pointer events e DOM.
import { state } from '../utils/state.js';
import { snapSheet, sheetToggle, isSheetDrag } from '../logic/touchGestures.js';
import { set } from './CombatChrome.js';
import { holdInert } from '../utils/inertHold.js';

const HANDLE_PX = 59;   // maniglia 56px + filetto superiore 3px
const HALF_MIN_PX = 290;   // "metà" mostra almeno questo (lo stesso numero in combat.css)
let _safe = 0;          // area sicura in basso, solo se manca il dock (altrimenti la gestisce il dock)
const VELOCITY_WINDOW_MS = 80;
const PHONE = '(max-width: 560px), (max-width: 760px) and (min-height: 481px)';   // la stessa condizione di combat.css

let _inited = false;
let _prev = 'closed';
let _drag = null;       // { from, startY, startFrac, total, samples, target, active, handle }
let _suppressClick = false;

const $ = (id) => document.getElementById(id);
const half = (total) => Math.min(1, Math.max(0.5, HALF_MIN_PX / total));
const frac = (s, total) => (s === 'full' ? 1 : s === 'half' ? half(total) : 0);

// Velocità verticale (px/ms, positiva = verso l'alto: il foglio sale) sugli ultimi ~80 ms
function _velocity(samples) {
  const last = samples[samples.length - 1];
  let first = last;
  for (let i = samples.length - 1; i >= 0 && last.t - samples[i].t <= VELOCITY_WINDOW_MS; i--) first = samples[i];
  const dt = last.t - first.t;
  return dt > 0 ? (first.y - last.y) / dt : 0;
}

function _begin(e, handle, fromList) {
  _suppressClick = false;
  const panel = $('panel-init');
  const total = panel.getBoundingClientRect().height, start = frac(state.ui.initSheet, total);
  _drag = {
    from: state.ui.initSheet, startY: e.clientY, startFrac: start, total, samples: [{ y: e.clientY, t: e.timeStamp }],
    active: false, fromList, handle, id: e.pointerId, visible: start,
  };
}

function _follow(e) {
  const d = _drag, panel = $('panel-init');
  if (!d.active) {
    const dy = e.clientY - d.startY;
    if (!isSheetDrag(dy)) return;
    // dall'elenco si trascina il foglio solo verso il basso (e se l'elenco è in cima)
    if (d.fromList && (dy < 0 || $('panel-init').querySelector('.panel-scroll').scrollTop > 0)) { _drag = null; return; }
    d.active = true;
    panel.classList.add('sheet-dragging');
    if (!d.fromList) { try { d.handle.setPointerCapture(d.id); } catch { /* puntatore già finito */ } }
  }
  d.samples.push({ y: e.clientY, t: e.timeStamp });
  if (d.samples.length > 12) d.samples.shift();
  // porzione visibile: 56px (chiuso) … intera altezza
  const minVis = (HANDLE_PX + _safe) / d.total;
  const startVis = d.startFrac === 0 ? minVis : d.startFrac;
  const vis = Math.min(1, Math.max(minVis, startVis - (e.clientY - d.startY) / d.total));
  d.visible = vis;
  panel.style.transform = `translateY(${(1 - vis) * 100}%)`;
  // l'elenco finisce sempre al bordo visibile, anche partendo da "metà" (il padding di CSS vale solo da fermo)
  panel.style.paddingBottom = ((1 - vis) * d.total + 12) + 'px';
}

function _end(e, cancelled) {
  const d = _drag; _drag = null;
  if (!d) return;
  const panel = $('panel-init');
  // un tocco semplice non fa nulla qui: alterna il click nativo (anche da tastiera)
  if (!d.active) return;
  _suppressClick = true;   // il click che segue un trascinamento non deve alternare il foglio (si azzera al pointerdown successivo)
  panel.classList.remove('sheet-dragging');
  panel.style.transform = '';
  panel.style.paddingBottom = '';
  if (cancelled) return;
  // snapSheet ragiona su 0 (chiuso) / 0,5 / 1: la maniglia da sola (chiuso) conta 0, la "metà" vera conta 0,5
  const minVis = (HANDLE_PX + _safe) / d.total, h = half(d.total), v = d.visible;
  const part = v <= minVis ? 0 : v <= h ? v / h / 2 : 0.5 + (v - h) / (1 - h) / 2;
  set({ initSheet: snapSheet(d.from, part, _velocity(d.samples)) });
}

// Foglio chiuso (solo telefono): il contenuto dopo la maniglia non è raggiungibile da tastiera né da screen reader
let _inertRelease = null;   // rilasci dei figli di #panel-init (tranne la maniglia) resi inert
function _syncInert() {
  const panel = $('panel-init');
  const off = matchMedia(PHONE).matches && state.ui.initSheet === 'closed';
  if (off && !_inertRelease) _inertRelease = [...panel.children].filter(el => el.id !== 'turn-pill').map(holdInert);
  else if (!off && _inertRelease) { _inertRelease.forEach(r => r()); _inertRelease = null; }
}

function _scrollToActiveTurn() {
  const scroll = $('panel-init')?.querySelector('.panel-scroll');
  const row = $('grid-initiative-list')?.querySelector('.active-turn');
  if (!scroll || !row) return;
  // senza scrollIntoView sul documento: solo il contenitore dell'elenco si sposta
  const s = scroll.getBoundingClientRect(), r = row.getBoundingClientRect();
  if (r.top < s.top) scroll.scrollTop += r.top - s.top;
  else if (r.bottom > s.bottom) scroll.scrollTop += r.bottom - s.bottom;
}

function _watchDock() {
  const dock = $('my-dock'), bar = $('action-bar'), view = $('view-combat');
  if (!dock || !view || typeof ResizeObserver === 'undefined') return;
  // conta quello in vista tra dock e barra azioni (l'altro ha display:none)
  const visible = () => (bar && getComputedStyle(bar).display !== 'none' ? bar : dock);
  const probe = document.createElement('div');   // misura env(safe-area-inset-bottom)
  probe.style.cssText = 'position:fixed;left:0;bottom:0;width:0;visibility:hidden;pointer-events:none;height:env(safe-area-inset-bottom,0px)';
  document.body.appendChild(probe);
  const upd = () => {
    const el = visible();
    const h = getComputedStyle(el).display === 'none' ? 0 : Math.round(el.getBoundingClientRect().height);
    view.style.setProperty('--dock-h', h + 'px');
    _safe = h > 0 ? 0 : Math.round(probe.getBoundingClientRect().height);
    view.style.setProperty('--sheet-safe', _safe + 'px');
  };
  const ro = new ResizeObserver(upd);
  ro.observe(dock);
  if (bar) ro.observe(bar);
  window.addEventListener('resize', upd);
  upd();
}

// Chiamare una volta sola (idempotente)
export function init() {
  if (_inited) return;
  const handle = $('turn-pill'), panel = $('panel-init');
  if (!handle || !panel) return;
  _inited = true;
  _prev = state.ui.initSheet;

  // iOS Safari ignora touch-action per il pizzico di pagina: si ferma qui (registrato una volta sola)
  $('view-combat')?.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });

  handle.addEventListener('pointerdown', (e) => {
    if (!matchMedia(PHONE).matches || (e.pointerType === 'mouse' && e.button !== 0)) return;
    _begin(e, handle, false);
  });
  handle.addEventListener('pointermove', (e) => { if (_drag && !_drag.fromList && e.pointerId === _drag.id) _follow(e); });
  handle.addEventListener('pointerup', (e) => { if (_drag && !_drag.fromList) _end(e, false); });
  handle.addEventListener('pointercancel', (e) => { if (_drag && !_drag.fromList) _end(e, true); });
  // Invio/Spazio sulla maniglia generano un click senza puntatore: alterna comunque
  handle.addEventListener('click', (e) => {
    if (_suppressClick) { _suppressClick = false; e.stopPropagation(); return; }
    // la maniglia ferma il click: il "clic fuori" del documento non gira, quindi chiude lei i popover
    set({ initSheet: sheetToggle(state.ui.initSheet), spellsOpen: false, moreOpen: false, notesOpen: false, diceOpen: false, menuOpen: false });
    e.stopPropagation();
  }, true);

  // Dall'elenco: solo se in cima e verso il basso, altrimenti scorre l'elenco
  const list = panel.querySelector('.panel-scroll');
  list.addEventListener('pointerdown', (e) => {
    if (!matchMedia(PHONE).matches || e.pointerType === 'mouse' || list.scrollTop > 0) return;
    _begin(e, handle, true);
  });
  // Col dito verso il basso e l'elenco in cima non c'è nulla da scorrere: si annulla il gesto nativo,
  // altrimenti il browser manda pointercancel e il trascinamento muore. Verso l'alto resta lo scorrimento.
  list.addEventListener('touchmove', (e) => {
    if (!_drag?.fromList || !e.cancelable) return;
    const dy = e.touches[0].clientY - _drag.startY;
    if (_drag.active || (dy > 0 && list.scrollTop <= 0)) e.preventDefault();
  }, { passive: false });
  window.addEventListener('pointermove', (e) => { if (_drag?.fromList && e.pointerId === _drag.id) _follow(e); }, { passive: false });
  window.addEventListener('pointerup', (e) => { if (_drag?.fromList) _end(e, false); });
  window.addEventListener('pointercancel', (e) => { if (_drag?.fromList) _end(e, true); });
  // il click che segue un trascinamento dall'elenco non deve aprire una riga
  panel.addEventListener('click', (e) => {
    if (_suppressClick && !e.target.closest('#turn-pill')) { _suppressClick = false; e.stopPropagation(); e.preventDefault(); }
  }, true);

  // Turno in vista quando il foglio passa da chiuso ad aperto (mai se era già aperto)
  new MutationObserver(() => {
    const cur = state.ui.initSheet;
    if (_prev === 'closed' && cur !== 'closed') requestAnimationFrame(_scrollToActiveTurn);
    _prev = cur;
    _syncInert();
  }).observe($('view-combat'), { attributes: true, attributeFilter: ['data-init-sheet'] });

  matchMedia(PHONE).addEventListener('change', _syncInert);
  _syncInert();
  _watchDock();
}
