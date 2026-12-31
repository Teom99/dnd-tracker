import * as GridUI from '../ui/GridUI.js';
import { state, shownAs } from '../utils/state.js';
import { playerColor } from '../utils/presence.js';
import { myDiceColor } from './dice.js';
import { findSameTrajectory, trajectoriesToDrop } from './trajectory.js';
import { listAreas, areasToDrop } from './areas.js';
import { esc }     from '../views/core.js';
import { icon }    from '../ui/icons.js';
import { attr }    from '../utils/sanitize.js';
import * as CombatChrome from '../ui/CombatChrome.js';
import * as UI from '../ui/UI.js';
import { readDensity, tokenTapMode } from './combatChrome.js';
import { sessionGate } from './renderGate.js';
import { readBuild, brushFrom, historyUpdates } from './mapBuild.js';
import { revealFog } from '../views/fog.js';
import { fogView, listable } from './fog.js';
import { tokenMark } from './mapScene.js';

// ─── Undo/redo di disegno e costruzione (locale a questo client, non condiviso
// e non persistito — si perde al reload, come il resto dello stato locale
// della griglia). Due pile separate, una per strumento; ogni voce è una
// pennellata intera fatta DA QUESTO giocatore.
const UNDO_LIMIT = 50;

function history(undoId, redoId, write) {
  let done = [], undone = [];
  const buttons = () => {
    const u = document.getElementById(undoId), r = document.getElementById(redoId);
    if (u) u.disabled = !done.length;
    if (r) r.disabled = !undone.length;
  };
  const step = async (from, to, side) => {
    const entry = from().pop();
    if (!entry) return;
    to().push(entry);
    buttons();   // subito: senza rete la scrittura resta in attesa
    await write(entry, side);
  };
  return {
    refresh: buttons,
    record(entry) {
      done.push(entry);
      if (done.length > UNDO_LIMIT) done.shift();
      undone = []; // una nuova azione invalida i redo pendenti
      buttons();
    },
    undo: () => step(() => done, () => undone, 'before'),
    redo: () => step(() => undone, () => done, 'after'),
    clear() { done = []; undone = []; buttons(); },
  };
}

const paintHistory = history('btn-draw-undo', 'btn-draw-redo',
  (entry, side) => state.session.setPaintMap(Object.fromEntries(entry.map((c) => [c.key, c[side]]))));
const buildHistory = history('btn-build-undo', 'btn-build-redo', (entry, side) => {
  const updates = historyUpdates(entry, side, state.snapshot);
  if (!Object.keys(updates).length) return;
  const done = state.session.buildCells(updates);
  revealFog();
  return done;
});

// All'uscita dalla sessione (evento di exitToHome): l'annulla di una sessione non deve scrivere nella successiva
document.addEventListener('dnd:reset-draw-history', () => { paintHistory.clear(); buildHistory.clear(); });

function recordPaintChange(changes) {
  if (changes?.length) paintHistory.record(changes);
}

export const undoPaint = () => paintHistory.undo();
export const redoPaint = () => paintHistory.redo();
export const undoBuild = () => buildHistory.undo();
export const redoBuild = () => buildHistory.redo();

// La nebbia vale per i giocatori, e per il master solo con "Guarda come i giocatori"
const veil = () => (!state.session.isMaster || state.fogPreview ? fogView(state.snapshot) : null);

// Ridisegna la mappa dall'ultimo snapshot (fuori dal listener di sessione)
export function rerenderGridFromSnapshot() {
  const data = state.snapshot;
  if (!data) return;
  renderGrid(data.grid || {}, data.combatants || {}, data.currentTurnId ?? null, state.tracker.sortedCombatants(data.combatants), data.gridConfig || null, data.walls || {});
}

export function renderGrid(gridPos, combatants, currentTurnId, sortedCombatants, gridConfig, walls) {
  sessionGate.forget('grid');   // disegno fuori dal listener: il prossimo snapshot non si salta
  const container = document.getElementById('grid-container');
  if (!container) return;

  // Registra il callback usato da zoom e ResizeObserver
  GridUI.setReRenderCallback(rerenderGridFromSnapshot);

  const comb = combatants || {};
  const myOwnedIds = new Set(
    state.myUid
      ? Object.entries(comb).filter(([, c]) => c.ownerUid === state.myUid).map(([id]) => id)
      : []
  );

  const reRender = () => {
    rerenderGridFromSnapshot();
  };

  const selectToken = (id) => {
    // Finestra Attacca/Cura aperta dalla barra: il segnalino diventa (o smette di essere) un bersaglio
    if (id && UI.isDockActionOpen()) { UI.toggleDockTarget(id); return; }
    state.selectedGridTokenId = id;
    reRender();
  };

  // Tocco sulla mappa (tapped = segnalino toccato): per un giocatore, su un altro apre Attacca/Cura
  const tapToken = (id, tapped) => {
    const mode = !isMaster && tapped && state.ui.tool === 'move' && !UI.isDockActionOpen()
      ? tokenTapMode(comb[tapped], comb[state.myCombatantId], state.myUid) : null;
    if (mode) document.dispatchEvent(new CustomEvent('dnd:token-target', { detail: { id: tapped, mode } }));
    else selectToken(id);
  };

  // Tabella iniziativa: per il master seleziona il soggetto del dock (nessun
  // movimento sulla griglia); per il player resta la selezione/movimento griglia.
  const isMaster = state.session.isMaster;
  const fog = veil();
  const shownPos = fog ? Object.fromEntries(Object.entries(gridPos || {}).filter(([id]) => !fog.offMap.has(id))) : gridPos;

  GridUI.renderInitiativeList(
    document.getElementById('grid-initiative-list'),
    listable(state.snapshot, sortedCombatants, !veil()),
    shownPos,   // la distanza direbbe dov'è una creatura fuori vista
    state.myCombatantId,
    isMaster ? state.selectedDockId : state.selectedGridTokenId,
    currentTurnId,
    isMaster,
    (id) => {
      if (UI.isDockActionOpen()) { UI.toggleDockTarget(id); return; }
      // Un tocco sceglie la riga (master: soggetto del dock; giocatore: selezione/movimento) e apre il dettaglio, uno sulla
      // riga già aperta chiude. Scelta ma chiusa (il turno è passato a lei, o si è chiuso con la X): si apre.
      const chosen = isMaster ? state.selectedDockId : state.selectedGridTokenId;
      const close  = id === chosen && state.ui.drawer === 'detail' && state.ui.detailId === id;
      if (isMaster) document.dispatchEvent(new CustomEvent('dnd:dock-select', { detail: { id: close ? null : id } }));
      else selectToken(close ? null : id);
      CombatChrome.set(close ? { drawer: null, detailId: null } : { drawer: 'detail', detailId: id });
    },
    comb,
    {
      density:      readDensity(),
      myUid:        state.myUid,
      masterUid:    state.session.masterUid,
      acMap:        state.acMap,
    }
  );

  const torches = document.getElementById('toggle-auto-torches');   // qui: segue anche chi lo cambia da un altro dispositivo
  if (torches) torches.checked = state.snapshot?.autoTorches !== false;

  GridUI.renderGrid(
    container,
    gridPos,
    combatants,
    state.myCombatantId,
    myOwnedIds,
    state.session.isMaster,
    state.selectedGridTokenId,
    currentTurnId,
    gridConfig,
    walls,
    state.gridEditMode,
    tapToken,
    (id, col, row) => {
      const done = state.session.setGridPosition(id, col, row);
      revealFog();   // la scrittura è già nello snapshot: non si aspetta il server
      return done;
    },
    {
      brush: brushFrom(state.build),
      build: (updates) => { const done = state.session.buildCells(updates); revealFog(); return done; },
      fog,
      blocked: () => UI.showNotification('Qualcosa blocca il passaggio', 'info', 'lock'),
      buildEnd: (changes) => buildHistory.record(changes),
      setDoor: state.ui.tool === 'move' ? (key, value) => state.session.setDoor(key, value).then(revealFog) : null,
    },
    listAreas(state.snapshot),
    state.templatePlacingShape,
    state.templateOrigin,
    (col, row) => { state.templateOrigin = { col, row }; reRender(); document.dispatchEvent(new CustomEvent('dnd:grid-mode-changed')); },
    commitArea,
    state.snapshot?.paint ?? {},
    state.drawMode,
    state.drawColor,
    (cellKey, color) => state.session.setPaintCell(cellKey, color),
    (col, row) => {
      if (!state.myUid) return;
      // Scritture non awaited (girano a ogni movimento del mouse): il .catch
      // evita che un eventuale permission-denied — es. la regola "presence"
      // non ancora applicata in Console — riempia la console di unhandled
      // rejection. I cursori sono puramente estetici: se non si possono
      // scrivere, si perdono in silenzio senza toccare il resto.
      if (col === null) {
        state.session.clearCursorPosition(state.myUid).catch(() => {});
        return;
      }
      state.session.setCursorPosition(state.myUid, col, row, shownAs(),
        myDiceColor(state.snapshot?.diceColors, state.myUid) || playerColor(state.myUid)).catch(() => {});
    },
    state.drawTool,
    (cellKeys, color) => state.session.setPaintCells(cellKeys, color),
    state.drawSize,
    state.drawShape,
    (changes) => recordPaintChange(changes),
    state.drawFill,
    state.snapshot?.trajectories ?? {},
    state.trajectoryFrom,
    state.ui.tool === 'traj',
    (pick) => {
      // Primo tocco: chi attacca (serve un segnalino). Secondo: il bersaglio, segnalino o casella.
      if (!state.trajectoryFrom) {
        if (pick.tokenId) { state.trajectoryFrom = pick.tokenId; reRender(); document.dispatchEvent(new CustomEvent('dnd:grid-mode-changed')); }
        return;
      }
      if (pick.tokenId === state.trajectoryFrom) {          // ritocco sul punto di partenza: annulla
        state.trajectoryFrom = null; reRender(); document.dispatchEvent(new CustomEvent('dnd:grid-mode-changed'));
        return;
      }
      const data = { fromId: state.trajectoryFrom };
      if (pick.tokenId) data.toId = pick.tokenId; else { data.toCol = pick.col; data.toRow = pick.row; }
      const all = state.snapshot?.trajectories;
      if (!findSameTrajectory(all, state.myUid, data)) {   // la stessa freccia due volte non si raddoppia
        state.session.addTrajectory(state.myUid, data, trajectoriesToDrop(all, state.myUid));
      }
      state.trajectoryFrom = null;
      reRender();
      document.dispatchEvent(new CustomEvent('dnd:grid-mode-changed'));
    },
    state.templatePreset,
    state.effects,
    readBuild(state.snapshot)
  );
  renderTokenBar(gridPos, combatants);
  updateTokenSizeControl(combatants);
  paintHistory.refresh();
  buildHistory.refresh();
}

// Conferma di un'area (clic sulla mappa, o emanazione di una creatura centrata sul suo segnalino).
// Area di un'azione della barra: si esce dal piazzamento e si apre Attacca con chi è dentro.
export function commitArea(shape, originCol, originRow, size, angleDeg) {
  const mine = { shape, originCol, originRow, size, angleDeg };
  state.session.addArea(state.myUid, mine, areasToDrop(listAreas(state.snapshot), state.myUid));
  const pending = state.pendingAreaAction;
  // La forma resta selezionata: si può piazzare subito un'altra area (Annulla o un'altra forma per cambiare).
  // Quella di un'azione della barra invece è una sola.
  state.templateOrigin = null;
  if (pending) { state.pendingAreaAction = null; state.templatePreset = null; state.templatePlacingShape = null; }
  rerenderGridFromSnapshot();
  // La guida a passi e i bottoni dell'area si riallineano subito (il listener di sessione
  // scatta prima che queste righe azzerino lo stato)
  document.dispatchEvent(new CustomEvent('dnd:grid-mode-changed'));
  if (!pending) return;
  const cfg = state.snapshot?.gridConfig;
  const off = veil()?.offMap;   // fuori vista non si preseleziona (né si nomina)
  const targets = GridUI.combatantsInArea(mine, state.snapshot?.grid, state.snapshot?.combatants, cfg?.cols, cfg?.rows)
    .filter((id) => !off?.has(id));
  document.dispatchEvent(new CustomEvent('dnd:area-placed', { detail: { item: pending, targets } }));   // per ultimo: la finestra si mette sopra la barra già tornata
}

// Attiva/disattiva la modalità di piazzamento di un template ad area.
// Ricliccare la stessa forma annulla il piazzamento in corso.
export function toggleTemplatePlacement(shape) {
  state.templatePlacingShape = state.templatePlacingShape === shape ? null : shape;
  state.templateOrigin       = null;
  state.gridEditMode         = false; // mutuamente esclusivo con modifica muri e disegno
  state.drawMode             = false;
  rerenderGridFromSnapshot();
}

// Attiva/disattiva la modalità "disegna sulla mappa" (chiunque). Mutuamente
// esclusiva con modifica muri e piazzamento template.
export function toggleDrawMode() {
  state.drawMode = !state.drawMode;
  if (state.drawMode) {
    state.gridEditMode         = false;
    state.templatePlacingShape = null;
    state.templateOrigin       = null;
  }
  rerenderGridFromSnapshot();
}

export function setDrawColor(color) {
  state.drawColor = color; // null = gomma
  rerenderGridFromSnapshot();
}

export function clearPaint() {
  const current = state.snapshot?.paint || {};
  const changes = Object.keys(current).map(key => ({ key, before: current[key], after: null }));
  if (changes.length) recordPaintChange(changes);
  state.session.clearPaint();
}

// Seleziona lo strumento di disegno (secchiello o forma rect/square/circle);
// riselezionare quello attivo torna al pennello. Resta dentro la modalità
// disegno già attiva; non tocca drawMode/gridEditMode/template.
export function setDrawTool(tool) {
  state.drawTool = state.drawTool === tool ? 'brush' : tool;
  rerenderGridFromSnapshot();
}

// Alterna contorno/pieno per le forme. Il contorno usa drawSize come spessore.
export function toggleDrawFill() {
  state.drawFill = state.drawFill === 'filled' ? 'outline' : 'filled';
  rerenderGridFromSnapshot();
}

// Imposta il lato (1-4) del blocco N×N di pennello/gomma. Ignorato dal secchiello
// (il flood fill non ha una "dimensione").
export function setDrawSize(size) {
  state.drawSize = Math.max(1, Math.min(4, parseInt(size, 10) || 1));
  rerenderGridFromSnapshot();
}

// Imposta la forma (quadrato/rotondo) del blocco pennello/gomma. Ignorata dal
// secchiello.
export function setDrawShape(shape) {
  state.drawShape = shape === 'round' ? 'round' : 'square';
  rerenderGridFromSnapshot();
}

// Riflette la taglia del token selezionato sul controllo del master.
// Chiamata a ogni render (snapshot e cambi di selezione locali) per aggiornare subito.
function updateTokenSizeControl(combatants) {
  if (!state.session.isMaster) return;
  const sizeSel = document.getElementById('select-token-size');
  if (!sizeSel) return;
  const sel = state.selectedGridTokenId;
  const selComb = sel ? (combatants || {})[sel] : null;
  sizeSel.disabled = !selComb;
  if (selComb) sizeSel.value = selComb.size || 'medium';
}

export function renderTokenBar(gridPos, combatants) {
  const bar = document.getElementById('grid-token-bar');
  if (!bar) return;
  const pos  = gridPos   || {};
  const comb = combatants || {};

  const myOwnedIds = new Set(
    state.myUid
      ? Object.entries(comb).filter(([, c]) => c.ownerUid === state.myUid).map(([id]) => id)
      : []
  );

  // Il master vede tutti i segnalini (creature e giocatori), così può anche
  // togliere dalla mappa quelli dei giocatori; i giocatori solo i propri.
  const hidden = veil()?.hidden;
  const entries = Object.entries(comb).filter(([id]) => {
    if (hidden?.has(id)) return false;
    if (state.session.isMaster) return true;
    return myOwnedIds.has(id);
  });

  if (entries.length === 0) { bar.replaceChildren(); return; }

  bar.innerHTML = entries.map(([id, c]) => {
    const placed   = pos[id] != null;
    const selected = id === state.selectedGridTokenId;
    const ko       = c.hpCurrent === 0;
    const player   = c.type === 'player';
    return `<button
      class="grid-token-chip${selected ? ' selected' : ''}${ko ? ' ko' : ''}${player ? ' is-player' : ''}"
      data-token-id="${attr(id)}"
      title="${esc(c.name || '?')} — ${placed ? 'rimuovi dalla griglia' : 'posiziona sulla griglia'}"
    >${esc(tokenMark(c.name, 2))}${ko ? ' ' + icon('skull', { size: 13 }) : ''}${placed ? '' : ' +'}</button>`;
  }).join('');

  bar.onclick = (e) => {
    const btn = e.target.closest('[data-token-id]');
    if (!btn) return;
    const id = btn.dataset.tokenId;
    if (pos[id] != null) {
      if (state.selectedGridTokenId === id) state.selectedGridTokenId = null;
      state.session.clearGridPosition(id);
      return;
    }
    state.selectedGridTokenId = state.selectedGridTokenId === id ? null : id;
    rerenderGridFromSnapshot();
  };
}
