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
