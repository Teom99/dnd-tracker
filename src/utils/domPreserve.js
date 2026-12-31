// Preserva focus, valore, posizione del cursore e scroll di un campo mentre il
// suo contenitore viene ricostruito (es. da un re-render innescato da un update
// Firebase non correlato, come un altro giocatore che muove un token).
//
// Uso tipico:
//   const snap = captureFocusState(container);
//   container.innerHTML = ...;       // rebuild
//   restoreFocusState(container, snap);

export function captureFocusState(root) {
  const el = document.activeElement;
  if (!root || !el || !root.contains(el) || el === root) return null;

  const selector = _buildSelector(el);
  if (!selector) return null;

  return {
    selector,
    value:      'value' in el ? el.value : undefined,
    selStart:   typeof el.selectionStart === 'number' ? el.selectionStart : null,
    selEnd:     typeof el.selectionEnd   === 'number' ? el.selectionEnd   : null,
    scrollTop:  el.scrollTop,
  };
}

export function restoreFocusState(root, snapshot) {
  if (!root || !snapshot) return;
  const el = root.querySelector(snapshot.selector);
  if (!el) return;

  if (snapshot.value !== undefined && 'value' in el) el.value = snapshot.value;
  el.focus({ preventScroll: true });
  if (snapshot.selStart !== null && typeof el.setSelectionRange === 'function') {
    try { el.setSelectionRange(snapshot.selStart, snapshot.selEnd); } catch { /* input type non testuale */ }
  }
  if (typeof snapshot.scrollTop === 'number') el.scrollTop = snapshot.scrollTop;
}

// Campi modificati e non ancora salvati, e <details data-id> aperti: ricostruire il contenitore con innerHTML li
// perderebbe (la scheda si ridisegna a ogni suo cambio, anche fatto da un altro dispositivo). `fields` = solo i campi
// che si salvano con un bottone: uno che si salva da sé deve invece prendere il valore nuovo.
export function captureEdits(root, fields) {
  if (!root) return null;
  return {
    open:  [...root.querySelectorAll('details[data-id][open]')].map(d => d.dataset.id),
    edits: [...root.querySelectorAll(fields)].filter(el => el.value !== el.defaultValue)
      .map(el => [_buildSelector(el), el.value]).filter(([sel]) => sel),
  };
}

export function restoreEdits(root, snapshot) {
  if (!root || !snapshot) return;
  for (const d of root.querySelectorAll('details[data-id]')) if (snapshot.open.includes(d.dataset.id)) d.open = true;
  for (const [sel, value] of snapshot.edits) { const el = root.querySelector(sel); if (el) el.value = value; }
}

// Ridisegnare lasciando fermo ciò che si sta guardando: se più in alto arriva o se ne va una riga (un colpo nel diario,
// una creatura nell'elenco, un oggetto aggiunto dall'altro telefono) quelle in vista non scappano. Safari da sé non lo fa.
// root = ciò che si ridisegna; si regola il riquadro che lo fa scorrere. Le righe si riconoscono dai data-* loro.
const ROWS = '[data-id], [data-combatant-id], [data-note-id], [data-log]';
let _lastTap = 0;
document.addEventListener('click', () => { _lastTap = Date.now(); }, true);

export function keepInView(root, change) {
  let box = root;
  while (box && !(box.scrollTop > 0 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  if (!box) { change(); return; }   // niente è stato fatto scorrere: non c'è un punto da tenere
  const y = box.scrollTop, before = _rowTops(root, box.getBoundingClientRect());
  change();
  // hai appena toccato qualcosa: le righe si spostano per tua scelta, resta fermo il riquadro
  const shift = Date.now() - _lastTap < 400 ? 0 : _commonShift(before, _rowTops(root));
  if (Math.abs(box.scrollTop - y - shift) >= 1) box.scrollTop = y + shift;
}

// Chiave → posizione delle righe (con `seen` solo quelle in vista); due uguali non dicono niente
function _rowTops(root, seen = null) {
  const m = new Map();
  for (const e of root.querySelectorAll(ROWS)) {
    const r = e.getBoundingClientRect();
    if (!r.height || (seen && (r.bottom <= seen.top || r.top >= seen.bottom))) continue;
    const k = e.localName + e.className + JSON.stringify(e.dataset);
    m.set(k, m.has(k) ? null : r.top);
  }
  return m;
}

// Di quanto si sono spostate insieme le righe in vista; 0 se non è la maggior parte (elenco riordinato)
function _commonShift(before, after) {
  const n = new Map();
  let all = 0;
  for (const [k, top] of before) {
    if (top == null || after.get(k) == null) continue;
    const d = Math.round(after.get(k) - top);
    n.set(d, (n.get(d) || 0) + 1); all++;
  }
  const [d, many] = [...n].sort((a, b) => b[1] - a[1])[0] || [0, 0];
  return many * 2 > all ? d : 0;
}

function _buildSelector(el) {
  if (!el || el.nodeType !== 1) return null;
  const tag  = el.tagName.toLowerCase();
  const cls  = el.classList.length ? '.' + Array.from(el.classList).map(_cssEscape).join('.') : '';
  const data = Array.from(el.attributes)
    .filter(a => a.name.startsWith('data-'))
    .map(a => `[${a.name}="${_cssEscape(a.value)}"]`)
    .join('');
  if (!cls && !data) return null;
  return `${tag}${cls}${data}`;
}

function _cssEscape(s) {
  return window.CSS?.escape ? CSS.escape(s) : String(s).replace(/([^\w-])/g, '\\$1');
}
