// Import di una scheda personaggio da un foglio Excel (logica pura, nessun DOM, nessun Firebase).
//
// Il foglio è un modello fatto a mano (vedi docs/examples/DND_SCHEDA_THEOMIR.xlsx): non si leggono
// celle fisse ma ETICHETTE. Si cercano le testate di sezione (testo in maiuscolo: CARATTERISTICHE,
// COMBATTIMENTO, ABILITÀ, ATTACCHI…), ogni sezione occupa le colonne dalla sua testata fino alla
// prossima testata più a destra e le righe fino alla prossima testata nella stessa colonna. Dentro una
// sezione una coppia etichetta → valore è una cella di testo seguita SUBITO (dopo le sue celle unite)
// da un'altra cella. Così regge righe spostate, capacità in più o in meno, un'altra classe.
//
// Tutto ciò che non si riconosce non va perso: finisce nelle note della scheda, e il riepilogo lo dice.
//
//   parseCharacterSheet({ cells, merges }) → { data, warnings }
//   buildImportUpdate(data, newKey)        → mappa multi-path per update() sulla scheda (null = svuota)
//   importSummary(data)                    → righe [{label, value}] per l'anteprima
//
// Il file è un dato non fidato: numeri limitati, testi accorciati; li stampa sempre chi li mostra con escape.

import { classKey, className, hitDie } from './classes.js';
import { statUses } from './resources.js';
import { proficiencyAt } from './actionLink.js';

// ─── Celle ──────────────────────────────────────────────────────────────────

export function colIndex(letters) {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
function splitRef(ref) {
  const m = /^([A-Z]+)(\d+)$/i.exec(String(ref).replace(/\$/g, ''));
  return m ? { col: colIndex(m[1]), row: parseInt(m[2], 10) } : null;
}

// Griglia: righe → celle ordinate per colonna, ognuna con la colonna in cui finisce (celle unite)
function buildGrid({ cells = {}, merges = [] }) {
  const spanEnd = new Map();   // "row:col" → ultima colonna dell'unione
  for (const m of merges) {
    const [a, b] = String(m).split(':').map(splitRef);
    if (!a || !b) continue;
    spanEnd.set(`${a.row}:${a.col}`, b.col);
  }
  const rows = new Map();
  for (const [ref, v] of Object.entries(cells)) {
    const p = splitRef(ref);
    if (!p || v === null || v === undefined) continue;
    const val = typeof v === 'string' ? v.trim() : v;
    if (val === '') continue;
    if (!rows.has(p.row)) rows.set(p.row, []);
    rows.get(p.row).push({ row: p.row, col: p.col, end: spanEnd.get(`${p.row}:${p.col}`) ?? p.col, v: val });
  }
  for (const r of rows.values()) r.sort((x, y) => x.col - y.col);
  return rows;
}

// ─── Testo ──────────────────────────────────────────────────────────────────

const PROF_MARK = /[●◉⬤]/g;
const HAS_MARK = /[●◉⬤]/;   // senza g: .test() con g si porta dietro lastIndex
export function norm(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(PROF_MARK, '').replace(/\s+/g, ' ').trim().toLowerCase();
}
const clip = (s, n) => String(s ?? '').replace(/\s+$/g, '').slice(0, n);
const isText = (v) => typeof v === 'string' && !/^[-+]?\d+(?:[.,]\d+)?$/.test(v.trim());

function toNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const m = /[-+]?\d+(?:[.,]\d+)?/.exec(String(v ?? ''));
  return m ? Number(m[0].replace(',', '.')) : null;
}
const clampInt = (v, lo, hi) => {
  const n = toNumber(v);
  return n === null ? null : Math.max(lo, Math.min(hi, Math.round(n)));
};
const signed = (n) => (n >= 0 ? `+${n}` : `${n}`);
// "3 / 9" → 3; "_____ / 9" → 0 (il numero dopo la barra è il totale, non quelli spesi)
const usedOf = (v) => (typeof v === 'number' ? Math.max(0, Math.min(20, Math.round(v))) : clampInt(String(v ?? '').split('/')[0], 0, 20) ?? 0);

// Caselle disegnate: "☐ ☐ ☑" → { total: 3, filled: 1 }; null se non sono caselle
const BOX_EMPTY = /[☐□○◯]/g, BOX_FULL = /[☑☒■✓✔✗✘●]/g;
function boxes(v) {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, '');
  if (!s || /[^☐□○◯☑☒■✓✔✗✘●]/.test(s)) return null;
  const empty = (s.match(BOX_EMPTY) || []).length, full = (s.match(BOX_FULL) || []).length;
  return { total: empty + full, filled: full };
}

// Valore leggibile per una caratteristica di classe: le caselle diventano un numero
function statValue(v) {
  const b = boxes(v);
  if (b) return String(b.total);
  return typeof v === 'number' ? String(v) : clip(v, 200);
}

// ─── Vocabolario ────────────────────────────────────────────────────────────

const ABILITY_NAMES = {
  str: ['forza', 'for', 'strength', 'str'],
  dex: ['destrezza', 'des', 'dexterity', 'dex'],
  con: ['costituzione', 'cos', 'constitution', 'con'],
  int: ['intelligenza', 'int', 'intelligence'],
  wis: ['saggezza', 'sag', 'wisdom', 'wis'],
  cha: ['carisma', 'car', 'charisma', 'cha'],
};
const ABILITY_OF = {};
for (const [k, names] of Object.entries(ABILITY_NAMES)) for (const n of names) ABILITY_OF[n] = k;
export const ABILITY_LABEL = { str: 'FOR', dex: 'DES', con: 'COS', int: 'INT', wis: 'SAG', cha: 'CAR' };

export const SKILL_ABILITY = {
  acrobatics: 'dex', animalHandling: 'wis', arcana: 'int', athletics: 'str',
  deception: 'cha', history: 'int', insight: 'wis', intimidation: 'cha',
  investigation: 'int', medicine: 'wis', nature: 'int', perception: 'wis',
  performance: 'cha', persuasion: 'cha', religion: 'int', sleightOfHand: 'dex',
  stealth: 'dex', survival: 'wis',
};
const SKILL_NAMES = {
  acrobatics: ['acrobazia', 'acrobatics'],
  animalHandling: ['addestrare animali', 'animal handling'],
  arcana: ['arcano', 'arcana'],
  athletics: ['atletica', 'athletics'],
  deception: ['inganno', 'deception'],
  history: ['storia', 'history'],
  insight: ['intuizione', 'insight'],
  intimidation: ['intimidire', 'intimidazione', 'intimidation'],
  investigation: ['indagare', 'indagine', 'investigation'],
  medicine: ['medicina', 'medicine'],
  nature: ['natura', 'nature'],
  perception: ['percezione', 'perception'],
  performance: ['intrattenere', 'performance'],
  persuasion: ['persuasione', 'persuasion'],
  religion: ['religione', 'religion'],
  sleightOfHand: ['rapidita di mano', 'sleight of hand'],
  stealth: ['furtivita', 'stealth'],
  survival: ['sopravvivenza', 'survival'],
};
const SKILL_OF = {};
for (const [k, names] of Object.entries(SKILL_NAMES)) for (const n of names) SKILL_OF[n] = k;
export const SKILL_LABEL = {
  acrobatics: 'Acrobazia', animalHandling: 'Addestrare Animali', arcana: 'Arcano', athletics: 'Atletica',
  deception: 'Inganno', history: 'Storia', insight: 'Intuizione', intimidation: 'Intimidire',
  investigation: 'Indagare', medicine: 'Medicina', nature: 'Natura', perception: 'Percezione',
  performance: 'Intrattenere', persuasion: 'Persuasione', religion: 'Religione', sleightOfHand: 'Rapidità di Mano',
  stealth: 'Furtività', survival: 'Sopravvivenza',
};

const BACKGROUNDS = ['accolito', 'artigiano', 'artigiano di gilda', 'ciarlatano', 'criminale', 'eremita',
  'eroe popolare', 'forestiero', 'intrattenitore', 'marinaio', 'monello', 'nobile', 'sapiente', 'saggio',
  'soldato', 'straniero', 'mercante', 'contadino', 'guardia', 'guida', 'scriba', 'viandante',
  'acolyte', 'charlatan', 'criminal', 'entertainer', 'folk hero', 'guild artisan', 'hermit', 'noble',
  'outlander', 'sage', 'sailor', 'soldier', 'urchin'];

function sectionKind(title) {
  const t = norm(title);
  if (/caratteristic|ability scores/.test(t)) return 'abilities';
  if (/combattimento|combat/.test(t)) return 'combat';
  if (/^abilita|^skills?\b/.test(t)) return 'skills';
  if (/attacch|attacks?\b/.test(t)) return 'attacks';
  if (/equipaggiamento|tesoro|inventario|zaino|equipment/.test(t)) return 'equipment';
  if (/risorse|resources/.test(t)) return 'resources';
  if (/incantesim|^spells?\b|^magia/.test(t)) return 'spells';
  if (/personalita|personality/.test(t)) return 'personality';
  if (/^note$|^notes$|^appunti/.test(t)) return 'notes';
  if (/talent|padronanz|feats?\b/.test(t)) return 'feats';
  if (/background|razza|tratti|origin/.test(t)) return 'traits';
  if (/capacita|privilegi|features?\b/.test(t)) return 'features';
  return 'unknown';
}

// Testata di sezione: il testo prima di un'eventuale parentesi è tutto maiuscolo e ha almeno 4 lettere
export function isHeading(v) {
  if (typeof v !== 'string') return false;
  const head = v.split('(')[0];
  if (/\d/.test(head)) return false;   // "+2 FOR, +2 COS" è un valore, non una testata
  const letters = head.replace(/[^\p{L}]/gu, '');
  return letters.length >= 4 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
}

// ─── Sezioni e coppie ───────────────────────────────────────────────────────

function findSections(rows) {
  const heads = [];
  for (const [r, cells] of rows) {
    if (r === 1) continue;   // riga 1: nome (in maiuscolo) e identità
    for (const c of cells) if (isHeading(c.v)) heads.push({ row: r, col: c.col, title: c.v });
  }
  const cols = [...new Set(heads.map(h => h.col))].sort((a, b) => a - b);
  return heads.map(h => {
    const right = cols.find(c => c > h.col) ?? Infinity;
    const below = heads.filter(o => o.col === h.col && o.row > h.row).map(o => o.row);
    return { ...h, kind: sectionKind(h.title), colTo: right - 1, rowTo: below.length ? Math.min(...below) - 1 : Infinity };
  });
}

function sectionRows(rows, s) {
  const out = [];
  for (const [r, cells] of [...rows].sort((a, b) => a[0] - b[0])) {
    if (r <= s.row || r > s.rowTo) continue;
    const inside = cells.filter(c => c.col >= s.col && c.col <= s.colTo);
    if (inside.length) out.push({ row: r, cells: inside });
  }
  return out;
}

// In una riga: etichetta = testo; valore = la cella che comincia subito dopo la fine dell'etichetta
function rowPairs(cells) {
  const pairs = [], lone = [];
  const used = new Set();
  for (let i = 0; i < cells.length; i++) {
    if (used.has(i)) continue;
    const c = cells[i];
    const j = cells.findIndex((d, k) => k > i && d.col === c.end + 1);
    if (isText(c.v) && j > 0 && !used.has(j)) {
      pairs.push({ label: c.v, value: cells[j].v, cell: c, valueCell: cells[j] });
      used.add(i); used.add(j);
    } else {
      lone.push(c);
    }
  }
  return { pairs, lone };
}

// ─── Parser ─────────────────────────────────────────────────────────────────

export function emptyCharacter() {
  return {
    characterName: '', race: '', class: '', subclass: '', background: '', level: 1, proficiencyBonus: null,
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    savingThrows: {}, skills: {},
    hpMax: null, tempHp: null, armorClass: null, speed: null, initiativeMod: null,
    hitDiceType: null, hitDiceUsed: null, deathSaves: { successes: 0, failures: 0 },
    attacks: [], classFeatures: [], classStats: [], inventory: [], currency: {},
    languages: '', otherProficiencies: '', features: '', notes: '',
    alignment: '', personalityTraits: '', ideals: '', bonds: '', flaws: '',
    // Incantesimi: trucchetti per nome; per livello [{name, prepared}]; slot massimi per livello
    cantrips: [], spells: {}, spellSlots: {}, spellcastingAbility: '', spellBonusModifier: 0,
  };
}

function parseIdentity(text, d, warnings) {
  for (const part0 of String(text).split(/\s[·•|]\s|\s{2,}·\s{2,}/)) {
    const part = part0.trim();
    if (!part) continue;
    const words = norm(part.split('(')[0]).split(/[\s/]+/);
    const cls = words.map(classKey).find(Boolean);
    if (cls && !d.class) {
      d.class = cls;
      const sub = /\(([^)]+)\)/.exec(part);
      if (sub) d.subclass = clip(sub[1].trim(), 60);
      const lv = /\b(\d{1,2})\b/.exec(part.split('(')[0]);
      if (lv) d.level = clampInt(lv[1], 1, 20);
    } else if (!d.race) {
      d.race = clip(part, 60);
    }
  }
  if (!d.class) warnings.push(`Classe non riconosciuta in «${clip(text, 80)}»: scegli la classe nella scheda.`);
}

// Etichette del combattimento che sono campi della scheda; le altre diventano caratteristiche di classe
function combatField(label) {
  const t = norm(label);
  if (/^(pf|punti ferita|hp)\b.*(mass|max)/.test(t)) return 'hpMax';
  if (/^(pf|punti ferita|hp)\b.*temp/.test(t)) return 'tempHp';
  if (/^(pf|punti ferita|hp)\b.*(attual|corrent|current)/.test(t)) return 'skip';
  if (/^(classe armatura|ca|ac|armor class)$/.test(t)) return 'armorClass';
  if (/^iniziativa|^initiative/.test(t)) return 'initiativeMod';
  if (/^velocita|^speed/.test(t)) return 'speed';
  if (/^dadi vita spesi|^dadi vita usati|^hit dice used/.test(t)) return 'hitDiceUsed';
  if (/^dadi vita|^dado vita|^hit dice/.test(t)) return 'hitDiceType';
  if (/successi|successes/.test(t)) return 'deathSuccesses';
  if (/fallimenti|failures/.test(t)) return 'deathFailures';
  if (/^bonus comp|^competenza$|^proficiency/.test(t)) return 'proficiencyBonus';
  if (/^livello$|^level$/.test(t)) return 'level';
  if (/^background$/.test(t)) return 'background';
  if (/^allineamento$|^alignment$/.test(t)) return 'alignment';
  if (/percezione passiva|passive perception|^ispirazione|^inspiration/.test(t)) return 'skip';
  return null;
}

function parseSpeed(v, warnings) {
  const n = toNumber(v);
  if (n === null) return null;
  const s = norm(v);
  // In piedi (ft) → metri, al mezzo metro (30 ft = 9 m)
  const m = /\b(ft|piedi|feet)\b/.test(s) ? Math.round((n * 0.3) * 2) / 2 : n;
  if (m !== Math.round(m)) warnings.push(`Velocità ${String(v).trim()}: la mappa conta caselle da 1 m, il raggio di movimento arriva a ${Math.floor(m)} m.`);
  return Math.max(0, Math.min(60, m));
}

function applyCombatPair(d, label, value, prevLabel, warnings) {
  const f = combatField(label);
  switch (f) {
    case 'skip': return;
    case 'hpMax': d.hpMax = clampInt(value, 1, 999); return;
    case 'tempHp': d.tempHp = clampInt(value, 0, 999); return;
    case 'armorClass': d.armorClass = clampInt(value, 0, 30); return;
    case 'initiativeMod': d.initiativeMod = clampInt(value, -10, 20); return;
    case 'speed': d.speed = parseSpeed(value, warnings); return;
    case 'hitDiceType': {
      const m = /d\s*(4|6|8|10|12|20)\b/i.exec(String(value));
      if (m) d.hitDiceType = `d${m[1]}`;
      return;
    }
    case 'hitDiceUsed': d.hitDiceUsed = usedOf(value); return;
    case 'deathSuccesses': d.deathSaves.successes = Math.min(3, boxes(value)?.filled ?? clampInt(value, 0, 3) ?? 0); return;
    case 'deathFailures':  d.deathSaves.failures  = Math.min(3, boxes(value)?.filled ?? clampInt(value, 0, 3) ?? 0); return;
    case 'proficiencyBonus': d.proficiencyBonus = clampInt(value, 2, 6) ?? 2; return;
    case 'level': d.level = clampInt(value, 1, 20) ?? 1; return;
    case 'background': d.background = clip(value, 40); return;
    case 'alignment': d.alignment = clip(value, 40); return;
    default: {
      // "con la Botola (scudo)" accanto a "Classe Armatura": prende il nome della coppia prima
      const lbl = /^[a-zà-ü]/.test(label) && prevLabel ? `${prevLabel} ${label}` : label;
      d.classStats.push({ label: clip(lbl, 60), value: statValue(value) });
    }
  }
}

const mod = (score) => Math.floor((score - 10) / 2);

export function parseCharacterSheet(sheet) {
  const d = emptyCharacter();
  const warnings = [];
  const notes = [];
  const featuresText = [];
  const rows = buildGrid(sheet);
  if (!rows.size) return { data: d, warnings: ['Il foglio è vuoto.'] };

  // Riga 1: nome e identità ("Razza · Classe (Sottoclasse)")
  const first = (rows.get(1) || []).filter(c => typeof c.v === 'string');
  if (first[0]) d.characterName = clip(first[0].v.replace(/\s+/g, ' '), 40);
  if (first[1]) parseIdentity(first[1].v, d, warnings);
  // Il nome in maiuscolo del foglio ("THEOMIR") diventa "Theomir"
  if (d.characterName && d.characterName === d.characterName.toUpperCase())
    d.characterName = d.characterName.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, s => s.toUpperCase());

  const sections = findSections(rows);
  const firstHeadRow = sections.length ? Math.min(...sections.map(s => s.row)) : Infinity;

  // Righe tra l'identità e la prima sezione: livello, bonus di competenza, note
  for (const [r, cells] of rows) {
    if (r === 1 || r >= firstHeadRow) continue;
    const { pairs, lone } = rowPairs(cells);
    for (const p of pairs) applyCombatPair(d, p.label, p.value, null, warnings);
    for (const c of lone) if (isText(c.v)) notes.push(String(c.v));
  }

  const checks = { saves: {}, skills: {} };   // valori calcolati dal foglio, per l'avviso di differenze
  let skillMarks = 0;
  const skillValues = {};

  for (const s of sections) {
    const body = sectionRows(rows, s);
    const title = s.title.split('(')[0].trim();
    const noteLine = (c) => { if (isText(c.v)) notes.push(String(c.v)); };

    if (s.kind === 'abilities') {
      // Colonne dalla riga di intestazione ("Punteggio", "TS comp.", "Tiro salv.")
      let scoreCol = null, profCol = null, saveCol = null;
      // Solo celle brevi: una frase come "Scrivi x in «TS comp.» per la competenza" non è un'intestazione
      for (const { cells } of body) for (const c of cells) {
        const t = norm(c.v);
        if (typeof c.v !== 'string' || t.length > 20) continue;
        if (scoreCol === null && /^punteggio|^score|^valore/.test(t)) scoreCol = c.col;
        else if (profCol === null && /^ts comp|^competenza|^prof/.test(t)) profCol = c.col;
        else if (saveCol === null && /^tiro salv|^ts$|^save|^saving/.test(t)) saveCol = c.col;
      }
      for (const { cells } of body) {
        const label = cells[0];
        const ab = ABILITY_OF[norm(label.v)];
        if (!ab) { cells.forEach(c => { if (!/^(punteggio|mod|ts comp\.?|tiro salv\.?|score|modifier)$/.test(norm(c.v))) noteLine(c); }); continue; }
        const at = (col) => cells.find(c => c.col === col)?.v;
        const score = clampInt(scoreCol ? at(scoreCol) : cells.find(c => c.col > label.col && typeof c.v === 'number')?.v, 1, 30);
        if (score !== null) d.abilities[ab] = score;
        const prof = profCol ? at(profCol) : null;
        if (prof !== null && prof !== undefined && (prof === true || /^(x|si|sì|s|✓|✔|●|1|v)$/i.test(String(prof).trim()))) d.savingThrows[ab] = true;
        const sv = saveCol ? toNumber(at(saveCol)) : null;
        if (sv !== null) checks.saves[ab] = sv;
      }
      continue;
    }

    if (s.kind === 'skills') {
      for (const { cells } of body) {
        const { pairs, lone } = rowPairs(cells);
        for (const p of pairs) {
          const name = norm(String(p.label).split('(')[0]);
          const key = SKILL_OF[name];
          if (!key) { featuresText.push(`${clip(p.label, 80)}: ${clip(p.value, 400)}`); continue; }
          const marks = (String(p.label).match(PROF_MARK) || []).length;
          skillMarks += marks;
          if (marks) d.skills[key] = Math.min(2, marks);
          const v = toNumber(p.value);
          if (v !== null) skillValues[key] = v;
        }
        lone.forEach(noteLine);
      }
      continue;
    }

    if (s.kind === 'attacks') {
      let cols = null;   // { name, hit, dmg, extra: [{col, label}] }
      let last = null, lastHasDesc = false;
      for (const { cells } of body) {
        const t = cells.map(c => norm(c.v));
        if (!cols && t.some(x => /^arma|^weapon|^nome/.test(x)) && t.some(x => /colpire|to hit|bonus|^tpc/.test(x))) {
          cols = { name: null, hit: null, dmg: null, extra: [] };
          for (const c of cells) {
            const x = norm(c.v);
            if (/^arma|^weapon|^nome/.test(x)) cols.name = c.col;
            else if (/colpire|to hit|^bonus|^tpc/.test(x) && cols.hit === null) cols.hit = c.col;
            else if (/^danni$|^danno$|^damage$/.test(x) && cols.dmg === null) cols.dmg = c.col;
            else if (/^tipo|^type/.test(x) && cols.type == null) cols.type = c.col;
            else cols.extra.push({ col: c.col, label: String(c.v) });
          }
          continue;
        }
        const nameCell = cols ? cells.find(c => c.col === cols.name) : cells[0];
        const others = cells.filter(c => c !== nameCell);
        const isDesc = nameCell && others.length === 0 && nameCell.end > nameCell.col + 1;
        if (nameCell && !isDesc && isText(nameCell.v)) {
          const at = (col) => cells.find(c => c.col === col)?.v;
          const hit = cols?.hit ? at(cols.hit) : others[0]?.v;
          const dmg = cols?.dmg ? at(cols.dmg) : others[1]?.v;
          const hitN = typeof hit === 'number' ? hit : (/^[-+]?\d+$/.test(String(hit ?? '').trim()) ? Number(hit) : null);
          const dtype = cols?.type ? at(cols.type) : undefined;
          const extra = (cols?.extra || []).map(e => [e.label, at(e.col)])
            .filter(([, v]) => v !== undefined && !/^[—–-]/.test(String(v).trim()))
            .map(([l, v]) => `${l}: ${v}`);
          last = {
            name: clip(nameCell.v, 60),
            ability: 'manual',
            proficient: false,
            attackBonusOverride: hitN !== null ? signed(Math.round(hitN)) : (hit ? clip(hit, 20) : null),
            damageFormula: dmg !== undefined ? clip(dmg, 80) : '',
            damageType: dtype !== undefined ? clip(dtype, 30) : '',
            damageBonusOverride: null,
            notes: clip(extra.join(' · '), 300),
          };
          d.attacks.push(last);
          lastHasDesc = false;
        } else if (isDesc && last && !lastHasDesc) {
          last.notes = clip([nameCell.v, last.notes].filter(Boolean).join(' · '), 600);
          lastHasDesc = true;
        } else {
          cells.forEach(noteLine);
        }
      }
      continue;
    }

    if (s.kind === 'feats' || s.kind === 'features') {
      for (const { cells } of body) {
        const { pairs, lone } = rowPairs(cells);
        for (const p of pairs) d.classFeatures.push({ name: clip(p.label, 60), description: clip(String(p.value), 2000), level: null });
        lone.forEach(noteLine);
      }
      continue;
    }

    if (s.kind === 'traits') {
      for (const { cells } of body) {
        const { pairs, lone } = rowPairs(cells);
        for (const p of pairs) {
          featuresText.push(`${String(p.label).trim()}: ${String(p.value).trim()}`);
          const bg = norm(String(p.label).split(':')[0]);
          if (!d.background && String(p.label).includes(':') && BACKGROUNDS.includes(bg)) d.background = clip(String(p.label).split(':')[0].trim(), 40);
        }
        // Una riga sola nella sezione dei tratti è un tratto senza nome
        for (const c of lone) if (isText(c.v)) featuresText.push(String(c.v).trim());
      }
      continue;
    }

    if (s.kind === 'equipment') {
      for (const { cells } of body) {
        const { pairs, lone } = rowPairs(cells);
        for (const p of pairs) {
          const t = norm(p.label);
          const value = String(p.value).trim();
          if (/^lingue|^languages/.test(t)) { d.languages = clip(value, 1000); continue; }
          if (/competenz|proficienc|strumenti/.test(t)) { d.otherProficiencies = clip(value, 2000); continue; }
          const coin = /^(mr|ma|me|mo|mp|cp|sp|ep|gp|pp)$/.exec(t);
          if (coin) {
            const k = { mr: 'cp', ma: 'sp', me: 'ep', mo: 'gp', mp: 'pp' }[coin[1]] ?? coin[1];
            d.currency[k] = clampInt(value, 0, 9999999) ?? 0;
            continue;
          }
          for (const raw of value.split(/\s+[·•;]\s+|\n+/)) {
            const item = raw.trim();
            if (!item) continue;
            const q = /^(\d{1,4})\s*x?\s+(.+)$/i.exec(item);
            d.inventory.push({
              name: clip(q ? q[2] : item, 80),
              quantity: q ? parseInt(q[1], 10) : 1,
              notes: clip(p.label, 60),
            });
          }
        }
        lone.forEach(noteLine);
      }
      continue;
    }

    if (s.kind === 'resources') {
      // Coppie in orizzontale; una riga di testo subito sotto il valore di una coppia la completa;
      // due righe di testo sole una sotto l'altra sono etichetta e valore in verticale.
      const valueAt = new Map();   // "row:col" del valore → caratteristica
      const loneCells = [];
      const take = (label, value, prevLabel) => {
        const t = norm(label);
        const b = boxes(value);
        if (/^dadi vita spesi|^dadi vita usati/.test(t)) { d.hitDiceUsed = usedOf(value); return null; }
        if (b && /pozion|potion|pergamen|freccia|frecce|munizion|ammo/.test(t)) {
          d.inventory.push({ name: clip(label, 80), quantity: Math.max(1, b.total - b.filled), notes: 'Consumabili' });
          return null;
        }
        const st = { label: clip(label, 60), value: statValue(value) };
        d.classStats.push(st);
        return st;
      };
      for (const { cells } of body) {
        const { pairs, lone } = rowPairs(cells);
        for (const p of pairs) {
          const st = take(p.label, p.value);
          if (st) valueAt.set(`${p.valueCell.row}:${p.valueCell.col}`, st);
        }
        loneCells.push(...lone);
      }
      const consumed = new Set();
      for (const c of loneCells) {
        if (consumed.has(c)) continue;
        const above = valueAt.get(`${c.row - 1}:${c.col}`);
        if (above && isText(c.v)) { above.value = clip(String(c.v), 200); consumed.add(c); continue; }
        const next = loneCells.find(o => !consumed.has(o) && o !== c && o.col === c.col && o.row === c.row + 1);
        if (next && isText(c.v)) {
          const st = take(String(c.v), next.v);
          if (st) valueAt.set(`${next.row}:${next.col}`, st);
          consumed.add(c); consumed.add(next);
          continue;
        }
        noteLine(c);
      }
      continue;
    }

    if (s.kind === 'spells') {
      for (const { cells } of body) {
        const { pairs, lone } = rowPairs(cells);
        for (const p of pairs) {
          const t = norm(p.label);
          const list = () => String(p.value).split(/\s+[·•;]\s+|\n+/).map(x => x.trim()).filter(x => x && !/^[—–-]+$/.test(x));
          const lv = /^(?:livello|level|liv\.?)\s*(\d)\b/.exec(t);
          if (/^trucchett|^cantrip/.test(t)) d.cantrips = list().map(x => clip(x.replace(PROF_MARK, '').trim(), 60)).slice(0, 40);
          else if (lv && lv[1] >= 1 && lv[1] <= 9) {
            const slot = /slot\s*(\d+)/.exec(t);
            if (slot) d.spellSlots[lv[1]] = Math.min(9, parseInt(slot[1], 10));
            const names = list().map(x => ({ name: clip(x.replace(PROF_MARK, '').trim(), 60), prepared: HAS_MARK.test(x) }));
            if (names.length) d.spells[lv[1]] = names.slice(0, 40);
          }
          else if (/^caratteristica|^ability|^abilita da incantatore/.test(t)) d.spellcastingAbility = ABILITY_OF[norm(p.value)] ?? '';
          else if (/^bonus extra|^bonus incantesimi|^modificatore extra/.test(t)) d.spellBonusModifier = clampInt(p.value, -10, 10) ?? 0;
          else if (/^cd\b|^attacco|^dc\b|^spell attack/.test(t)) continue;   // si ricalcolano
          else d.classStats.push({ label: clip(p.label, 60), value: statValue(p.value) });
        }
        lone.forEach(noteLine);
      }
      continue;
    }

    if (s.kind === 'personality') {
      const FIELD = [[/^tratti|^personalita|^personality/, 'personalityTraits'], [/^ideal/, 'ideals'], [/^legam|^bond/, 'bonds'], [/^difett|^flaw/, 'flaws']];
      for (const { cells } of body) {
        const { pairs, lone } = rowPairs(cells);
        for (const p of pairs) {
          const f = FIELD.find(([re]) => re.test(norm(p.label)))?.[1];
          if (f) d[f] = clip(String(p.value), 2000);
          else if (/^allineamento|^alignment/.test(norm(p.label))) d.alignment = clip(p.value, 40);
          else notes.push(`${p.label}: ${p.value}`);
        }
        lone.forEach(noteLine);
      }
      continue;
    }

    if (s.kind === 'notes') {
      for (const { cells } of body) {
        const { pairs, lone } = rowPairs(cells);
        for (const p of pairs) notes.push(`${p.label}: ${p.value}`);
        for (const c of lone) notes.push(String(c.v));
      }
      continue;
    }

    if (s.kind === 'combat') {
      for (const { cells } of body) {
        const { pairs, lone } = rowPairs(cells);
        let prev = null;
        for (const p of pairs) { applyCombatPair(d, p.label, p.value, prev, warnings); prev = p.label; }
        // Un'etichetta nota senza valore ("PF temporanei" vuoto) non è una nota
        lone.filter(c => !(String(c.v).length <= 30 && combatField(c.v))).forEach(noteLine);
      }
      continue;
    }

    // Sezione non riconosciuta: tutto nelle note, con la sua testata
    const lines = [];
    for (const { cells } of body) {
      const { pairs, lone } = rowPairs(cells);
      for (const p of pairs) lines.push(`${p.label}: ${p.value}`);
      for (const c of lone) lines.push(String(c.v));
    }
    if (lines.length) {
      notes.push(`${title}\n${lines.join('\n')}`);
      warnings.push(`Sezione «${title}» non riconosciuta: è finita nelle note.`);
    }
  }

  d.proficiencyBonus ??= proficiencyAt(d.level);   // non scritti nel foglio: quello del livello e quello della classe
  d.hitDiceType ??= hitDie(d.class);

  // Competenze nelle abilità: dai pallini (●) se il foglio li usa, altrimenti dai valori
  if (!skillMarks) {
    for (const [key, v] of Object.entries(skillValues)) {
      const diff = v - mod(d.abilities[SKILL_ABILITY[key]]);
      if (diff === d.proficiencyBonus) d.skills[key] = 1;
      else if (diff === 2 * d.proficiencyBonus) d.skills[key] = 2;
    }
  }
  checks.skills = skillValues;

  d.features = clip(featuresText.join('\n'), 5000);
  d.notes = clip(notes.join('\n'), 8000);

  // Differenze tra quello che il foglio calcola e quello che calcolerà la scheda (bonus extra a mano)
  for (const [ab, v] of Object.entries(checks.saves)) {
    const app = mod(d.abilities[ab]) + (d.savingThrows[ab] ? d.proficiencyBonus : 0);
    if (app !== v) warnings.push(`TS ${ABILITY_LABEL[ab]}: il foglio dice ${signed(v)}, la scheda calcolerà ${signed(app)}.`);
  }
  for (const [key, v] of Object.entries(checks.skills)) {
    const lvl = d.skills[key] ?? 0;
    const app = mod(d.abilities[SKILL_ABILITY[key]]) + (lvl === 1 ? d.proficiencyBonus : lvl === 2 ? 2 * d.proficiencyBonus : 0);
    if (app !== v) warnings.push(`${SKILL_LABEL[key]}: il foglio dice ${signed(v)}, la scheda calcolerà ${signed(app)}.`);
  }
  const expectedPb = proficiencyAt(d.level);
  if (d.proficiencyBonus !== expectedPb) warnings.push(`Bonus di competenza ${signed(d.proficiencyBonus)} per il livello ${d.level} (di norma ${signed(expectedPb)}).`);
  if (d.hpMax === null) warnings.push('PF massimi non trovati nel foglio.');
  if (!d.characterName) warnings.push('Nome non trovato nella prima riga del foglio.');

  return { data: d, warnings };
}

// ─── Scrittura ──────────────────────────────────────────────────────────────

// Campi della scheda che l'import sostituisce. Restano com'erano: ritratto, XP, taglia, preferiti del
// libro, tipo (personaggio/creatura). Ciò che il foglio non ha viene svuotato (scelta: "sovrascrivi tutto").
export const IMPORT_FIELDS = [
  'name', 'characterName', 'race', 'class', 'subclass', 'background', 'alignment', 'level', 'proficiencyBonus',
  'abilities', 'savingThrows', 'skills', 'hpMax', 'tempHp', 'armorClass', 'speed', 'initiativeMod',
  'hitDiceType', 'hitDiceUsed', 'deathSaves', 'attacks', 'classFeatures', 'classStats', 'inventory', 'currency',
  'languages', 'otherProficiencies', 'features', 'notes',
  'cantrips', 'spells', 'spellSlots', 'spellcastingAbility', 'spellBonusModifier',
  'personalityTraits', 'ideals', 'bonds', 'flaws',
];

const orNull = (v) => (v === '' || v === undefined || (v && typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length) ? null : v);

// newKey() dà una chiave nuova per ogni voce di elenco (push-key di Firebase in produzione)
export function buildImportUpdate(d, newKey) {
  const keyed = (list) => {
    if (!list?.length) return null;
    const o = {};
    for (const item of list) o[newKey()] = item;
    return o;
  };
  const vals = {
    name: d.characterName || null,
    characterName: d.characterName || null,
    race: d.race, class: d.class, subclass: d.subclass, background: d.background,
    level: d.level ?? 1, proficiencyBonus: d.proficiencyBonus ?? proficiencyAt(d.level),
    abilities: { ...d.abilities },
    savingThrows: d.savingThrows, skills: d.skills,
    hpMax: d.hpMax, tempHp: d.tempHp || null, armorClass: d.armorClass, speed: d.speed, initiativeMod: d.initiativeMod,
    hitDiceType: d.hitDiceType, hitDiceUsed: d.hitDiceUsed || null,
    deathSaves: (d.deathSaves?.successes || d.deathSaves?.failures) ? { ...d.deathSaves } : null,
    attacks: keyed(d.attacks.map(a => {
      const o = { ...a };
      for (const k of Object.keys(o)) if (o[k] === null || o[k] === '') delete o[k];
      return o;
    })),
    classFeatures: keyed(d.classFeatures.map(f => (f.level ? f : { name: f.name, description: f.description }))),
    classStats: keyed(d.classStats),
    inventory: keyed(d.inventory),
    currency: d.currency,
    languages: d.languages, otherProficiencies: d.otherProficiencies, features: d.features, notes: d.notes,
    alignment: d.alignment, personalityTraits: d.personalityTraits, ideals: d.ideals, bonds: d.bonds, flaws: d.flaws,
    cantrips: keyed(d.cantrips || []),
    spells: orNull(Object.fromEntries(Object.entries(d.spells || {}).filter(([, l]) => l?.length).map(([lv, l]) =>
      [lv, keyed(l.map(sp => ({ name: sp.name, prepared: !!sp.prepared })))]))),
    spellSlots: orNull(Object.fromEntries(Object.entries(d.spellSlots || {}).filter(([, m]) => m > 0).map(([lv, m]) => [lv, { max: m, used: 0 }]))),
    spellcastingAbility: d.spellcastingAbility, spellBonusModifier: d.spellBonusModifier || null,
  };
  const update = {};
  for (const f of IMPORT_FIELDS) update[f] = orNull(vals[f] ?? null);
  return update;
}

// ─── Anteprima ──────────────────────────────────────────────────────────────

// Una risorsa col suo massimo si scrive "2 / 4": così resta anche nel foglio, e statUses la rilegge
const statText = (x) => { const { left, max } = statUses(x); return left != null && max != null ? `${left} / ${max}` : String(x.value ?? ''); };

// Dalla scheda salvata su Firebase (characters/{uid}/{charId}) alla stessa forma che produce il parser:
// serve all'anteprima ("adesso → diventa") e all'export. Anche questi dati vanno trattati con sospetto.
export function characterFromSheetData(src) {
  const s = src && typeof src === 'object' ? src : {};
  const d = emptyCharacter();
  const txt = (v, n) => (typeof v === 'string' ? clip(v, n) : '');
  const list = (o) => (o && typeof o === 'object' ? Object.values(o).filter(x => x !== null && x !== undefined) : []);
  d.characterName = txt(s.characterName || s.name, 40);
  for (const [k, n] of [['race', 60], ['class', 40], ['subclass', 60], ['background', 40], ['alignment', 40]]) d[k] = txt(s[k], n);
  d.level = clampInt(s.level, 1, 20) ?? 1;
  d.proficiencyBonus = clampInt(s.proficiencyBonus, 2, 6) ?? proficiencyAt(d.level);
  for (const k of Object.keys(d.abilities)) d.abilities[k] = clampInt(s.abilities?.[k], 1, 30) ?? 10;
  for (const k of Object.keys(ABILITY_LABEL)) if (s.savingThrows?.[k]) d.savingThrows[k] = true;
  for (const k of Object.keys(SKILL_ABILITY)) { const l = clampInt(s.skills?.[k], 0, 2); if (l) d.skills[k] = l; }
  d.hpMax = clampInt(s.hpMax, 1, 999);
  d.tempHp = clampInt(s.tempHp, 0, 999);
  d.armorClass = clampInt(s.armorClass, 0, 30);
  const sp = toNumber(s.speed); d.speed = sp === null ? null : Math.max(0, Math.min(60, sp));
  d.initiativeMod = clampInt(s.initiativeMod, -10, 20);
  d.hitDiceType = /^d(4|6|8|10|12|20)$/.test(s.hitDiceType) ? s.hitDiceType : hitDie(d.class);
  d.hitDiceUsed = clampInt(s.hitDiceUsed, 0, 20);
  d.deathSaves = { successes: clampInt(s.deathSaves?.successes, 0, 3) ?? 0, failures: clampInt(s.deathSaves?.failures, 0, 3) ?? 0 };
  d.attacks = list(s.attacks).filter(a => typeof a === 'object').map(a => ({
    name: txt(a.name, 60), ability: ABILITY_LABEL[a.ability] || a.ability === 'manual' ? a.ability : 'str',
    proficient: !!a.proficient, attackBonusOverride: txt(a.attackBonusOverride, 20) || null,
    damageFormula: txt(a.damageFormula, 80), damageType: txt(a.damageType, 30),
    damageBonusOverride: txt(a.damageBonusOverride, 20) || null, notes: txt(a.notes, 600),
  }));
  d.classFeatures = list(s.classFeatures).filter(f => typeof f === 'object')
    .map(f => ({ name: txt(f.name, 60), description: txt(f.description, 2000), level: clampInt(f.level, 1, 20) }));
  d.classStats = list(s.classStats).filter(x => typeof x === 'object').map(x => ({ label: txt(x.label, 60), value: clip(statText(x), 200) }));
  d.inventory = list(s.inventory).filter(x => typeof x === 'object')
    .map(x => ({ name: txt(x.name, 80), quantity: clampInt(x.quantity, 0, 9999) ?? 1, notes: txt(x.notes, 60) }));
  for (const k of ['cp', 'sp', 'ep', 'gp', 'pp']) { const v = clampInt(s.currency?.[k], 0, 9999999); if (v) d.currency[k] = v; }
  for (const [k, n] of [['languages', 1000], ['otherProficiencies', 2000], ['features', 5000], ['notes', 8000],
    ['personalityTraits', 2000], ['ideals', 2000], ['bonds', 2000], ['flaws', 2000]]) d[k] = txt(s[k], n);
  d.cantrips = list(s.cantrips).filter(x => typeof x === 'string').map(x => clip(x, 60));
  for (let lv = 1; lv <= 9; lv++) {
    const l = list(s.spells?.[lv]).filter(x => typeof x === 'object' && typeof x.name === 'string')
      .map(x => ({ name: clip(x.name, 60), prepared: !!x.prepared }));
    if (l.length) d.spells[lv] = l;
    const m = clampInt(s.spellSlots?.[lv]?.max, 0, 9);
    if (m) d.spellSlots[lv] = m;
  }
  d.spellcastingAbility = ABILITY_LABEL[s.spellcastingAbility] ? s.spellcastingAbility : '';
  d.spellBonusModifier = clampInt(s.spellBonusModifier, -10, 10) ?? 0;
  return d;
}

// La scheda attuale ha capacità o oggetti messi nella barra a mano? L'import li sovrascrive: lo si dice.
export const BAR_LOST_NOTE = 'Le impostazioni della barra azioni di capacità e oggetti si perdono.';
export function barLostNotes(sheetData) {
  const has = (o) => Object.values(o && typeof o === 'object' ? o : {}).some(x => x && typeof x === 'object' && x.bar);
  return has(sheetData?.classFeatures) || has(sheetData?.inventory) ? [BAR_LOST_NOTE] : [];
}

function spellCount(d) {
  return (d.cantrips?.length || 0) + Object.values(d.spells || {}).reduce((t, l) => t + (l?.length || 0), 0);
}

// Righe dell'anteprima. Con `before` (la scheda di adesso, stessa forma) ogni riga porta anche il valore
// attuale: il foglio di conferma mostra "adesso → diventa" solo dove cambia.
export function importSummary(d, before = null) {
  const rows = _summaryRows(d);
  if (!before) return rows;
  const old = _summaryRows(before);
  return rows.map((r, i) => (old[i].value !== r.value ? { ...r, before: old[i].value } : r));
}

function _summaryRows(d) {
  const ab = Object.keys(ABILITY_LABEL).map(k => `${ABILITY_LABEL[k]} ${d.abilities[k]}`).join(' · ');
  const saves = Object.keys(d.savingThrows).map(k => ABILITY_LABEL[k]).join(', ') || '—';
  const skills = Object.entries(d.skills).map(([k, l]) => SKILL_LABEL[k] + (l === 2 ? ' (×2)' : '')).join(', ') || '—';
  const fmtSpeed = d.speed === null ? '—' : `${String(d.speed).replace('.', ',')} m`;
  const who = [d.race, [className(d.class), d.subclass && `(${d.subclass})`].filter(Boolean).join(' '), `livello ${d.level}`].filter(Boolean).join(' · ');
  const n = (k, one, many) => (k === 1 ? `1 ${one}` : `${k} ${many}`);
  return [
    { label: 'Personaggio', value: [d.characterName || '—', who].join(' — ') },
    { label: 'Caratteristiche', value: ab },
    { label: 'Combattimento', value: `PF ${d.hpMax ?? '—'} · CA ${d.armorClass ?? '—'} · Velocità ${fmtSpeed} · Dadi vita ${d.hitDiceType ?? '—'}` },
    { label: 'Tiri salvezza', value: saves },
    { label: 'Abilità', value: skills },
    { label: 'Elenchi', value: [n(d.attacks.length, 'attacco', 'attacchi'), n(d.classFeatures.length, 'capacità', 'capacità'), n(d.classStats.length, 'risorsa', 'risorse'), n(d.inventory.length, 'oggetto', 'oggetti')].join(' · ') },
    { label: 'Incantesimi', value: spellCount(d) ? n(spellCount(d), 'incantesimo', 'incantesimi') : 'nessuno' },
  ];
}
