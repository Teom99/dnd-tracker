// Logica pura del bestiario: filtri, gruppi, nomi, iniziativa, pulizia dei dati.
// Nessuna dipendenza da DOM o Firebase (test in test/bestiary.html).

const TYPE_NAMES = ['aberration', 'beast', 'celestial', 'construct', 'dragon', 'elemental', 'fey',
  'fiend', 'giant', 'humanoid', 'monstrosity', 'ooze', 'plant', 'undead'];
export const MONSTER_TYPES = Object.fromEntries(TYPE_NAMES.map((k) => [
  k, { name: k[0].toUpperCase() + k.slice(1), icon: `type-${k}` },
]));

export const SIZES = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];

export const SIZE_LABELS = { tiny: 'Minuscola', small: 'Piccola', medium: 'Media', large: 'Grande', huge: 'Enorme', gargantuan: 'Mastodontica' };

const CR_FRACTIONS = { 0.125: '1/8', 0.25: '1/4', 0.5: '1/2' };

// Grado di sfida: le frazioni come si scrivono sul manuale.
export function crLabel(cr) {
  return CR_FRACTIONS[cr] || String(cr);
}

// Piedi → metri, al mezzo metro più vicino.
export function feetToMeters(ft) {
  return Math.round(ft * 0.3 * 2) / 2;
}

const SPEED_ORDER = ['walk', 'burrow', 'climb', 'fly', 'swim'];

// La modalità di movimento più veloce, in piedi (0 se non ce n'è nessuna).
export function maxSpeedFeet(speed) {
  const s = speed || {};
  return Math.max(0, ...SPEED_ORDER.map((k) => (typeof s[k] === 'number' && Number.isFinite(s[k]) ? s[k] : 0)));
}

export function speedText(speed) {
  const s = speed || {};
  const parts = [];
  for (const k of SPEED_ORDER) {
    if (typeof s[k] !== 'number') continue;
    let t = `${k === 'walk' ? '' : k + ' '}${s[k]} ft (${feetToMeters(s[k])} m)`;
    if (k === 'fly' && s.hover) t += ' (hover)';
    parts.push(t);
  }
  return parts.join(', ');
}

function matches(m, f, skip) {
  if (f.q && !String(m.name).toLowerCase().includes(String(f.q).toLowerCase())) return false;
  if (typeof f.crMin === 'number' && m.cr < f.crMin) return false;
  if (typeof f.crMax === 'number' && m.cr > f.crMax) return false;
  if (skip !== 'types' && f.types && f.types.length && !f.types.includes(m.type)) return false;
  if (skip !== 'sizes' && f.sizes && f.sizes.length && !f.sizes.includes(m.size)) return false;
  return true;
}

export function filterMonsters(list, f = {}) {
  return list.filter((m) => matches(m, f || {}, null));
}

// Conteggi di ogni faccetta con tutti gli altri filtri applicati, tranne la faccetta stessa.
export function facetCounts(list, f = {}) {
  const fl = f || {};
  const types = {}, sizes = {};
  for (const m of list) {
    if (matches(m, fl, 'types')) types[m.type] = (types[m.type] || 0) + 1;
    if (matches(m, fl, 'sizes')) sizes[m.size] = (sizes[m.size] || 0) + 1;
  }
  return { types, sizes };
}

export function groupByCr(list) {
  const byCr = new Map();
  for (const m of list) {
    if (!byCr.has(m.cr)) byCr.set(m.cr, []);
    byCr.get(m.cr).push(m);
  }
  return [...byCr.keys()].sort((a, b) => a - b).map((cr) => ({
    cr,
    label: crLabel(cr),
    monsters: byCr.get(cr).toSorted((a, b) => a.name.localeCompare(b.name)),
  }));
}

// Numera solo quando le copie sono più d'una.
export function numberedNames(base, n) {
  if (n <= 1) return [base];
  return Array.from({ length: n }, (_, i) => `${base} ${i + 1}`);
}

// Come numberedNames, ma continua dopo le copie già in sessione ("<base>" nudo vale 1, "<base> N" vale N).
export function nextNumberedNames(base, n, existingNames = []) {
  const low = String(base).toLowerCase();
  let max = 0, any = false;
  for (const nm of existingNames || []) {
    const t = String(nm ?? '').trim().toLowerCase();
    if (t === low) { any = true; max = Math.max(max, 1); continue; }
    if (t.startsWith(low + ' ')) {
      const rest = t.slice(low.length + 1);
      if (/^\d+$/.test(rest)) { any = true; max = Math.max(max, Number(rest)); }
    }
  }
  if (!any) return numberedNames(base, n);
  return Array.from({ length: Math.max(1, n) }, (_, i) => `${base} ${max + 1 + i}`);
}

export function rollInitiative(bonus, rnd = Math.random) {
  return Math.floor(rnd() * 20) + 1 + bonus;
}

// Voci pronte per lo scontro (pura): quantità 1-20, HP intero >= 1, nome base o quello del mostro.
export function buildCreatureEntries({ monster, name, hp, qty, ownerUid, rnd = Math.random, existingNames = [] }) {
  let n = Math.floor(Number(qty));
  n = Number.isFinite(n) ? Math.min(20, Math.max(1, n)) : 1;
  let h = Math.floor(Number(hp));
  if (hp === '' || hp == null || !Number.isFinite(h)) h = Math.floor(Number(monster.hp)) || 1;
  h = Math.max(1, h);
  const base = String(name ?? '').trim() || monster.name;
  const speed = feetToMeters(maxSpeedFeet(monster.speed));
  return nextNumberedNames(base, n, existingNames).map((nm) => ({
    name: nm, initiative: rollInitiative(monster.initBonus || 0, rnd), hpMax: h, hpCurrent: h,
    type: 'creature', conditions: {}, ownerUid, faction: 'evil', charId: null, size: monster.size,
    armorClass: monster.ac, speed, monsterKey: monster.key,
  }));
}

// Creature già in sessione: monsterKey se esiste nel bestiario, altrimenti il vecchio indice se coincide.
export function legacyMonsterKey(c, keys) {
  if (!c) return null;
  if (c.monsterKey && keys.has(c.monsterKey)) return c.monsterKey;
  if (c.monsterApiIndex && keys.has(c.monsterApiIndex)) return c.monsterApiIndex;
  return null;
}

// ---- pulizia dei dati (il file è nel repo, ma passa comunque da qui) ----

const str = (v, max = 400) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v, min, max, def = min) => {
  const n = typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function numMap(v, min, max) {
  const o = {};
  if (!isObj(v)) return o;
  for (const [k, x] of Object.entries(v)) {
    if (BAD_KEYS.has(k) || typeof x !== 'number' || !Number.isFinite(x)) continue;
    o[k.slice(0, 40)] = Math.min(max, Math.max(min, x));
  }
  return o;
}

function entries(v) {
  if (!Array.isArray(v)) return [];
  return v.filter(isObj).map((e) => ({ name: str(e.name, 120), desc: str(e.desc, 4000) }));
}

export function sanitizeMonster(raw) {
  const r = isObj(raw) ? raw : {};
  const speed = {};
  if (isObj(r.speed)) {
    for (const k of SPEED_ORDER) if (typeof r.speed[k] === 'number' && Number.isFinite(r.speed[k])) speed[k] = Math.min(1000, Math.max(0, r.speed[k]));
    if (r.speed.hover === true) speed.hover = true;
  }
  const abilities = {};
  if (isObj(r.abilities)) {
    for (const k of ['str', 'dex', 'con', 'int', 'wis', 'cha']) {
      if (k in r.abilities) abilities[k] = Math.round(num(r.abilities[k], 1, 30, 10));
    }
  }
  return {
    key: str(r.key, 120),
    name: str(r.name, 120),
    size: SIZES.includes(r.size) ? r.size : 'medium',
    type: Object.prototype.hasOwnProperty.call(MONSTER_TYPES, r.type) ? r.type : '',
    subcategory: str(r.subcategory),
    alignment: str(r.alignment),
    cr: num(r.cr, 0, 30, 0),
    xp: Math.round(num(r.xp, 0, 10000000, 0)),
    pb: Math.round(num(r.pb, 0, 10, 2)),
    ac: Math.round(num(r.ac, 1, 40, 10)),
    acDetail: str(r.acDetail),
    hp: Math.round(num(r.hp, 1, 9999, 1)),
    hitDice: str(r.hitDice),
    initBonus: Math.round(num(r.initBonus, -10, 20, 0)),
    speed,
    abilities,
    saves: numMap(r.saves, -20, 40),
    skills: numMap(r.skills, -20, 40),
    senses: numMap(r.senses, 0, 1000),
    passive: Math.round(num(r.passive, 0, 99, 10)),
    languages: str(r.languages),
    immunities: str(r.immunities),
    resistances: str(r.resistances),
    vulnerabilities: str(r.vulnerabilities),
    conditionImmunities: str(r.conditionImmunities),
    traits: entries(r.traits),
    actions: entries(r.actions),
    bonusActions: entries(r.bonusActions),
    reactions: entries(r.reactions),
    legendaryActions: entries(r.legendaryActions),
  };
}

// Ricerca veloce in "Aggiungi creatura" e nelle Trame: prima il nome uguale, poi chi comincia così, poi le parole che cominciano così
export function suggestMonsters(all, text, max = 8) {
  const q = String(text ?? '').trim().toLowerCase();
  if (q.length < 2) return [];
  const rank = (name) => (name === q ? 0 : name.startsWith(q) ? 1 : name.includes(' ' + q) ? 2 : 3);
  return all.map((m) => ({ m, name: m.name.toLowerCase() })).filter((x) => x.name.includes(q))
    .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name)).slice(0, max).map((x) => x.m);
}
