// Catalogo (puro) di azioni base, capacità attive, oggetti e armi per la barra azioni.
// Le passive non ci sono: servono solo cose che si "usano". Nomi IT 2024, IT 2014 ed EN.
import { foldText } from './actionLink.js';

export const BASE_ACTIONS = [
  { id: 'dash', name: 'Scatto', icon: 'sprint', cost: 'action', text: 'Il movimento di questo turno raddoppia.' },
  { id: 'disengage', name: 'Disimpegno', icon: 'backup', cost: 'action', text: 'Il movimento di questo turno non provoca attacchi di opportunità.' },
  { id: 'dodge', name: 'Schivata', icon: 'dodge', cost: 'action', text: 'Gli attacchi contro di te hanno svantaggio e hai vantaggio ai TS su Destrezza, fino al prossimo turno.' },
  { id: 'help', name: 'Aiuto', icon: 'shaking-hands', cost: 'action', text: 'Un alleato ha vantaggio alla prossima prova o al prossimo attacco contro un bersaglio vicino.' },
  { id: 'hide', name: 'Nascondersi', icon: 'hidden', cost: 'action', text: 'Prova di Destrezza (Furtività) per sparire alla vista.' },
  { id: 'shove', name: 'Spinta', icon: 'push', cost: 'action', text: 'Spingi una creatura di 1,5 m o la getti a terra (Atletica contro il suo TS).' },
  { id: 'grapple', name: 'Lotta', icon: 'grapple', cost: 'action', text: 'Afferri una creatura: la sua velocità diventa 0 (Atletica contro il suo TS).' },
  { id: 'ready', name: 'Preparare', icon: 'hourglass', cost: 'action', text: 'Scegli un innesco e un\'azione: la compi come reazione quando si verifica.' },
];

const F = (id, names, cost, icon, stat, text, effect = 'utility', uses, duration) =>
  ({ id, names, cost, icon, stat, text, effect, ...(uses ? { uses } : {}), ...(duration ? { duration } : {}) });

export const FEATURES = [
  F('rage', ['Ira', 'Rage'], 'bonus', 'rage', ['Ira', 'Ire', 'Rage'], 'Vantaggio alle prove e ai TS di Forza, danni bonus in mischia, resistenza a contundente, perforante e tagliente.', 'utility', 'long', '10 minuti'),
  F('reckless-attack', ['Attacco irruento', 'Reckless Attack'], null, 'reckless-attack', [], 'Vantaggio agli attacchi di Forza in questo turno; gli attacchi contro di te hanno vantaggio.', 'attack'),
  F('bardic-inspiration', ['Ispirazione bardica', 'Bardic Inspiration'], 'bonus', 'bardic-inspiration', ['Ispirazione bardica', 'Bardic Inspiration'], 'Un alleato entro 18 m aggiunge il dado di ispirazione a una prova, un attacco o un TS.', 'utility', 'long'),
  F('channel-divinity', ['Incanalare divinità', 'Incanalare Divinità', 'Channel Divinity'], 'action', 'channel-divinity', ['Incanalare divinità', 'Channel Divinity'], 'Attingi al potere divino per l\'effetto della tua classe o sottoclasse.', 'utility', 'short'),
  F('turn-undead', ['Scacciare non morti', 'Scacciare i non morti', 'Turn Undead'], 'action', 'turn-undead', ['Incanalare divinità', 'Channel Divinity'], 'I non morti vicini devono riuscire in un TS su Saggezza o fuggono per un minuto.', 'utility'),
  F('wild-shape', ['Forma selvatica', 'Wild Shape'], 'bonus', 'wild-shape', ['Forma selvatica', 'Wild Shape'], 'Assumi la forma di una bestia che conosci.', 'utility', 'short'),
  F('second-wind', ['Recuperare energie', 'Recupero di energie', 'Second Wind'], 'bonus', 'second-wind', ['Recuperare energie', 'Second Wind'], 'Recuperi 1d10 + livello da guerriero in punti ferita.', 'heal-self', 'short'),
  F('action-surge', ['Azione impetuosa', 'Action Surge'], null, 'action-surge', ['Azione impetuosa', 'Action Surge'], 'Compi un\'azione aggiuntiva in questo turno.', 'utility', 'short'),
  F('indomitable', ['Indomabile', 'Indomitable'], null, 'indomitable', ['Indomabile', 'Indomitable'], 'Ritiri un TS fallito con un bonus pari al tuo livello da guerriero.', 'utility', 'long'),
  F('flurry-of-blows', ['Raffica di colpi', 'Flurry of Blows'], 'bonus', 'flurry-of-blows', ['Ki', 'Punti focus', 'Focus Points'], 'Due colpi senz\'armi come azione bonus, spendendo 1 punto.', 'attack'),
  F('patient-defense', ['Difesa paziente', 'Patient Defense'], 'bonus', 'patient-defense', ['Ki', 'Punti focus', 'Focus Points'], 'Schivata come azione bonus (con 1 punto, anche Disimpegno e PF temporanei in 2024).', 'utility'),
  F('step-of-the-wind', ['Passo del vento', 'Step of the Wind'], 'bonus', 'step-of-the-wind', ['Ki', 'Punti focus', 'Focus Points'], 'Scatto o Disimpegno come azione bonus, e il salto raddoppia.', 'utility'),
  F('stunning-strike', ['Colpo stordente', 'Stunning Strike'], null, 'stunning-strike', ['Ki', 'Punti focus', 'Focus Points'], 'Dopo un colpo in mischia il bersaglio fa un TS su Costituzione o resta stordito.', 'attack'),
  F('martial-arts', ['Arti marziali', 'Martial Arts'], 'bonus', 'martial-arts', [], 'Dopo l\'azione Attacca, un colpo senz\'armi come azione bonus.', 'attack'),
  F('lay-on-hands', ['Imposizione delle mani', 'Lay on Hands'], 'bonus', 'lay-on-hands', ['Imposizione delle mani', 'Lay on Hands'], 'Spendi punti dalla riserva per curare una creatura toccata.', 'heal-self', 'long'),
  F('divine-smite', ['Punizione divina', 'Punizione divina', 'Divine Smite'], null, 'divine-smite', [], 'Dopo un colpo, spendi uno slot per danni radiosi extra.', 'attack'),
  F('divine-sense', ['Senso divino', 'Divine Sense'], 'bonus', 'divine-sense', ['Senso divino', 'Divine Sense'], 'Percepisci celestiali, immondi e non morti vicini.', 'utility', 'long'),
  F('hunters-mark', ['Marchio del cacciatore', 'Hunter\'s Mark'], 'bonus', 'hunters-mark', [], 'Marchi un bersaglio: danni extra quando lo colpisci (concentrazione).', 'utility'),
  F('cunning-action', ['Azione scaltra', 'Cunning Action'], 'bonus', 'cunning-action', [], 'Scatto, Disimpegno o Nascondersi come azione bonus.', 'utility'),
  F('uncanny-dodge', ['Schivata prodigiosa', 'Uncanny Dodge'], 'reaction', 'uncanny-dodge', [], 'Dimezzi i danni di un attacco che puoi vedere.', 'utility'),
  F('sentinel', ['Sentinella', 'Sentinel'], 'reaction', 'sentinel', [], 'Attacco di opportunità contro una creatura vicina che si disimpegna o colpisce qualcun altro; se la colpisci, la sua velocità diventa 0 per il turno.', 'attack'),
  F('parry', ['Parata', 'Parry'], 'reaction', 'parry', ['Dadi di superiorità', 'Superiority Dice'], 'Quando subisci danni in mischia, li riduci del dado di superiorità più il modificatore.', 'utility'),
  F('riposte', ['Risposta', 'Riposte'], 'reaction', 'riposte', ['Dadi di superiorità', 'Superiority Dice'], 'Quando una creatura ti manca in mischia, la attacchi e aggiungi il dado di superiorità ai danni.', 'attack'),
  F('interception', ['Intercettazione', 'Interception'], 'reaction', 'interception', [], 'Riduci di 1d10 + competenza i danni a una creatura entro 1,5 m da te (serve uno scudo o un\'arma).', 'utility'),
  F('protection', ['Protezione', 'Protection'], 'reaction', 'interception', [], 'Con lo scudo, dai svantaggio agli attacchi contro un alleato entro 1,5 m.', 'utility'),
  F('defensive-duelist', ['Duellante difensivo', 'Defensive Duelist'], 'reaction', 'defensive-duelist', [], 'Con un\'arma accurata, aggiungi la competenza alla CA contro un attacco in mischia.', 'utility'),
  F('deflect-attacks', ['Deviare attacchi', 'Deviare proiettili', 'Deflect Attacks', 'Deflect Missiles'], 'reaction', 'deflect-attacks', [], 'Riduci i danni di un attacco di 1d10 + Destrezza + livello da monaco.', 'utility'),
  F('slow-fall', ['Caduta lenta', 'Slow Fall'], 'reaction', 'slow-fall', [], 'Riduci i danni da caduta di 5 volte il livello da monaco.', 'utility'),
  F('cutting-words', ['Parole taglienti', 'Cutting Words'], 'reaction', 'cutting-words', ['Ispirazione bardica', 'Bardic Inspiration'], 'Sottrai il dado di ispirazione a un attacco, una prova o un danno di una creatura vicina.', 'utility'),
  F('sneak-attack', ['Attacco furtivo', 'Sneak Attack'], null, 'sneak-attack', [], 'Una volta per turno, danni extra con vantaggio o con un alleato vicino al bersaglio.', 'attack'),
  F('metamagic', ['Metamagia', 'Metamagic'], null, 'metamagic', ['Punti stregoneria', 'Sorcery Points'], 'Modifichi un incantesimo spendendo punti stregoneria.', 'utility'),
  F('sorcery-points', ['Punti stregoneria', 'Sorcery Points', 'Incantesimo innato', 'Innate Sorcery'], 'bonus', 'sorcery-points', ['Punti stregoneria', 'Sorcery Points'], 'Converti punti stregoneria e slot.', 'utility', 'long'),
  F('pact-magic', ['Magia del patto', 'Pact Magic'], null, 'pact-magic', [], 'I tuoi slot si recuperano con un riposo breve.', 'utility', 'short'),
  F('arcane-recovery', ['Recupero arcano', 'Arcane Recovery'], null, 'arcane-recovery', ['Recupero arcano', 'Arcane Recovery'], 'Con un riposo breve recuperi slot incantesimo.', 'utility', 'long'),
];

// Attacco di opportunità: sempre nel gruppo Reazioni della barra, per chiunque.
export const OPPORTUNITY = { id: 'opportunity', name: 'Attacco di opportunità', icon: 'opportunity-attack', cost: 'reaction', text: 'Quando una creatura che vedi esce dalla tua portata, la colpisci con un attacco in mischia.' };

export const ITEMS = [
  { id: 'potion-healing', names: ['Pozione di guarigione', 'Potion of Healing'], cost: 'bonus', icon: 'potion-healing', text: 'Recuperi 2d4 + 2 punti ferita.', effect: 'heal' },
  { id: 'potion-healing-greater', names: ['Pozione di guarigione superiore', 'Potion of Greater Healing'], cost: 'bonus', icon: 'potion-healing', text: 'Recuperi 4d4 + 4 punti ferita.', effect: 'heal' },
  { id: 'potion-healing-superior', names: ['Pozione di guarigione suprema', 'Potion of Superior Healing'], cost: 'bonus', icon: 'potion-healing', text: 'Recuperi 8d4 + 8 punti ferita.', effect: 'heal' },
  { id: 'alchemists-fire', names: ['Fuoco dell\'alchimista', 'Alchemist\'s Fire'], cost: 'action', icon: 'alchemists-fire', text: 'Lancio: 1d4 danni da fuoco, continui finché non si spegne.', effect: 'damage' },
  { id: 'acid-vial', names: ['Acido (fiala)', 'Acido', 'Acid'], cost: 'action', icon: 'acid-vial', text: 'Lancio: 2d6 danni da acido.', effect: 'damage' },
  { id: 'holy-water', names: ['Acqua santa', 'Holy Water'], cost: 'action', icon: 'holy-water', text: 'Lancio: 2d6 danni radiosi a immondi e non morti.', effect: 'damage' },
  { id: 'antitoxin', names: ['Antitossina', 'Antitoxin'], cost: 'action', icon: 'antitoxin', text: 'Vantaggio ai TS contro il veleno per un\'ora.', effect: 'utility' },
];

export const WEAPON_ICONS = [
  { names: ['Spada lunga', 'Longsword'], icon: 'longsword' },
  { names: ['Spada corta', 'Shortsword'], icon: 'shortsword' },
  { names: ['Spadone', 'Greatsword'], icon: 'greatsword' },
  { names: ['Stocco', 'Rapier'], icon: 'rapier' },
  { names: ['Scimitarra', 'Scimitar'], icon: 'scimitar' },
  { names: ['Pugnale', 'Dagger'], icon: 'dagger' },
  { names: ['Ascia', 'Ascia bipenne', 'Ascia da battaglia', 'Battleaxe', 'Greataxe', 'Handaxe'], icon: 'axe' },
  { names: ['Martello da guerra', 'Warhammer', 'Martello leggero', 'Light Hammer'], icon: 'warhammer' },
  { names: ['Mazza', 'Mace', 'Randello', 'Club', 'Clava'], icon: 'mace' },
  { names: ['Bastone ferrato', 'Quarterstaff'], icon: 'staff' },
  { names: ['Lancia', 'Spear', 'Giavellotto', 'Javelin'], icon: 'spear' },
  { names: ['Arco corto', 'Arco lungo', 'Shortbow', 'Longbow'], icon: 'bow' },
  { names: ['Balestra leggera', 'Balestra a mano', 'Balestra pesante', 'Light Crossbow', 'Hand Crossbow', 'Heavy Crossbow'], icon: 'crossbow' },
  { names: ['Colpo senz\'armi', 'Unarmed Strike'], icon: 'fist' },
];

// Uguale, oppure prefisso seguito da cifra, + o parentesi ("Spada lunga +1", "Ira (2)"): mai da altre parole.
const TAIL = /^\s*[\d+(]/;
const fold = (s) => foldText(s).replace(/^(l'|il |lo |la |le |gli |i |the )\s*/, '');

function find(list, name) {
  const n = fold(name);
  if (!n) return null;
  const names = (e) => e.names.map(fold);
  return list.find(e => names(e).includes(n))
    || list.find(e => names(e).some(x => n.startsWith(x) && TAIL.test(n.slice(x.length))))
    || null;
}

export const findFeature = (name) => find(FEATURES, name);
export const findItem = (name) => find(ITEMS, name);
export const weaponIcon = (name) => find(WEAPON_ICONS, name)?.icon ?? 'generic-weapon';

// Il massimo, mai la somma: Attacco extra non si cumula (nemmeno tra classi).
export function attacksPerAction(sheet) {
  const feats = Object.values(sheet?.classFeatures || {}).map(f => fold(f?.name));
  if (!feats.some(n => n === 'attacco extra' || n === 'extra attack')) return 1;
  const level = Number(sheet?.level) || 0;
  if (fold(sheet?.class).includes('guerriero') || fold(sheet?.class).includes('fighter')) {
    if (level >= 20) return 4;
    if (level >= 11) return 3;
  }
  return 2;
}

export const catalogIconNames = () => [...new Set([
  ...BASE_ACTIONS, OPPORTUNITY, ...FEATURES, ...ITEMS, ...WEAPON_ICONS,
].map(x => x.icon).concat(['generic-weapon', 'generic-feature', 'generic-item']))].sort();
