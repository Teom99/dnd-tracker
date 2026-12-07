import * as CombatChrome from '../ui/CombatChrome.js';
import { Combatant }    from '../data/Combatant.js';
import { CombatTracker } from '../logic/CombatTracker.js';
import * as UI           from '../ui/UI.js';
import { closeAllSheets } from '../ui/dialogs.js';
import * as GridUI       from '../ui/GridUI.js';
import * as DiceUI       from '../ui/DiceUI.js';
import * as NotesPop     from '../ui/NotesPop.js';
import * as ActionPicker from '../ui/ActionPicker.js';
import * as SpellBookUI  from '../ui/SpellBookUI.js';
import * as BestiaryUI   from '../ui/BestiaryUI.js';
import * as ActionBarUI  from '../ui/ActionBarUI.js';
import { state }         from '../utils/state.js';
import { conditionLogMessage } from '../logic/conditionLog.js';
import { ROMAN }         from '../logic/actionLink.js';
import { undoTurn }      from '../logic/turnUse.js';

export function initCombatManagers(code) {
  state.combatantManager = new Combatant(state.db, code);
  state.tracker          = new CombatTracker(state.session);
}

// Stacca tutti i listener Firebase della sessione corrente. In tutto il
// progetto non esisteva un solo off(): _startListening era raggiungibile da
// quattro punti (crea / entra / rientra dalla lista / restore all'avvio) e
// ogni passaggio registrava un listener in più sullo stesso nodo — la pipeline
// di render girava N volte per snapshot e le notifiche arrivavano duplicate.
export function detachSessionListeners() {
  for (const off of state._sessionUnsubs) {
    try { off?.(); } catch { /* già staccato */ }
  }
  state._sessionUnsubs = [];
}

export function exitToHome(errorMessage) {
  NotesPop.flush();   // prima di staccare la scheda: l'ultimo pezzo scritto non va perso
  closeAllSheets();
  ActionPicker.close();
  SpellBookUI.close({ force: true });
  BestiaryUI.close();
  document.dispatchEvent(new CustomEvent('dnd:reset-draw-history'));   // la pila undo vive in logic/grid.js (niente import circolare)
  state.gridEditMode = false;
  state.drawMode     = false;
  state.shipPanelOpen = false;
  document.querySelector('.combat-shell')?.classList.remove('hidden');
  document.getElementById('ship-panel')?.classList.add('hidden');
  detachSessionListeners();
  state.customSpells    = {};
  localStorage.removeItem('dnd_session_code');
  localStorage.removeItem('dnd_combatant_id');
  state.myCombatantId          = null;
  state.myUid                  = null;
  state.myCurrentCharId        = null;
  state.snapshot               = null;
  state.sheetData              = null;
  state.acMap                  = {};
  state.lastKnownHp            = null;
  state.lastHpAction           = null;
  refreshUndoHpButton();
  state.selectedCreatureCharId = null;
  state.selectedCreatureAvatar = null;
  state.sheetReturnView        = 'view-combat';
  state.selectedGridTokenId    = null;
  // Stato locale che prima sopravviveva all'uscita e si portava dietro nella
  // sessione successiva: seenLogIds faceva saltare i popup delle nuove voci,
  // e le selezioni/template puntavano a id della sessione precedente.
  state.seenLogIds             = null;
  state.selectedDockId         = null;
  state.templatePlacingShape   = null;
  state.templateOrigin         = null;
  state.trajectoryFrom         = null;
  CombatChrome.reset();
  ActionBarUI.clear(document.getElementById('action-bar'));
  const gridContainer = document.getElementById('grid-container');
  if (gridContainer) gridContainer.innerHTML = '';
  GridUI.clearCursors();
  DiceUI.stop();   // il palco sta su <body>: un tiro in volo non deve finire sulla home
  DiceUI.setColors({}, null);
  setJoinBusy(false);
  UI.resetScene();
  document.querySelectorAll('.btn-rejoin').forEach(b => { b.disabled = false; });
  document.body.classList.remove('in-combat', 'has-sheet', 'sheet-only');
  UI.showView('view-home');
  document.dispatchEvent(new CustomEvent('dnd:home-refresh'));   // l'elenco "Riprendi" va riletto: ora include la sessione appena lasciata
  if (errorMessage) UI.showError(errorMessage);
}

// Bottone di ingresso della home: il testo sta in .lbl per non perdere l'icona.
export function setJoinBusy(busy) {
  const btn = document.getElementById('btn-join-submit');
  if (!btn) return;
  btn.disabled = busy;
  const lbl = btn.querySelector('.lbl');
  if (lbl) lbl.textContent = busy ? 'Caricamento…' : 'Varca la soglia';
}

export function esc(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function openConditionModal(combatantId, conditionsObj) {
  const active = conditionsObj ? Object.keys(conditionsObj) : [];
  UI.renderConditionModal(
    combatantId,
    active,
    async (id, cond) => {
      const added = await state.combatantManager.toggleCondition(id, cond);
      if (added === null) return;
      // Chiunque cambia le condizioni di chiunque: il diario dice chi ha cambiato cosa (scritto qui, nell'azione,
      // mai nel listener). Il colore lo mette chi disegna il diario, dal nome della condizione.
      const actor  = state.session?.isMaster ? 'Il master' : (state.snapshot?.combatants?.[state.myCombatantId]?.name ?? 'Qualcuno');
      const target = state.snapshot?.combatants?.[id]?.name ?? 'qualcuno';
      await state.session.addLogEvent(conditionLogMessage({ actor, target, condition: cond, added }), 'condition', { actor, target, condition: cond });
    }
  );
}

export async function removeCombatant(id) {
  await state.session.clearGridPosition(id);
  await state.combatantManager.remove(id);
  // Le traiettorie che partivano da lui o lo avevano per bersaglio non hanno più senso
  const linked = Object.entries(state.snapshot?.trajectories ?? {})
    .filter(([, t]) => t?.fromId === id || t?.toId === id).map(([k]) => k);
  await state.session.clearTrajectories(linked);
}

export function closeConditionModal() {
  document.getElementById('condition-modal').classList.add('hidden');
}

// ── Annulla ultimo danno/cura ──────────────────────────────────────────────
// Locale a ciascun client (come l'undo del disegno): si annulla solo l'ultima applicazione fatta da
// sé, su tutti i bersagli che aveva colpito. L'annullamento è relativo (applyHpRevert): restituisce
// il cambio reale e lascia intatti i colpi che altri hanno dato dopo. Un solo livello, niente redo.

function _hpActionSummary(a) {
  const names = a.entries.map(e => e.name).join(', ');
  const slot  = a.slot ? ` · slot di livello ${ROMAN[a.slot.level - 1]}` : '';
  if (!a.entries.length) return `slot di livello ${ROMAN[a.slot.level - 1]}`;
  return `${Math.abs(a.delta)} ${a.delta < 0 ? 'danni a' : 'PF di cura a'} ${names}${slot}`;
}

export function rememberHpAction(action) {
  state.lastHpAction = (action?.entries?.length || action?.slot) ? action : null;
  refreshUndoHpButton();
  if (!state.lastHpAction) return;
  UI.showNotification(`Applicati ${_hpActionSummary(state.lastHpAction)}`, state.lastHpAction.delta < 0 ? 'damage' : 'heal',
    state.lastHpAction.delta < 0 ? 'sword' : 'heal',
    { action: { label: 'Annulla', onClick: undoLastHpAction }, duration: 8000 });
}

export function refreshUndoHpButton() {
  const btn = document.getElementById('btn-undo-hp');
  if (!btn) return;
  const a = state.lastHpAction;
  btn.classList.toggle('hidden', !a);
  btn.title = a ? `Annulla: ${_hpActionSummary(a)}` : '';
}

let _undoing = false;
export async function undoLastHpAction() {
  const a = state.lastHpAction;
  if (!a || _undoing || !state.combatantManager) return;
  _undoing = true;
  state.lastHpAction = null;   // subito: un secondo clic (toast + menu) non annulla due volte
  refreshUndoHpButton();
  try {
    if (a.turn) await state.combatantManager.setTurnUse(a.turn.combatantId, (raw) => undoTurn(raw, a.turn.spent));
    const done = [];
    for (const e of a.entries) {
      if (await state.combatantManager.revertHp(e.id, e.change)) done.push(e.name);
    }
    // Lo slot torna solo se la scheda aperta è ancora quella che lo ha speso
    let slotBack = false;
    if (a.slot && state.sheet && state.myCurrentCharId === a.slot.charId) {
      slotBack = await state.sheet.useSpellSlot(a.slot.level, -1);
    }
    const slotTxt = slotBack ? ` e restituito lo slot di livello ${ROMAN[a.slot.level - 1]}` : '';
    if (!done.length && !slotBack) { UI.showNotification('Niente da annullare: i bersagli non sono più in sessione.', 'info', 'undo'); return; }
    const what = a.delta < 0 ? 'il danno' : 'la cura';
    const onWho = done.length ? ` su ${done.join(', ')}` : '';
    await state.session.addLogEvent(`${a.actorName} ha annullato ${what}${onWho}${slotTxt}`, 'undo', { actor: a.actorName });
    UI.showNotification(`Annullato: ${what}${onWho}${slotTxt}`, 'info', 'undo');
  } catch (err) {
    state.lastHpAction = a;   // non è andato: si può riprovare
    refreshUndoHpButton();
    UI.showError('Annullamento non riuscito: ' + (err?.message ?? err), 'error-message-combat');
  } finally {
    _undoing = false;
  }
}

// ── Turno successivo ───────────────────────────────────────────────────────
// Chiunque nella sessione può far avanzare il turno, anche se non è il suo: dal bottone in topbar
// ("Turno successivo") o da "Fine turno" del dock/card. La transazione (nextTurnAtomic con il turno
// atteso) impedisce di avanzare due volte se due persone cliccano insieme: vince il primo, l'altro non fa nulla.
export async function advanceTurn() {
  if (!state.snapshot || !state.tracker) return false;
  const sorted = state.tracker.sortedCombatants(state.snapshot.combatants);
  const active = sorted.filter(c => c.hpCurrent > 0 || c.type === 'player');
  if (active.length === 0) return false;
  const currentId  = state.snapshot.currentTurnId ?? null;
  const currentIdx = active.findIndex(c => c.id === currentId);
  const nextActive = currentIdx === -1 ? active[0] : active[(currentIdx + 1) % active.length];
  const advanced = await state.tracker.nextTurn(sorted, currentId);
  if (advanced && nextActive) {
    await state.combatantManager?.setTurnUse(nextActive.id, () => null);   // nuovo turno: segnalini pieni
    await state.session.addLogEvent(`È il turno di ${nextActive.name}!`, 'turn', { actor: nextActive.name });
  }
  return advanced;
}

// Turno precedente: chiunque, come advanceTurn. Utile se qualcuno ha passato il turno per sbaglio.
export async function previousTurn() {
  if (!state.snapshot || !state.tracker) return false;
  const sorted = state.tracker.sortedCombatants(state.snapshot.combatants);
  const active = sorted.filter(c => c.hpCurrent > 0 || c.type === 'player');
  const currentId  = state.snapshot.currentTurnId ?? null;
  const currentIdx = active.findIndex(c => c.id === currentId);
  if (currentIdx === -1) return false;
  if (currentIdx === 0 && (state.snapshot.round ?? 1) <= 1) {
    UI.showNotification('Si è già al primo turno del combattimento.', 'info', 'back');
    return false;
  }
  const prev = active[(currentIdx - 1 + active.length) % active.length];
  const went = await state.tracker.prevTurn(sorted, currentId);
  if (went && prev) {
    await state.session.addLogEvent(`Si torna al turno di ${prev.name}`, 'turn', { actor: prev.name });
  }
  return went;
}

// "Il mio turno": il giocatore porta il turno sul proprio personaggio (il round non cambia).
export async function takeMyTurn() {
  const myId = state.myCombatantId;
  if (!state.snapshot || !state.tracker || !myId) return false;
  const me = state.snapshot.combatants?.[myId];
  if (!me) return false;
  const currentId = state.snapshot.currentTurnId ?? null;
  if (currentId === myId) return false;
  const sorted = state.tracker.sortedCombatants(state.snapshot.combatants);
  const went = await state.tracker.jumpTo(sorted, myId, currentId);
  if (went) await state.combatantManager?.setTurnUse(myId, () => null);
  if (went) await state.session.addLogEvent(`${me.name} prende il turno`, 'turn', { actor: me.name });
  return went;
}

// Il bottone si vede solo a un giocatore con un personaggio in sessione, e non quando il turno è già suo
export function refreshMyTurnButton() {
  const btn = document.getElementById('btn-my-turn');
  if (!btn) return;
  const myId = state.myCombatantId;
  const show = !!myId && !state.session?.isMaster && !!state.snapshot?.combatants?.[myId]
    && state.snapshot?.currentTurnId !== myId;
  btn.hidden = !show;
}
