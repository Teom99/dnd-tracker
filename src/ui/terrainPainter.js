// Il suolo dipinto: una tela sola per tutta la mappa (2D: immagine sotto le caselle; 3D: texture del pavimento).
// Caricato al primo uso (lazy.js). I colori dei terreni sono dati, non tema: di notte si vela l'immagine, non si ridipinge.
// Un pixel dipende solo dalla propria posizione e dalle caselle a meno di una casella di distanza: per questo basta
// ridipingere le caselle cambiate più un margine di una, con lo stesso risultato di una pittura intera.

const KINDS = ['', 'stone', 'wood', 'dirt', 'road', 'grass', 'forest', 'sand', 'snow', 'water', 'lava'];   // 0 = niente
const [, STONE, WOOD, DIRT, ROAD, GRASS, FOREST, SAND, SNOW, WATER, LAVA] = KINDS.keys();
const BASE = [[0, 0, 0], [165, 152, 128], [158, 114, 72], [150, 114, 80], [180, 147, 104], [156, 166, 104], [112, 122, 78],
  [211, 188, 135], [226, 226, 218], [92, 132, 142], [190, 82, 38]];
const INK = 'rgba(52,36,20,';
const U = 72;   // i segni a penna sono pensati su caselle da 72

const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const LATTICE = Float32Array.from({ length: 65536 }, (_, i) => hash(i & 255, i >> 8));
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b);
  const i0 = i & 255, i1 = (i + 1) & 255, j0 = (j & 255) << 8, j1 = ((j + 1) & 255) << 8;
  const p = LATTICE[i0 | j0], q = LATTICE[i0 | j1];
  const top = p + (LATTICE[i1 | j0] - p) * u;
  return top + (q + (LATTICE[i1 | j1] - q) * u - top) * v;
}

const _pixelKinds = new WeakMap();   // tela → terreno di ogni pixel, per lavaGlow
const _changes = new WeakMap();      // tela → changes()

// Riquadro ridipinto dopo la ridipintura numero `since` (w = 0: niente), per ricaricare solo quello; null = tela sconosciuta
export const changes = (canvas, since) => _changes.get(canvas)?.(since) ?? null;

export function createGround(cols, rows) {
  const px = Math.min(48, Math.floor(2048 / Math.max(cols, rows)));
  const W = cols * px, H = rows * px, S = px / U;
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const codes = new Uint8Array(cols * rows);    // casella → terreno dipinto
  const kinds = new Uint8Array(W * H);          // pixel → terreno, col confine piegato
  const uniform = new Uint8Array(cols * rows);  // casella uguale alle otto vicine: niente rumore né confini
  _pixelKinds.set(canvas, kinds);
  const stamps = new Int32Array(cols * rows);   // casella → numero dell'ultima ridipintura che l'ha toccata
  let painted = 0;
  _changes.set(canvas, (since) => {
    let c0 = cols, r0 = rows, c1 = -1, r1 = -1;
    stamps.forEach((n, i) => {
      if (n <= since) return;
      const c = i % cols, r = (i - c) / cols;
      c0 = Math.min(c0, c); r0 = Math.min(r0, r); c1 = Math.max(c1, c); r1 = Math.max(r1, r);
    });
    return c1 < 0 ? { at: painted, x: 0, y: 0, w: 0, h: 0 } : { at: painted, x: c0 * px, y: r0 * px, w: (c1 - c0 + 1) * px, h: (r1 - r0 + 1) * px };
  });

  const cellAt = (c, r) => codes[(r < 0 ? 0 : r >= rows ? rows - 1 : r) * cols + (c < 0 ? 0 : c >= cols ? cols - 1 : c)];
  const kindAt = (x, y) => { x |= 0; y |= 0; return kinds[(y < 0 ? 0 : y >= H ? H - 1 : y) * W + (x < 0 ? 0 : x >= W ? W - 1 : x)]; };
  const near = (x, y, n, k) => kindAt(x + n, y) !== k || kindAt(x - n, y) !== k || kindAt(x, y + n) !== k || kindAt(x, y - n) !== k;

  // il confine tra due terreni si piega col rumore: niente scalini a casella. Verso le caselle vuote resta dritto.
  function bend(cx, cy) {
    const i = cy * cols + cx, own = codes[i];
    let same = 1;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (cellAt(cx + dc, cy + dr) !== own) same = 0;
    uniform[i] = same;
    for (let y = cy * px; y < (cy + 1) * px; y++) {
      if (same || !own) { kinds.fill(own, y * W + cx * px, y * W + (cx + 1) * px); continue; }
      for (let x = cx * px; x < (cx + 1) * px; x++) {
        const u = x / px, v = y / px;
        const wx = u + (noise(u * 1.7, v * 1.7) - .5) * .7 + (noise(u * 5, v * 5) - .5) * .18;
        const wy = v + (noise(u * 1.7 + 9, v * 1.7 + 4) - .5) * .7 + (noise(u * 5 + 3, v * 5 + 7) - .5) * .18;
        kinds[y * W + x] = cellAt(Math.floor(wx), Math.floor(wy)) || own;
      }
    }
  }

  function wash(img, cx, cy) {
    const d = img.data, flat = uniform[cy * cols + cx];
    const n11 = Math.round(11 * S), n9 = Math.round(9 * S), n20 = Math.round(20 * S), n34 = Math.round(34 * S);
    let o = 0;
    for (let y = cy * px; y < (cy + 1) * px; y++) for (let x = cx * px; x < (cx + 1) * px; x++, o += 4) {
      const k = kinds[y * W + x], c = BASE[k];
      // macchie larghe, come acquerello
      const m = (noise(x / S / 55, y / S / 55) - .5) * 30 + (noise(x / S / 13, y / S / 13) - .5) * 14;
      let r = c[0] + m, gg = c[1] + m, b = c[2] + m * .8;
      if (flat) {
        if (k === WATER) { r -= 16; gg -= 16; b -= 9.6; }   // al largo è più fonda
      } else if (k === WATER || k === LAVA) {
        const lava = k === LAVA;
        if (near(x, y, 2, k)) { r = lava ? 70 : 52; gg = lava ? 40 : 56; b = lava ? 30 : 58; }        // riva a inchiostro
        else if (near(x, y, n11, k)) { if (lava) { r += 45; gg += 65; } else { r += 70; gg += 62; b += 48; } }   // schiuma / bordo acceso
        else if (kindAt(x, y - n20) !== k) { r -= 24; gg -= 24; b -= 20; }                             // ombra della sponda
        else if (!lava && !near(x, y, n34, k)) { r -= 16; gg -= 16; b -= 9.6; }
      } else if (kindAt(x, y - n9) === WATER || kindAt(x, y + n9) === WATER || kindAt(x - n9, y) === WATER || kindAt(x + n9, y) === WATER) {
        r -= 26; gg -= 24; b -= 20;   // terra bagnata
      } else if (near(x, y, 2, k)) { r -= 22; gg -= 22; b -= 16; }
      d[o] = r; d[o + 1] = gg; d[o + 2] = b; d[o + 3] = 255;
    }
  }

  // Segni a penna, uno stile per terreno. Una casella alla volta, col proprio ritaglio: il disegno di una casella è
  // sempre la stessa sequenza di tratti sullo stesso ritaglio, quindi identico che si ridipinga lei sola o tutta la mappa.
  // I reticoli sono quelli di tutta la mappa; da ognuno si prendono i punti i cui segni possono entrare nella casella.
  const stroke = (c, w, pts) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(...pts[0]); for (const p of pts.slice(1)) g.quadraticCurveTo(...p); g.stroke(); };
  const line = (c, w, x1, y1, x2, y2) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
  const dot = (c, x, y, rx, ry = rx, rot = 0) => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, 7); g.fill(); };
  const under = (x, y) => kindAt(x * S, y * S);
  // primo punto del reticolo (inizio `from`, passo `step`) da `min` in poi
  const first = (from, step, min) => from + Math.max(0, Math.ceil((min - from) / step)) * step;

  function ink(cx, cy) {
    const x0 = cx * U, y0 = cy * U, x1 = x0 + U, y1 = y0 + U, W0 = cols * U, H0 = rows * U;
    g.save();
    g.beginPath();
    g.rect(cx * px, cy * px, px, px);
    g.clip();
    g.scale(S, S);
    g.lineCap = 'round';

    const M = 24;   // scarto del punto più mezzo segno
    for (let gy = first(6, 15, y0 - M); gy < Math.min(H0, y1 + M); gy += 15) for (let gx = first(6, 15, x0 - M); gx < Math.min(W0, x1 + M); gx += 15) {
      const x = gx + (hash(gx, gy) - .5) * 14, y = gy + (hash(gy, gx) - .5) * 14, k = under(x, y), h = hash(x, y);
      if (k === GRASS && h < .3) { for (const dx of [-4, 0, 4]) stroke(INK + '.38)', 1.4, [[x + dx * .4, y + 4], [x + dx, y, x + dx * 1.5, y - 5 - (dx ? 0 : 2)]]); if (h < .025) dot('#f2e7c4', x + 6, y - 2, 2.4); }
      else if (k === FOREST && h < .4) dot(h < .2 ? 'rgba(150,104,52,.6)' : INK + '.3)', x, y, 5, 2.4, h * 20);
      else if (k === ROAD && h < .16) { dot('rgba(230,208,166,.8)', x, y, 3 + h * 16, 2 + h * 9, h * 9); stroke(INK + '.3)', 1, [[x - 4, y + 4], [x, y + 6, x + 5, y + 3]]); }
      else if (k === DIRT && h < .22) { if (h < .07) line(INK + '.3)', 1.2, x - 5, y + 2, x + 4, y - 1); else dot(h < .15 ? INK + '.28)' : 'rgba(216,184,140,.6)', x, y, 1.4 + h * 8, 1 + h * 5, h * 30); }
      else if (k === SAND && h < .4) dot(INK + '.22)', x, y, 1.2);
      else if (k === SNOW && h < .14) stroke('rgba(120,140,160,.45)', 1.6, [[x - 7, y], [x, y - 5, x + 7, y]]);
      else if (k === WATER && h < .12 && under(x - 14, y) === k && under(x + 14, y) === k) stroke('rgba(222,238,232,.7)', 2, [[x - 11, y], [x - 5, y - 6, x, y], [x + 5, y + 6, x + 11, y]]);
      else if (k === LAVA && h < .14) dot(h < .07 ? 'rgba(255,206,90,.9)' : 'rgba(90,30,16,.75)', x, y, 8, 5, h * 30);
    }
    // lastricato: pietre sfalsate
    for (let y = first(0, 24, y0 - 24); y < Math.min(H0, y1); y += 24) {
      const from = (y / 24 % 2) * -16;
      for (let x = first(from, 34, x0 - 34); x < Math.min(W0, x1); x += 34) {
        if (under(x + 3, y + 3) !== STONE || under(x + 29, y + 19) !== STONE) continue;
        g.strokeStyle = INK + '.45)'; g.lineWidth = 1.6; g.beginPath(); g.roundRect(x + 1, y + 1, 31, 21, 6); g.stroke();
      }
    }
    // assi: fughe a pezzi corti (seguono il confine piegato), giunte e venature sparse
    for (let y = first(0, 18, y0 - 18); y < Math.min(H0, y1); y += 18) for (let x = first(0, 18, x0 - 18); x < Math.min(W0, x1 + 1); x += 18) {
      if (under(x + 9, y + 9) !== WOOD) continue;
      const h = hash(x / 18, y / 18);
      line(INK + '.5)', 1.6, x, y + 17, x + 18, y + 17);
      if (h < .2) { line(INK + '.5)', 1.6, x + 4, y, x + 4, y + 17); dot(INK + '.55)', x + 8, y + 9, 1.3); }
      else if (h > .6) line(INK + '.22)', 1, x + 2, y + 4 + h * 9, x + 15, y + 3 + h * 9);
    }
    // griglia leggera, per contare le caselle: dentro la casella, non sborda su quelle vuote
    g.fillStyle = INK + '.2)';
    g.fillRect(x0, y0, U, 1.5); g.fillRect(x0, y0 + 1.5, 1.5, U - 1.5);
    g.restore();
  }

  function update(floors) {
    const dirty = new Uint8Array(cols * rows);
    let changed = false;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const code = Math.max(0, KINDS.indexOf(floors[`${c}_${r}`]));
      if (code === codes[r * cols + c]) continue;
      codes[r * cols + c] = code;
      changed = true;
      for (let y = Math.max(0, r - 1); y <= Math.min(rows - 1, r + 1); y++) for (let x = Math.max(0, c - 1); x <= Math.min(cols - 1, c + 1); x++) dirty[y * cols + x] = 1;
    }
    if (!changed) return false;
    painted++;
    dirty.forEach((v, i) => { if (v) stamps[i] = painted; });
    const cells = [];
    dirty.forEach((v, i) => {
      if (!v) return;
      const c = i % cols, r = (i - c) / cols;
      bend(c, r);   // prima tutti i terreni per pixel: i confini guardano le caselle accanto
      if (codes[i]) cells.push(i); else g.clearRect(c * px, r * px, px, px);
    });
    if (cells.length) {
      const img = g.createImageData(px, px);
      for (const i of cells) {
        const c = i % cols, r = (i - c) / cols;
        wash(img, c, r);
        g.putImageData(img, c * px, r * px);
        ink(c, r);
      }
    }
    return true;
  }

  return { canvas, px, update };
}

// Tela nera con la sola lava del suolo: di notte fa luce da sé. `rect` = solo quel riquadro (vedi changes)
export function lavaGlow(canvas, out = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height }),
  { x, y, w, h } = { x: 0, y: 0, w: canvas.width, h: canvas.height }) {
  const kinds = _pixelKinds.get(canvas);
  const img = canvas.getContext('2d').getImageData(x, y, w, h), d = img.data;
  for (let i = 0; i < w * h; i++) {
    if (kinds[(y + (i / w | 0)) * canvas.width + x + i % w] !== LAVA) d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 0;
    d[i * 4 + 3] = 255;
  }
  out.getContext('2d').putImageData(img, x, y);
  return out;
}
