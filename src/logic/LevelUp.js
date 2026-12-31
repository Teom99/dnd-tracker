// Classi 2024: cosa dà un livello e con che cosa nasce un personaggio. I dati stanno in json/classes.json (riassunto in
// italiano dell'SRD 5.2.1, CC-BY-4.0): per ogni livello una colonna di 20 valori (`by`; 'cha' e 'wis' = quel modificatore,
// almeno 1). Tutto puro tranne loadClasses().
//   levelChanges(classes, key, to, sheet, subclass)            → cosa cambia salendo al livello `to`
//   creationData(classes, key, level, { subclass, abilities }) → tutto quello che serve a un personaggio nuovo
//   missingStats(classes, sheet)                               → risorse della classe che la scheda non ha ancora
import { foldText, mod, proficiencyAt } from './actionLink.js';
import { resourceId, statUses } from './resources.js';
import { classKey, className } from './classes.js';

let _classes = null;
export async function loadClasses() {
  if (_classes) return _classes;
  const res = await fetch('./json/classes.json');
  if (!res.ok) throw new Error(`elenco delle classi non disponibile (${res.status})`);
  _classes = (await res.json()).classes;
  return _classes;
}

// [[chiave, nome]] in ordine alfabetico italiano
export const classOptions = (classes) => Object.keys(classes).map(k => [k, className(k)]).sort((a, b) => a[1].localeCompare(b[1], 'it'));

const FULL = [[2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1]];

// Slot massimi { livello: quanti }: pieni, a metà (paladino e ranger, dal 1° livello) o del patto (tutti dello stesso livello)
export function slotsAt(kind, level) {
  if (kind === 'pact') return { [Math.min(5, Math.ceil(level / 2))]: level < 2 ? 1 : level < 11 ? 2 : level < 17 ? 3 : 4 };
  const row = kind === 'full' ? FULL[level - 1] : kind === 'half' ? FULL[Math.ceil(level / 2) - 1] : [];
  return Object.fromEntries(row.map((n, i) => [i + 1, n]));
}

export const dieAverage = (die) => (parseInt(String(die).replace(/^d/, '')) || 8) / 2 + 1;

const ASI = { name: 'Aumento dei punteggi di caratteristica', text: 'Un punteggio aumenta di 2, o due punteggi di 1 (fino a 20): cambiali nella scheda. Oppure prendi un altro talento. Se sale il modificatore di Costituzione, i PF massimi aumentano di 1 per ogni livello.' };
const BOON = { name: 'Dono epico', text: 'Un talento Dono epico, o un altro talento di cui hai i requisiti.' };

function subclassOf(cls, name) {
  const n = foldText(name);
  return n && [cls.subclass.name, ...cls.subclass.aka].some(x => foldText(x) === n) ? cls.subclass : null;
}

// Nel file c'è una sola sottoclasse per classe (quella dell'SRD): per le altre resta la voce da compilare
function subclassFeature(cls, level, name) {
  if (level === cls.subclassLevels[0] && !name) return { name: 'Sottoclasse', text: `Scegli la sottoclasse. Quella del manuale base è ${cls.subclass.name}.` };
  return { name: 'Privilegio della sottoclasse', text: name ? `${name}: scrivi qui che cosa ottieni.` : '' };
}

function featuresAt(cls, level, subclass) {
  const name = String(subclass ?? '').trim(), sub = subclassOf(cls, name);
  const at = (list) => list.filter(f => f.level === level);
  const out = at(cls.features);
  if (cls.subclassLevels.includes(level)) out.push(...(sub ? at(sub.features) : [subclassFeature(cls, level, name)]));
  if (cls.asi.includes(level)) out.push(ASI);
  if (level === 19) out.push(BOON);
  return out.map(f => ({ name: f.name, description: f.text, level }));
}

// Risorse (max) e valori (text) della classe a un livello
function statsAt(cls, level, abilities, subclass) {
  if (level < 1) return [];
  const count = (v) => (typeof v === 'string' ? Math.max(1, mod(abilities?.[v])) : v);
  return [
    ...[...cls.resources, ...(subclassOf(cls, subclass)?.resources ?? [])].map(r => ({ label: r.label, max: count(r.by[level - 1]), rest: r.rest })).filter(r => r.max),
    ...cls.stats.map(s => ({ label: s.label, aka: s.aka, text: s.by[level - 1] })).filter(s => s.text),
  ];
}
const statData = (s) => (s.max ? { label: s.label, value: String(s.max), max: s.max, ...(s.rest ? { rest: s.rest } : {}) } : { label: s.label, value: s.text });

function sameStat(s, label) {
  const l = foldText(label), id = resourceId(s.label);
  return (id != null && resourceId(label) === id) || [s.label, ...(s.aka ?? [])].some(x => foldText(x) === l);
}
const findStat = (stats, s) => Object.entries(stats || {}).find(([, v]) => v && typeof v === 'object' && sameStat(s, v.label));

const hpBonusAt = (cls, level, subclass) => (level >= cls.subclassLevels[0] ? (subclassOf(cls, subclass)?.hpPerLevel ?? 0) * level : 0);

// Risorsa già sulla scheda: il massimo sale di quanto dice la tabella, e con lui quelle rimaste (una scelta a mano resta)
function grownStat(cur, before, now) {
  if (now.text) return now.text === before?.text ? null : { data: { value: now.text }, old: String(cur.value ?? ''), new: now.text };
  const { left, max } = statUses(cur), grow = now.max - (before?.max ?? 0);
  if (left == null || !before || grow === 0) return null;
  const top = (max ?? before.max) + grow, n = Math.min(top, left + grow);
  return { data: { value: /^\s*\d+\s*\//.test(cur.value) ? `${n}/${top}` : String(n), max: top }, old: String(max ?? before.max), new: String(top) };
}

export function levelChanges(classes, key, to, sheet = {}, subclass = sheet.subclass) {
  const cls = classes?.[key], from = to - 1;
  if (!cls || from < 1 || to > 20) return null;
  const rows = [], stats = [];
  const row = (label, old, now) => rows.push({ label, old: old == null ? '—' : String(old), new: String(now) });
  if (proficiencyAt(to) !== proficiencyAt(from)) row('Bonus di competenza', `+${proficiencyAt(from)}`, `+${proficiencyAt(to)}`);

  const before = statsAt(cls, from, sheet.abilities, subclass);
  for (const s of statsAt(cls, to, sheet.abilities, subclass)) {
    const old = before.find(b => b.label === s.label), found = findStat(sheet.classStats, s);
    if (found) {
      const next = grownStat(found[1], old, s);
      if (!next) continue;
      stats.push({ id: found[0], data: next.data });
      row(found[1].label, next.old, next.new);
    } else if ((old?.max ?? old?.text) !== (s.max ?? s.text)) {
      stats.push({ id: null, data: statData(s) });
      row(s.label, old?.max ?? old?.text, s.max ?? s.text);
    }
  }
  for (const s of cls.info) if (s.by[to - 1] !== s.by[from - 1]) row(s.label, s.by[from - 1], s.by[to - 1]);

  // Slot: quelli che cambiano, e quelli che la scheda non ha. Solo gli slot del patto scendono (passano al livello dopo)
  const spellSlots = {}, was = slotsAt(cls.slots, from), now = slotsAt(cls.slots, to);
  for (let lv = 1; lv <= 9; lv++) {
    const max = now[lv] ?? 0, cur = Number(sheet.spellSlots?.[lv]?.max) || 0;
    if (max === (was[lv] ?? 0) && (cur > 0 || max === 0)) continue;
    const next = cls.slots === 'pact' ? max : Math.max(max, cur);
    if (next !== cur) spellSlots[lv] = next;
  }
  return {
    key, name: className(key), from, to, rows, stats, spellSlots, subclass: String(subclass ?? '').trim(),
    pickSubclass: to >= cls.subclassLevels[0] && !String(sheet.subclass ?? '').trim(), subclassName: cls.subclass.name,
    profBonus: proficiencyAt(to), hitDie: cls.hitDie, features: featuresAt(cls, to, subclass),
    hpBonus: hpBonusAt(cls, to, subclass) - hpBonusAt(cls, from, subclass),
  };
}

export function creationData(classes, key, level, { subclass = '', abilities = {} } = {}) {
  const cls = classes?.[key];
  if (!cls) return null;
  const features = [];
  for (let lv = 1; lv <= level; lv++) features.push(...featuresAt(cls, lv, subclass));
  return {
    features, profBonus: proficiencyAt(level), hitDie: cls.hitDie, hpBonus: hpBonusAt(cls, level, subclass),
    spellSlots: slotsAt(cls.slots, level), saves: cls.saves, spellAbility: cls.spellAbility ?? null,
    stats: statsAt(cls, level, abilities, subclass).map(statData),
    info: cls.info.map(s => ({ label: s.label, value: s.by[level - 1] })).filter(s => s.value),
  };
}

// Solo se la scheda non ne ha nemmeno una: chi ne ha tolta qualcuna non la rivuole
export function missingStats(classes, sheet) {
  const cls = classes?.[classKey(sheet?.class)], level = Math.min(20, Math.max(1, parseInt(sheet?.level) || 1));
  if (!cls) return [];
  const rows = statsAt(cls, level, sheet.abilities, sheet.subclass);
  return rows.some(s => findStat(sheet.classStats, s)) ? [] : rows.map(statData);
}
