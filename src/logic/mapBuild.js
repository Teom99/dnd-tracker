// Mappa costruita dal master (pura): terreni, materiali dei muri, porte, oggetti.
export const TERRAINS = { stone: 'Pietra', wood: 'Legno', dirt: 'Terra', road: 'Strada', grass: 'Erba', forest: 'Bosco', sand: 'Sabbia', snow: 'Neve', water: 'Acqua', lava: 'Lava' };
export const WALL_MATS = { stone: 'Pietra', brick: 'Mattoni', wood: 'Legno', cave: 'Roccia' };
export const PROP_KINDS = { barrel: 'Barile', crate: 'Cassa', chest: 'Forziere', table: 'Tavolo', pillar: 'Colonna', torch: 'Torcia', pine: 'Pino', oak: 'Quercia', bush: 'Cespuglio', rock: 'Masso', log: 'Tronco' };
// Colori dei materiali e degli oggetti: dati, non tema (uguali in chiaro e notte), per 2D e 3D
export const WALL_TINTS = { brick: '#9c4a34', wood: '#8a5a2b', cave: '#6d6a64' };
export const PROP_COLORS = { barrel: '#8a5a2b', crate: '#a9793f', chest: '#7a4a22', table: '#96683a', pillar: '#a8a296', torch: '#e8862a', pine: '#2f5d3a', oak: '#4f7a34', bush: '#73964a', rock: '#8b877f', log: '#77502e' };
export const PASSABLE_PROPS = new Set(['torch', 'bush']);

const MAX_SIDE = 60;   // lato massimo della griglia (Session.setGridConfig)
const cellKey = (k) => /^\d+_\d+$/.test(k) && k.split('_').every((n) => Number(n) < MAX_SIDE);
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

// Caselle che non si attraversano: muri, porte chiuse, oggetti ingombranti
export function solidCells(wall, build) {
  const solid = {};
  for (const [k, v] of Object.entries(wall || {})) if (v) solid[k] = true;
  for (const [k, v] of Object.entries(build.doors)) if (v === 'closed') solid[k] = true;
  for (const [k, p] of Object.entries(build.props)) if (!PASSABLE_PROPS.has(p.kind)) solid[k] = true;
  return solid;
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

// Cancellazioni delle caselle rimaste fuori da una griglia cols × rows
export function outsideKeys(data, cols, rows) {
  const updates = {};
  for (const node of ['walls', 'wallMat', 'floors', 'doors', 'props']) {
    for (const key of Object.keys(data?.[node] || {})) {
      const [c, r] = key.split('_').map(Number);
      if (c < 0 || r < 0 || c >= cols || r >= rows) updates[`${node}/${key}`] = null;
    }
  }
  return updates;
}
