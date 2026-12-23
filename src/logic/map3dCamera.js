// Inquadratura della vista 3D, pura. Unità = casella: x = colonna, z = riga, y = altezza.
import { CELL, PAD } from './gridMath.js';

// Da zoom/pan dell'SVG (viewBox, preserveAspectRatio "meet") al centro inquadrato e alle caselle visibili in altezza.
export function frameFromView({ zoom, panX, panY }, cols, rows, width, height) {
  const vw = (cols * CELL + 2 * PAD) / zoom, vh = (rows * CELL + 2 * PAD) / zoom;
  const scale = Math.min(width / vw, height / vh);
  return {
    cx: (panX + vw / 2 - PAD) / CELL,
    cz: (panY + vh / 2 - PAD) / CELL,
    cells: (scale > 0 ? height / scale : vh) / CELL,
  };
}

// k = 0: a picco, quasi ortografica (coincide con la 2D); k = 1: inclinata di `pitch` (elevazione sul pavimento)
// e ruotata di `yaw` (0 = da sud). `aspect` non serve: il riquadro lo decide già frameFromView sull'altezza.
export function cameraPose({ cx, cz, cells }, yaw, pitch, k, aspect) {
  const fov = 8 + 24 * k;
  const dist = cells / 2 / Math.tan(fov * Math.PI / 360);
  const elev = Math.PI / 2 - k * (Math.PI / 2 - pitch), turn = yaw * k;
  const flat = dist * Math.cos(elev);
  return {
    position: [cx + flat * Math.sin(turn), dist * Math.sin(elev), cz + flat * Math.cos(turn)],
    target: [cx, 0, cz],
    fov,
  };
}
