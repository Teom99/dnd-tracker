// Clic su un riquadro della barra azioni (Item di buildBar). activatePlan (pura) decide, qui si esegue.
// Niente si consuma al clic: slot, quantità, usi e segnalino solo alla conferma (spendResources).
import { nameFor, listable, isHidden } from '../logic/fog.js';
import { state } from '../utils/state.js';
import * as UI from '../ui/UI.js';
import * as CombatChrome from '../ui/CombatChrome.js';
import { askConfirm, askChoice, askText } from '../ui/dialogs.js';
import { activatePlan } from '../logic/actionBar.js';
import { toolTransition } from '../logic/combatChrome.js';
import { ROMAN } from '../logic/actionLink.js';
import { toggleTemplatePlacement, commitArea } from '../logic/grid.js';
import { footprintOf } from '../logic/gridMath.js';
import { monsterAttacksMax } from '../logic/monsterBar.js';
import { legacyMonsterKey } from '../logic/bestiary.js';
import { monsterByKey, monsterKeys } from '../utils/monsterData.js';
import { makeCallbacks } from './sheet.js';
import { spendResources, rememberHpAction, createEffect } from './core.js';

// Bersagli: di una creatura mai vista il giocatore non ha nemmeno il nome
const combatantList = () => listable(state.snapshot, Object.entries(state.snapshot?.combatants ?? {}).map(([id, c]) => ({ id, ...c })), state.session?.isMaster);
const myName = (id) => nameFor(state.snapshot, id) || 'Qualcuno';   // va nel diario condiviso
const grid = (ev) => document.dispatchEvent(new CustomEvent(ev));

// Come il clic su uno strumento (_selectTool in app.js): annulla ciò che il precedente aveva a metà
function setTool(next) {
  if (state.ui.tool !== next) {
    for (const k of toolTransition(state.ui.tool, next).reset) state[k] = (k === 'drawMode' || k === 'gridEditMode') ? false : null;
  }
  CombatChrome.set({ tool: next });
}

// Che cosa fa un oggetto, una capacità o l'attacco di una creatura (dadi, CD): nella finestra, perché al tocco il riquadro
// della barra non si vede. Armi e incantesimi del personaggio hanno già la loro riga (updateActionDetail).
const noteOf = (item) => (['spell', 'weapon'].includes(item.kind) || !item.tip ? '' : [item.kind === 'monster' && item.tip.big, item.tip.row, item.tip.text].filter(Boolean).join(' · '));

function openWindow(mode, myId, preset) {
  // La mappa resta cliccabile: un segnalino selezionato si sposterebbe al clic su una casella vuota
  if (state.selectedGridTokenId) { state.selectedGridTokenId = null; grid('dnd:rerender-grid'); }
  UI.openDockActionModal(mode, myId, combatantList(), makeCallbacks(), preset);
}

// Che cosa si spende, chiesto prima di spenderlo: null = annullato, altrimenti ciò che cambia nel preset
async function askSpend(item, preset) {
  const spell = item.kind === 'spell', title = `${spell ? 'Lancia' : 'Usa'} ${item.name}`;
  const left = preset.statLeft ?? preset.pool ?? item.uses;
  // Di una capacità o un oggetto si legge che cosa fa; un incantesimo ha la sua pagina nel libro
  const text = [spell ? null : item.tip?.text, preset.slotLevel ? `Slot di livello ${ROMAN[preset.slotLevel - 1]}.` : null,
    item.off ? `${item.offReason}.` : preset.statLabel && left != null ? `${preset.statLabel}: ne restano ${left}.` : null].filter(Boolean).join(' ') || item.tip?.type || '';
  if (preset.free) {   // si usa anche senza spendere (Difesa paziente, Passo del vento)
    if (preset.statLeft === 0) return await askConfirm({ title, text, confirmLabel: preset.free }) ? { statLabel: null } : null;
    const r = await askChoice({ title, text, primaryLabel: 'Usa 1 punto', secondaryLabel: preset.free });
    return r ? (r === 'primary' ? {} : { statLabel: null }) : null;
  }
  if (preset.pool > 0) {   // riserva: quanti punti (Punti stregoneria, Metamagia)
    const v = await askText({ title, label: `${text} Quanti punti spendi?`, value: '1', maxLength: 3, confirmLabel: 'Usa' });
    if (v == null) return null;
    const n = Math.floor(Number(v));
    if (n >= 1 && n <= preset.pool) return { statAmount: n };
    UI.showError(`Scrivi un numero da 1 a ${preset.pool}.`, 'error-message-combat');
    return null;
  }
  return await askConfirm({ title, text, confirmLabel: spell ? 'Lancia' : 'Usa' }) ? {} : null;
}

async function confirmCast(item, preset, myId) {
  const spell = item.kind === 'spell';
  const spend = await askSpend(item, preset);
  if (!spend) return;
  const used = await spendResources(myId, { ...preset, ...spend, itemName: item.name });
  const effectId = preset.effect ? await createEffect(preset.effect, myId, []) : null;   // personale o capacità: su chi lancia
  const me = myName(myId);
  const slot = used.slot ? ` (slot ${ROMAN[used.slot.level - 1]})` : '';
  rememberHpAction({ delta: 0, actorName: me, entries: [], ...used, effectId, label: item.name });   // prima del diario: un diario fallito non deve rendere l'effetto non annullabile
  await state.session.addLogEvent(isHidden(state.snapshot, myId) ? `${me} ${spell ? 'lancia un incantesimo' : 'agisce'}` : `${me} ${spell ? 'lancia' : 'usa'} ${item.name}${slot}`, 'action', { actor: me });
  if (preset.moveAfter) {   // teletrasporto: si passa a Muovi col proprio segnalino già scelto
    setTool('move');
    state.selectedGridTokenId = myId;
    grid('dnd:rerender-grid');
    grid('dnd:grid-mode-changed');
  }
}

// Piano del clic per chi agisce: per una creatura (anche le azioni base) gli attacchi per azione vengono dal suo Multiattacco
function planFor(item, actorId) {
  if (actorId === state.myCombatantId) return activatePlan(item, actorId);
  const key = legacyMonsterKey(state.snapshot?.combatants?.[actorId] ?? {}, monsterKeys());
  const m = key ? monsterByKey(key) : null;
  return activatePlan(item, actorId, { attacksMax: m ? monsterAttacksMax(m) : 1 });
}

// Emanazione: centrata sul segnalino di chi agisce, senza clic. false se non è sulla mappa (si piazza a mano).
function areaFromSelf(item, actorId, area) {
  const pos = state.snapshot?.grid?.[actorId];
  if (!area.fromSelf || !pos) return false;
  // shortcut: centro del footprint come origine, l'emanazione di una creatura grande non parte dal suo bordo
  const off = Math.floor((footprintOf(state.snapshot.combatants?.[actorId]?.size) - 1) / 2);
  state.pendingAreaAction = { ...item, actorId };
  commitArea('circle', pos.col + off, pos.row + off, area.meters, 0);
  return true;
}

// actorId: chi agisce (il proprio personaggio, o la creatura della barra del master)
export async function activate(item, actorId = state.myCombatantId) {
  const myId = actorId;
  if (!item || !myId || !state.snapshot) return;
  const { open, preset } = planFor(item, myId);
  try {
    if (open === 'damage' || open === 'heal' || open === 'buff') return openWindow(open, myId, { ...preset, note: noteOf(item) });
    if (open === 'area') {
      if (areaFromSelf(item, myId, preset.area)) return;
      setTool('area');
      state.pendingAreaAction = { ...item, actorId: myId };   // dnd:area-placed riapre la finestra per lui
      state.templatePreset = { meters: preset.area.meters };
      state.templatePlacingShape = null;   // toggle sotto: sempre acceso, anche se la forma era già scelta
      toggleTemplatePlacement(preset.area.tool);
      grid('dnd:grid-mode-changed');
      return;
    }
    if (open === 'confirm') return await confirmCast(item, preset, myId);
    // Azione base: si dichiara, si scrive nel diario, si spegne l'Azione. Nessuna finestra.
    await state.combatantManager.setAction(myId, item.name);
    await state.session.addLogEvent(isHidden(state.snapshot, myId) ? `${myName(myId)} agisce` : `${myName(myId)} usa ${item.name}`, 'action', { actor: myName(myId) });
    await spendResources(myId, { spent: preset.spent });
  } catch (err) {
    UI.showError('Azione non riuscita: ' + (err?.message ?? err), 'error-message-combat');
  }
}

// Segnalino toccato da un giocatore (logic/grid.js): finestra già su quel bersaglio, con l'azione dichiarata
document.addEventListener('dnd:token-target', (e) => {
  const { id, mode } = e.detail;
  const me = state.snapshot?.combatants?.[state.myCombatantId];
  if (me) openWindow(mode, state.myCombatantId, { docked: true, switchable: true, targets: [id], text: me.currentAction || '' });
});

// Area piazzata (logic/grid.js): finestra Attacca (o Cura) con le creature dentro già spuntate.
// preset.effect (area con durata) passa con la conferma: va su chi lancia (onCaster).
document.addEventListener('dnd:area-placed', (e) => {
  const { item, targets } = e.detail || {};
  const myId = item?.actorId ?? state.myCombatantId;
  if (!myId || !item) return;
  const { preset } = planFor(item, myId);
  // l'emanazione non colpisce chi la emana
  const hit = preset.area?.fromSelf ? (targets || []).filter(t => t !== myId) : targets;
  openWindow(preset.heal ? 'heal' : 'damage', myId, { ...preset, targets: hit, note: noteOf(item) });
});
