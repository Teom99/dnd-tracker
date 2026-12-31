// La parte di finestra davvero in vista. Con la tastiera del telefono aperta la pagina non si accorcia
// (iPhone, e Android da Chrome 108): cambia solo visualViewport, e innerHeight conta anche ciò che sta sotto i tasti.
const MIN_KB = 120;   // meno di così è la barra del browser che va e viene, non la tastiera

let _probe = null;

// Altezza della pagina senza contare la tastiera, misurata da un elemento fisso a tutta altezza
function _full() {
  if (!_probe) {
    _probe = document.createElement('div');
    _probe.setAttribute('aria-hidden', 'true');
    _probe.style.cssText = 'position:fixed;top:0;bottom:0;left:0;width:0;visibility:hidden;pointer-events:none';
    document.body.append(_probe);
  }
  return _probe.offsetHeight || window.innerHeight;
}

// { top, bottom, full }: bordi visibili nelle coordinate di getBoundingClientRect e di position: fixed
export function visibleBand() {
  const full = _full(), vv = window.visualViewport;
  // pagina ingrandita col pizzico: non è la tastiera, vale tutta la finestra
  if (!vv || vv.scale > 1.05 || full - vv.height < MIN_KB) return { top: 0, bottom: full, full };
  const top = Math.max(0, vv.offsetTop);
  return { top, bottom: Math.min(full, top + vv.height), full };
}

// Tiene --kb (altezza coperta dalla tastiera) e --vv-top (spostamento della parte visibile) su <html>:
// le finestre (.veil) si centrano nello spazio che resta, e i loro bottoni non finiscono sotto i tasti.
// onChange: chi deve riposizionarsi da sé (selettore dell'azione).
const _watchers = new Set();
export function onViewportChange(fn) { _watchers.add(fn); return () => _watchers.delete(fn); }

let _started = false;
export function watchKeyboard() {
  const vv = window.visualViewport;
  if (_started || !vv) return;
  _started = true;
  const root = document.documentElement;
  let open = false;
  const update = () => {
    const b = visibleBand(), kb = Math.max(0, Math.round(b.full - b.bottom));
    const now = kb > 0 || b.top > 0;
    if (now || open) {
      root.style.setProperty('--kb', kb + 'px');
      root.style.setProperty('--vv-top', Math.round(b.top) + 'px');
      root.toggleAttribute('data-kb', now);
    }
    // Chiudendo la tastiera l'iPhone può lasciare spostata la schermata di gioco, che non scorre: si rimette a posto
    if (open && !now && document.body.classList.contains('in-combat') && (window.scrollY || window.scrollX)) window.scrollTo(0, 0);
    if (now && !open) _showField();
    open = now;
    _watchers.forEach(fn => fn());
  };
  vv.addEventListener('resize', update);
  vv.addEventListener('scroll', update);
}

// Tastiera appena comparsa: il campo attivo resta in vista scorrendo solo la sua finestra, mai la pagina
function _showField() {
  const f = document.activeElement;
  const box = f?.matches?.('input, textarea, select') && f.closest('.modal-frame');
  if (!box) return;
  requestAnimationFrame(() => {
    const b = box.getBoundingClientRect(), r = f.getBoundingClientRect();
    if (r.top < b.top + 8) box.scrollTop += r.top - b.top - 8;
    else if (r.bottom > b.bottom - 12) box.scrollTop += r.bottom - b.bottom + 12;
  });
}
