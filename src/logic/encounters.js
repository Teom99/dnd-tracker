// Incontri preparati (pura): cattura dal combattimento, lettura sicura, caricamento in sessione.
import { footprintOf } from './gridMath.js';
import { rollInitiative } from './bestiary.js';
import { readBuild, solidCells } from './mapBuild.js';

export const ENCOUNTER_LIMITS = { encounters: 50, creatures: 40, title: 80, name: 60, gridMax: 60 };
const TEXT_MAX = 120, AVATAR_MAX = 60000;

const SIZES = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];
const CELL_RE = /^\d+_\d+$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const int = (v, def, min = -Infinity, max = Infinity) => {
  const n = v == null || v === '' ? NaN : Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const cellOk = (k, cols, rows) => {
  if (!CELL_RE.test(k)) return false;
  const [c, r] = k.split('_').map(Number);
  return c < cols && r < rows;
};

const BUILD_NODES = ['floors', 'wallMat', 'doors', 'props'];
// i nodi della mappa costruita, puliti; solo quelli che hanno caselle (gli incontri vecchi restano com'erano)
const buildNodes = (data, keep = () => true) => {
  const build = readBuild(data), out = {};
  for (const node of BUILD_NODES) {
    const entries = Object.entries(build[node]).filter(([k]) => keep(k));
    if (entries.length) out[node] = Object.fromEntries(entries);
  }
  return out;
};

export function captureEncounter(data, title, now) {
  const comb = data?.combatants || {};
  const all = Object.entries(comb)
    .filter(([, c]) => c && c.type === 'creature')
    .sort((a, b) => (Number(b[1].initiative) || 0) - (Number(a[1].initiative) || 0));
  const truncated = all.length > ENCOUNTER_LIMITS.creatures;
  const creatures = all.slice(0, ENCOUNTER_LIMITS.creatures).map(([id, c]) => {
    const e = {
      name: String(c.name ?? ''), hpMax: c.hpMax ?? 1, size: c.size || 'medium', initiative: c.initiative ?? 0,
      faction: c.faction === 'good' ? 'good' : 'evil',
    };
    for (const k of ['armorClass', 'speed', 'monsterKey', 'charId', 'avatarThumb']) if (c[k] != null) e[k] = c[k];
    const g = data.grid?.[id];
    if (g && Number.isInteger(g.col) && Number.isInteger(g.row)) { e.col = g.col; e.row = g.row; }
    return sanitizeCreature(e);   // salvato come verrà riletto: niente che la lettura scarterebbe
  }).filter(Boolean);
  const walls = {};
  for (const k of Object.keys(data?.walls || {})) if (data.walls[k]) walls[k] = true;
  const paint = {};
  for (const [k, v] of Object.entries(data?.paint || {})) if (HEX_RE.test(v)) paint[k] = v.toLowerCase();
  const built = buildNodes(data);
  const drawn = Object.keys(walls).length || Object.keys(paint).length || Object.keys(built).length;
  if (!creatures.length && !drawn) return null;
  const cols = int(data?.gridConfig?.cols, 20, 1, ENCOUNTER_LIMITS.gridMax), rows = int(data?.gridConfig?.rows, 20, 1, ENCOUNTER_LIMITS.gridMax);
  const encounter = { title, createdAt: now, updatedAt: now, creatures };
  // la mappa solo se dice qualcosa: altrimenti al caricamento non si chiede se sostituirla
  if (drawn || cols !== 20 || rows !== 20) encounter.map = { cols, rows, walls, paint, ...built };
  return { encounter, truncated };
}

function sanitizeCreature(raw) {
  if (!isObj(raw)) return null;
  const name = str(raw.name, ENCOUNTER_LIMITS.name);
  if (!name) return null;
  const c = {
    name, hpMax: int(raw.hpMax, 1, 1, 9999), size: SIZES.includes(raw.size) ? raw.size : 'medium',
    initiative: int(raw.initiative, 0, -99, 99), faction: raw.faction === 'good' ? 'good' : 'evil',
  };
  if (raw.armorClass != null) c.armorClass = int(raw.armorClass, 10, 0, 99);
  if (raw.speed != null && Number.isFinite(Number(raw.speed))) c.speed = Math.max(0, Number(raw.speed));
  const mk = str(raw.monsterKey, TEXT_MAX);
  if (mk) c.monsterKey = mk;
  const ch = str(raw.charId, TEXT_MAX);
  if (ch) c.charId = ch;
  if (typeof raw.avatarThumb === 'string' && raw.avatarThumb.startsWith('data:image/') && raw.avatarThumb.length <= AVATAR_MAX) c.avatarThumb = raw.avatarThumb;
  if (Number.isInteger(raw.col) && Number.isInteger(raw.row) && raw.col >= 0 && raw.row >= 0) { c.col = raw.col; c.row = raw.row; }
  return c;
}

export function sanitizeEncounter(raw) {
  if (!isObj(raw)) return null;
  const title = str(raw.title, ENCOUNTER_LIMITS.title);
  if (!title) return null;
  const list = Array.isArray(raw.creatures) ? raw.creatures : isObj(raw.creatures) ? Object.values(raw.creatures) : [];
  const enc = {
    title, createdAt: int(raw.createdAt, 0), updatedAt: int(raw.updatedAt, 0),
    creatures: list.map(sanitizeCreature).filter(Boolean).slice(0, ENCOUNTER_LIMITS.creatures),
  };
  if (isObj(raw.map)) {
    const cols = int(raw.map.cols, 0, 0, ENCOUNTER_LIMITS.gridMax), rows = int(raw.map.rows, 0, 0, ENCOUNTER_LIMITS.gridMax);
    if (cols >= 1 && rows >= 1) {
      const walls = {}, paint = {};
      for (const [k, v] of Object.entries(isObj(raw.map.walls) ? raw.map.walls : {})) if (v && cellOk(k, cols, rows)) walls[k] = true;
      for (const [k, v] of Object.entries(isObj(raw.map.paint) ? raw.map.paint : {})) if (cellOk(k, cols, rows) && typeof v === 'string' && HEX_RE.test(v)) paint[k] = v.toLowerCase();
      enc.map = { cols, rows, walls, paint, ...buildNodes(raw.map, (k) => cellOk(k, cols, rows)) };
    }
  }
  return enc;
}

export function sanitizeEncounterList(raw) {
  if (!isObj(raw)) return [];
  return Object.entries(raw)
    .map(([id, v]) => { const e = sanitizeEncounter(v); return e && { id, ...e }; })
    .filter(Boolean)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function encounterSummary(enc) {
  const n = enc.creatures.length;
  return `${n} ${n === 1 ? 'creatura' : 'creature'}${enc.map ? ' · con mappa' : ''}`;
}

const cellsOf = (col, row, size) => {
  col = Number(col); row = Number(row);
  if (!Number.isFinite(col) || !Number.isFinite(row)) return [];
  const n = footprintOf(size), out = [];
  for (let c = col; c < col + n; c++) for (let r = row; r < row + n; r++) out.push(`${c}_${r}`);
  return out;
};

export function loadUpdates(enc, data, { replaceMap, newKey, ownerUid, monsterByKey, rnd }) {
  const updates = {};
  const useMap = !!(replaceMap && enc.map);
  const cfg = useMap ? enc.map : (data?.gridConfig || { cols: 20, rows: 20 });
  const cols = int(cfg.cols, 20, 1, ENCOUNTER_LIMITS.gridMax), rows = int(cfg.rows, 20, 1, ENCOUNTER_LIMITS.gridMax);
  const solid = solidCells(useMap ? enc.map.walls : data?.walls, readBuild(useMap ? enc.map : data));
  if (useMap) {
    updates.gridConfig = { cols, rows };
    updates.walls = Object.keys(enc.map.walls).length ? { ...enc.map.walls } : null;
    updates.paint = Object.keys(enc.map.paint).length ? { ...enc.map.paint } : null;
    for (const node of BUILD_NODES) updates[node] = enc.map[node] ?? null;
    updates.explored = updates.seen = null;   // mappa nuova: niente è ancora scoperto
  }
  const occupied = new Set();
  for (const [id, g] of Object.entries(data?.grid || {})) {
    const c = data.combatants?.[id];
    if (!c || !g) continue;
    const cells = cellsOf(g.col, g.row, c.size);
    if (!cells.length) continue;
    if (useMap && cells.some((k) => !cellOk(k, cols, rows))) { updates[`grid/${id}`] = null; continue; }
    cells.forEach((k) => occupied.add(k));
  }
  let placed = 0;
  for (const c of enc.creatures) {
    const k = newKey();
    const m = c.monsterKey ? monsterByKey(c.monsterKey) : null;
    const e = {
      name: c.name, initiative: m ? rollInitiative(m.initBonus || 0, rnd) : c.initiative,
      hpMax: c.hpMax, hpCurrent: c.hpMax, type: 'creature', conditions: {}, ownerUid,
      faction: c.faction, charId: c.charId ?? null, size: c.size,
    };
    for (const f of ['armorClass', 'speed', 'monsterKey', 'avatarThumb']) if (c[f] != null) e[f] = c[f];
    updates[`combatants/${k}`] = e;
    if (c.col == null) continue;
    const cells = cellsOf(c.col, c.row, c.size);
    if (!cells.length || cells.some((q) => !cellOk(q, cols, rows) || solid[q] || occupied.has(q))) continue;
    cells.forEach((q) => occupied.add(q));
    updates[`grid/${k}`] = { col: c.col, row: c.row };
    placed++;
  }
  return { updates, placed, total: enc.creatures.length };
}
