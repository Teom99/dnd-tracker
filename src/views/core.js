import { nameFor, shownName, fogView } from '../logic/fog.js';
import * as CombatChrome from '../ui/CombatChrome.js';
import { revealFog, seesAll } from './fog.js';
import { Combatant }    from '../data/Combatant.js';
import { CombatTracker } from '../logic/CombatTracker.js';
import * as UI           from '../ui/UI.js';
import { closeAllSheets } from '../ui/dialogs.js';
import { VEILS } from '../ui/veilFocus.js';
import * as GridUI       from '../ui/GridUI.js';
import * as DiceUI       from '../ui/DiceUI.js';
import * as WhisperUI    from '../ui/WhisperUI.js';
import * as NotesPop     from '../ui/NotesPop.js';
import * as ActionPicker from '../ui/ActionPicker.js';
import { spellBookUI, bestiaryUI, plotGraphUI, map3dUI } from '../utils/lazy.js';
import * as ActionBarUI  from '../ui/ActionBarUI.js';
import { state, defaultBuild } from '../utils/state.js';
import { conditionLogMessage } from '../logic/conditionLog.js';
import { ROMAN }         from '../logic/actionLink.js';
import { undoTurn, spendTurn, turnChanged } from '../logic/turnUse.js';
import { attacksPerAction } from '../logic/actionCatalog.js';
import { sessionGate } from '../logic/renderGate.js';
import { attr } from '../utils/sanitize.js';
export { attr as esc };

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
  document.activeElement?.blur?.();   // un campo della scheda ancora in uso si salva uscendone
  document.dispatchEvent(new CustomEvent('dnd:session-leaving'));   // app.js: salva ciò che è in attesa finché il codice è ancora questo
  sessionGate.reset();   // il DOM della partita si svuota: al rientro tutto si ridisegna
  NotesPop.flush();   // prima di staccare la scheda: l'ultimo pezzo scritto non va perso
  closeAllSheets();
  ActionPicker.close();
  for (const id of Object.keys(VEILS)) document.getElementById(id)?.classList.add('hidden');   // un velo aperto terrebbe inert la home
  UI.closeDockAction();   // la finestra docked non ha velo: resterebbe sopra la home e "aperta" nella sessione dopo
  spellBookUI.loaded()?.close({ force: true });   // mai caricati = niente da chiudere
  bestiaryUI.loaded()?.close();
  plotGraphUI.loaded()?.close();   // stacca anche il listener del grafo
  map3dUI.loaded()?.dispose();
  document.dispatchEvent(new CustomEvent('dnd:reset-draw-history'));   // la pila undo vive in logic/grid.js (niente import circolare)
  state.gridEditMode = false;
  state.fogPreview   = false;
  state.drawMode     = false;
  state.build        = defaultBuild();
  state.shipPanelOpen = false;
  document.querySelector('.combat-shell')?.classList.remove('hidden');
  document.getElementById('ship-panel')?.classList.add('hidden');
  detachSessionListeners();
  // Anche la scheda: il suo listener restava attivo in home e, da master, le azioni trovavano la scheda di prima
  try { state._sheetUnsub?.(); } catch { /* già staccato */ }
  state._sheetUnsub     = null;
  state.sheet           = null;
  state.customSpells    = {};
  state.effects         = [];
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
  state.templatePreset         = null;
  state.pendingAreaAction      = null;
  state.trajectoryFrom         = null;
  CombatChrome.reset();
  ActionBarUI.clear(document.getElementById('action-bar'));
  const gridContainer = document.getElementById('grid-container');
  if (gridContainer) gridContainer.replaceChildren();
  GridUI.clearCursors();
  GridUI.resetGround();
  WhisperUI.clear();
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
      const actor  = state.session?.isMaster ? 'Il master' : (nameFor(state.snapshot, state.myCombatantId) || 'Qualcuno');
      const target = nameFor(state.snapshot, id) || 'qualcuno';
      await state.session.addLogEvent(conditionLogMessage({ actor, target, condition: cond, added }), 'condition', { actor, target, condition: cond });
    }
  );
}

export async function removeCombatant(id) {
  await state.session.clearGridPosition(id);
  await state.combatantManager.remove(id);
  revealFog();
  try { await state.session.dropCombatantEffects(id); } catch (err) { console.warn('effetti non aggiornati', err); }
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
  const extra = [a.slot && `slot di livello ${ROMAN[a.slot.level - 1]}`, a.item && `1 ${a.item.name}`,
    a.stat && `un uso di ${a.stat.label}`, a.effectId && 'effetto attivo'].filter(Boolean).join(' · ');
  if (!a.entries.length) return extra || a.label || 'azione';
  return `${Math.abs(a.delta)} ${a.delta < 0 ? 'danni a' : 'PF di cura a'} ${names}${extra ? ' · ' + extra : ''}`;
}

// Spende ciò che un'azione confermata consuma (barra azioni o finestra Attacca/Cura): slot, quantità
// dell'oggetto, uso della capacità, segnalino del turno. Ogni voce è una transazione relativa; ritorna
// ciò che è stato davvero speso, per l'annullamento. Un errore su una voce non ferma le altre.
export async function spendResources(sourceId, { slotLevel = null, itemId = null, itemName = null, statLabel = null, spent = null } = {}) {
  const charId = state.myCurrentCharId;
  const out = { slot: null, item: null, stat: null, turn: null };
  const err = (what) => (e) => UI.showError(`${what}: ` + (e?.message ?? e), 'error-message-combat');
  if (slotLevel && state.sheet) {
    await state.sheet.useSpellSlot(slotLevel, +1).then(ok => { if (ok) out.slot = { level: slotLevel, charId }; }, err('Slot non scalato'));
  }
  if (itemId && state.sheet) {
    await state.sheet.useItem(itemId, -1).then(ok => { if (ok) out.item = { id: itemId, name: itemName || 'oggetto', charId }; }, err('Oggetto non scalato'));
  }
  if (statLabel && state.sheet) {
    await state.sheet.useStat(statLabel, -1).then(ok => { if (ok) out.stat = { label: statLabel, charId }; }, err('Uso non scalato'));
  }
  // Il master spende anche per le creature (barra del master): attacksMax arriva col segnalino, non dalla scheda
  if (spent?.cost && sourceId && (sourceId === state.myCombatantId || state.session?.isMaster) && state.combatantManager) {
    const attacksMax = spent.attacksMax ?? attacksPerAction(state.sheetData);
    let changed = false;   // dall'ultima esecuzione dell'updater (la transazione può ripeterlo)
    const upd = (raw) => { const next = spendTurn(raw, spent.cost, { attack: !!spent.attack, attacksMax }); changed = turnChanged(raw, next, attacksMax); return next; };
    await state.combatantManager.setTurnUse(sourceId, upd)
      .then((ok) => { if (ok && changed) out.turn = { combatantId: sourceId, spent }; }, err('Segnalino non aggiornato'));
  }
  return out;
}

// Crea l'effetto di un lancio confermato (barra azioni). Senza bersagli, o se resta su chi lancia
// (gittata personale, area, capacità), va su chi lancia: targets non è mai vuoto. Ritorna l'id o null.
export async function createEffect(effect, casterId, targetIds = []) {
  if (!effect || !casterId || !state.session) return null;
  const ids = effect.onCaster || !targetIds?.length ? [casterId] : targetIds;
  const rec = {
    name: effect.name, icon: effect.icon ?? null, school: effect.school ?? null,
    casterId, casterName: state.snapshot?.combatants?.[casterId]?.name ?? '', ownerUid: state.myUid ?? null,
    targets: Object.fromEntries(ids.map(id => [id, true])), concentration: !!effect.concentration,
    turnsLeft: effect.turnsLeft ?? null, durationText: effect.durationText || '', note: effect.note || '',
    createdAt: Date.now(),   // sanitizeEffect vuole un numero: un serverTimestamp si leggerebbe 0
  };
  try {
    return await state.session.addEffect(rec);
  } catch (err) {
    UI.showError('Effetto non creato: ' + (err?.message ?? err), 'error-message-combat');
    return null;
  }
}

export function rememberHpAction(action) {
  const a = action;
  state.lastHpAction = (a?.entries?.length || a?.slot || a?.item || a?.stat || a?.turn || a?.effectId) ? a : null;
  refreshUndoHpButton();
  if (!state.lastHpAction) return;
  const hp = a.entries.length > 0;
  UI.showNotification(`${hp ? 'Applicati' : 'Speso'} ${_hpActionSummary(a)}`, !hp ? 'info' : a.delta < 0 ? 'damage' : 'heal',
    !hp ? 'scroll' : a.delta < 0 ? 'sword' : 'heal',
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
    const done = [], logged = [];   // nel diario condiviso i nascosti restano mascherati, nel mio avviso no
    for (const e of a.entries) {
      if (!await state.combatantManager.revertHp(e.id, e.change)) continue;
      done.push(shownName(state.snapshot, e.id, seesAll()) || e.name);
      logged.push(nameFor(state.snapshot, e.id) || e.name);
    }
    revealFog();   // annullare un danno può rialzare un eroe
    // Slot, oggetto e uso tornano solo se la scheda aperta è ancora quella che li ha spesi
    const sameSheet = (x) => x && state.sheet && state.myCurrentCharId === x.charId;
    const back = [];
    if (sameSheet(a.slot) && await state.sheet.useSpellSlot(a.slot.level, -1)) back.push(`lo slot di livello ${ROMAN[a.slot.level - 1]}`);
    if (sameSheet(a.item) && await state.sheet.useItem(a.item.id, +1)) back.push(`1 ${a.item.name}`);
    if (sameSheet(a.stat) && await state.sheet.useStat(a.stat.label, +1)) back.push(`un uso di ${a.stat.label}`);
    if (a.effectId && await state.session.removeEffect(a.effectId)) back.push("l'effetto");
    const backTxt = back.length ? ` e restituito ${back.join(', ')}` : '';
    if (!done.length && !back.length && !a.turn && !a.effectId) { UI.showNotification('Niente da annullare: i bersagli non sono più in sessione.', 'info', 'undo'); return; }
    const what = a.entries.length ? (a.delta < 0 ? 'il danno' : 'la cura') : (a.label || "l'azione");
    const su = (names) => (names.length ? ` su ${names.join(', ')}` : '');
    const onWho = su(done);
    await state.session.addLogEvent(`${a.actorName} ha annullato ${a.actorName === 'una creatura nascosta' ? 'l’azione' : what}${su(logged)}${backTxt}`, 'undo', { actor: a.actorName });
    UI.showNotification(`Annullato: ${what}${onWho}${backTxt}`, 'info', 'undo');
  } catch (err) {
    state.lastHpAction = a;   // non è andato: si può riprovare
    refreshUndoHpButton();
    UI.showError('Annullamento non riuscito: ' + (err?.message ?? err), 'error-message-combat');
  } finally {
    _undoing = false;
  }
}

// Voce del turno (diario condiviso): di una creatura mai vista niente nome e niente actor
function _turnName(id) {
  const name = nameFor(state.snapshot, id);
  return { name, meta: fogView(state.snapshot)?.hidden.has(id) ? {} : { actor: name } };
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
    // nuovo turno: segnalini pieni; se non va, il diario del turno si scrive comunque
    try { await state.combatantManager?.setTurnUse(nextActive.id, () => null); } catch (err) { console.warn('turnUse non azzerato', err); }
    try { await state.session.tickEffects(nextActive.id); } catch (err) { console.warn('effetti non aggiornati', err); }
    const t = _turnName(nextActive.id);
    await state.session.addLogEvent(`È il turno di ${t.name}!`, 'turn', t.meta);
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
    const t = _turnName(prev.id);
    await state.session.addLogEvent(`Si torna al turno di ${t.name}`, 'turn', t.meta);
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
  if (went) {
    try { await state.combatantManager?.setTurnUse(myId, () => null); } catch (err) { console.warn('turnUse non azzerato', err); }
    try { await state.session.tickEffects(myId); } catch (err) { console.warn('effetti non aggiornati', err); }
  }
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
