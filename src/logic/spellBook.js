// Logica pura del Libro degli incantesimi: etichette, filtri, gruppi, abbinamento con la scheda,
// sanificazione degli incantesimi personali, formattazione del testo. Niente DOM, niente Firebase.
// I colori delle scuole sono dati (eccezione ai letterali), a tono medio: almeno 3:1 sulla carta chiara e sulla notte (verificato col contrasto WCAG).

import { sheetMatchesCombatant } from './sheetView.js';
import { attr as escapeHtml } from '../utils/sanitize.js';

export const SCHOOLS = {
  abjuration:    { it: 'Abiurazione',   en: 'Abjuration',    color: '#4f7fb8' },
  conjuration:   { it: 'Evocazione',    en: 'Conjuration',   color: '#a17833' },
  divination:    { it: 'Divinazione',   en: 'Divination',    color: '#8a6fb5' },
  enchantment:   { it: 'Ammaliamento',  en: 'Enchantment',   color: '#be618b' },
  evocation:     { it: 'Invocazione',   en: 'Evocation',     color: '#c1553f' },
  illusion:      { it: 'Illusione',     en: 'Illusion',      color: '#4c8990' },
  necromancy:    { it: 'Necromanzia',   en: 'Necromancy',    color: '#568c5a' },
  transmutation: { it: 'Trasmutazione', en: 'Transmutation', color: '#997a3c' },
};

export const CLASSES = {
  bard:     { it: 'Bardo',     en: 'Bard' },
  cleric:   { it: 'Chierico',  en: 'Cleric' },
  druid:    { it: 'Druido',    en: 'Druid' },
  paladin:  { it: 'Paladino',  en: 'Paladin' },
  ranger:   { it: 'Ranger',    en: 'Ranger' },
  sorcerer: { it: 'Stregone',  en: 'Sorcerer' },
  warlock:  { it: 'Warlock',   en: 'Warlock' },
  wizard:   { it: 'Mago',      en: 'Wizard' },
};

export const CAST_TYPES = {
  action:   { it: 'Azione',        en: 'Action' },
  bonus:    { it: 'Azione bonus',  en: 'Bonus action' },
  reaction: { it: 'Reazione',      en: 'Reaction' },
  minute:   { it: 'Minuti',        en: 'Minutes' },
  hour:     { it: 'Ore',           en: 'Hours' },
  other:    { it: 'Altro',         en: 'Other' },
};

const L = (lang) => (lang === 'en' ? 'en' : 'it');

export function levelLabel(level, lang) {
  if (L(lang) === 'en') return level === 0 ? 'Cantrip' : `Level ${level}`;
  return level === 0 ? 'Trucchetto' : `${level}° livello`;
}

export function normalize(s) {
  return String(s ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[‘’ʼ`´]/g, "'")
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

export function spellName(spell, lang) {
  const a = spell[L(lang)]?.name, b = spell[L(lang) === 'it' ? 'en' : 'it']?.name;
  return a || b || '';
}

export function otherName(spell, lang) {
  const other = spell[L(lang) === 'it' ? 'en' : 'it']?.name || '';
  const main = spellName(spell, lang);
  return other && normalize(other) !== normalize(main) ? other : null;
}

// Suggerimenti per un nome scritto a metà, nella lingua in cui si sta scrivendo: prima quelli che cominciano così, poi quelli del livello chiesto
export function suggestSpells(spells, text, level = null, max = 8) {
  const q = normalize(text), out = [];
  if (!q || !spells) return out;
  for (const s of spells) {
    const names = ['it', 'en'].map((l) => [l, normalize(s[l]?.name)]);
    const [lang] = names.find(([, n]) => n.startsWith(q)) ?? names.find(([, n]) => n.includes(q)) ?? [];
    if (!lang) continue;
    const name = spellName(s, lang);
    out.push({ name, other: otherName(s, lang) ?? '', rank: (normalize(name).startsWith(q) ? 0 : 2) + (level === null || s.level === level ? 0 : 1) });
  }
  return out.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, 'it')).slice(0, max).map(({ name, other }) => ({ name, other }));
}

// ── filtri ──────────────────────────────────────────────────────────────

const has = (set, v) => !set || set.size === 0 || set.has(v);

function matches(s, f, ctx, skip) {
  if (skip !== 'classes' && f.classes?.size && !(s.classes || []).some(c => f.classes.has(c))) return false;
  if (skip !== 'levels' && !has(f.levels, s.level)) return false;
  if (skip !== 'schools' && !has(f.schools, s.school)) return false;
  if (skip !== 'castTypes' && !has(f.castTypes, s.castType)) return false;
  if (f.conc && !s.concentration) return false;
  if (f.ritual && !s.ritual) return false;
  if (f.onSheet && !ctx?.onSheetKeys?.has(s.key)) return false;
  if (f.favorites && !ctx?.favoriteKeys?.has(s.key)) return false;
  if (f.custom && !s.custom) return false;
  const q = normalize(f.q);
  if (q && !normalize(s.it?.name).includes(q) && !normalize(s.en?.name).includes(q)) return false;
  return true;
}

export function filterSpells(spells, f, ctx) {
  return spells.filter(s => matches(s, f, ctx, null));
}

export function facetCounts(spells, f, ctx) {
  const out = { classes: {}, levels: {}, schools: {}, castTypes: {} };
  const bump = (o, k) => { o[k] = (o[k] || 0) + 1; };
  for (const s of spells) {
    if (matches(s, f, ctx, 'classes')) (s.classes || []).forEach(c => bump(out.classes, c));
    if (matches(s, f, ctx, 'levels')) bump(out.levels, s.level);
    if (matches(s, f, ctx, 'schools')) bump(out.schools, s.school);
    if (matches(s, f, ctx, 'castTypes')) bump(out.castTypes, s.castType);
  }
  return out;
}

export function groupSpells(list, by, lang) {
  const l = L(lang);
  const byName = (a, b) => spellName(a, l).localeCompare(spellName(b, l), l);
  const map = new Map();
  const add = (id, label, s) => {
    if (!map.has(id)) map.set(id, { id, label, spells: [] });
    map.get(id).spells.push(s);
  };
  for (const s of list) {
    if (by === 'level') add(s.level, levelLabel(s.level, l), s);
    else if (by === 'school') add(s.school, SCHOOLS[s.school]?.[l] || s.school, s);
    else if (by === 'class') (s.classes || []).forEach(c => add(c, CLASSES[c]?.[l] || c, s));
    else add('all', '', s);
  }
  const groups = [...map.values()];
  if (by === 'level') groups.sort((a, b) => a.id - b.id);
  else groups.sort((a, b) => a.label.localeCompare(b.label, l));
  groups.forEach(g => g.spells.sort(byName));
  return groups;
}

// ── scheda e personali ──────────────────────────────────────────────────

export function sheetSpellIndex(sheetData, spells) {
  const byName = new Map();
  for (const s of spells) {
    for (const n of [s.it?.name, s.en?.name]) {
      const k = normalize(n);
      if (k && !byName.has(k)) byName.set(k, s.key);
    }
  }
  const out = new Map();
  // `level`/`id` = la prima voce; `entries` = tutte (la stessa magia può comparire due volte sulla scheda)
  const put = (name, level, id) => {
    const key = byName.get(normalize(name));
    if (!key) return;
    const e = { level, id: id ?? null };
    if (out.has(key)) out.get(key).entries.push(e);
    else out.set(key, { ...e, entries: [e] });
  };
  const d = sheetData || {};
  for (const [id, name] of Object.entries(d.cantrips || {})) {
    if (typeof name === 'string') put(name, 0, id);
  }
  for (const [lvl, group] of Object.entries(d.spells || {})) {
    const level = parseInt(lvl, 10);
    if (!Number.isInteger(level) || !group || typeof group !== 'object') continue;
    for (const [id, sp] of Object.entries(group)) {
      if (sp && typeof sp.name === 'string') put(sp.name, level, id);
    }
  }
  return out;
}

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

function sanitizeLang(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    name: str(r.name, 80).trim(),
    castingTime: str(r.castingTime, 120),
    range: str(r.range, 120),
    duration: str(r.duration, 120),
    material: str(r.material, 120),
    desc: str(r.desc, 8000),
    higher: str(r.higher, 8000),
  };
}

const SAVE_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const DAMAGE_TYPES = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing',
  'poison', 'psychic', 'radiant', 'slashing', 'thunder'];

export function sanitizeCustomSpell(id, raw) {
  if (!raw || typeof raw !== 'object') return null;
  const level = typeof raw.level === 'string' && raw.level.trim() !== '' ? Number(raw.level) : raw.level;
  if (!Number.isInteger(level) || level < 0 || level > 9) return null;
  if (!Object.prototype.hasOwnProperty.call(SCHOOLS, raw.school)) return null;
  const it = sanitizeLang(raw.it), en = sanitizeLang(raw.en);
  if (!it.name && !en.name) return null;
  const cls = Array.isArray(raw.classes) ? raw.classes
    : (raw.classes && typeof raw.classes === 'object' ? Object.keys(raw.classes).filter(k => raw.classes[k]) : []);
  const c = raw.components && typeof raw.components === 'object' ? raw.components : {};
  return {
    key: 'custom_' + id,
    custom: true,
    level,
    school: raw.school,
    classes: cls.filter(k => Object.prototype.hasOwnProperty.call(CLASSES, k)),
    castType: Object.prototype.hasOwnProperty.call(CAST_TYPES, raw.castType) ? raw.castType : 'other',
    ritual: !!raw.ritual,
    concentration: !!raw.concentration,
    components: { v: !!c.v, s: !!c.s, m: !!c.m },
    attack: !!raw.attack,
    icon: typeof raw.icon === 'string' && /^[a-z0-9-]{1,40}$/.test(raw.icon) ? raw.icon : undefined,
    save: typeof raw.save === 'string' && SAVE_KEYS.includes(raw.save) ? raw.save : null,
    createdByName: str(raw.createdByName, 80),
    updatedByName: str(raw.updatedByName, 80),
    damageTypes: Array.isArray(raw.damageTypes) ? raw.damageTypes.filter(x => typeof x === 'string' && DAMAGE_TYPES.includes(x)).slice(0, 20) : [],
    it, en,
  };
}

export function textFor(spell, lang) {
  const l = L(lang), o = l === 'it' ? 'en' : 'it';
  if (!spell[l]?.desc && spell[o]?.desc) return { lang: o, fallback: true };
  return { lang: l, fallback: false };
}

// ── testo ───────────────────────────────────────────────────────────────

const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
const SEP_ROW = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());

export function formatDesc(text) {
  if (typeof text !== 'string' || !text.trim()) return '';
  const blocks = escapeHtml(text).replace(/\r\n?/g, '\n').split(/\n{2,}/);
  const html = [];
  for (const block of blocks) {
    const lines = block.split('\n').filter(l => l.trim() !== '');
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (/^\s*- /.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*- /.test(lines[i])) items.push(lines[i++].replace(/^\s*- /, ''));
        html.push('<ul>' + items.map(t => `<li>${inline(t)}</li>`).join('') + '</ul>');
      } else if (/^\s*\|/.test(line)) {
        const rows = [];
        while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++]);
        const data = rows.filter(r => !SEP_ROW.test(r)).map(cells);
        if (!data.length) continue;
        const [head, ...rest] = data;
        html.push('<table><tr>' + head.map(c => `<th>${inline(c)}</th>`).join('') + '</tr>'
          + rest.map(r => '<tr>' + r.map(c => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') + '</table>');
      } else {
        const para = [];
        while (i < lines.length && !/^\s*(- |\|)/.test(lines[i])) para.push(lines[i++]);
        html.push(`<p>${inline(para.join(' '))}</p>`);
      }
    }
  }
  return html.join('');
}

// Il modulo di modifica si apre nella lingua attiva, salvo che l'incantesimo non abbia testo in quella lingua:
// allora si apre nella sua, così i campi non risultano vuoti.
export function hasLangText(spell, lang) {
  const l = spell?.[lang];
  return !!l && Object.values(l).some((v) => typeof v === 'string' && v.trim() !== '');
}
export function formLang(spell, preferred) {
  if (!spell || hasLangText(spell, preferred)) return preferred;
  const other = preferred === 'it' ? 'en' : 'it';
  return hasLangText(spell, other) ? other : preferred;
}

// Updater della transazione di modifica di un incantesimo aggiunto: undefined (= annulla) se il record non c'è
// più, perché la modifica non deve far rinascere ciò che un altro giocatore ha eliminato.
export function applyCustomEdit(current, next) {
  if (current === null || current === undefined || typeof current !== 'object') return undefined;
  return next;
}

// Il libro agisce su un personaggio? Dalla scheda: se ce n'è una aperta. Dal combattimento: solo se la scheda
// aperta è quella del PROPRIO combattente (il master, o chi è rimasto con una scheda vecchia, non ce l'ha).
export function bookCharacter({ from, hasSheet, sheetCharId, combatantCharId } = {}) {
  if (!hasSheet) return false;
  if (from === 'sheet') return true;
  return from === 'combat' && sheetMatchesCombatant({ combatantCharId, sheetCharId });
}
