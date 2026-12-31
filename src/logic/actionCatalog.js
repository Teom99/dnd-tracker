// Catalogo (puro) di azioni base, capacità attive, oggetti e armi per la barra azioni. Regole 2024 (SRD 5.2.1,
// CC-BY-4.0), testi riscritti in breve. Le passive non ci sono: servono solo cose che si "usano".
// Nomi: prima quello ufficiale italiano 2024, poi 2014 e inglese (una scheda può avere uno qualsiasi dei tre).
import { foldText, mod, profBonus } from './actionLink.js';

// attack: vale un attacco dell'azione di Attacco, non un'azione intera · dc: caratteristica della CD (8 + mod. + competenza)
export const BASE_ACTIONS = [
  { id: 'dash', name: 'Scatto', icon: 'sprint', cost: 'action', text: 'In questo turno puoi muoverti di altri metri pari alla tua velocità.' },
  { id: 'disengage', name: 'Disimpegno', icon: 'backup', cost: 'action', text: 'Per il resto del turno il tuo movimento non provoca attacchi di opportunità.' },
  { id: 'dodge', name: 'Schivata', icon: 'dodge', cost: 'action', text: 'Fino al tuo prossimo turno chi ti attacca ha svantaggio, se lo vedi, e tu hai vantaggio ai TS su Destrezza. Finisce se sei incapacitato o hai velocità 0.' },
  { id: 'help', name: 'Aiuto', icon: 'shaking-hands', cost: 'action', text: 'Dai vantaggio alla prossima prova di un alleato in un\'abilità che conosci, oppure al prossimo attacco di un alleato contro un nemico entro 1,5 m da te. Vale anche per stabilizzare chi è a 0 PF: prova di Medicina, CD 10.' },
  { id: 'hide', name: 'Nascondersi', icon: 'hidden', cost: 'action', text: 'Prova di Furtività, CD 15, fuori dalla vista dei nemici e ben coperto o al buio. Se riesce sei invisibile finché non ti trovano, attacchi o fai rumore.' },
  { id: 'shove', name: 'Spinta', icon: 'push', cost: 'action', attack: true, dc: 'str', text: 'Vale un attacco. TS su Forza o Destrezza, a scelta del bersaglio: se fallisce lo sposti di 1,5 m o lo getti a terra. Al massimo una taglia più grande di te.' },
  { id: 'grapple', name: 'Presa', icon: 'grapple', cost: 'action', attack: true, dc: 'str', text: 'Vale un attacco, con una mano libera. TS su Forza o Destrezza, a scelta del bersaglio: se fallisce è afferrato e ha velocità 0. Al massimo una taglia più grande di te.' },
  { id: 'ready', name: 'Prepararsi', icon: 'hourglass', cost: 'action', text: 'Scegli che cosa deve succedere e come risponderai: quando succede, agisci con la reazione.' },
  { id: 'search', name: 'Ricerca', icon: 'search', cost: 'action', text: 'Prova di Saggezza per notare qualcosa: Percezione, Intuizione, Medicina o Sopravvivenza.' },
  { id: 'study', name: 'Studio', icon: 'study', cost: 'action', text: 'Prova di Intelligenza per ricordare o capire qualcosa: Arcano, Storia, Indagare, Natura o Religione.' },
  { id: 'influence', name: 'Influenza', icon: 'influence', cost: 'action', text: 'Convinci una creatura: Inganno, Intimidire, Intrattenere, Persuasione o Addestrare animali. La CD è 15 o la sua Intelligenza, la più alta.' },
  { id: 'utilize', name: 'Utilizzo', icon: 'utilize', cost: 'action', text: 'Usi un oggetto che richiede un\'azione. Un\'interazione semplice, come aprire una porta, è già compresa nel turno.' },
  { id: 'magic', name: 'Magia', icon: 'magic', cost: 'action', text: 'Lanci un incantesimo, o usi un oggetto magico o un privilegio che richiede l\'azione di Magia.' },
];

// F(id, nomi, costo, icona, risorsa, testo, effetto, altro). risorsa = id di RESOURCES (resources.js) o null: allora vale una
// statistica con lo stesso nome della capacità. effetto: cosa apre il clic (utility = conferma, attack = Attacca, heal = Cura,
// heal-self = Cura su di sé). altro:
//   duration, note, concentration, onTarget  effetto attivo creato alla conferma (su chi la usa, salvo onTarget)
//   pool      la risorsa è una riserva di punti: si dice quanti se ne spendono (con Cura, quanti PF)
//   free      si può usare anche senza spendere: cosa fa in quel caso
//   either    può ferire o curare · area { tool, meters }
const F = (id, names, cost, icon, stat, text, effect = 'utility', more = {}) => ({ id, names, cost, icon, stat, text, effect, ...more });

export const FEATURES = [
  // Barbaro
  F('rage', ['Ira', 'Rage'], 'bonus', 'rage', 'rage', 'Vantaggio alle prove e ai TS su Forza, danni in più con gli attacchi di Forza, resistenza a contundenti, perforanti e taglienti. Niente incantesimi né concentrazione. Dura se a ogni turno attacchi, costringi a un TS o spendi un\'azione bonus (al massimo 10 minuti).', 'utility', { duration: '10 minuti', note: 'Resistenza a contundenti, perforanti e taglienti' }),
  F('reckless-attack', ['Attacco irruento', 'Reckless Attack'], null, 'reckless-attack', null, 'Fino al tuo prossimo turno hai vantaggio agli attacchi di Forza, e chi ti attacca ha vantaggio. Si decide al primo attacco del turno.', 'utility', { duration: '1 round', note: 'Vantaggio agli attacchi di Forza, e agli attacchi contro di te' }),
  F('brutal-strike', ['Colpo brutale', 'Brutal Strike'], null, 'axe', null, 'Con Attacco irruento rinunci al vantaggio su un attacco di Forza: se colpisci, 1d10 danni in più e lo spingi di 4,5 m, oppure gli togli 4,5 m di velocità.', 'attack'),
  F('retaliation', ['Ritorsione', 'Retaliation'], 'reaction', 'riposte', null, 'Quando una creatura entro 1,5 m ti fa danni, la attacchi in mischia.', 'attack'),
  F('intimidating-presence', ['Presenza intimidatoria', 'Intimidating Presence'], 'bonus', 'abjure-foes', null, 'Le creature che scegli entro 9 m fanno un TS su Saggezza o sono spaventate per 1 minuto.'),
  // Bardo
  F('bardic-inspiration', ['Ispirazione bardica', 'Bardic Inspiration'], 'bonus', 'bardic-inspiration', 'inspiration', 'Un\'altra creatura entro 18 m riceve il tuo dado: entro un\'ora può aggiungerlo a una prova, un attacco o un TS fallito.'),
  F('cutting-words', ['Parole taglienti', 'Cutting Words'], 'reaction', 'cutting-words', 'inspiration', 'Una creatura entro 18 m tira i danni o riesce in una prova o in un attacco: togli al suo risultato il tuo dado di ispirazione.'),
  F('countercharm', ['Controfascino', 'Countercharm'], 'reaction', 'countercharm', null, 'Tu o una creatura entro 9 m fallite un TS contro affascinato o spaventato: il tiro si ripete con vantaggio.'),
  // Chierico
  F('channel-divinity', ['Incanalare divinità', 'Channel Divinity'], 'action', 'channel-divinity', 'channel', 'Un effetto della tua classe o sottoclasse, come Scintilla divina e Scacciare non morti.'),
  F('divine-spark', ['Scintilla divina', 'Divine Spark'], 'action', 'divine-spark', 'channel', 'Una creatura entro 9 m recupera 1d8 + Saggezza PF, oppure fa un TS su Costituzione o subisce altrettanti danni necrotici o radiosi (metà se riesce). 2d8 dal 7° livello, 3d8 dal 13°, 4d8 dal 18°.', 'attack', { either: true }),
  F('turn-undead', ['Scacciare non morti', 'Scacciare i non morti', 'Turn Undead'], 'action', 'turn-undead', 'channel', 'I non morti che scegli entro 9 m fanno un TS su Saggezza o per 1 minuto sono spaventati e incapacitati, e scappano da te. Finisce se subiscono danni.'),
  F('preserve-life', ['Preservare vita', 'Preserve Life'], 'action', 'preserve-life', 'channel', 'Dividi 5 PF per livello da chierico tra le creature sanguinanti entro 9 m, ciascuna fino a metà dei suoi PF massimi.', 'heal'),
  F('divine-intervention', ['Intervento divino', 'Divine Intervention'], 'action', 'divine-intervention', null, 'Lanci senza slot né materiali un incantesimo da chierico di 5° livello o meno che non richieda una reazione.'),
  // Druido
  F('wild-shape', ['Forma selvatica', 'Wild Shape'], 'bonus', 'wild-shape', 'wildShape', 'Diventi una bestia che conosci per un numero di ore pari a metà del tuo livello, con PF temporanei pari al livello da druido.'),
  F('lands-aid', ['Ausilio dalla terra', 'Land\'s Aid'], 'action', 'lands-aid', 'wildShape', 'Sfera di 3 m di raggio entro 18 m: chi scegli fa un TS su Costituzione o subisce 2d6 danni necrotici (metà se riesce), e una creatura recupera 2d6 PF. 3d6 dal 10° livello, 4d6 dal 14°.', 'attack', { either: true, area: { tool: 'circle', meters: 3 } }),
  // Guerriero
  F('second-wind', ['Recuperare energie', 'Recupero di energie', 'Second Wind'], 'bonus', 'second-wind', 'secondWind', 'Recuperi 1d10 + il tuo livello da guerriero in PF.', 'heal-self'),
  F('tactical-mind', ['Mente tattica', 'Tactical Mind'], null, 'tactical-mind', 'secondWind', 'Hai fallito una prova di caratteristica: spendi un uso di Recuperare energie e aggiungi 1d10. Se fallisci lo stesso, l\'uso non si consuma.'),
  F('action-surge', ['Azione impetuosa', 'Action Surge'], null, 'action-surge', 'actionSurge', 'Un\'azione in più in questo turno, ma non l\'azione di Magia.'),
  F('indomitable', ['Indomabile', 'Indomitable'], null, 'indomitable', 'indomitable', 'Ripeti un TS fallito aggiungendo il tuo livello da guerriero.'),
  F('parry', ['Parata', 'Parry'], 'reaction', 'parry', 'superiority', 'Quando subisci danni in mischia, li riduci del dado di superiorità più Forza o Destrezza.'),
  F('riposte', ['Risposta', 'Riposte'], 'reaction', 'riposte', 'superiority', 'Quando una creatura ti manca in mischia, la attacchi e aggiungi il dado di superiorità ai danni.', 'attack'),
  // Ladro
  F('sneak-attack', ['Attacco furtivo', 'Sneak Attack'], null, 'sneak-attack', null, 'Una volta per turno, con un\'arma accurata o a distanza: 1d6 danni in più ogni due livelli (per eccesso) se hai vantaggio, o se un alleato è entro 1,5 m dal bersaglio e non hai svantaggio.', 'attack'),
  F('cunning-action', ['Azione scaltra', 'Cunning Action'], 'bonus', 'cunning-action', null, 'Scatto, Disimpegno o Nascondersi come azione bonus.'),
  F('steady-aim', ['Mira ferma', 'Steady Aim'], 'bonus', 'steady-aim', null, 'Se non ti sei mosso: vantaggio al prossimo attacco di questo turno, e la tua velocità diventa 0 fino alla fine del turno.'),
  F('cunning-strike', ['Colpo astuto', 'Cunning Strike'], null, 'dagger', null, 'Rinunci a 1d6 dell\'Attacco furtivo per un effetto: Inciampo (TS su Destrezza o prono), Ritirata (ti sposti di metà velocità senza attacchi di opportunità) o Veleno (TS su Costituzione o avvelenato; servono le sostanze da avvelenatore).'),
  F('uncanny-dodge', ['Schivata prodigiosa', 'Uncanny Dodge'], 'reaction', 'uncanny-dodge', null, 'Un attaccante che vedi ti colpisce: dimezzi i danni.'),
  F('fast-hands', ['Mani veloci', 'Fast Hands'], 'bonus', 'fast-hands', null, 'Rapidità di mano (serrature e trappole con gli arnesi da scasso, borseggi), oppure usi un oggetto, anche magico.'),
  // Mago
  F('arcane-recovery', ['Recupero arcano', 'Arcane Recovery'], null, 'arcane-recovery', 'arcaneRecovery', 'Alla fine di un riposo breve recuperi slot per un totale di livelli pari a metà del tuo livello da mago (per eccesso), nessuno di 6° o più.'),
  // Monaco
  F('martial-arts', ['Arti marziali', 'Martial Arts'], 'bonus', 'martial-arts', null, 'Un colpo senz\'armi come azione bonus, senza armatura né scudo.', 'attack'),
  F('flurry-of-blows', ['Raffica di colpi', 'Flurry of Blows'], 'bonus', 'flurry-of-blows', 'focus', 'Con 1 punto, due colpi senz\'armi (tre dal 10° livello).', 'attack'),
  F('patient-defense', ['Difesa paziente', 'Patient Defense'], 'bonus', 'patient-defense', 'focus', 'Disimpegno come azione bonus. Con 1 punto anche Schivata, e dal 10° livello due dadi di Arti marziali in PF temporanei.', 'utility', { free: 'Solo Disimpegno' }),
  F('step-of-the-wind', ['Passo del vento', 'Step of the Wind'], 'bonus', 'step-of-the-wind', 'focus', 'Scatto come azione bonus. Con 1 punto anche Disimpegno, e il salto raddoppia.', 'utility', { free: 'Solo Scatto' }),
  F('stunning-strike', ['Colpo stordente', 'Stunning Strike'], null, 'stunning-strike', 'focus', 'Una volta per turno, dopo un colpo e con 1 punto: TS su Costituzione o è stordito fino all\'inizio del tuo prossimo turno. Se riesce, ha velocità dimezzata e il prossimo attacco contro di lui ha vantaggio.'),
  F('deflect-attacks', ['Devia attacchi', 'Deviare attacchi', 'Deviare proiettili', 'Deflect Attacks', 'Deflect Missiles'], 'reaction', 'deflect-attacks', null, 'Togli ai danni di un attacco 1d10 + Destrezza + livello da monaco. Se scendono a 0, con 1 punto li rimandi a una creatura vicina (TS su Destrezza).'),
  F('slow-fall', ['Caduta lenta', 'Slow Fall'], 'reaction', 'slow-fall', null, 'Riduci i danni da caduta di 5 volte il tuo livello da monaco.'),
  F('uncanny-metabolism', ['Metabolismo straordinario', 'Uncanny Metabolism'], null, 'second-wind', null, 'Quando tiri l\'iniziativa recuperi tutti i punti concentrazione, e PF pari a un dado di Arti marziali + livello da monaco.', 'heal-self'),
  F('wholeness-of-body', ['Integrità del corpo', 'Wholeness of Body'], 'bonus', 'lay-on-hands', null, 'Recuperi un dado di Arti marziali + Saggezza in PF.', 'heal-self'),
  // Paladino
  F('lay-on-hands', ['Imposizione delle mani', 'Lay on Hands'], 'bonus', 'lay-on-hands', 'layOnHands', 'Tocchi una creatura e le dai PF dalla tua riserva. Con 5 punti della riserva togli invece la condizione avvelenato.', 'heal', { pool: true }),
  F('divine-smite', ['Punizione del paladino', 'Punizione divina', 'Paladin\'s Smite', 'Divine Smite'], 'bonus', 'divine-smite', null, 'Subito dopo un colpo in mischia: 2d8 danni radiosi, +1d8 contro immondi e non morti. Una volta per riposo lungo non costa slot; con uno slot usa l\'incantesimo Punizione divina (+1d8 per ogni livello oltre il 1°).', 'attack'),
  F('divine-sense', ['Percezione del divino', 'Senso divino', 'Divine Sense'], 'bonus', 'divine-sense', 'channel', 'Per 10 minuti sai dove sono celestiali, immondi e non morti entro 18 m, e di che tipo.'),
  F('sacred-weapon', ['Arma consacrata', 'Arma sacra', 'Sacred Weapon'], null, 'sacred-weapon', 'channel', 'Con l\'azione di Attacco: per 10 minuti aggiungi Carisma ai tiri per colpire con un\'arma da mischia, che può fare danni radiosi e fa luce.', 'utility', { duration: '10 minuti', note: '+ Carisma ai TxC con l\'arma' }),
  F('abjure-foes', ['Abiurare nemici', 'Abjure Foes'], 'action', 'abjure-foes', 'channel', 'Tante creature entro 18 m quanto il tuo Carisma: TS su Saggezza o sono spaventate per 1 minuto o finché non subiscono danni, e nel turno possono solo muoversi, o fare un\'azione, o un\'azione bonus.'),
  // Ranger
  F('hunters-mark', ['Nemico prescelto', 'Marchio del cacciatore', 'Favored Enemy', 'Hunter\'s Mark'], 'bonus', 'hunters-mark', 'huntersMark', 'Marchi una creatura entro 27 m senza spendere slot: ogni volta che la colpisci, 1d6 danni da forza in più (concentrazione).', 'utility', { duration: '1 ora', concentration: true, onTarget: true, note: '+1d6 danni da forza a ogni colpo' }),
  F('tireless', ['Instancabile', 'Tireless'], 'action', 'second-wind', null, 'Ottieni 1d8 + Saggezza PF temporanei.'),
  F('natures-veil', ['Velo della natura', 'Nature\'s Veil'], 'bonus', 'hidden', null, 'Sei invisibile fino alla fine del tuo prossimo turno.', 'utility', { duration: '2 round', note: 'Invisibile' }),
  // Stregone
  F('innate-sorcery', ['Stregoneria innata', 'Innate Sorcery'], 'bonus', 'innate-sorcery', 'innateSorcery', 'Per 1 minuto la CD dei tuoi incantesimi aumenta di 1 e hai vantaggio ai loro tiri per colpire.', 'utility', { duration: '1 minuto', note: 'CD incantesimi +1, vantaggio ai loro TxC' }),
  F('sorcery-points', ['Fonte di magia', 'Punti stregoneria', 'Font of Magic', 'Sorcery Points'], 'bonus', 'sorcery-points', 'sorcery', 'Crei uno slot spendendo punti: 2 per il 1° livello, 3 per il 2°, 5 per il 3°, 6 per il 4°, 7 per il 5°. Al contrario, uno slot dà tanti punti quanto il suo livello.', 'utility', { pool: true }),
  F('metamagic', ['Metamagia', 'Metamagic'], null, 'metamagic', 'sorcery', 'Modifichi un incantesimo mentre lo lanci: 1 punto (2 per Intensificato e Rapido).', 'utility', { pool: true }),
  // Warlock
  F('magical-cunning', ['Scaltrezza magica', 'Magical Cunning'], null, 'pact-magic', null, 'Con un rito di 1 minuto recuperi fino a metà dei tuoi slot (per eccesso), tutti dal 20° livello.'),
  // Talenti e stili di combattimento
  F('sentinel', ['Sentinella', 'Sentinel'], 'reaction', 'sentinel', null, 'Attacco di opportunità contro una creatura entro 1,5 m che si disimpegna o colpisce qualcun altro. Se la colpisci, la sua velocità è 0 per il resto del turno.', 'attack'),
  F('interception', ['Intercettazione', 'Interception'], 'reaction', 'interception', null, 'Con uno scudo o un\'arma, riduci di 1d10 + competenza i danni a una creatura entro 1,5 m da te.'),
  F('protection', ['Protezione', 'Protection'], 'reaction', 'interception', null, 'Con lo scudo, chi attacca un alleato entro 1,5 m da te ha svantaggio, e così ogni altro attacco contro di lui fino al tuo prossimo turno, se gli resti vicino.'),
  F('defensive-duelist', ['Duellante difensivo', 'Defensive Duelist'], 'reaction', 'defensive-duelist', null, 'Con un\'arma accurata, aggiungi la competenza alla CA contro gli attacchi in mischia fino al tuo prossimo turno.'),
];

// Attacco di opportunità: sempre nel gruppo Reazioni della barra, per chiunque.
export const OPPORTUNITY = { id: 'opportunity', name: 'Attacco di opportunità', icon: 'opportunity-attack', cost: 'reaction', text: 'Una creatura che vedi esce dalla tua portata: la colpisci con un attacco in mischia.' };

const POTION = 'Azione bonus, per te o per una creatura entro 1,5 m: ';
const potion = (id, names, dice) => ({ id, names, cost: 'bonus', icon: 'potion-healing', text: `${POTION}${dice} punti ferita.`, effect: 'heal' });
const thrown = (id, names, icon, text) => ({ id, names, cost: 'action', attack: true, dc: 'dex', icon, text: `Lancio entro 6 m, al posto di un attacco: ${text}`, effect: 'damage' });

export const ITEMS = [
  potion('potion-healing', ['Pozione di guarigione', 'Potion of Healing'], '2d4 + 2'),
  potion('potion-healing-greater', ['Pozione di guarigione (maggiore)', 'Pozione di guarigione maggiore', 'Potion of Greater Healing', 'Potion of Healing (greater)'], '4d4 + 4'),
  potion('potion-healing-superior', ['Pozione di guarigione (superiore)', 'Pozione di guarigione superiore', 'Potion of Superior Healing', 'Potion of Healing (superior)'], '8d4 + 8'),
  potion('potion-healing-supreme', ['Pozione di guarigione (suprema)', 'Pozione di guarigione suprema', 'Potion of Supreme Healing', 'Potion of Healing (supreme)'], '10d4 + 20'),
  thrown('alchemists-fire', ['Fuoco dell\'alchimista', 'Alchemist\'s Fire'], 'alchemists-fire', 'TS su Destrezza o 1d4 danni da fuoco e prende fuoco (1d4 a ogni suo turno, finché non si spegne con un\'azione).'),
  thrown('acid-vial', ['Acido', 'Acido (fiala)', 'Fiala di acido', 'Acid', 'Acid (vial)'], 'acid-vial', 'TS su Destrezza o 2d6 danni da acido.'),
  thrown('holy-water', ['Acqua santa', 'Holy Water'], 'holy-water', 'un immondo o un non morto fa un TS su Destrezza o subisce 2d8 danni radiosi.'),
  { id: 'antitoxin', names: ['Antitossina', 'Antitoxin'], cost: 'bonus', icon: 'antitoxin', text: 'Per 1 ora hai vantaggio ai TS per non essere avvelenato o per smettere di esserlo.', effect: 'utility' },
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

// Il massimo, mai la somma: Attacco extra non si cumula (nemmeno tra classi). Guerriero: tre attacchi dall'11°, quattro al 20°.
const EXTRA_ATTACKS = [
  [4, ['Tre attacchi extra', 'Three Extra Attacks']], [3, ['Due attacchi extra', 'Two Extra Attacks']],
  [2, ['Attacco extra', 'Extra Attack', 'Lama assetata', 'Thirsting Blade']],
].map(([n, names]) => [n, names.map(fold)]);
export function attacksPerAction(sheet) {
  const feats = Object.values(sheet?.classFeatures || {}).map(f => fold(f?.name));
  const n = EXTRA_ATTACKS.find(([, names]) => feats.some(f => names.includes(f)))?.[0] ?? 1;
  const level = Number(sheet?.level) || 0;
  if (n > 1 && /guerriero|fighter/.test(fold(sheet?.class))) return Math.max(n, level >= 20 ? 4 : level >= 11 ? 3 : 2);
  return n;
}

// CD di un effetto del personaggio: 8 + modificatore + competenza. Il monaco può usare Destrezza al posto di Forza (Arti marziali).
export function effectDC(sheet, ability) {
  if (!sheet?.abilities) return null;
  const m = (k) => mod(sheet.abilities[k]);
  const best = ability === 'str' && /monaco|monk/.test(fold(sheet.class)) ? Math.max(m('str'), m('dex')) : m(ability);
  return 8 + best + profBonus(sheet);
}

export const catalogIconNames = () => [...new Set([
  ...BASE_ACTIONS, OPPORTUNITY, ...FEATURES, ...ITEMS, ...WEAPON_ICONS,
].map(x => x.icon).concat(['generic-weapon', 'generic-feature', 'generic-item']))].sort();
