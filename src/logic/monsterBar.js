// Barra azioni del master per le creature (pura, nessun DOM): legge le azioni di un mostro del
// bestiario e le trasforma in gruppi di riquadri con la stessa forma di `buildBar`.
import { weaponIcon } from './actionCatalog.js';
import { baseGroup, tip } from './actionBar.js';
import { feetToMeters, sanitizeMonster } from './bestiary.js';

const SHAPE_TOOL = { emanation: 'circle', sphere: 'circle', cylinder: 'circle', cube: 'circle', cone: 'cone', line: 'line' };
const GROUP_COST = { actions: 'action', bonusActions: 'bonus', reactions: 'reaction', legendaryActions: null };
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

// Icone che questa logica può restituire, oltre alle armi del catalogo e a generic-weapon/feature.
const NAME_ICONS = [
  [/\bbit(e|es)\b/i, 'monster-bite'], [/\b(claws?|rend|talons?|scratch)\b/i, 'monster-claw'], [/\btail\b/i, 'monster-tail'],
  [/\b(slam|fist|hooves|ram)\b/i, 'monster-slam'], [/\btentacles?\b/i, 'monster-tentacle'], [/\bsting\b/i, 'monster-sting'],
  [/\b(gore|horns?)\b/i, 'monster-horn'], [/\bbreath\b/i, 'monster-breath'], [/\bspellcasting\b/i, 'monster-spellcasting'],
  [/\bwings?\b/i, 'monster-wing'],
];
export const monsterIconNames = () => [...NAME_ICONS.map(e => e[1]), 'monster-melee', 'monster-ranged', 'monster-save'];

export function multiattackCount(desc) {
  const m = String(desc ?? '').match(/\bmakes? ([^.]*)/i);
  if (!m) return 1;
  let n = 0;
  for (const w of m[1].matchAll(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/gi)) {
    n += /^\d/.test(w[1]) ? parseInt(w[1], 10) : WORDS[w[1].toLowerCase()];
  }
  return n > 0 ? n : 1;
}

function parseArea(desc) {
  const at = desc.search(/Saving Throw/i);
  if (at < 0) return null;
  const m = desc.slice(at).match(/(\d+)-foot(-radius|-long)?[^.]*?\b(Emanation|Cone|Line|Sphere|Cube|Cylinder)\b/);
  if (!m) return null;
  const shape = m[3].toLowerCase();
  const feet = parseInt(m[1], 10) / (shape === 'cube' ? 2 : 1);   // come gli incantesimi: il cubo si approssima con un cerchio
  return { tool: SHAPE_TOOL[shape], meters: feetToMeters(feet), fromSelf: shape === 'emanation' };
}

// Danno medio: somma delle parti "N (XdY + Z) Tipo damage" non condizionali, solo prima di "Success:".
function parseDamage(desc) {
  const text = desc.split(/\bSuccess:/)[0];
  let avg = 0, dice = [];
  for (const m of text.matchAll(/(\d+) \(([^)]+)\) [A-Za-z]+ damage(?=([^.,;(]*))/g)) {
    const before = text.slice(0, m.index); // la frase fino al danno: "If …, the target takes an extra N"
    if (/\b(if|when|while)\b/i.test(before.slice(before.lastIndexOf('. ') + 2) + m[3])) continue;
    avg += parseInt(m[1], 10); dice.push(m[2].trim());
  }
  return dice.length ? { avg, dice: dice.join(' + ') } : { avg: null, dice: '' };
}

export function monsterAction(entry, group = 'actions') {
  const name = String(entry?.name ?? ''), desc = String(entry?.desc ?? '');
  const cost = Object.prototype.hasOwnProperty.call(GROUP_COST, group) ? GROUP_COST[group] : null;
  const attack = /Attack Roll:/i.test(desc), save = /Saving Throw: DC/i.test(desc);
  const area = save ? parseArea(desc) : null;
  const { avg, dice } = parseDamage(desc);
  const type = area ? 'area' : (attack || (save && avg != null) ? 'target' : 'declare');
  const hit = NAME_ICONS.find(([re]) => re.test(name));
  const w = weaponIcon(name);
  const icon = attack && w !== 'generic-weapon' ? w
    : hit ? hit[1]
    : attack ? (/Ranged/i.test(desc) && !/Melee/i.test(desc) ? 'monster-ranged' : 'monster-melee')
    : save ? 'monster-save' : 'generic-feature';
  return { type, cost, attack, avg, dice, area, icon };
}

const isMulti = (e) => /^multiattack\b/i.test(e.name);
export const monsterAttacksMax = (monster) => {
  const e = sanitizeMonster(monster).actions.find(isMulti);
  return e ? multiattackCount(e.desc) : 1;
};

const LABELS = { actions: 'Azioni', bonusActions: 'Bonus', reactions: 'Reazioni', legendaryActions: 'Leggendarie' };
const TYPE_LABEL = { actions: 'Azione', bonusActions: 'Azione bonus', reactions: 'Reazione', legendaryActions: 'Leggendaria' };

function item(e, group, i, ok) {
  const a = monsterAction(e, group);
  const multi = isMulti(e);
  const type = multi || a.type === 'declare' ? 'base' : a.type;
  const bonus = e.desc.match(/Attack Roll: ([+-]\d+)/i)?.[1];
  return {
    key: `monster:${group}:${i}`, kind: 'monster', name: e.name, icon: ok(a.icon, a.attack ? 'generic-weapon' : 'generic-feature'),
    color: 'text', cost: a.cost, level: null, uses: null, off: false, offReason: null,
    tip: tip(e.name, TYPE_LABEL[group], bonus ? `${bonus} colpire` : '', a.avg != null ? `${a.avg} (${a.dice}) danni medi` : '', e.desc),
    act: { type, name: e.name, attack: a.attack, avg: a.avg, area: a.area, declare: type === 'base' },
  };
}

export function buildMonsterBar(monster, ctx = {}) {
  const ok = (n, fb) => (ctx.iconExists ? (ctx.iconExists(n) ? n : fb) : n);
  const groups = [baseGroup(ok)];
  if (!monster || typeof monster !== 'object') return groups;
  const m = sanitizeMonster(monster);
  const push = (id, label, items) => { if (items.length) groups.push({ id, label, items }); };
  const acts = m.actions.map((e, i) => ({ e, i }));
  const ours = (x) => item(x.e, 'actions', x.i, ok);
  const hits = (x) => !isMulti(x.e) && ['target', 'area'].includes(monsterAction(x.e).type);
  push('attacks', 'Attacchi', acts.filter(hits).map(ours));
  push('other', 'Altre azioni', acts.filter(x => !hits(x)).map(ours));
  for (const g of ['bonusActions', 'reactions', 'legendaryActions']) {
    push({ bonusActions: 'bonus', reactions: 'reactions', legendaryActions: 'legendary' }[g], LABELS[g], m[g].map((e, i) => item(e, g, i, ok)));
  }
  return groups;
}
