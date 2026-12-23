// Nebbia di guerra (pura): cosa vedono gli eroi, cosa è già esplorato, cosa resta nascosto.
import { footprintOf } from './gridMath.js';
import { cellKey } from './mapBuild.js';

const int = (v, min, max, def) => (Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : def);
const trueKeys = (node, valid) => new Set(Object.entries(node || {}).filter(([k, v]) => v === true && valid(k)).map(([k]) => k));

const radiusOf = (data) => int(data?.fog?.radius, 2, 30, 8);

export function readFog(data) {
  return {
    on: data?.fog?.on === true,
    radius: radiusOf(data),
    explored: trueKeys(data?.explored, cellKey),
    seen: trueKeys(data?.seen, () => true),
  };
}

// Attraversa in ordine le caselle toccate dalla retta. Se passa esatta per uno spigolo,
// due muri che si toccano lì chiudono il passaggio. La casella d'arrivo si vede anche se opaca.
export function lineOfSight(c, r, c1, r1, opaque) {
  const nc = Math.abs(c1 - c), nr = Math.abs(r1 - r), sc = Math.sign(c1 - c), sr = Math.sign(r1 - r);
  for (let i = 0, j = 0; i < nc || j < nr;) {
    const side = (1 + 2 * i) * nr - (1 + 2 * j) * nc;   // < 0: bordo verticale, > 0: orizzontale, 0: spigolo
    if (side === 0 && opaque(c + sc, r) && opaque(c, r + sr)) return false;
    if (side <= 0) { c += sc; i++; }
    if (side >= 0) { r += sr; j++; }
    if ((c !== c1 || r !== r1) && opaque(c, r)) return false;
  }
  return true;
}

const size = (data) => [int(data?.gridConfig?.cols, 1, 60, 20), int(data?.gridConfig?.rows, 1, 60, 20)];

// Caselle coperte dal segnalino, solo dentro la griglia; [] se non è piazzato
function cellsOf(data, id) {
  const p = data?.grid?.[id];
  if (!Number.isInteger(p?.col) || !Number.isInteger(p?.row)) return [];
  const [cols, rows] = size(data), n = footprintOf(data.combatants?.[id]?.size), out = [];
  for (let c = p.col; c < p.col + n; c++) for (let r = p.row; r < p.row + n; r++) {
    if (c >= 0 && r >= 0 && c < cols && r < rows) out.push([c, r]);
  }
  return out;
}

let _key = '', _visible = new Set();   // ultimo calcolo: l'insieme ritornato non va modificato

export function visibleCells(data) {
  const [cols, rows] = size(data), radius = radiusOf(data);
  const eyes = Object.entries(data?.combatants || {})
    .filter(([, c]) => (c?.type === 'player' || c?.type === 'pet') && c.hpCurrent > 0)
    .flatMap(([id]) => cellsOf(data, id));
  const opaque = new Set(Object.keys(data?.walls || {}).filter((k) => data.walls[k]));
  for (const [k, v] of Object.entries(data?.doors || {})) if (v === 'closed') opaque.add(k);

  const key = JSON.stringify([cols, rows, radius, eyes, [...opaque]]);
  if (key === _key) return _visible;

  const blocks = (c, r) => opaque.has(`${c}_${r}`);
  const visible = new Set();
  // shortcut: ricalcola tutta la mappa a ogni passo, va bene fino a qualche migliaio di caselle
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (eyes.some(([x, y]) => Math.hypot(c - x, r - y) <= radius && lineOfSight(x, y, c, r, blocks))) visible.add(`${c}_${r}`);
  }
  // Un muro accanto a un pavimento visto si vede: senza, gli angoli restano buchi
  for (const k of [...visible]) {
    if (opaque.has(k)) continue;
    const [c, r] = k.split('_').map(Number);
    for (let x = Math.max(0, c - 1); x <= Math.min(cols - 1, c + 1); x++) {
      for (let y = Math.max(0, r - 1); y <= Math.min(rows - 1, r + 1); y++) if (blocks(x, y)) visible.add(`${x}_${y}`);
    }
  }
  [_key, _visible] = [key, visible];
  return visible;
}

const creatures = (data) => Object.keys(data?.combatants || {}).filter((id) => data.combatants[id]?.type === 'creature');
const inView = (data, id, visible) => cellsOf(data, id).some(([c, r]) => visible.has(`${c}_${r}`));

const views = new WeakMap();   // per snapshot: lo si sostituisce intero, mai modificato sul posto

// null = nebbia spenta. hidden: creature mai viste (via da elenchi e nomi);
// offMap: creature di cui non disegnare il segnalino (mai viste, o viste ma ora fuori vista)
export function fogView(data) {
  if (data?.fog?.on !== true) return null;
  let view = views.get(data);
  if (view) return view;
  const fog = readFog(data);
  const visible = visibleCells(data);
  const offMap = new Set(creatures(data).filter((id) => !inView(data, id, visible)));
  view = {
    visible,
    explored: new Set([...fog.explored, ...visible]),
    hidden: new Set([...offMap].filter((id) => !fog.seen.has(id))),
    offMap,
  };
  views.set(data, view);
  return view;
}

// Solo le novità da scrivere con una update() sulla sessione
export function revealUpdates(data) {
  const fog = readFog(data), updates = {};
  if (!fog.on) return updates;
  const visible = visibleCells(data);
  for (const k of visible) if (!fog.explored.has(k)) updates[`explored/${k}`] = true;
  for (const id of creatures(data)) if (!fog.seen.has(id) && inView(data, id, visible)) updates[`seen/${id}`] = true;
  return updates;
}

// Creature già sulla mappa che i giocatori non risultano aver visto: la domanda all'accensione
export function unseenOnMap(data) {
  const { seen } = readFog(data);
  return creatures(data).filter((id) => !seen.has(id) && cellsOf(data, id).length);
}

export const isHidden = (data, id) => !!fogView(data)?.hidden.has(id);

// Nome per i testi condivisi o dei giocatori: di una creatura mai vista non trapela
export function nameFor(data, id) {
  if (isHidden(data, id)) return 'una creatura nascosta';
  return String(data?.combatants?.[id]?.name ?? '');
}

// Bersaglio nel diario di un lancio: due nascosti diversi non devono leggersi come "sé"
export function castTargetName(data, casterId, targetId) {
  const hidden = fogView(data)?.hidden;
  return targetId !== casterId && hidden?.has(casterId) && hidden.has(targetId) ? 'un’altra creatura nascosta' : nameFor(data, targetId);
}

// Nome a schermo: il master (senza anteprima) li conosce tutti
export const shownName = (data, id, seesAll) => (seesAll ? String(data?.combatants?.[id]?.name ?? '') : nameFor(data, id));

// Creature appena aggiunte = non ancora viste: nel diario condiviso niente nomi
export const addedLog = (data, text) => (data?.fog?.on === true ? 'Il master ha aggiunto delle creature' : text);

export function listable(data, sorted, isMaster) {
  const view = isMaster ? null : fogView(data);
  return view ? sorted.filter((c) => !view.hidden.has(c.id)) : sorted;
}
