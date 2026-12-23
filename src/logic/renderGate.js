// Cancelli dei renderer del listener di sessione (puro, nessun DOM): un renderer si salta se i dati
// che legge sono gli stessi dell'ultimo disegno. Solo dentro _onSessionData; ogni altro percorso
// (clic, eventi dnd:*, scheda) disegna senza condizioni e chiama forget(), così il prossimo
// snapshot ridisegna comunque. Test in test/renderGate.html.

import { fogView } from './fog.js';

// Sottoalberi dello snapshot letti da ciascun renderer (inventario del design della tappa 4, §1)
export const RENDER_DEPS = {
  logs:  ['logs'],
  // customSpells: dettaglio dell'azione dichiarata (updateActionDetail → allSpells)
  // hidden è calcolato (fog.js): chi è mai visto cambia anche muovendo un eroe o aprendo una porta
  lists: ['combatants', 'currentTurnId', 'progressionMode', 'xp', 'levelUpGranted', 'effects', 'masterUid', 'customSpells', 'hidden'],
  grid:  ['grid', 'combatants', 'currentTurnId', 'gridConfig', 'walls', 'paint', 'templates', 'template',
          'trajectories', 'effects', 'masterUid', 'floors', 'wallMat', 'doors', 'props', 'autoTorches',
          'fog', 'explored', 'seen'],
  // dock del giocatore / del master e barra azioni (customSpells: incantesimi della barra, via allSpells);
  // dei combattenti legge solo il proprio e il soggetto del master: vedi COMBATANT_PICKS
  dock:  ['currentTurnId', 'progressionMode', 'xp', 'levelUpGranted', 'masterUid', 'customSpells'],
};

// Combattenti letti singolarmente (id presi dallo stato locale): un cambio degli altri non apre il cancello
export const COMBATANT_PICKS = {
  logs: [], lists: [], grid: [],
  dock: ['myCombatantId', 'selectedDockId'],
};

// Stato locale letto (percorsi in `state`), confrontato per valore
export const LOCAL_DEPS = {
  logs:  [],
  lists: ['selectedDockId', 'myCombatantId', 'myCurrentCharId', 'myUid', 'acMap',
          'session.isMaster', 'session.masterUid', 'fogPreview'],
  grid:  ['selectedGridTokenId', 'selectedDockId', 'myCombatantId', 'myUid', 'acMap',
          'session.isMaster', 'session.masterUid', 'ui.tool',
          'gridEditMode', 'build', 'drawMode', 'drawColor', 'drawTool', 'drawSize', 'drawShape', 'drawFill',
          'templatePlacingShape', 'templateOrigin', 'templatePreset', 'trajectoryFrom', 'fogPreview'],
  dock:  ['selectedDockId', 'myCombatantId', 'myCurrentCharId', 'myUid', 'session.isMaster', 'session.masterUid', 'ui.barTab'],
};

// Stato locale sostituito a ogni cambio (oggetto nuovo a ogni snapshot della scheda): per riferimento
export const REF_DEPS = {
  logs:  [],
  lists: ['sheetData', 'sheet'],
  grid:  ['sheetData'],
  dock:  ['sheetData', 'sheet'],
};

const at = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);

// Diario: conta + chiave più recente (push-id crescenti) invece dell'intero JSON; le voci non si modificano, si aggiungono o si cancellano
function logsKey(logs) {
  const ks = logs ? Object.keys(logs) : [];
  return ks.length ? [ks.length, ks.reduce((m, k) => (k > m ? k : m))] : null;
}

// Chiave del renderer `name`; `extra` = valori che non stanno in `state` (es. readDensity())
export function gateKey(name, data, st, extra = []) {
  return {
    values: [...(RENDER_DEPS[name] ?? []).map(k => k === 'logs' ? logsKey(data?.logs)
               : k === 'hidden' ? [...(fogView(data)?.hidden ?? [])] : (data?.[k] ?? null)),
             ...(COMBATANT_PICKS[name] ?? []).map(p => data?.combatants?.[at(st, p)] ?? null),
             ...(LOCAL_DEPS[name] ?? []).map(p => at(st, p) ?? null), ...extra],
    refs:   (REF_DEPS[name] ?? []).map(p => at(st, p)),
  };
}

export function makeGate() {
  let last = new Map();
  return {
    // Esegue fn se la chiave è nuova o cambiata; la memoria si aggiorna DOPO fn (un forget()
    // chiamato dal renderer stesso non conta, un'eccezione lascia la memoria vuota).
    run(name, key, fn) {
      const json = JSON.stringify(key.values);
      const prev = last.get(name);
      if (prev && prev.json === json && prev.refs.length === key.refs.length
          && prev.refs.every((r, i) => r === key.refs[i])) return false;
      last.delete(name);   // un renderer che lancia non lascia una chiave vecchia
      fn();
      last.set(name, { json, refs: key.refs });
      return true;
    },
    forget(name) { last.delete(name); },
    reset() { last = new Map(); },
  };
}

// Istanza della partita: azzerata in _startListening, exitToHome e all'arrivo di dati caricati dopo
export const sessionGate = makeGate();
