// Ciò che nella 2D sta a terra (raggio, aree, traiettorie, anteprime) disegnato su una tela stesa sul pavimento
// della vista 3D: muri e pedine la coprono. Unità di disegno = casella; spessori come nella 2D (40 a casella).
const u = (px) => px / 40;

function cellsFill(g, keys, color, alpha) {
  g.fillStyle = color;
  g.globalAlpha = alpha;
  for (const key of keys || []) {
    const [c, r] = key.split('_').map(Number);
    g.fillRect(c, r, 1, 1);
  }
  g.globalAlpha = 1;
}

// Contorno di un'area (areaOutline) con le righe diagonali della 2D
function outline(g, o, color, dashed) {
  if (!o) return;
  const path = new Path2D();
  if (o.kind === 'circle') path.arc(o.cx, o.cy, o.r, 0, 2 * Math.PI);
  else { o.points.forEach(([x, y], i) => path[i ? 'lineTo' : 'moveTo'](x, y)); path.closePath(); }
  const pts = o.kind === 'circle' ? [[o.cx - o.r, o.cy - o.r], [o.cx + o.r, o.cy + o.r]] : o.points;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  g.save();
  g.clip(path);
  g.fillStyle = g.strokeStyle = color;
  g.globalAlpha = 0.1;
  g.fillRect(x0, y0, x1 - x0, y1 - y0);
  g.globalAlpha = 0.45;
  g.lineWidth = u(1.5);
  g.beginPath();
  for (let k = x0 + y0; k < x1 + y1; k += u(10)) { g.moveTo(k - y0, y0); g.lineTo(k - y1, y1); }
  g.stroke();
  g.restore();
  g.strokeStyle = color;
  g.globalAlpha = 0.9;
  g.lineWidth = u(2.5);
  g.lineJoin = 'round';
  g.setLineDash(dashed ? [u(6), u(4)] : []);
  g.stroke(path);
  g.setLineDash([]);
  g.globalAlpha = 1;
}

// Spostamento: il footprint sotto il puntatore, grigio se non ci si può andare
function ghost(g, { col, row, n, ok, tone }, colors) {
  g.fillStyle = g.strokeStyle = colors[ok ? tone : 'dead'];
  g.globalAlpha = 0.18;
  g.fillRect(col + u(1.5), row + u(1.5), n - u(3), n - u(3));
  g.globalAlpha = 0.75;
  g.lineWidth = u(1.5);
  g.setLineDash([u(5), u(4)]);
  g.strokeRect(col + u(1.5), row + u(1.5), n - u(3), n - u(3));
  g.setLineDash([]);
  g.lineWidth = u(3.5);
  g.beginPath(); g.arc(col + n / 2, row + n / 2, n / 2 - u(4.75), 0, 2 * Math.PI); g.stroke();
  g.globalAlpha = 1;
}

// Anteprima di pennello e forme; senza colore è la gomma (solo contorno)
function preview(g, { cells, color }, colors) {
  g.strokeStyle = g.fillStyle = color || colors.text;
  g.lineWidth = u(1.5);
  g.setLineDash(color ? [] : [u(4), u(3)]);
  for (const key of cells) {
    const [c, r] = key.split('_').map(Number);
    if (color) { g.globalAlpha = 0.28; g.fillRect(c + u(1), r + u(1), u(38), u(38)); }
    g.globalAlpha = 0.8;
    g.strokeRect(c + u(1), r + u(1), u(38), u(38));
  }
  g.setLineDash([]);
  g.globalAlpha = 1;
}

function arrow(g, { x1, y1, x2, y2 }, colors) {
  const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  const hl = u(11), hw = u(6.5), hx = x2 - ux * hl, hy = y2 - uy * hl;
  const line = () => { g.beginPath(); g.moveTo(x1, y1); g.lineTo(len > hl ? hx : x2, len > hl ? hy : y2); g.stroke(); };
  const head = () => { g.beginPath(); g.moveTo(x2, y2); g.lineTo(hx - uy * hw, hy + ux * hw); g.lineTo(hx + uy * hw, hy - ux * hw); g.closePath(); };
  g.strokeStyle = g.fillStyle = colors.paperHi;
  g.globalAlpha = 0.6;
  g.lineCap = 'round';
  g.lineWidth = u(5.5);
  line();
  g.lineWidth = u(3); head(); g.fill(); g.stroke();
  g.globalAlpha = 1;
  g.lineCap = 'butt';
  g.strokeStyle = g.fillStyle = colors.ally;
  g.lineWidth = u(2.5);
  g.setLineDash([u(7), u(5)]);
  line();
  g.setLineDash([]);
  head(); g.fill();
}

// `paint` = [casella, colore] dipinti sopra un terreno (gli altri li colora il pavimento)
export function drawGround(ctx, scene, pxPerCell, colors, paint = []) {
  const g = ctx, hover = scene.hover || {};
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, g.canvas.width, g.canvas.height);
  g.setTransform(pxPerCell, 0, 0, pxPerCell, 0, 0);
  cellsFill(g, scene.reach, colors.heading, 0.2);
  cellsFill(g, scene.areaCells, colors.foe, 0.22);
  if (hover.cell) cellsFill(g, [`${hover.cell.col}_${hover.cell.row}`], colors.text, 0.12);
  for (const [key, color] of paint) cellsFill(g, [key], color, 0.45);   // come sulla 2D
  for (const { area, outline: o } of scene.areas || []) {
    outline(g, o, colors.foe);
    g.fillStyle = colors.foe;
    g.beginPath(); g.arc(area.originCol + 0.5, area.originRow + 0.5, u(4.5), 0, 2 * Math.PI); g.fill();
  }
  if (hover.move) ghost(g, hover.move, colors);
  if (hover.template) outline(g, hover.template.outline, colors.foe, true);
  if (hover.draw) preview(g, hover.draw, colors);
  if (hover.shape) preview(g, hover.shape, colors);
  for (const a of scene.arrows || []) arrow(g, a, colors);
}

// Le scritte di ciò che sta a terra, per lo strato HTML: punto in caselle, testo grezzo, classe,
// `lift` = righe di cui alzarsi sopra il punto (0 = centrata).
export function groundLabels(scene) {
  const out = [], slots = {}, hover = scene.hover || {};
  const over = (cell, text, cls) => out.push({ x: cell.col + 0.5, z: cell.row + 0.5, text, cls, lift: 1 });
  for (const { area, label } of scene.areas || []) {
    const key = `${area.originCol}_${area.originRow}`;
    const slot = slots[key] = (slots[key] || 0) + 1;
    out.push({ x: area.originCol + 0.5, z: area.originRow + 0.5, text: label, cls: 'm3-tag m3-tag--foe', lift: slot });
  }
  for (const a of scene.arrows || []) out.push({ x: a.lx, z: a.ly, text: a.label, cls: 'm3-tag m3-tag--ally', lift: 0 });
  if (hover.template && hover.cell) over(hover.cell, hover.template.label, 'm3-dist');
  if (hover.shape) over(hover.shape.at, hover.shape.label, 'm3-dist');
  if (hover.cell && hover.name) over(hover.cell, hover.name, 'm3-tip');
  return out;
}
