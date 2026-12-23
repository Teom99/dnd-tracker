// Cosa fa un puntatore sulla mappa 3D. Puro. 'tool' = lo lascia allo strumento (GridUI).
// Con uno strumento che disegna il primo dito e il tasto sinistro disegnano: si ruota con due dita o col destro.
export function gestureIntent({ pointerType, button, pointers, drawing }) {
  if (pointers >= 2) return drawing ? 'rotateZoom' : 'zoomPan';
  if (pointerType === 'mouse' && button === 1) return 'pan';
  if (pointerType === 'mouse' && button === 2) return 'rotate';
  return drawing ? 'tool' : 'rotate';
}
