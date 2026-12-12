// Snapshot di sessione sintetico per la misura del ridisegno (scripts/perf.mjs, solo con ?perf).
// Mai importato in modo statico dall'app: solo import() dinamico.
export const MASTER = 'perf-master';
export const PERF_CHAR = 'perf-char';
export const PLAYERS = Array.from({ length: 6 }, (_, i) => `perf-p${i + 1}`);
const KEYS = ['goblin-warrior', 'goblin-boss', 'wolf', 'dire-wolf', 'hobgoblin-warrior', 'goblin-minion', 'werewolf', 'winter-wolf', 'hobgoblin-captain', 'goblin-warrior'];
const SIZES = ['small', 'medium', 'medium', 'large', 'medium', 'small', 'medium', 'large', 'medium', 'small'];

// Scheda finta del primo giocatore (?perf=player): basta a mostrare la barra azioni con armi, trucchetti e incantesimi
export function makeSheet() {
  return { name: 'Eroe 1', level: 5, hpMax: 40, armorClass: 15, speed: 9, proficiencyBonus: 3, spellcastingAbility: 'int',
    abilities: { str: 10, dex: 14, con: 14, int: 18, wis: 12, cha: 10 },
    attacks: { a1: { name: 'Spada lunga', ability: 'str', proficient: true, damage: '1d8+2', damageType: 'tagliente' }, a2: { name: 'Arco corto', ability: 'dex', proficient: true, damage: '1d6+2', damageType: 'perforante' } },
    cantrips: { c1: 'Dardo di fuoco', c2: 'Mano magica' },
    spells: { 1: { s1: { name: 'Dardo incantato', prepared: true }, s2: { name: 'Scudo', prepared: true } }, 2: { s3: { name: 'Raggio ardente', prepared: true } } },
    spellSlots: { 1: { max: 4, used: 1 }, 2: { max: 3, used: 0 } }, classFeatures: {}, inventory: {} };
}

export function makeSnapshot() {
  const combatants = {}, grid = {};
  PLAYERS.forEach((uid, i) => {
    const id = `pc${i + 1}`;
    combatants[id] = { name: `Eroe ${i + 1}`, type: 'player', initiative: 20 - i, hpMax: 40, hpCurrent: 30 + i, armorClass: 15, ownerUid: uid, charId: i === 0 ? PERF_CHAR : null, size: 'medium', speed: 9, conditions: i === 2 ? { Prono: true } : {} };
    grid[id] = { col: 2 + i * 2, row: 3 };
  });
  KEYS.forEach((k, i) => {
    const id = `cr${i + 1}`;
    combatants[id] = { name: `Creatura ${i + 1}`, type: 'creature', initiative: 12 - i, hpMax: 30, hpCurrent: 30 - i, armorClass: 13, ownerUid: MASTER, monsterKey: k, size: SIZES[i], speed: 9, conditions: {} };
    grid[id] = { col: 2 + i * 2, row: 20 };
  });
  const walls = {}; for (let i = 0; i < 60; i++) walls[`${10 + (i % 20)}_${8 + Math.floor(i / 20) * 2}`] = true;
  const paint = {}; for (let i = 0; i < 200; i++) paint[`${i % 30}_${12 + Math.floor(i / 30)}`] = i % 2 ? '#c0392b' : '#2e86c1';
  const templates = {};
  ['circle', 'cone', 'line', 'circle'].forEach((shape, i) => { templates[`t${i}`] = { shape, originCol: 5 + i * 5, originRow: 10, size: 6, angleDeg: 45 * i, ownerUid: PLAYERS[i], createdAt: 1000 + i }; });
  const trajectories = {};
  for (let i = 0; i < 3; i++) trajectories[`j${i}`] = { fromId: `pc${i + 1}`, toId: `cr${i + 1}`, ownerUid: PLAYERS[i], createdAt: 2000 + i };
  const effects = {};
  for (let i = 0; i < 6; i++) effects[`e${i}`] = { name: `Effetto ${i + 1}`, icon: 'sch-abjuration', school: 'abjuration', casterId: `pc${i + 1}`, casterName: `Eroe ${i + 1}`, ownerUid: PLAYERS[i], targets: { [`pc${i + 1}`]: true, cr1: true }, concentration: i % 2 === 0, turnsLeft: 5, durationText: '1 minuto', note: '', createdAt: 3000 + i };
  const logs = {};
  for (let i = 0; i < 150; i++) logs[`l${String(i).padStart(3, '0')}`] = { message: `Eroe 1 ha colpito Creatura 1 infliggendogli ${i % 9 + 1} danni`, type: 'damage', actor: 'Eroe 1', target: 'Creatura 1', amount: i % 9 + 1, createdByUid: PLAYERS[0], clientTimestamp: 100000 + i };
  const diceColors = {};
  PLAYERS.slice(0, 3).forEach((uid, i) => { diceColors[uid] = { color: ['#c0392b', '#2e86c1', '#27ae60'][i], name: `Eroe ${i + 1}` }; });
  return { masterUid: MASTER, round: 3, currentTurnId: 'pc1', shipEnabled: false, gridConfig: { cols: 30, rows: 30 }, combatants, grid, walls, paint, templates, trajectories, effects, logs, diceColors };
}
