// Logica pura dell'interfaccia della schermata di combattimento: quale
// strumento della mappa è attivo, cosa va annullato cambiandolo, densità
// dell'iniziativa. Nessun accesso al DOM: si testa in test/combatChrome.html.
import { turnOrder, turnStep } from './combatantRules.js';

// Progressione dallo snapshot di sessione (modalità, XP assegnata, level-up concesso); regge anche null
export function progressionOf(data) {
  return { mode: data?.progressionMode ?? 'xp', xp: data?.xp ?? {}, levelUpGranted: data?.levelUpGranted ?? {} };
}

// Cosa va azzerato in `state` uscendo da ciascuno strumento
const RESET_ON_EXIT = {
  move:  [],
  area:  ['templatePlacingShape', 'templateOrigin', 'templatePreset', 'pendingAreaAction'],
  draw:  ['drawMode'],
  walls: ['gridEditMode'],
  traj:  ['trajectoryFrom'],
};

// Riclic sullo strumento attivo (diverso da "muovi") → torna a "muovi".
export function toolTransition(prev, next) {
  const tool = (next === prev && next !== 'move') ? 'move' : next;
  const reset = (tool !== prev) ? [...(RESET_ON_EXIT[prev] ?? [])] : [];
  return { tool, reset };
}

// Riallinea lo strumento mostrato quando una modalità cambia da codice
// esistente (es. piazzamento area concluso). `currentTool` serve a non
// perdere "area" quando la forma è già stata piazzata ma la riga opzioni
// dell'area deve restare aperta.
export function toolFromState({ gridEditMode, drawMode, templatePlacingShape, trajTool, currentTool } = {}) {
  if (gridEditMode) return 'walls';
  if (drawMode) return 'draw';
  if (templatePlacingShape || currentTool === 'area') return 'area';
  if (trajTool || currentTool === 'traj') return 'traj';
  return 'move';
}

// Il combattente aperto nel dettaglio può essere stato rimosso da un altro client
export function detailStillValid(detailId, combatants) {
  return !!detailId && !!combatants && Object.prototype.hasOwnProperty.call(combatants, detailId);
}

const DENSITY_KEY = 'dnd-init-density';
const DENSITIES = ['compact', 'details'];

export function readDensity() {
  try {
    const v = localStorage.getItem(DENSITY_KEY);
    return DENSITIES.includes(v) ? v : 'compact';
  } catch { return 'compact'; }
}

export function saveDensity(v) {
  if (!DENSITIES.includes(v)) return;
  try { localStorage.setItem(DENSITY_KEY, v); } catch { /* storage non disponibile */ }
}

const ACTION_BAR_KEY = 'dnd-action-bar';

// Barra azioni a icone del giocatore: accesa salvo scelta contraria (spenta = dock classico)
export function readActionBarPref() {
  try { return localStorage.getItem(ACTION_BAR_KEY) === 'off' ? 'off' : 'on'; } catch { return 'on'; }
}

export function saveActionBarPref(v) {
  if (v !== 'on' && v !== 'off') return;
  try { localStorage.setItem(ACTION_BAR_KEY, v); } catch { /* storage non disponibile */ }
}

// Chi viene dopo nell'ordine di turno, con le stesse regole di CombatTracker.nextTurn (turnStep).
// `sorted` è la lista ordinata per iniziativa. Null se non c'è un "poi" (nessun turno in corso, o uno solo in gioco).
export function nextInTurnOrder(sorted, currentId) {
  if (!(sorted || []).some(c => c.id === currentId)) return null;
  const step = turnStep(turnOrder(sorted), currentId);
  return step && step.id !== currentId ? sorted.find(c => c.id === step.id) : null;
}

// La nave c'è solo nelle campagne che la usano. Le sessioni create prima
// dell'interruttore non hanno il campo e restano con la nave attiva.
export function isShipEnabled(snapshot) {
  return snapshot?.shipEnabled !== false;
}

// Stato del foglio dell'iniziativa dopo una modifica di state.ui: aprire un popover del dock
// (incantesimi, altro, note, dadi) chiude il foglio; initSheet esplicito vince.
export function sheetAfterPatch(current, patch) {
  if (['spellsOpen', 'moreOpen', 'notesOpen', 'diceOpen'].some(k => patch[k] === true)) return 'closed';
  if (patch.initSheet !== undefined) return patch.initSheet;
  return current;
}

// Tocco di un giocatore su un segnalino della mappa: finestra da aprire ('damage' | 'heal'),
// null = selezione normale (il proprio segnalino o famiglio, creatura morta, chi tocca è a 0 PV)
export function tokenTapMode(target, me, myUid) {
  if (!target || !me || !(me.hpCurrent > 0) || target.ownerUid === myUid && target.type !== 'creature') return null;
  if (target.type !== 'creature') return 'heal';
  if (!(target.hpCurrent > 0)) return null;
  return target.faction === 'good' ? 'heal' : 'damage';
}

// Annuncio vocale del cambio di turno: "È il tuo turno" a chi lo riceve, altrimenti "Tocca a X". Vuoto senza turno.
export function turnAnnouncement(name, isMine) {
  if (isMine) return 'È il tuo turno';
  return name ? `Tocca a ${name}` : '';
}
