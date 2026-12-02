// Scheda del mostro (stat block 2024), in inglese come i dati. Solo HTML da stringa: ogni testo dei dati
// passa da `attr` (escape) o da `formatDesc` (che fa escape prima di aggiungere il grassetto).
import { attr } from '../utils/sanitize.js';
import { formatDesc } from '../logic/spellBook.js';
import { MONSTER_TYPES, crLabel, speedText } from '../logic/bestiary.js';

const SECTIONS = [['traits', 'Traits'], ['actions', 'Actions'], ['bonusActions', 'Bonus Actions'],
  ['reactions', 'Reactions'], ['legendaryActions', 'Legendary Actions']];
const ABILITIES = [['str', 'Str'], ['dex', 'Dex'], ['con', 'Con'], ['int', 'Int'], ['wis', 'Wis'], ['cha', 'Cha']];
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
const sign = (n) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);   // meno tipografico
const modOf = (score) => Math.floor((score - 10) / 2);

// Le sezioni non vuote, nell'ordine dello stat block.
export function statBlockSections(m) {
  return SECTIONS
    .filter(([k]) => Array.isArray(m?.[k]) && m[k].length)
    .map(([k, title]) => ({ title, entries: m[k].map((e) => ({ name: e.name, desc: e.desc })) }));
}

const line = (label, value) => (value ? `<p class="mb-line"><strong>${attr(label)}</strong> ${value}</p>` : '');
const dist = (o) => Object.entries(o || {}).filter(([, v]) => typeof v === 'number');

function sensesText(m) {
  const parts = dist(m.senses).map(([k, v]) => `${cap(k)} ${v} ft`);
  if (typeof m.passive === 'number') parts.push(`Passive Perception ${m.passive}`);
  return parts.join(', ');
}

export function renderStatBlock(m, { compact = false, showName = true } = {}) {
  const type = MONSTER_TYPES[m.type]?.name || cap(m.type);
  const sub = m.subcategory ? ` (${attr(m.subcategory)})` : '';
  const kind = `${attr(cap(m.size))} ${attr(type)}${sub}${m.alignment ? `, ${attr(cap(m.alignment))}` : ''}`;
  const init = typeof m.initBonus === 'number' ? `${sign(m.initBonus)} (${10 + m.initBonus})` : '';
  const rows = ABILITIES.map(([k, label]) => {
    const score = m.abilities?.[k] ?? 10, save = m.saves?.[k];
    return `<tr><th scope="row">${label}</th><td>${attr(score)}</td><td>${sign(modOf(score))}</td><td>${typeof save === 'number' ? sign(save) : ''}</td></tr>`;
  }).join('');
  const skills = dist(m.skills).map(([k, v]) => `${attr(cap(k.replace(/_/g, ' ')))} ${sign(v)}`).join(', ');
  const sections = statBlockSections(m).map((s) => `
    <section class="mb-sec"><h3 class="rule-head">${attr(s.title)}</h3>
      ${s.entries.map((e) => `<div class="mb-entry"><h4 class="mb-ename">${attr(e.name)}</h4>${formatDesc(e.desc)}</div>`).join('')}
    </section>`).join('');
  return `<div class="mb${compact ? ' mb--compact' : ''}">
    ${showName ? `<h3 class="mb-name">${attr(m.name)}</h3>` : ''}
    <p class="mb-kind">${kind}</p>
    <div class="mb-core">
      ${line('AC', `${attr(m.ac)}${m.acDetail ? ` <span class="mb-mute">(${attr(m.acDetail)})</span>` : ''}`)}
      ${line('Initiative', attr(init))}
      ${line('HP', `${attr(m.hp)}${m.hitDice ? ` <span class="mb-mute">(${attr(m.hitDice)})</span>` : ''}`)}
      ${line('Speed', attr(speedText(m.speed)))}
    </div>
    <table class="mb-abil"><thead><tr><th></th><th>Score</th><th>Mod</th><th>Save</th></tr></thead><tbody>${rows}</tbody></table>
    ${line('Skills', skills)}
    ${line('Senses', attr(sensesText(m)))}
    ${line('Languages', attr(m.languages))}
    ${line('Damage Vulnerabilities', attr(m.vulnerabilities))}
    ${line('Damage Resistances', attr(m.resistances))}
    ${line('Damage Immunities', attr(m.immunities))}
    ${line('Condition Immunities', attr(m.conditionImmunities))}
    ${line('CR', `${attr(crLabel(m.cr))} <span class="mb-mute">(XP ${Number(m.xp || 0).toLocaleString('en-US')}; PB ${sign(m.pb || 0)})</span>`)}
    ${sections}
  </div>`;
}
