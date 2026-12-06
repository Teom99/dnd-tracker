// Barra azioni (logica pura, nessun DOM, nessun Firebase): cosa può fare un combattente in questo turno.
// La barra ricorda e non blocca: una risorsa segnata usata o uno slot finito spengono il riquadro, mai lo vietano.
//
//   COMMON_ACTIONS                          azioni comuni del 2024 (+ attacco di opportunità)
//   playerTiles(sheetData, recordFor)       riquadri da attacchi, trucchetti e incantesimi preparati della scheda
//   monsterTiles(monster)                   riquadri dalle azioni del mostro (bestiario)
//   tileSpent(tile, economy, spellSlots)    true se risorsa usata o incantesimo senza slot
//   filterTiles(tiles, tab)                 'all' | 'attacks' | 'spells' | 'common'
//   barModel(...) / barSignature(model)     cosa si disegna; la firma decide se ridisegnare

import { actionOptions, attackDetail, spellDetail, slotChoices, normName } from './actionLink.js';

export const COSTS = ['action', 'bonus', 'reaction'];
export const BAR_TABS = ['all', 'attacks', 'spells', 'common'];

const act = (name, desc, cost = 'action') => ({ kind: 'common', id: `common:${normName(name)}`, name, cost, level: null, detail: desc });

export const COMMON_ACTIONS = [
  act('Scatto', 'Il movimento di questo turno raddoppia.'),
  act('Disimpegno', 'Il movimento non provoca attacchi di opportunità fino a fine turno.'),
  act('Schivata', 'Gli attacchi contro di te hanno svantaggio e hai vantaggio ai TS su Destrezza, fino al prossimo turno.'),
  act('Aiuto', 'Dai vantaggio a un alleato su una prova o sul prossimo attacco contro un nemico vicino.'),
  act('Nascondersi', 'Prova di Destrezza (Furtività) per non farti vedere.'),
  act('Influenzare', 'Prova per convincere, intimidire, ingannare o esibirti.'),
  act('Preparare', 'Scegli un innesco e un\'azione: la compi con la reazione quando l\'innesco accade.'),
  act('Cercare', 'Prova di Saggezza per notare o trovare qualcosa.'),
  act('Studiare', 'Prova di Intelligenza per ricordare o analizzare.'),
  act('Utilizzare', 'Usi un oggetto o interagisci con un altro oggetto.'),
  act('Attacco di opportunità', 'Un attacco in mischia contro chi esce dalla tua portata.', 'reaction'),
];

const CAST_COST = { action: 'action', bonus: 'bonus', reaction: 'reaction' };   // 'other': nessuna risorsa

export function playerTiles(sheetData, recordFor = () => null) {
  const tiles = actionOptions(sheetData).map((o) => {
    const base = { id: `${o.kind}:${o.id}`, kind: o.kind, name: o.name, level: o.level };
    if (o.kind === 'attack') return { ...base, cost: 'action', detail: attackDetail(o) };
    const rec = recordFor(o);
    return { ...base, cost: CAST_COST[rec?.castType] ?? null, detail: spellDetail(rec) };
  });
  return [...tiles, ...COMMON_ACTIONS];
}

// Un riquadro per voce; le leggendarie non costano risorse
export function monsterTiles(monster) {
  const out = [];
  const from = (list, cost, group) => (list || []).forEach((a, i) => {
    if (a && typeof a.name === 'string') out.push({ id: `monster:${group}:${i}`, kind: 'monster', name: a.name, cost, level: null, detail: String(a.desc ?? ''), legendary: group === 'legendary' });
  });
  from(monster?.actions, 'action', 'action');
  from(monster?.bonusActions, 'bonus', 'bonus');
  from(monster?.reactions, 'reaction', 'reaction');
  from(monster?.legendaryActions, null, 'legendary');
  return [...out, ...COMMON_ACTIONS];
}

export function tileSpent(tile, economy, spellSlots) {
  if (tile.cost && economy?.[tile.cost] === true) return true;
  return tile.kind === 'spell' && slotChoices(spellSlots, tile.level).length === 0;
}

export function filterTiles(tiles, tab) {
  const kinds = { attacks: ['attack', 'monster'], spells: ['cantrip', 'spell'], common: ['common'] }[tab];
  return kinds ? tiles.filter(t => kinds.includes(t.kind)) : tiles;
}

// Tutto ciò che la barra disegna, in un oggetto semplice: la sua firma decide se ridisegnare
export function barModel({ tiles, economy, spellSlots, currentAction, tab }) {
  const cur = normName(currentAction);
  const slots = [];
  for (let lv = 1; lv <= 9; lv++) {
    const max = Math.max(0, Math.floor(Number(spellSlots?.[lv]?.max) || 0));
    if (max) slots.push({ level: lv, max, free: max - Math.min(max, Math.max(0, Math.floor(Number(spellSlots?.[lv]?.used) || 0))) });
  }
  return {
    tab: BAR_TABS.includes(tab) ? tab : 'all',
    res: Object.fromEntries(COSTS.map(c => [c, economy?.[c] === true])),
    slots,
    tiles: tiles.map(t => ({ ...t, spent: tileSpent(t, economy, spellSlots), active: !!cur && normName(t.name) === cur })),
  };
}

export const barSignature = (model) => JSON.stringify(model);
