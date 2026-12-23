// La scena della mappa come dati, per l'SVG (GridUI) e per la vista 3D. Puro: niente DOM né pixel.
// Unità = casella: il centro della casella (0,0) è (0.5, 0.5).
import { footprintOf, squareDistance, fmtM } from './gridMath.js';
import { trajectoryEndpoints, trajectoryDistance } from './trajectory.js';
import { effectsOn, concentrationOf } from './effects.js';
import { safeImageUrl } from '../utils/sanitize.js';

// ─── Aree (cerchio/cono/linea) ────────────────────────────────────────────────
const CONE_HALF_ANGLE   = 45;    // cono 5e: larghezza = distanza dall'origine (angolo totale 90°)
const LINE_HALF_WIDTH_M = 0.75;  // linea larga 1.5m

// Distanza (in metri) e angolo (in gradi) dall'origine a una cella target
export function areaGeometryTo(originCol, originRow, col, row) {
  // Il conto passa per multipli di 40 (il lato cella dell'SVG) di proposito: le misure delle aree salvate su Firebase
  // sono nate così, e sqrt(dx²+dy²) diretto differisce di un ulp, lasciando fuori la casella puntata.
  const dx = (col - originCol) * 40, dy = (row - originRow) * 40;
  return { distM: Math.sqrt(dx * dx + dy * dy) / 40, angleDeg: Math.atan2(dy, dx) * 180 / Math.PI };
}

function areaContainsCell(t, col, row) {
  const { distM, angleDeg } = areaGeometryTo(t.originCol, t.originRow, col, row);
  if (distM < 0.05) return true; // la cella di origine è sempre inclusa
  if (t.shape === 'circle') return distM <= t.size;
  let diff = Math.abs(angleDeg - t.angleDeg);
  if (diff > 180) diff = 360 - diff;
  if (t.shape === 'cone') return distM <= t.size && diff <= CONE_HALF_ANGLE;
  if (t.shape === 'line') {
    const rad  = diff * Math.PI / 180;
    const along = distM * Math.cos(rad);
    const perp  = Math.abs(distM * Math.sin(rad));
    return along >= -0.05 && along <= t.size && perp <= LINE_HALF_WIDTH_M;
  }
  return false;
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
  if (shape === 'cone') {
    const a1 = rad - CONE_HALF_ANGLE * Math.PI / 180;
    const a2 = rad + CONE_HALF_ANGLE * Math.PI / 180;
    return { kind: 'polygon', points: [[cx, cy],
      [cx + size * Math.cos(a1), cy + size * Math.sin(a1)],
      [cx + size * Math.cos(a2), cy + size * Math.sin(a2)]] };
  }
  if (shape === 'line') {
    const dirX = Math.cos(rad), dirY = Math.sin(rad);
    const perpX = -dirY, perpY = dirX;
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
export const reachSpeedOf = (speed) => (speed > 0 ? speed : 9);   // velocità dalla scheda, 9 m di default

export function reachCells({ selPos, selSide, speed, cols, rows, wall, occCell, selectedId }) {
  const max = reachSpeedOf(speed);
  const cells = new Set();
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const key = `${col}_${row}`;
      if (!wall[key] && (!occCell[key] || occCell[key] === selectedId)
          && squareDistance(selPos.col, selPos.row, selSide, col, row, 1) <= max) cells.add(key);
    }
  }
  return cells;
}

// Una porta corre lungo il muro di cui fa parte: in verticale se ha muri (o porte) sopra/sotto e non ai lati
export function doorVertical(col, row, wall, doors) {
  const solid = (c, r) => !!(wall[`${c}_${r}`] || doors[`${c}_${r}`]);
  return (solid(col, row - 1) || solid(col, row + 1)) && !(solid(col - 1, row) || solid(col + 1, row));
}

// ─── Segnalini ────────────────────────────────────────────────────────────────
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
      letter: (occ.name || '?').trim().charAt(0).toUpperCase(),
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
