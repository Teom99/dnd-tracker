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

// Che cosa cambia, in una riga (regole 2024): sul segnalino e nell'elenco di chi ha addosso l'effetto. Gli incantesimi
// ad area stanno su chi li lancia, quindi qui solo se la riga vale anche letta su di lui.
export const EFFECT_NOTES = {
  'srd-2024_shield': '+5 CA',
  'srd-2024_shield-of-faith': '+2 CA',
  'srd-2024_bless': '+1d4 a TxC e TS',
  'srd-2024_mage-armor': 'CA 13 + Des',
  'srd-2024_haste': '+2 CA, vantaggio ai TS su Destrezza, velocità doppia, un\'azione in più',
  'srd-2024_guidance': '+1d4 alle prove con l\'abilità scelta',
  'srd-2024_resistance': '−1d4 ai danni del tipo scelto, una volta per turno',
  'srd-2024_bane': '−1d4 a TxC e TS',
  'srd-2024_aid': 'PF massimi e attuali +5 (di più con slot superiori)',
  'srd-2024_barkskin': 'CA minima 17',
  'srd-2024_protection-from-evil-and-good': 'Certe creature: svantaggio ad attaccarlo, non lo affascinano né spaventano',
  'srd-2024_longstrider': 'Velocità +3 m',
  'srd-2024_heroism': 'Immune alla paura, PF temporanei ogni turno',
  'srd-2024_sanctuary': 'Chi l\'attacca fa prima un TS su Saggezza; finisce se attacca o fa danni',
  'srd-2024_blur': 'Svantaggio a chi l\'attacca',
  'srd-2024_hunters-mark': '+1d6 danni da forza a ogni colpo di chi l\'ha marcato',
  'srd-2024_hex': '+1d6 danni necrotici a ogni colpo di chi l\'ha maledetto',
  'srd-2024_invisibility': 'Invisibile finché non attacca, fa danni o lancia un incantesimo',
  'srd-2024_greater-invisibility': 'Invisibile, anche se attacca',
  'srd-2024_hold-person': 'Paralizzato; ripete il TS su Saggezza alla fine del suo turno',
  'srd-2024_hold-monster': 'Paralizzato; ripete il TS su Saggezza alla fine del suo turno',
  'srd-2024_magic-weapon': 'Arma +1 (+2 con slot dal 3°, +3 dal 6°)',
  'srd-2024_divine-favor': '+1d4 danni radiosi a ogni colpo con le armi',
  'srd-2024_stoneskin': 'Resistenza ai danni contundenti, perforanti e taglienti',
  'srd-2024_fly': 'Vola a 18 m e può fluttuare',
  'srd-2024_expeditious-retreat': 'Scatto anche come azione bonus',
  'srd-2024_death-ward': 'La prima volta che andrebbe a 0 PF resta a 1',
  'srd-2024_foresight': 'Vantaggio a ogni tiro di d20, svantaggio a chi l\'attacca',
  'srd-2024_holy-aura': 'Alleati entro 9 m: vantaggio ai TS, svantaggio a chi li attacca',
  'srd-2024_beacon-of-hope': 'Vantaggio ai TS su Saggezza e contro la morte, cure al massimo',
  'srd-2024_warding-bond': '+1 CA e TS, resistenza a ogni danno; chi l\'ha lanciato ne subisce altrettanti',
  'srd-2024_freedom-of-movement': 'Né il terreno difficile né la magia lo rallentano',
  'srd-2024_protection-from-energy': 'Resistenza al tipo di danno scelto',
  'srd-2024_protection-from-poison': 'Resistenza al veleno, vantaggio ai TS contro l\'avvelenamento',
  'srd-2024_spider-climb': 'Cammina su pareti e soffitti',
  'srd-2024_darkvision': 'Scurovisione 45 m',
  'srd-2024_see-invisibility': 'Vede ciò che è invisibile',
  'srd-2024_mirror-image': 'Tre immagini: se colpito un d6 per ognuna, con 3 o più il colpo va a un\'immagine',
  'srd-2024_fire-shield': 'Chi lo colpisce in mischia subisce 2d8; resistenza al freddo o al fuoco',
  'srd-2024_enhance-ability': 'Vantaggio alle prove con la caratteristica scelta',
  'srd-2024_enlargereduce': 'Ingrandito: +1d4 ai danni; ridotto: −1d4',
  'srd-2024_pass-without-trace': '+10 a Furtività entro 9 m, nessuna traccia',
  'srd-2024_spirit-guardians': 'Entro 4,5 m: velocità dimezzata, 3d8 danni (TS su Saggezza per metà)',
  'srd-2024_shillelagh': 'Randello o bastone: usa la caratteristica da incantatore, danni d8 o più',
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
// CD del tiro salvezza su Costituzione dopo un danno: 10 o metà dei danni, la più alta, mai oltre 30
export const concentrationDC = (damage) => Math.min(30, Math.max(10, Math.floor((Number(damage) || 0) / 2)));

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

// Un turno in meno (step 1) agli effetti di chi comincia il turno; step -1 lo restituisce ("Turno precedente")
export const tickEffects = (raw, casterIds, step = 1) => mapEffects(raw, e =>
  isObj(e) && [casterIds].flat().includes(e.casterId) && Number.isInteger(e.turnsLeft)
    ? (e.turnsLeft - step < 1 ? null : { ...e, turnsLeft: Math.min(1000, e.turnsLeft - step) }) : e);

// Rimette un effetto tolto (Annulla): non sopra uno nuovo con lo stesso id, né accanto a un'altra concentrazione
export function putEffect(raw, id, rec) {
  if (!id || !isObj(rec) || (isObj(raw) && has(raw, id))) return undefined;
  if (rec.concentration && entries(raw).some(([, e]) => isObj(e) && e.casterId === rec.casterId && e.concentration === true)) return undefined;
  return { ...(isObj(raw) ? raw : {}), [id]: rec };
}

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

// Un riposo breve dura un'ora, uno lungo otto: resta solo ciò che dura di più. Senza una durata in ore vale il lungo.
export const restEffects = (raw, kind) => mapEffects(raw, e => {
  if (!isObj(e)) return e;
  const text = String(e.durationText ?? '');
  const hours = Number(/(\d+)\s*(?:or[ae]|hours?)\b/i.exec(text)?.[1]) || null;
  const open = /giorn|days?|dissolt|dispelled/i.test(text) || hours > 8;
  const gone = kind === 'short' ? Number.isInteger(e.turnsLeft) || hours === 1 : !open;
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
