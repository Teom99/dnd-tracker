// Passaggio tra la mappa 2D (SVG) e la vista 3D, al primo uso (map3dUI). La scelta è di ciascun client.
import * as GridUI from '../ui/GridUI.js';
import * as Map3D from '../ui/Map3D.js';
import { showError } from '../ui/UI.js';
import { transitionParts } from '../logic/map3dCamera.js';

const MS = 1400;    // durata della transizione

let _on = false;    // aperta, in apertura o in chiusura
let _off = null;    // ascolto della scena
let _try = 0;       // close() la alza: un caricamento ancora in attesa si ritira, errori compresi
let _t = 0;         // 0 = griglia, 1 = 3D
let _to = 1;        // dove sta andando
let _raf = 0;

const _save = (v) => { try { localStorage.setItem('dnd-map-view', v); } catch { /* storage non disponibile */ } };
const _container = () => document.getElementById('grid-container');

// Durante la transizione lo zoom non agisce nemmeno da tastiera (il puntatore lo ferma già map3d.css)
document.querySelector('.grid-zoom')?.addEventListener('click', (e) => {
  if (_container()?.dataset.view === '3d-move' && !e.target.closest('#btn-map-view')) e.stopPropagation();
}, true);

function _button(is3d) {
  const b = document.getElementById('btn-map-view');
  if (!b) return;
  b.textContent = is3d ? '2D' : '3D';
  b.title = is3d ? 'Torna alla mappa 2D' : 'Vista 3D';
  b.setAttribute('aria-label', b.title);   // il nome contiene il testo visibile
  b.setAttribute('aria-pressed', String(is3d));
}

// Errore vero: la scelta non si tiene, o tornerebbe a ogni ingresso in sessione
function _fail(err) {
  console.warn('vista 3D', err);
  close();
  _save('2d');
  showError('La vista 3D non è disponibile su questo dispositivo: resta la mappa.');
}

// Contesto perso e non ridato: non è colpa del dispositivo, la scelta resta
function _interrupted() {
  console.warn('vista 3D', 'contesto WebGL perso');
  close();
  showError('La vista 3D si è interrotta: resta la mappa.');
}

function _svgOpacity(value) {
  const svg = _container()?.querySelector(':scope > svg.sq-svg');
  if (svg) svg.style.opacity = value;
}

function _apply() {
  _svgOpacity(transitionParts(_t).svg);
  Map3D.setProgress(_t);
}

function _end() {
  _raf = 0;
  if (!_to) { close(); return; }
  _apply();
  _svgOpacity('');
  _container().dataset.view = '3d';
}

// Porta la vista verso `to` da dove si trova; finché si muove la mappa non riceve input (map3d.css)
function _run(to) {
  cancelAnimationFrame(_raf);
  _to = to;
  _button(to === 1);
  _container().dataset.view = '3d-move';
  GridUI.refreshGround();   // l'SVG torna a vedersi
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { _t = to; _end(); return; }
  let last = null;   // l'orologio parte al primo fotogramma: il primo disegno (shader) non mangia la transizione
  const step = (now) => {
    const dt = Math.min(100, now - (last ?? now));   // uno scatto non fa saltare il percorso
    last = now;
    _t = Math.max(0, Math.min(1, _t + (to ? 1 : -1) * dt / MS));
    if (_t === to) { _end(); return; }
    _apply();
    _raf = requestAnimationFrame(step);
  };
  _apply();
  _raf = requestAnimationFrame(step);
}

export async function open() {
  if (_on) return;
  _on = true;
  const mine = ++_try;
  const container = _container();
  try {
    const mounted = await Map3D.mount(container, _interrupted);
    if (mine !== _try || !mounted) return;
  } catch (err) { if (mine === _try) _fail(err); return; }
  GridUI.endStroke();
  GridUI.setSurface(Map3D.surface);
  Map3D.update(GridUI.getScene());
  _off = GridUI.onSceneChange(() => Map3D.update(GridUI.getScene()));
  _run(1);
}

// Chiude subito, senza toccare la scelta salvata (uscita dalla sessione, errore, fine del ritorno)
export function close() {
  if (!_on) return;
  GridUI.endStroke();
  _on = false;
  _try++;
  cancelAnimationFrame(_raf);
  _raf = _t = 0;
  _off?.();
  _off = null;
  Map3D.dispose();
  _svgOpacity('');
  delete _container()?.dataset.view;
  GridUI.setSurface(null);
  _button(false);
}
export { close as dispose };

export function toggle() {
  if (!_on) { _save('3d'); return open(); }
  const to = _off && !_to ? 1 : 0;   // a metà strada si inverte
  _save(to ? '3d' : '2d');
  if (!_off) { close(); return; }    // ancora in caricamento
  GridUI.endStroke();
  _run(to);
}
