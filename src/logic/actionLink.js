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
//   spellDetail(record)               → "Azione · 18 metri · Istantanea · TS DES"
//   foldText(s)                       → testo senza accenti né maiuscole (per cercare)
//   pickerGroups(options, query, {filter}) → gruppi del selettore [{ title, items: [{ opt, match }] }]

const ABILITY_LABEL = { str: 'FOR', dex: 'DES', con: 'COS', int: 'INT', wis: 'SAG', cha: 'CAR' };
export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];

const signed = (n) => (n >= 0 ? `+${n}` : `${n}`);
const finite = (v, fb) => { const n = Number(v); return Number.isFinite(n) ? n : fb; };
const mod = (score) => Math.floor((finite(score, 10) - 10) / 2);

export function normName(s) {
  return String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}

// Bonus per colpire e danni come li mostra la scheda. `manual`: valgono solo quelli scritti a mano.
// hit '' = non calcolabile (la scheda mostra "—").
export function attackNumbers(attack, sheetData) {
  const a = attack || {};
  const manual = a.ability === 'manual';
  const m = manual ? 0 : mod(sheetData?.abilities?.[a.ability]);
  const pb = finite(sheetData?.proficiencyBonus, 2);
  const hit = a.attackBonusOverride || (manual ? '' : signed(m + (a.proficient ? pb : 0)));
  const bonus = a.damageBonusOverride || (manual ? '' : signed(m));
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

export function spellDetail(record) {
  if (!record || typeof record !== 'object') return '';
  const it = record.it || record.en || {};
  const parts = [it.castingTime, it.range, it.duration].filter(x => typeof x === 'string' && x.trim()).map(x => x.trim());
  if (record.concentration) parts.push('concentrazione');
  if (record.save && ABILITY_LABEL[record.save]) parts.push(`TS ${ABILITY_LABEL[record.save]}`);
  else if (record.attack) parts.push('tiro per colpire');
  return parts.join(' · ');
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
