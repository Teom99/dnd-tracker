// La scena della mappa come dati, per l'SVG (GridUI) e per la vista 3D. Puro: niente DOM né pixel.
// Unità = casella: il centro della casella (0,0) è (0.5, 0.5).
import { footprintOf, squareDistance, fmtM } from './gridMath.js';
import { trajectoryEndpoints, trajectoryDistance } from './trajectory.js';
import { effectsOn, concentrationOf } from './effects.js';
import { activeConditions, INCAPACITATING } from './conditions.js';
import { safeImageUrl } from '../utils/sanitize.js';

// ─── Aree (cerchio/cono/linea) ────────────────────────────────────────────────
// Cono: in ogni punto è largo quanto la distanza dall'origine. Linea: larga 1,5 m. EPS: il mezzo pelo dei conti in virgola.
const LINE_HALF_WIDTH_M = 0.75, EPS = 1e-9;

// Distanza (in metri) e angolo (in gradi) dall'origine a una cella target
export function areaGeometryTo(originCol, originRow, col, row) {
  // Il conto passa per multipli di 40 (il lato cella dell'SVG) di proposito: le misure delle aree salvate su Firebase
  // sono nate così, e sqrt(dx²+dy²) diretto differisce di un ulp, lasciando fuori la casella puntata.
  const dx = (col - originCol) * 40, dy = (row - originRow) * 40;
  return { distM: Math.sqrt(dx * dx + dy * dy) / 40, angleDeg: Math.atan2(dy, dx) * 180 / Math.PI };
}

function areaContainsCell(t, col, row) {
  const { distM, angleDeg } = areaGeometryTo(t.originCol, t.originRow, col, row);
  if (t.shape === 'circle') return distM <= t.size;
  if (distM < 0.05) return false;   // cono e linea partono da chi li lancia, che non è compreso
  const rad = (angleDeg - t.angleDeg) * Math.PI / 180;
  const along = distM * Math.cos(rad), perp = Math.abs(distM * Math.sin(rad));
  if (along <= 0 || along > t.size + EPS) return false;
  return perp <= (t.shape === 'cone' ? along / 2 : LINE_HALF_WIDTH_M) + EPS;
}

export function areaCells(area, cols, rows) {
  const cells = new Set();
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (areaContainsCell(area, col, row)) cells.add(`${col}_${row}`);
    }
  }
  return cells;
}

export function areaOutline({ shape, originCol, originRow, size, angleDeg }) {
  const cx = originCol + 0.5, cy = originRow + 0.5;
  if (shape === 'circle') return { kind: 'circle', cx, cy, r: size };
  const rad = angleDeg * Math.PI / 180;
  const dirX = Math.cos(rad), dirY = Math.sin(rad);
  const perpX = -dirY, perpY = dirX;
  if (shape === 'cone') {
    const ex = cx + dirX * size, ey = cy + dirY * size, hw = size / 2;
    return { kind: 'polygon', points: [[cx, cy], [ex - perpX * hw, ey - perpY * hw], [ex + perpX * hw, ey + perpY * hw]] };
  }
  if (shape === 'line') {
    const hw = LINE_HALF_WIDTH_M;
    const p1 = [cx + perpX * hw, cy + perpY * hw];
    const p2 = [cx - perpX * hw, cy - perpY * hw];
    return { kind: 'polygon', points: [p1, p2,
      [p2[0] + dirX * size, p2[1] + dirY * size],
      [p1[0] + dirX * size, p1[1] + dirY * size]] };
  }
  return null;
}

// Combattenti con almeno una casella del proprio footprint dentro le celle date
export function idsInCells(cells, pos, comb) {
  const ids = [];
  for (const [id, p] of Object.entries(pos || {})) {
    if (p == null || p.col == null || !comb?.[id]) continue;
    const n = footprintOf(comb[id].size);
    let hit = false;
    for (let dc = 0; dc < n && !hit; dc++) {
      for (let dr = 0; dr < n && !hit; dr++) {
        if (cells.has(`${p.col + dc}_${p.row + dr}`)) hit = true;
      }
    }
    if (hit) ids.push(id);
  }
  return ids;
}

// ─── Raggio di movimento ──────────────────────────────────────────────────────
// Dove si arriva camminando con `speed` metri: attorno a muri e oggetti, senza tagliare gli angoli, diagonali 5-10-5.
// Terreno difficile (hard) e strisciare (crawl) aggiungono un metro ciascuno a ogni metro. `others` = segnalini in mappa
// { casella: id }: `passes(id)` dice se il loro spazio si attraversa ('free'), costa il doppio ('hard') o ferma (null);
// in nessun caso ci si può fermare lì. Una creatura grande sposta tutte le sue caselle.
export function reachCells({ selPos, selSide, speed, crawl = false, cols, rows, wall, hard = {}, occCell, selectedId, passes = () => null }) {
  const max = Math.floor(speed), side = selSide || 1;
  const footprint = (c, r) => {
    const out = [];
    for (let dc = 0; dc < side; dc++) for (let dr = 0; dr < side; dr++) out.push(`${c + dc}_${r + dr}`);
    return out;
  };
  const inside = (c, r) => c >= 0 && r >= 0 && c + side <= cols && r + side <= rows;
  const open = (c, r) => inside(c, r) && !footprint(c, r).some(k => wall[k]);
  const other = (k) => (occCell[k] && occCell[k] !== selectedId ? occCell[k] : null);
  const extra = (c, r) => {   // metri in più per entrarci; null = non si passa
    let slow = 0;
    for (const k of footprint(c, r)) {
      const how = other(k) ? passes(other(k)) : 'free';
      if (!how) return null;
      if (hard[k] || how === 'hard') slow = 1;
    }
    return slow + (crawl ? 1 : 0);
  };
  const cells = new Set(footprint(selPos.col, selPos.row));
  // Una coda per ogni costo (metri interi). Lo stato ricorda se la prossima diagonale vale 1 o 2
  const best = new Map(), queue = Array.from({ length: Math.max(0, max) + 1 }, () => []);
  queue[0].push([selPos.col, selPos.row, 0]);
  for (let cost = 0; cost <= max; cost++) {
    for (const [c, r, odd] of queue[cost]) {
      const id = `${c}_${r}_${odd}`;
      if ((best.get(id) ?? Infinity) <= cost) continue;
      best.set(id, cost);
      const here = footprint(c, r);
      if (!here.some(other)) here.forEach(k => cells.add(k));
      for (let dc = -1; dc <= 1; dc++) {
        for (let dr = -1; dr <= 1; dr++) {
          const diag = dc !== 0 && dr !== 0;
          if ((!dc && !dr) || !open(c + dc, r + dr) || (diag && !(open(c + dc, r) && open(c, r + dr)))) continue;
          const more = extra(c + dc, r + dr);
          if (more == null) continue;
          const to = cost + (diag && odd ? 2 : 1) * (1 + more);
          if (to <= max) queue[to].push([c + dc, r + dr, diag ? 1 - odd : odd]);
        }
      }
    }
  }
  return cells;
}

// Lo spazio di un'altra creatura (SRD 5.2.1): si attraversa quello di un alleato, di chi è incapacitato, di una Minuscola,
// di chi è più grande o più piccolo di due taglie; salvo alleati e Minuscole è terreno difficile
const SIZES = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];
const sizeOf = (c) => { const i = SIZES.indexOf(c?.size); return i < 0 ? 2 : i; };
const foe = (c) => c?.type === 'creature' && c.faction !== 'good';
export function spacePass(mover, other) {
  if (foe(mover) === foe(other) || other?.size === 'tiny') return 'free';
  const out = other?.hpCurrent <= 0 || activeConditions(other?.conditions).some(x => INCAPACITATING.has(x.name));
  return out || Math.abs(sizeOf(mover) - sizeOf(other)) >= 2 ? 'hard' : null;
}

// Una porta corre lungo il muro di cui fa parte: in verticale se ha muri (o porte) sopra/sotto e non ai lati
export function doorVertical(col, row, wall, doors) {
  const solid = (c, r) => !!(wall[`${c}_${r}`] || doors[`${c}_${r}`]);
  return (solid(col, row - 1) || solid(col, row + 1)) && !(solid(col - 1, row) || solid(col + 1, row));
}

// ─── Segnalini ────────────────────────────────────────────────────────────────
// Sigla di un segnalino: le prime lettere, o l'iniziale col numero in fondo al nome (Goblin 2 → G2): i mostri numerati
// dal Bestiario sarebbero tutti uguali
export function tokenMark(name, letters = 1) {
  const s = [...String(name ?? '').trim().toUpperCase()], number = s.join('').match(/\s#?(\d{1,2})$/)?.[1];
  return number ? s[0] + number : s.slice(0, letters).join('') || '?';
}

// `letter` e `label` sono testo grezzo: chi li stampa li escapa. `trajectoryFrom` va passato solo a strumento attivo.
export function tokenViews({ pos, comb, isMaster, myCombatantId, selectedId, currentTurnId, hitIds, trajectoryFrom, effects }) {
  const selPos  = selectedId ? pos[selectedId] : null;
  const selSide = selectedId ? footprintOf(comb[selectedId]?.size) : 1;
  const liveIds = new Set(Object.keys(comb));
  const views = [];
  for (const [id, p] of Object.entries(pos)) {
    const occ = comb[id];
    if (p == null || p.col == null || !occ) continue;
    const n    = footprintOf(occ.size);
    const dead = occ.hpCurrent <= 0;
    // HP esatti: master vede tutto, i player solo PG/famigli — per le creature il bordo resta pieno
    const hpVisible = occ.hpMax > 0 && (isMaster || occ.type !== 'creature');
    views.push({
      id, col: p.col, row: p.row, n,
      tone: dead ? 'dead'
        : (occ.type === 'player' || id === myCombatantId) ? 'pc'
        : occ.faction === 'good' ? 'ally' : 'foe',
      hpPct: (dead || !hpVisible) ? 1 : Math.max(0, Math.min(1, occ.hpCurrent / occ.hpMax)),
      dead,
      letter: tokenMark(occ.name),
      label: (occ.name || '').trim().slice(0, 12).toUpperCase(),
      thumb: safeImageUrl(occ.avatarThumb),
      selected: id === selectedId,
      active: id === currentTurnId,
      inArea: !!hitIds?.has(id),
      trajSource: !!trajectoryFrom && id === trajectoryFrom,
      distance: selPos && id !== selectedId ? fmtM(squareDistance(selPos.col, selPos.row, selSide, p.col, p.row, n)) : null,
      effects: effectsOn(effects || [], id, liveIds),
      concentration: concentrationOf(effects || [], id),
    });
  }
  return views;
}

// Quanto possono allargarsi le scritte di ogni segnalino (il nome sotto, la distanza sopra), in caselle: fino alla scritta
// accanto, senza coprire il segnalino della riga vicina e mai oltre il bordo della mappa. Zero o meno = non c'è posto
export function labelRoom(views, cols, margin = 0) {
  const mid = (t) => t.col + t.n / 2, low = (t) => t.row + t.n;
  return views.map((t) => {
    const edge = 2 * (Math.min(mid(t), cols - mid(t)) + margin), room = { name: edge, distance: edge };
    for (const o of views) {
      if (o === t) continue;
      const dx = Math.abs(mid(o) - mid(t)), beside = 2 * dx - o.n;
      if (low(o) === low(t)) room.name = Math.min(room.name, dx);
      else if (o.row <= low(t) && low(o) > low(t)) room.name = Math.min(room.name, beside);
      if (o.row === t.row) room.distance = Math.min(room.distance, dx);
      else if (o.row < t.row && low(o) >= t.row) room.distance = Math.min(room.distance, beside);
    }
    return room;
  });
}

// ─── Traiettorie ──────────────────────────────────────────────────────────────
// Frecce tra gli stessi due punti (anche in versi opposti: A→B e B→A) si affiancano invece di sovrapporsi
export function trajectoryArrows(trajectories, pos, comb) {
  const pairKey = (ep) => [`${ep.from.col},${ep.from.row}`, `${ep.to.col},${ep.to.row}`].sort().join('|');
  const list = Object.values(trajectories || {})
    .map(traj => ({ traj, ep: trajectoryEndpoints(traj, pos, comb) }))
    .filter(t => t.ep);   // attaccante/bersaglio rimosso o tolto dalla mappa: non si disegna
  const total = new Map(), seen = new Map();
  for (const { ep } of list) total.set(pairKey(ep), (total.get(pairKey(ep)) || 0) + 1);
  const arrows = [];
  for (const { traj, ep } of list) {
    const pk = pairKey(ep), idx = seen.get(pk) || 0;
    seen.set(pk, idx + 1);
    const nth = idx - (total.get(pk) - 1) / 2;
    const shift = nth * 0.3;   // caselle lungo la perpendicolare, 0 se è sola
    const ax = ep.from.col + ep.from.n / 2, ay = ep.from.row + ep.from.n / 2;
    const bx = ep.to.col + ep.to.n / 2,     by = ep.to.row + ep.to.n / 2;
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 0.025) continue;
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    // la freccia parte dal bordo di chi attacca e si ferma al bordo del bersaglio (o a metà casella)
    const r0 = ep.from.n / 2 - 0.05, r1 = (traj.toId != null) ? ep.to.n / 2 + 0.075 : 0.15;
    if (len <= r0 + r1) continue;
    // perpendicolare comune alla coppia (stesso asse qualunque sia il verso), per affiancare le frecce
    const flip = `${ep.from.col},${ep.from.row}` === pk.split('|')[0] ? 1 : -1;
    const ox = -uy * shift * flip, oy = ux * shift * flip;
    const x1 = ax + ux * r0 + ox, y1 = ay + uy * r0 + oy, x2 = bx - ux * r1 + ox, y2 = by - uy * r1 + oy;
    // etichetta a metà; tra frecce affiancate si sfalsa anche lungo la linea (35% / 65%), così non si toccano
    const lt = Math.min(0.75, Math.max(0.25, 0.5 + nth * 0.3 * flip));
    arrows.push({ x1, y1, x2, y2, lx: x1 + (x2 - x1) * lt, ly: y1 + (y2 - y1) * lt, label: fmtM(trajectoryDistance(ep)) });
  }
  return arrows;
}
