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
    map: [cols / 2 + PAD / CELL, rows / 2 + PAD / CELL],   // mezze misure della mappa col suo margine, in caselle
  };
}

// k = 0: a picco, quasi ortografica (coincide con la 2D); k = 1: inclinata di `pitch` (elevazione sul pavimento)
// e ruotata di `yaw` (0 = da sud). Inclinata, il lato vicino si allarga: la telecamera arretra quanto serve perché
// ciò che la 2D mostra della mappa resti tutto dentro (telefono in verticale). A k = 0 la distanza è quella della 2D.
// Il conto è a yaw 0, così ruotando la mappa non "respira".
export function cameraPose({ cx, cz, cells, map }, yaw, pitch, k, aspect) {
  const fov = 8 + 24 * k;
  const tan = Math.tan(fov * Math.PI / 360);
  const elev = Math.PI / 2 - k * (Math.PI / 2 - pitch), turn = yaw * k;
  const halfW = Math.min(cells * aspect / 2, map[0]), halfH = Math.min(cells / 2, map[1]);
  const dist = Math.max(cells / 2 / tan, halfH * Math.cos(elev) + Math.max(halfW / aspect, halfH * Math.sin(elev)) / tan);
  const flat = dist * Math.cos(elev);
  return {
    position: [cx + flat * Math.sin(turn), dist * Math.sin(elev), cz + flat * Math.cos(turn)],
    target: [cx, 0, cz],
    fov,
  };
}

// Muri da abbassare: quelli con pavimento "dietro" (dal lato opposto alla telecamera), anche in diagonale.
export function lowWalls(wall, cols, rows, yaw) {
  const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
  const sx = Math.abs(dx) > 0.38 ? Math.sign(dx) : 0, sz = Math.abs(dz) > 0.38 ? Math.sign(dz) : 0;   // 0.38 ≈ sin 22.5°
  const floor = (c, r) => c >= 0 && c < cols && r >= 0 && r < rows && !wall.has(`${c}_${r}`);
  return new Set([...wall].filter((key) => {
    const [c, r] = key.split('_').map(Number);
    return (sx && floor(c + sx, r)) || (sz && floor(c, r + sz)) || (sx && sz && floor(c + sx, r + sz));
  }));
}

// Il passaggio 2D <-> 3D, da t = 0 (griglia) a t = 1 (3D): la griglia sfuma, la telecamera si inclina,
// i muri crescono, le pedine si alzano. Il ritorno è lo stesso percorso all'indietro.
export function transitionParts(t) {
  const ss = (a, b) => { const x = Math.max(0, Math.min(1, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
  return { svg: 1 - ss(0, 0.3), camera: ss(0, 1), walls: ss(0.15, 0.75), tokens: ss(0.45, 0.95) };
}
