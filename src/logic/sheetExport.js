// Export della scheda in un foglio Excel (logica pura): stesso modello del foglio d'esempio
// (testate in maiuscolo, coppie etichetta → valore), così il file scaricato si reimporta con sheetImport.js.
// Il round-trip è nel test: scheda → foglio → parseCharacterSheet → stessa scheda.
//
//   characterToSheet(d) → { name, cells, merges, cols, rowHeights }   (d = forma di characterFromSheetData)
//   exportFileName(d)   → "Theomir.xlsx"

import { ABILITY_LABEL, SKILL_LABEL, SKILL_ABILITY, CLASS_OF, isHeading } from './sheetImport.js';

const ABILITY_IT = { str: 'Forza', dex: 'Destrezza', con: 'Costituzione', int: 'Intelligenza', wis: 'Saggezza', cha: 'Carisma' };
// Nome italiano della classe (la scheda salva quello inglese di json/classes.json)
const CLASS_IT = {};
for (const [it, en] of Object.entries(CLASS_OF)) if (it !== en.toLowerCase() || !CLASS_IT[en]) CLASS_IT[en] = it[0].toUpperCase() + it.slice(1);
const SKILL_ORDER = Object.keys(SKILL_LABEL).sort((a, b) => SKILL_LABEL[a].localeCompare(SKILL_LABEL[b], 'it'));
const COIN_IT = [['cp', 'mr'], ['sp', 'ma'], ['ep', 'me'], ['gp', 'mo'], ['pp', 'mp']];

const mod = (score) => Math.floor((score - 10) / 2);
const signed = (n) => (n >= 0 ? `+${n}` : `${n}`);
const boxes = (filled) => [0, 1, 2].map(i => (i < filled ? '☑' : '☐')).join(' ');

// Un testo tutto maiuscolo verrebbe riletto come testata di sezione: si porta a "Iniziale maiuscola"
function safe(v) {
  if (typeof v !== 'string') return v;
  const t = v.trim();
  return isHeading(t) ? t.toLowerCase().replace(/^\p{L}/u, c => c.toUpperCase()) : t;
}

// Bonus per colpire e danni come li mostra la scheda (SheetUI.attackBonusCalc/damageBonusCalc)
function attackNumbers(a, d) {
  if (a.ability === 'manual' || !ABILITY_LABEL[a.ability]) {
    return { hit: a.attackBonusOverride || '', dmg: a.damageFormula || '' };
  }
  const m = mod(d.abilities[a.ability]);
  const hit = a.attackBonusOverride || signed(m + (a.proficient ? d.proficiencyBonus : 0));
  const bonus = a.damageBonusOverride || signed(m);
  return { hit, dmg: a.damageFormula ? `${a.damageFormula}${bonus}` : '' };
}

export function characterToSheet(d) {
  const cells = {}, merges = [], rowHeights = {};
  const put = (ref, v, s) => {
    if (v === null || v === undefined || v === '') return;
    // Le testate restano in maiuscolo (sono loro a dividere le sezioni); ogni altro testo passa da safe()
    const val = typeof v === 'number' ? v : s === 'heading' ? String(v) : safe(String(v));
    cells[ref] = s ? { v: val, s } : val;
  };
  const merge = (a, b) => merges.push(`${a}:${b}`);
  // Altezza di una riga a capo: circa una riga ogni `width` caratteri
  const tall = (row, text, width) => {
    const lines = String(text).split('\n').reduce((t, l) => t + Math.max(1, Math.ceil(l.length / width)), 0);
    if (lines > 1) rowHeights[row] = Math.max(rowHeights[row] || 0, Math.min(409, lines * 14 + 2));
  };

  // ── Riga 1–2: nome, identità, livello ──
  put('B1', d.characterName || 'Senza nome', 'title'); merge('B1', 'F1');
  const cls = d.class ? (CLASS_IT[d.class] || d.class) : '';
  const identity = [d.race, cls && (d.subclass ? `${cls} (${d.subclass})` : cls)].filter(Boolean).join(' · ');
  put('H1', identity, 'bold'); merge('H1', 'L1');
  put('B2', 'Livello'); put('C2', d.level);
  put('D2', 'Bonus comp.'); put('E2', d.proficiencyBonus);
  if (d.background) { put('H2', 'Background'); put('I2', d.background); }
  if (d.alignment) { put('K2', 'Allineamento'); put('L2', d.alignment); }

  // ── Colonna sinistra (B–F) ──
  let r = 4;
  const headL = (title) => { put(`B${r}`, title, 'heading'); merge(`B${r}`, `F${r}`); r++; };
  const longL = (text, style = 'wrap') => { put(`B${r}`, text, style); merge(`B${r}`, `F${r}`); tall(r, text, 70); r++; };
  const pairL = (label, value, wide = true) => {
    if (value === null || value === undefined || value === '') return;
    put(`B${r}`, label, 'bold');
    put(`C${r}`, value, 'wrap');
    if (wide) { merge(`C${r}`, `F${r}`); tall(r, value, 46); }
    r++;
  };

  headL('CARATTERISTICHE');
  put(`C${r}`, 'Punteggio', 'mute'); put(`D${r}`, 'Mod', 'mute'); put(`E${r}`, 'TS comp.', 'mute'); put(`F${r}`, 'Tiro salv.', 'mute'); r++;
  for (const ab of Object.keys(ABILITY_IT)) {
    const sc = d.abilities[ab];
    put(`B${r}`, ABILITY_IT[ab], 'bold'); put(`C${r}`, sc); put(`D${r}`, mod(sc));
    put(`E${r}`, d.savingThrows[ab] ? 'x' : '');
    put(`F${r}`, mod(sc) + (d.savingThrows[ab] ? d.proficiencyBonus : 0));
    r++;
  }
  r++;

  headL('COMBATTIMENTO');
  const twin = (l1, v1, l2, v2) => {
    if (l1) { put(`B${r}`, l1, 'bold'); put(`C${r}`, v1); }
    if (l2) { put(`D${r}`, l2, 'bold'); merge(`D${r}`, `E${r}`); put(`F${r}`, v2); }
    r++;
  };
  twin('PF massimi', d.hpMax, 'PF temporanei', d.tempHp || null);
  twin('Classe Armatura', d.armorClass, 'Iniziativa', d.initiativeMod);
  twin('Velocità', d.speed === null ? null : `${String(d.speed).replace('.', ',')} m`,
       'Dadi Vita', d.hitDiceType ? `${d.level}${d.hitDiceType}` : null);
  twin('Dadi Vita spesi', `${d.hitDiceUsed || 0} / ${d.level}`, null, null);
  twin('TS morte: successi', boxes(d.deathSaves.successes), 'fallimenti', boxes(d.deathSaves.failures));
  r++;

  headL('ABILITÀ   (● competenza)');
  for (let i = 0; i < SKILL_ORDER.length; i += 2) {
    const one = (k) => {
      const lvl = d.skills[k] || 0;
      const total = mod(d.abilities[SKILL_ABILITY[k]]) + lvl * d.proficiencyBonus;
      return [`${SKILL_LABEL[k]} (${ABILITY_LABEL[SKILL_ABILITY[k]]})${lvl ? '  ' + '●'.repeat(lvl) : ''}`, total];
    };
    const [l1, v1] = one(SKILL_ORDER[i]);
    const k2 = SKILL_ORDER[i + 1];
    put(`B${r}`, l1); put(`C${r}`, v1);
    if (k2) { const [l2, v2] = one(k2); put(`D${r}`, l2); merge(`D${r}`, `E${r}`); put(`F${r}`, v2); }
    r++;
  }
  r++;

  const spellLevels = Object.keys({ ...d.spells, ...d.spellSlots }).map(Number).filter(n => n >= 1 && n <= 9).sort((a, b) => a - b);
  if (d.cantrips.length || spellLevels.length || d.spellcastingAbility) {
    headL('INCANTESIMI   (● preparato)');
    if (d.spellcastingAbility) pairL('Caratteristica', ABILITY_LABEL[d.spellcastingAbility], false);
    if (d.spellBonusModifier) pairL('Bonus extra', signed(d.spellBonusModifier), false);
    if (d.cantrips.length) pairL('Trucchetti', d.cantrips.join(' · '));
    for (const lv of spellLevels) {
      const list = (d.spells[lv] || []).map(sp => sp.name + (sp.prepared ? ' ●' : ''));
      const slot = d.spellSlots[lv] ? ` (slot ${d.spellSlots[lv]})` : '';
      pairL(`Livello ${lv}${slot}`, list.length ? list.join(' · ') : '—');
    }
    r++;
  }

  const traitLines = String(d.features || '').split('\n').map(l => l.trim()).filter(Boolean);
  if (traitLines.length) {
    headL('TRATTI E BACKGROUND');
    for (const line of traitLines) {
      const i = line.indexOf(': ');
      if (i > 0 && i <= 60) pairL(line.slice(0, i), line.slice(i + 2));
      else longL(line);
    }
    r++;
  }

  if (d.personalityTraits || d.ideals || d.bonds || d.flaws) {
    headL('PERSONALITÀ');
    pairL('Tratti caratteriali', d.personalityTraits);
    pairL('Ideali', d.ideals);
    pairL('Legami', d.bonds);
    pairL('Difetti', d.flaws);
    r++;
  }

  const noteLines = String(d.notes || '').split('\n').map(l => l.trim()).filter(Boolean);
  if (noteLines.length) {
    headL('NOTE');
    for (const line of noteLines) longL(line);
  }

  // ── Colonna destra (H–L) ──
  r = 4;
  const headR = (title) => { put(`H${r}`, title, 'heading'); merge(`H${r}`, `L${r}`); r++; };
  const pairR = (label, value) => {
    if (value === null || value === undefined || value === '') return;
    put(`H${r}`, label, 'bold'); merge(`H${r}`, `I${r}`);
    put(`J${r}`, value, 'wrap'); merge(`J${r}`, `L${r}`);
    tall(r, value, 52);
    r++;
  };

  headR('ATTACCHI');
  put(`I${r}`, 'Arma', 'mute'); put(`J${r}`, 'Colpire', 'mute'); put(`K${r}`, 'Danni', 'mute'); put(`L${r}`, 'Tipo', 'mute'); r++;
  for (const a of d.attacks) {
    const { hit, dmg } = attackNumbers(a, d);
    put(`I${r}`, a.name || 'Attacco', 'bold');
    put(`J${r}`, /^[-+]?\d+$/.test(hit) ? Number(hit) : hit);
    put(`K${r}`, dmg); put(`L${r}`, a.damageType);
    r++;
    if (a.notes) { put(`I${r}`, a.notes, 'mute'); merge(`I${r}`, `L${r}`); tall(r, a.notes, 70); r++; }
  }
  r++;

  if (d.classStats.length) {
    headR('RISORSE');
    for (const st of d.classStats) pairR(st.label, st.value);
    r++;
  }

  if (d.classFeatures.length) {
    headR('CAPACITÀ');
    for (const f of d.classFeatures) pairR(f.name, f.description || '—');
    r++;
  }

  headR('EQUIPAGGIAMENTO E TESORO');
  const groups = new Map();
  for (const it of d.inventory) {
    const g = (it.notes || '').trim() || 'Zaino';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push((it.quantity > 1 ? `${it.quantity} ` : '') + it.name);
  }
  for (const [g, items] of groups) pairR(g, items.join(' · '));
  for (const [k, it] of COIN_IT) if (d.currency[k]) pairR(it, d.currency[k]);
  pairR('Lingue', d.languages);
  pairR('Competenze', d.otherProficiencies);

  return {
    name: d.characterName || 'Scheda',
    cells, merges, rowHeights,
    cols: { A: 2, B: 22, C: 11, D: 20, E: 8, F: 10, G: 3, H: 14, I: 24, J: 12, K: 22, L: 18 },
  };
}

export function exportFileName(d) {
  const base = String(d?.characterName || 'Scheda').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim().slice(0, 60);
  return `${base || 'Scheda'}.xlsx`;
}
