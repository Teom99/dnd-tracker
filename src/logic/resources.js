// Risorse a consumo della scheda (classStats/{id} = { label, value, max?, rest? }): quante ne restano e quando tornano.
// Tutto puro. `value` è il testo di sempre ("3", "2 / 4"); `max` quante sono a pieno (scritto a mano, dato dalla classe o
// ricordato al primo uso); `rest` quando tornano, se non basta la regola della risorsa (RESOURCES).
//   statUses(stat) → { left, max }   null = non è un conteggio ("1d6"), o il massimo non si sa
import { foldText } from './actionLink.js';
import { applyLongRestSlots } from './sheetView.js';

// short = tutte al riposo breve (e al lungo) · short1 = una al breve, tutte al lungo · long = al lungo · none = mai da sole
export const REST_LABELS = {
  short: 'riposo breve o lungo', short1: 'una al riposo breve, tutte al lungo', long: 'riposo lungo', none: 'non torna da sola',
};

// Regole 2024 (SRD 5.2.1). I nomi: 2024, 2014, inglesi, e quelli dei fogli Excel.
export const RESOURCES = {
  rage:         { names: ['Ira', 'Ire', 'Rage', 'Rages'], rest: 'short1' },
  inspiration:  { names: ['Ispirazione bardica', 'Bardic Inspiration'], rest: 'long', from: [5, 'short'] },   // Fonte di ispirazione
  channel:      { names: ['Incanalare divinità', 'Channel Divinity'], rest: 'short1' },
  wildShape:    { names: ['Forma selvatica', 'Wild Shape'], rest: 'short1' },
  secondWind:   { names: ['Recuperare energie', 'Recupero di energie', 'Second Wind'], rest: 'short1' },
  actionSurge:  { names: ['Azione impetuosa', 'Action Surge'], rest: 'short' },
  indomitable:  { names: ['Indomabile', 'Indomitable'], rest: 'long' },
  focus:        { names: ['Punti concentrazione', 'Punti Ki', 'Ki', 'Ki Points', 'Punti focus', 'Focus Points'], rest: 'short' },
  layOnHands:   { names: ['Imposizione delle mani', 'Lay on Hands'], rest: 'long' },
  sorcery:      { names: ['Punti stregoneria', 'Sorcery Points'], rest: 'long' },
  innateSorcery: { names: ['Stregoneria innata', 'Innate Sorcery'], rest: 'long' },
  arcaneRecovery: { names: ['Recupero arcano', 'Arcane Recovery'], rest: 'long' },
  huntersMark:  { names: ['Nemico prescelto', 'Favored Enemy', 'Marchio del cacciatore'], rest: 'long' },
  superiority:  { names: ['Dadi di superiorità', 'Dado di superiorità', 'Superiority Dice'], rest: 'short' },
};
const BY_NAME = new Map(Object.entries(RESOURCES).flatMap(([id, r]) => r.names.map(n => [foldText(n), id])));

export const resourceId = (label) => BY_NAME.get(foldText(label)) ?? null;
export const resourceNames = (id) => RESOURCES[id]?.names ?? [];

// Quando torna: la scelta scritta sulla voce, poi la regola della risorsa, altrimenti al riposo lungo
export function restRule(stat, level = 1) {
  if (Object.hasOwn(REST_LABELS, stat?.rest ?? '')) return stat.rest;
  const r = RESOURCES[resourceId(stat?.label)];
  return r ? (r.from && Number(level) >= r.from[0] ? r.from[1] : r.rest) : 'long';
}

// "3", "3 livelli", "Usi: 3"; "1d6" e "d8" sono dadi e "+2" un bonus: non si contano
const COUNT = /^\s*(?:[^\d+−-]*[^\d\s+−d-]\s*)?(\d+)(?!\d*\s*d\s*\d)/i;
export function statUses(stat) {
  const v = String(stat?.value ?? '');
  const pair = /^\s*(\d+)\s*\/\s*(\d+)/.exec(v);
  if (pair) return { left: Number(pair[1]), max: Number(pair[2]) };
  const m = COUNT.exec(v);
  const max = Number(stat?.max);
  return { left: m ? Number(m[1]) : null, max: Number.isInteger(max) && max > 0 ? max : null };
}

function withLeft(stat, n, max) {
  const v = String(stat.value ?? ''), pair = /^\s*\d+\s*\/\s*\d+/.test(v);
  return { ...stat, value: v.replace(/\d+/, String(n)), ...(max != null && !pair ? { max } : {}) };
}

// −1 usa, +1 restituisce. Il primo uso ricorda quante erano a pieno; undefined = niente da fare (finite, o già piena)
export function useStat(stat, delta) {
  const { left, max } = statUses(stat);
  if (left == null) return undefined;
  const top = max ?? (delta < 0 ? left : null);
  const n = delta > 0 && top != null ? Math.min(left + delta, Math.max(top, left)) : left + delta;
  return n < 0 || n === left ? undefined : withLeft(stat, n, top);
}

// Updater della transazione su classStats: la voce si trova per nome, senza maiuscole né accenti
export function applyStatUse(stats, label, delta) {
  if (!stats || typeof stats !== 'object') return undefined;
  const want = foldText(label);
  const id = Object.keys(stats).find(k => stats[k] && typeof stats[k] === 'object' && foldText(stats[k].label) === want);
  const next = id ? useStat(stats[id], delta) : undefined;
  return next ? { ...stats, [id]: next } : undefined;
}

export function restStat(stat, kind, level) {
  if (!stat || typeof stat !== 'object') return stat;
  const { left, max } = statUses(stat);
  const rule = restRule(stat, level);
  if (left == null || max == null || left >= max || rule === 'none') return stat;
  if (kind === 'long' || rule === 'short') return withLeft(stat, max, max);
  return rule === 'short1' ? withLeft(stat, left + 1, max) : stat;
}

// La scheda dopo un riposo. Lungo: slot, Dadi Vita e risorse tornano; via PF temporanei e tiri contro la morte.
// Breve: le risorse che lo dicono, e gli slot del warlock (Magia del patto).
export function restSheet(sheet, kind) {
  const out = { ...sheet };
  if (out.classStats && typeof out.classStats === 'object') {
    out.classStats = Object.fromEntries(Object.entries(out.classStats).map(([id, s]) => [id, restStat(s, kind, out.level)]));
  }
  if (out.spellSlots && (kind === 'long' || /warlock/i.test(String(out.class ?? '')))) out.spellSlots = applyLongRestSlots(out.spellSlots);
  if (kind === 'long') for (const k of ['hitDiceUsed', 'tempHp', 'deathSaves']) if (out[k] != null) out[k] = null;
  return out;
}

// Le voci di riposo nel diario della sessione, dalla più vecchia; live = id arrivati adesso
export const restsFromLogs = (logs, live = new Set()) => Object.entries(logs || {})
  .filter(([, e]) => e?.rest === 'short' || e?.rest === 'long')
  .map(([id, e]) => ({ id, kind: e.rest, live: live.has(id) }))
  .sort((a, b) => (a.id < b.id ? -1 : 1));

// Riposi della sessione → scheda (updater della transazione sull'intero personaggio). Ogni riposo vale una volta sola, anche
// con due dispositivi aperti, e chi era via lo recupera al rientro: lastRest = ultima voce del diario già applicata.
// rests = [{ id, kind, live }] dalla più vecchia (gli id sono push-key: in ordine di tempo); live = arrivato adesso.
// Senza lastRest (scheda di prima) valgono solo quelli live: gli altri erano già stati fatti. joinedId = id del combattente.
export function applyRests(sheet, rests, joinedId = '') {
  if (sheet == null) return sheet;
  const since = typeof sheet.lastRest === 'string' ? sheet.lastRest : null;
  const newest = rests.reduce((m, r) => (r.id > m ? r.id : m), since ?? joinedId);
  if (!newest || newest === since) return undefined;
  const todo = rests.filter(r => r.id > joinedId && (since == null ? r.live : r.id > since));
  return { ...todo.reduce((s, r) => restSheet(s, r.kind), sheet), lastRest: newest };
}
