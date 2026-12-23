// Passaggio tra la mappa 2D (SVG) e la vista 3D, al primo uso (map3dUI). La scelta è di ciascun client.
import * as GridUI from '../ui/GridUI.js';
import * as Map3D from '../ui/Map3D.js';
import { showError } from '../ui/UI.js';

let _on = false;    // aperta o in apertura
let _off = null;    // ascolto della scena

const _save = (v) => { try { localStorage.setItem('dnd-map-view', v); } catch { /* storage non disponibile */ } };

function _button(is3d) {
  const b = document.getElementById('btn-map-view');
  if (!b) return;
  b.textContent = is3d ? '2D' : '3D';
  b.title = is3d ? 'Torna alla mappa 2D' : 'Vista 3D';
  b.setAttribute('aria-label', b.title);
}

function _fail(err) {
  console.warn('vista 3D', err);
  close();
  showError('La vista 3D non è disponibile su questo dispositivo: resta la mappa.');
}

export async function open() {
  if (_on) return;
  _on = true;
  const container = document.getElementById('grid-container');
  try {
    if (!await Map3D.mount(container, () => _fail('contesto WebGL perso'))) return;
  } catch (err) { _fail(err); return; }
  GridUI.endStroke();
  container.dataset.view = '3d';
  GridUI.setSurface(Map3D.surface);
  Map3D.setProgress(1);
  Map3D.update(GridUI.getScene());
  _off = GridUI.onSceneChange(() => Map3D.update(GridUI.getScene()));
  _button(true);
}

// Chiude senza toccare la scelta salvata (uscita dalla sessione, errore)
export function close() {
  if (!_on) return;
  GridUI.endStroke();
  _on = false;
  _off?.();
  _off = null;
  Map3D.dispose();
  delete document.getElementById('grid-container')?.dataset.view;
  GridUI.setSurface(null);
  _button(false);
}
export { close as dispose };

export function toggle() {
  _save(_on ? '2d' : '3d');
  if (_on) close(); else open();
}
