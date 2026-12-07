// Effetti attivi (puri): durata, sanificazione, elenco e updater delle transazioni su sessions/{code}/effects.
import { SCHOOLS } from './spellBook.js';

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const str = (x, n) => (typeof x === 'string' ? x.trim().slice(0, n) : '');

// null = istantaneo (nessun effetto); turnsLeft null = solo rimozione manuale.
export function effectDuration(text) {
  let t = String(text ?? '').trim().toLowerCase();
  if (/^(istantane|instantaneous)/.test(t)) return null;
  t = t.replace(/^(concentrazione|concentration),?\s*/, '').replace(/^(fino a|up to)\s*/, '');
  const m = /^(\d+)\s*(round|rounds|minut\w*|minutes?)\b/.exec(t);
  if (!m) return { turnsLeft: null };
  const n = Number(m[1]) * (m[2].startsWith('round') ? 1 : 10);
  return { turnsLeft: n >= 1 && n <= 1000 ? n : null };
}

export const EFFECT_NOTES = {
  'srd-2024_shield': '+5 CA',
  'srd-2024_shield-of-faith': '+2 CA',
  'srd-2024_bless': '+1d4 a TxC e TS',
  'srd-2024_mage-armor': 'CA 13 + Des',
  'srd-2024_haste': '+2 CA, velocità doppia, un\'azione in più',
  'srd-2024_guidance': '+1d4 a una prova',
  'srd-2024_resistance': '+1d4 a un TS',
  'srd-2024_bane': '-1d4 a TxC e TS',
  'srd-2024_aid': 'PF massimi e attuali +5',
  'srd-2024_barkskin': 'CA minima 17',
  'srd-2024_protection-from-evil-and-good': 'Vantaggio ai TS contro certe creature',
  'srd-2024_longstrider': 'Velocità +3 m',
  'srd-2024_heroism': 'Immune alla paura, PF temporanei ogni turno',
  'srd-2024_sanctuary': 'Chi ti attacca fa prima un TS su Saggezza',
  'srd-2024_blur': 'Svantaggio agli attacchi contro di te',
};

export function sanitizeEffect(raw, iconExists) {
  if (!isObj(raw)) return null;
  const name = str(raw.name, 60);
  const t = isObj(raw.targets) ? raw.targets : null;
  const targets = t ? Object.keys(t).filter(k => t[k] === true) : [];
  if (!name || !targets.length) return null;
  const school = typeof raw.school === 'string' && has(SCHOOLS, raw.school) ? raw.school : null;
  const n = raw.icon;
  const okIcon = typeof n === 'string' && /^[a-z0-9-]{1,40}$/.test(n) &&
    ((n.startsWith('sch-') && has(SCHOOLS, n.slice(4))) || !iconExists || iconExists(n));
  const tl = raw.turnsLeft;
  return {
    name, icon: okIcon ? n : (school ? `sch-${school}` : 'generic-feature'), school,
    casterId: str(raw.casterId, 80), casterName: str(raw.casterName, 60), ownerUid: str(raw.ownerUid, 80),
    targets, concentration: raw.concentration === true,
    turnsLeft: Number.isInteger(tl) && tl >= 1 && tl <= 1000 ? tl : null,
    durationText: str(raw.durationText, 60), note: str(raw.note, 80),
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : 0,
  };
}

export function listEffects(raw, iconExists) {
  if (!isObj(raw)) return [];
  return Object.keys(raw)
    .map(id => { const e = sanitizeEffect(raw[id], iconExists); return e && { ...e, id }; })
    .filter(Boolean)
    .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
}

export const effectsOn = (list, combatantId, liveIds) =>
  liveIds.has(combatantId) ? list.filter(e => e.targets.includes(combatantId)) : [];

// Colore di un effetto (card e segnalino): scuola (dato, SCHOOLS) o oro per le capacità
export const effectColor = (e) => (e.school && has(SCHOOLS, e.school) ? SCHOOLS[e.school].color : 'var(--c-gold)');

export const concentrationOf = (list, casterId) =>
  list.find(e => e.concentration && e.casterId === casterId) || null;

const entries = (raw) => (isObj(raw) ? Object.entries(raw) : []);
const fromEntries = (es) => Object.fromEntries(es);

export function addEffect(raw, id, rec) {
  const kept = entries(raw).filter(([, e]) => !(isObj(e) && e.casterId === rec.casterId &&
    ((rec.concentration && e.concentration === true) || e.name === rec.name)));
  return { ...fromEntries(kept), [id]: rec };
}

// Applica f a ogni voce (null = cancella); undefined se nessuna voce cambia.
function mapEffects(raw, f) {
  let changed = false;
  const out = {};
  for (const [id, e] of entries(raw)) {
    const r = f(e);
    if (r !== e) changed = true;
    if (r) out[id] = r;
  }
  return changed ? out : undefined;
}

export const tickEffects = (raw, newTurnId) => mapEffects(raw, e =>
  isObj(e) && e.casterId === newTurnId && Number.isInteger(e.turnsLeft)
    ? (e.turnsLeft <= 1 ? null : { ...e, turnsLeft: e.turnsLeft - 1 }) : e);

export function removeEffect(raw, id) {
  if (!isObj(raw) || !has(raw, id)) return undefined;
  const { [id]: _, ...rest } = raw;
  return rest;
}

export function removeEffectTarget(raw, id, targetId) {
  if (!isObj(raw) || !isObj(raw[id]) || !isObj(raw[id].targets) || !has(raw[id].targets, targetId)) return undefined;
  const { [targetId]: _, ...targets } = raw[id].targets;
  return Object.keys(targets).length ? { ...raw, [id]: { ...raw[id], targets } } : removeEffect(raw, id);
}

export const dropCombatant = (raw, cid) => mapEffects(raw, e => {
  if (!isObj(e)) return e;
  if (e.casterId === cid) return null;
  if (!isObj(e.targets) || !has(e.targets, cid)) return e;
  const { [cid]: _, ...targets } = e.targets;
  return Object.keys(targets).length ? { ...e, targets } : null;
});

export const restEffects = (raw, kind) => mapEffects(raw, e => {
  if (!isObj(e)) return e;
  const open = /giorn|days?|dissolt|dispelled/i.test(String(e.durationText ?? ''));
  const gone = kind === 'short' ? Number.isInteger(e.turnsLeft) : !open;
  return gone ? null : e;
});

export function durationLabel(e, casterName) {
  const who = casterName || e.casterName;
  if (e.turnsLeft != null) return `${e.turnsLeft} ${e.turnsLeft === 1 ? 'turno' : 'turni'}${who ? ` di ${who}` : ''}`;
  const t = e.durationText;
  return t ? t.charAt(0).toLowerCase() + t.slice(1) : 'finché non viene dissolto';
}

// Voce del diario di un lancio "Lancia": senza "su" se l'unico bersaglio è chi lancia; chi lancia tra gli altri = "sé".
export function castLogText(me, name, targetNames = []) {
  const names = targetNames.map(n => (n === me ? 'sé' : n));
  return names.length && !(names.length === 1 && names[0] === 'sé') ? `${me} lancia ${name} su ${names.join(', ')}` : `${me} lancia ${name}`;
}
