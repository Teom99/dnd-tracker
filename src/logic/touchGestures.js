// Gesti su telefono (puri, senza DOM): pizzico sulla mappa, intento del primo dito,
// foglio dell'iniziativa. Nessuna scrittura su Firebase: è tutto stato locale.

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;
export const TOUCH_HOLD_MS = 120;
export const TOUCH_MOVE_PX = 6;
export const TAP_SLOP_PX = 10;   // mappa 3D: un dito trema, entro questi px (|dx|+|dy|) è ancora un tocco
// Oltre quanto un trascinamento sulla mappa 3D non è più un clic (col mouse come in 2D)
export const tapSlop = (pointerType) => (pointerType === 'touch' ? TAP_SLOP_PX : 3);
export const SHEET_DRAG_PX = 8;
export const SHEET_FLICK = 0.5; // px/ms

// Zoom in [1, 4], pan in [0, total − total/zoom].
export function clampView(view, totalW, totalH) {
  const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, view.zoom));
  const clampPan = (p, total) => Math.min(total - total / zoom, Math.max(0, p));
  return { zoom, panX: clampPan(view.panX, totalW), panY: clampPan(view.panY, totalH) };
}

// Barre di scorrimento della mappa (zoom > 1). Frazioni della corsa: size = parte visibile (1/zoom),
// start = dove inizia la parte visibile. Servono per disegnare il cursore della barra.
export function scrollThumb(pan, total, zoom) {
  const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom || 1));
  const size = 1 / z;
  const start = total > 0 ? pan / total : 0;
  return { size, start: Math.min(1 - size, Math.max(0, start)) };
}

// Inverso di scrollThumb: dalla frazione d'inizio del cursore al pan in coordinate SVG (limitato).
export function panFromThumb(start, total, zoom) {
  const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom || 1));
  return Math.min(total - total / z, Math.max(0, start * total));
}

// Pizzico sul trackpad (Chrome/Firefox/Edge lo mandano come rotella con ctrlKey) o Ctrl+rotella del mouse:
// fattore di zoom da un deltaY. deltaMode 1 = righe (rotella "a scatti" di alcuni mouse), 2 = pagine.
// Negativo = dita che si allargano = ingrandisci. Limitato per evento: niente salti su un colpo di rotella.
export function wheelZoomFactor(deltaY, deltaMode = 0) {
  const px = deltaY * (deltaMode === 1 ? 16 : deltaMode === 2 ? 400 : 1);
  const step = Math.max(-50, Math.min(50, px));
  return Math.exp(-step * 0.01);
}

// Il punto SVG (ax, ay) resta nella stessa posizione relativa del viewBox.
export function zoomAround(view, newZoom, ax, ay, totalW, totalH) {
  const fx = (ax - view.panX) / (totalW / view.zoom);
  const fy = (ay - view.panY) / (totalH / view.zoom);
  return clampView({
    zoom: newZoom,
    panX: ax - fx * (totalW / newZoom),
    panY: ay - fy * (totalH / newZoom),
  }, totalW, totalH);
}

// Pizzico a due dita: zoom dal rapporto delle distanze, poi la mappa segue il centro delle dita.
export function pinchView(startView, anchor, distRatio, midDx, midDy, svgPerPx, totalW, totalH) {
  const newZoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, startView.zoom * distRatio));
  const z = zoomAround(startView, newZoom, anchor.x, anchor.y, totalW, totalH);
  const k = svgPerPx * startView.zoom / newZoom;
  return clampView({ zoom: z.zoom, panX: z.panX - midDx * k, panY: z.panY - midDy * k }, totalW, totalH);
}

// Cosa vuol fare il primo dito: aspettare, usare lo strumento, o è l'inizio di un gesto.
export function touchIntent({ pointers, elapsedMs, movedPx }) {
  if (pointers >= 2) return 'gesture';
  if (movedPx > TOUCH_MOVE_PX || elapsedMs >= TOUCH_HOLD_MS) return 'tool';
  return 'wait';
}

export const SHEET_STATES = ['closed', 'half', 'full'];
const SHEET_FRAC = { closed: 0, half: 0.5, full: 1 };

// Dove si ferma il foglio al rilascio. velocity: px/ms, positiva = verso l'alto.
export function snapSheet(from, visibleFrac, velocity) {
  if (Math.abs(velocity) > SHEET_FLICK) {
    const i = SHEET_STATES.indexOf(from) + (velocity > 0 ? 1 : -1);
    return SHEET_STATES[Math.min(SHEET_STATES.length - 1, Math.max(0, i))];
  }
  return SHEET_STATES.reduce((best, s) =>
    Math.abs(SHEET_FRAC[s] - visibleFrac) < Math.abs(SHEET_FRAC[best] - visibleFrac) ? s : best);
}

export function sheetToggle(cur) {
  return cur === 'closed' ? 'half' : 'closed';
}

export function isSheetDrag(dy) {
  return Math.abs(dy) > SHEET_DRAG_PX;
}
