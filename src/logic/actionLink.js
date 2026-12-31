// Azione dichiarata ↔ scheda del giocatore (logica pura, nessun DOM, nessun Firebase).
//
// L'azione dichiarata (combatants/{id}/currentAction) resta una stringa: una voce è "collegata" alla
// scheda quando il testo coincide, senza maiuscole né spazi in più, con il nome di un attacco, di un
// trucchetto o di un incantesimo della scheda. Si ricalcola a ogni render: se la scheda rinomina
// un attacco, il testo dichiarato torna libero, senza dati da tenere allineati su Firebase.
//
//   attackNumbers(attack, sheetData)  → { hit, dmg }  stessa formula della scheda (SheetUI) e dell'export
//   actionOptions(sheetData)          → voci del selettore [{ kind, id, level, name, label, … }]
//   matchAction(text, options)        → la voce collegata, o null
//   slotChoices(spellSlots, level)    → livelli ≥ level con slot liberi [{ level, free, max }]
//   applySlotUse(node, delta)         → updater della transazione su spellSlots/{lv} (0..max)
//   spellNumbers(record, sheet, slot) → "TS DES CD 15 · 8d6" · "+7 colpire · 2d10": coi numeri della scheda
//   spellDetail(record, sheet, slot)  → "Azione · 18 metri · Istantanea · TS DES CD 15 · 8d6"
//   foldText(s)                       → testo senza accenti né maiuscole (per cercare)
//   pickerGroups(options, query, {filter}) → gruppi del selettore [{ title, items: [{ opt, match }] }]

const ABILITY_LABEL = { str: 'FOR', dex: 'DES', con: 'COS', int: 'INT', wis: 'SAG', cha: 'CAR' };
export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];

const signed = (n) => (n >= 0 ? `+${n}` : `${n}`);
const finite = (v, fb) => { const n = Number(v); return Number.isFinite(n) ? n : fb; };
export const mod = (score) => Math.floor((finite(score, 10) - 10) / 2);
// Bonus di competenza: quello scritto sulla scheda; se manca, quello del livello (+2, +3 dal 5°, +4 dal 9°…)
export const proficiencyAt = (level) => 2 + Math.floor((Math.max(1, finite(level, 1)) - 1) / 4);
export const profBonus = (sheet) => Number(sheet?.proficiencyBonus) || proficiencyAt(sheet?.level);

export function normName(s) {
  return String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}

// Bonus per colpire e danni come li mostra la scheda. `manual`: valgono solo quelli scritti a mano.
// hit '' = non calcolabile (la scheda mostra "—").
export function attackNumbers(attack, sheetData) {
  const a = attack || {};
  const manual = a.ability === 'manual';
  const m = manual ? 0 : mod(sheetData?.abilities?.[a.ability]);
  const pb = profBonus(sheetData);
  const hit = a.attackBonusOverride || (manual ? '' : signed(m + (a.proficient ? pb : 0)));
  const bonus = a.damageBonusOverride || (manual || !m ? '' : signed(m));   // un +0 non si scrive
  const formula = a.damageFormula || '';
  return { hit, dmg: bonus ? `${formula}${bonus}` : formula };
}

export function actionOptions(sheetData) {
  const d = sheetData && typeof sheetData === 'object' ? sheetData : {};
  const out = [];
  const seen = new Set();
  const add = (o) => {
    const k = normName(o.name);
    if (!k || seen.has(k)) return;   // la prima voce con quel nome vince (attacchi prima degli incantesimi)
    seen.add(k);
    out.push(o);
  };
  for (const [id, a] of Object.entries(d.attacks || {})) {
    if (!a || typeof a.name !== 'string') continue;
    const { hit, dmg } = attackNumbers(a, d);
    add({ kind: 'attack', id, level: null, name: a.name.trim(), label: `${a.name.trim()} — attacco`,
      hit, dmg, damageType: typeof a.damageType === 'string' ? a.damageType : '', notes: typeof a.notes === 'string' ? a.notes : '' });
  }
  for (const [id, n] of Object.entries(d.cantrips || {})) {
    if (typeof n === 'string') add({ kind: 'cantrip', id, level: 0, name: n.trim(), label: `${n.trim()} — trucchetto` });
  }
  // Incantesimi: i preparati; se la scheda non ne segna nessuno come preparato, tutti
  const groups = [];
  for (let lv = 1; lv <= 9; lv++) {
    const g = d.spells?.[lv];
    if (!g || typeof g !== 'object') continue;
    for (const [id, sp] of Object.entries(g)) if (sp && typeof sp.name === 'string') groups.push({ lv, id, sp });
  }
  const anyPrepared = groups.some(x => x.sp.prepared);
  for (const { lv, id, sp } of groups) {
    if (anyPrepared && !sp.prepared) continue;
    add({ kind: 'spell', id, level: lv, name: sp.name.trim(), label: `${sp.name.trim()} — liv. ${ROMAN[lv - 1]}` });
  }
  return out;
}

export function matchAction(text, options) {
  const k = normName(text);
  if (!k) return null;
  return (options || []).find(o => normName(o.name) === k) ?? null;
}

export function slotChoices(spellSlots, level) {
  const out = [];
  const from = Math.max(1, Math.floor(finite(level, 1)));
  for (let lv = from; lv <= 9; lv++) {
    const s = spellSlots?.[lv];
    const max = Math.max(0, Math.floor(finite(s?.max, 0)));
    const used = Math.min(max, Math.max(0, Math.floor(finite(s?.used, 0))));
    if (max - used > 0) out.push({ level: lv, free: max - used, max });
  }
  return out;
}

// Transazione relativa: +1 usa uno slot, −1 lo restituisce. Nodo assente → annulla (undefined): non si
// crea uno slot che la scheda non ha. Limiti 0..max anche se nel frattempo il massimo è cambiato.
export function applySlotUse(node, delta) {
  if (!node || typeof node !== 'object') return undefined;
  const max = Math.max(0, Math.floor(finite(node.max, 0)));
  // Prima si riporta `used` dentro 0..max (un massimo abbassato a mano), poi si applica la variazione
  const cur = Math.min(max, Math.max(0, Math.floor(finite(node.used, 0))));
  const used = Math.min(max, Math.max(0, cur + Math.trunc(finite(delta, 0))));
  return { ...node, used };
}

// Incantesimi i cui dadi non si leggono dal testo con una frase sola: più colpi, due tipi di danno insieme. '' = si leggono nel libro
const each = (n, name, dice) => `${n} ${name}: ${dice} l'uno`;
const DICE_OF = {
  'srd-2024_eldritch-blast': (slot, level) => (level < 5 ? '1d10' : each(level >= 17 ? 4 : level >= 11 ? 3 : 2, 'raggi', '1d10')),
  'srd-2024_magic-missile':  (slot) => each(slot + 2, 'dardi', '1d4+1'),
  'srd-2024_scorching-ray':  (slot) => each(slot + 1, 'raggi', '2d6'),
  'srd-2024_ice-knife':      (slot) => `1d10, poi ${slot + 1}d6`,
  'srd-2024_ice-storm':      (slot) => `${slot - 2}d10 + 4d6`,
  'srd-2024_flame-strike':   (slot) => `${slot}d6 + ${slot}d6`,
  'srd-2024_arcane-hand':    (slot) => `${2 * slot - 5}d8`,
  'srd-2024_wall-of-ice':    (slot) => `${2 * slot - 2}d6`,
  'srd-2024_meteor-swarm':   () => '20d6 + 20d6',
  ...Object.fromEntries('teleport wish contact-other-plane dimension-door meld-into-stone control-water enlargereduce alter-self conjure-celestial storm-of-vengeance'
    .split(' ').map((k) => [`srd-2024_${k}`, () => ''])),   // dadi che non sono il danno dell'incantesimo, o che cambiano ogni round
};

// Dadi di danno o di cura come li scrive il libro: i trucchetti crescono col personaggio, gli altri con lo slot.
// Se la frase non è una di quelle solite non si scrive niente.
function spellDice(record, sheet, slotLevel) {
  const it = record.it || {}, text = String(it.desc ?? ''), more = String(it.higher ?? '');
  const base = finite(record.level, 0), level = finite(sheet?.level, 1), slot = Math.max(base, finite(slotLevel, 0));
  if (DICE_OF[record.key]) return DICE_OF[record.key](slot, level);
  const m = /(\d+)d(\d+)(?:\s*\+\s*(\d+))?\s+(?:danni|punti ferita)([^.;,]*)/.exec(text)
    ?? /(?:danni|punti ferita)[^.;,]{0,40}? pari a (\d+)d(\d+)()([^.;,]*)/.exec(text);
  if (!m) return '';
  let n = Number(m[1]);
  const die = m[2];
  if (base === 0) {
    for (const s of more.matchAll(/(\d+)º livello \((\d+)d(\d+)\)/g)) if (level >= Number(s[1]) && s[3] === die) n = Number(s[2]);
  } else if (slot > base) {
    const up = /aument\p{L}* di (\d+)d(\d+) per ogni slot/u.exec(more);
    if (up ? up[2] !== die : /\d+d\d+|punti ferita/.test(more)) return '';   // cresce in un altro modo
    if (up) n += Number(up[1]) * (slot - base);
  }
  const ability = /^[^.;,]*(?:più|\+) il modificatore/.test(m[4]) && ABILITY_LABEL[sheet?.spellcastingAbility] ? mod(sheet.abilities?.[sheet.spellcastingAbility]) : 0;
  const plus = Number(m[3] || 0) + ability;
  return `${n}d${die}${plus ? signed(plus) : ''}`;
}

export function spellNumbers(record, sheet = null, slotLevel = null) {
  if (!record || typeof record !== 'object') return '';
  const ab = sheet?.spellcastingAbility;
  const bonus = ABILITY_LABEL[ab] ? profBonus(sheet) + mod(sheet.abilities?.[ab]) + finite(sheet.spellBonusModifier, 0) : null;
  const parts = [];
  if (record.attack) parts.push(bonus === null ? 'tiro per colpire' : `${signed(bonus)} colpire`);
  if (ABILITY_LABEL[record.save]) parts.push(`TS ${ABILITY_LABEL[record.save]}${bonus === null ? '' : ` CD ${8 + bonus}`}`);
  const dice = sheet ? spellDice(record, sheet, slotLevel) : '';
  if (dice) parts.push(dice);
  return parts.join(' · ');
}

export function spellDetail(record, sheet = null, slotLevel = null) {
  if (!record || typeof record !== 'object') return '';
  const it = record.it || record.en || {};
  const parts = [it.castingTime, it.range, it.duration].filter(x => typeof x === 'string' && x.trim()).map(x => x.trim());
  if (record.concentration) parts.push('concentrazione');
  parts.push(spellNumbers(record, sheet, slotLevel));
  return parts.filter(Boolean).join(' · ');
}

// Testo della riga dei dettagli di un attacco
export function attackDetail(o) {
  if (!o || o.kind !== 'attack') return '';
  return [o.hit && `${o.hit} colpire`, o.dmg, o.damageType].filter(Boolean).join(' · ');
}

// Testo "piegato" per la ricerca: senza accenti, senza maiuscole, spazi uniti
export function foldText(s) {
  return String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

// Come foldText ma sul nome, conservando per ogni carattere piegato l'indice nell'originale
// (serve a evidenziare la parte trovata nel testo con gli accenti)
function foldWithMap(s) {
  let folded = '';
  const map = [];
  Array.from(String(s ?? '')).reduce((idx, ch) => {
    const f = ch.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
    for (const c of f) { folded += c; map.push(idx); }
    return idx + ch.length;
  }, 0);
  return { folded, map };
}

// Gruppi del selettore: Attacchi, Trucchetti, Incantesimi per livello.
// `filter` false: tutte le voci (match null). `filter` true: solo quelle che contengono `query`
// (senza accenti né maiuscole), prima quelle che iniziano col testo; `match` = [inizio, fine) nel nome.
export function pickerGroups(options, query, { filter = false } = {}) {
  const q = filter ? foldText(query) : '';
  const buckets = new Map();   // chiave gruppo → { order, title, items }
  const bucket = (order, title) => {
    if (!buckets.has(order)) buckets.set(order, { order, title, items: [] });
    return buckets.get(order);
  };
  for (const opt of options || []) {
    let match = null;
    let starts = false;
    if (q) {
      const { folded, map } = foldWithMap(opt.name);
      const at = folded.indexOf(q);
      if (at < 0) continue;
      const last = at + q.length - 1;
      const endOrig = (map[last] ?? 0) + (Array.from(String(opt.name))[0] ? 1 : 1);
      match = [map[at], Math.min(String(opt.name).length, endOrig)];
      starts = at === 0;
    }
    let g;
    if (opt.kind === 'attack') g = bucket(0, 'Attacchi');
    else if (opt.kind === 'cantrip') g = bucket(1, 'Trucchetti');
    else {
      const lv = Math.min(9, Math.max(1, Number(opt.level) || 1));
      g = bucket(1 + lv, `Incantesimi · livello ${ROMAN[lv - 1]}`);
    }
    g.items.push({ opt, match, starts });
  }
  return [...buckets.values()].sort((a, b) => a.order - b.order).map(g => ({
    title: g.title,
    // sort stabile: chi inizia col testo passa avanti, gli altri restano nell'ordine della scheda
    items: g.items.map((x, i) => ({ x, i })).sort((a, b) => (b.x.starts - a.x.starts) || (a.i - b.i))
      .map(({ x }) => ({ opt: x.opt, match: x.match })),
  }));
}
