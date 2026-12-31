// Mappa costruita dal master (pura): terreni, materiali dei muri, porte, oggetti.
import { footprintOf } from './gridMath.js';

export const TERRAINS = { stone: 'Pietra', wood: 'Legno', dirt: 'Terra', road: 'Strada', grass: 'Erba', forest: 'Bosco', sand: 'Sabbia', snow: 'Neve', water: 'Acqua', lava: 'Lava' };
export const WALL_MATS = { stone: 'Pietra', brick: 'Mattoni', wood: 'Legno', cave: 'Roccia' };
export const PROP_KINDS = { barrel: 'Barile', crate: 'Cassa', chest: 'Forziere', table: 'Tavolo', pillar: 'Colonna', torch: 'Torcia', pine: 'Pino', oak: 'Quercia', bush: 'Cespuglio', rock: 'Masso', log: 'Tronco' };
// Colori dei materiali e degli oggetti: dati, non tema (uguali in chiaro e notte), per 2D e 3D
export const WALL_TINTS = { brick: '#9c4a34', wood: '#8a5a2b', cave: '#6d6a64' };
export const PROP_COLORS = { barrel: '#8a5a2b', crate: '#a9793f', chest: '#7a4a22', table: '#96683a', pillar: '#a8a296', torch: '#e8862a', pine: '#2f5d3a', oak: '#4f7a34', bush: '#73964a', rock: '#8b877f', log: '#77502e' };
export const PASSABLE_PROPS = new Set(['torch', 'bush']);
const HARD_FLOORS = new Set(['forest', 'snow', 'water', 'lava']);

const MAX_SIDE = 60;   // lato massimo della griglia (Session.setGridConfig)
export const cellKey = (k) => /^\d+_\d+$/.test(k) && k.split('_').every((n) => Number(n) < MAX_SIDE);
const has = (table, v) => typeof v === 'string' && Object.hasOwn(table, v);

function clean(node, read) {
  const out = {};
  for (const [k, v] of Object.entries(node || {})) {
    const value = cellKey(k) ? read(v) : undefined;
    if (value !== undefined) out[k] = value;
  }
  return out;
}

export function readBuild(data) {
  return {
    floors: clean(data?.floors, (v) => (has(TERRAINS, v) ? v : undefined)),
    wallMat: clean(data?.wallMat, (v) => (has(WALL_MATS, v) && v !== 'stone' ? v : undefined)),   // pietra = assente
    doors: clean(data?.doors, (v) => (v === 'closed' || v === 'open' ? v : undefined)),
    props: clean(data?.props, (v) => (has(PROP_KINDS, v?.kind) ? { kind: v.kind, rot: [1, 2, 3].includes(v.rot) ? v.rot : 0 } : undefined)),
    autoTorches: data?.autoTorches !== false,
  };
}

// Torce: `side` = lato della casella a cui sono appese, stessi versi di rot (0 nord, 1 est, 2 sud, 3 ovest)
const SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const CELLS_PER_TORCH = 18;

// n torce il più possibile lontane tra loro, sempre le stesse a parità di elenco
export function spreadTorches(list, n) {
  const at = (t) => [t.col + SIDES[t.side][0] * 0.4, t.row + SIDES[t.side][1] * 0.4];
  const out = list.slice(0, Math.min(n, 1)), gap = list.map(() => Infinity);
  while (out.length < Math.min(n, list.length)) {
    const [x, y] = at(out.at(-1));
    let best = 0;
    list.forEach((t, i) => {
      const [a, b] = at(t);
      gap[i] = Math.min(gap[i], Math.hypot(a - x, b - y));
      if (gap[i] > gap[best]) best = i;
    });
    out.push(list[best]);
  }
  return out;
}

let _torchKey = '', _torches = [];   // ultimo calcolo: la mappa si ridisegna a ogni mossa, muri e porte cambiano di rado

// Stanze (zone chiuse da muri e porte che non toccano il bordo): circa una torcia ogni 18 caselle, contro i muri
export function autoTorches(cols, rows, wall, doors) {
  const walls = Object.keys(wall).filter((k) => wall[k]);
  if (!walls.length) return [];
  const key = `${cols}x${rows}|${walls}|${Object.keys(doors)}`;
  if (key !== _torchKey) [_torchKey, _torches] = [key, _findTorches(cols, rows, wall, doors)];
  return _torches;
}

function _findTorches(cols, rows, wall, doors) {
  const seen = new Set();
  const out = [];
  const closed = (key) => !!(wall[key] || doors[key]);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (seen.has(`${col}_${row}`) || closed(`${col}_${row}`)) continue;
      seen.add(`${col}_${row}`);
      const room = [[col, row]];
      let outdoor = false;
      for (const [c, r] of room) {   // l'elenco cresce mentre lo si scorre
        if (c === 0 || r === 0 || c === cols - 1 || r === rows - 1) outdoor = true;
        for (const [dx, dy] of SIDES) {
          const x = c + dx, y = r + dy, key = `${x}_${y}`;
          if (x < 0 || y < 0 || x >= cols || y >= rows || seen.has(key) || closed(key)) continue;
          seen.add(key);
          room.push([x, y]);
        }
      }
      if (outdoor) continue;
      const spots = room.sort((a, b) => a[1] - b[1] || a[0] - b[0]).flatMap(([c, r]) =>
        SIDES.flatMap(([dx, dy], side) => (wall[`${c + dx}_${r + dy}`] ? [{ col: c, row: r, side }] : [])));
      out.push(...spreadTorches(spots, Math.round(room.length / CELLS_PER_TORCH)));
    }
  }
  return out;
}

// Terreno difficile (sottobosco, neve, acqua): ogni metro costa il doppio
export function hardCells(build) {
  const hard = {};
  for (const [k, v] of Object.entries(build.floors)) if (HARD_FLOORS.has(v)) hard[k] = true;
  for (const [k, p] of Object.entries(build.props)) if (p.kind === 'bush') hard[k] = true;
  return hard;
}

// Caselle che non si attraversano: muri, porte chiuse, oggetti ingombranti
export function solidCells(wall, build) {
  const solid = {};
  for (const [k, v] of Object.entries(wall || {})) if (v) solid[k] = true;
  for (const [k, v] of Object.entries(build.doors)) if (v === 'closed') solid[k] = true;
  for (const [k, p] of Object.entries(build.props)) if (!PASSABLE_PROPS.has(p.kind)) solid[k] = true;
  return solid;
}

// Scritture per annullare (side 'before') o ripetere ('after') una pennellata: fuori griglia niente,
// e niente di solido torna sotto un segnalino che nel frattempo è arrivato lì
export function historyUpdates(changes, side, data) {
  const cols = data?.gridConfig?.cols ?? 20, rows = data?.gridConfig?.rows ?? 20;
  const taken = new Set();
  for (const [id, p] of Object.entries(data?.grid || {})) {
    const n = footprintOf(data.combatants?.[id]?.size);
    for (let c = 0; c < n; c++) for (let r = 0; r < n; r++) taken.add(`${p.col + c}_${p.row + r}`);
  }
  const updates = {};
  for (const [path, change] of Object.entries(changes)) {
    const [node, k] = path.split('/');
    const [col, row] = k.split('_').map(Number);
    const v = change[side];
    if (col >= cols || row >= rows) continue;
    const solid = v != null && (node === 'walls' || v === 'closed' || (node === 'props' && !PASSABLE_PROPS.has(v.kind)));
    if (solid && taken.has(k)) continue;
    updates[path] = v;
  }
  return updates;
}

// Una pennellata su una casella: {path relativo alla sessione: valore}, per una sola update().
// Una casella ha un terreno e al massimo uno tra muro, porta e oggetto.
export function cellUpdates(key, { type, value }, current) {
  const only = (path, v) => ({
    [`walls/${key}`]: null, [`wallMat/${key}`]: null, [`doors/${key}`]: null, [`props/${key}`]: null, [`${path}/${key}`]: v,
  });
  if (type === 'wall') return has(WALL_MATS, value) ? { ...only('walls', true), [`wallMat/${key}`]: value === 'stone' ? null : value } : {};
  if (type === 'door') return only('doors', value === 'open' ? 'open' : 'closed');
  if (type === 'floor') return has(TERRAINS, value) ? { [`floors/${key}`]: value } : {};
  if (type === 'prop') {
    if (!has(PROP_KINDS, value)) return {};
    const old = current.props[key];
    return only('props', { kind: value, rot: old?.kind === value ? (old.rot + 1) % 4 : 0 });
  }
  if (type === 'erase') {
    if (current.props[key]) return { [`props/${key}`]: null };
    if (current.doors[key]) return { [`doors/${key}`]: null };
    if (current.walls?.[key]) return { [`walls/${key}`]: null, [`wallMat/${key}`]: null };
    if (current.floors[key]) return { [`floors/${key}`]: null };
  }
  return {};
}

// Scelte locali dello strumento Costruisci → pennellata di cellUpdates; la dimensione vale per terreno e gomma
export function brushFrom({ type, wallMat, floor, prop, size }) {
  return { type, value: { wall: wallMat, floor, prop }[type], size: type === 'floor' || type === 'erase' ? size : 1 };
}

// Segnalini il cui ingombro non sta più in una griglia cols × rows
export function droppedTokens(data, cols, rows) {
  return Object.entries(data?.grid || {}).filter(([id, p]) => {
    const n = footprintOf(data.combatants?.[id]?.size);
    return p == null || p.col == null || p.col < 0 || p.row < 0 || p.col + n > cols || p.row + n > rows;
  }).map(([id]) => id);
}

// Cancellazioni delle caselle rimaste fuori da una griglia cols × rows
export function outsideKeys(data, cols, rows) {
  const updates = {};
  for (const node of ['walls', 'wallMat', 'floors', 'doors', 'props', 'explored']) {
    for (const key of Object.keys(data?.[node] || {})) {
      const [c, r] = key.split('_').map(Number);
      if (c < 0 || r < 0 || c >= cols || r >= rows) updates[`${node}/${key}`] = null;
    }
  }
  return updates;
}
