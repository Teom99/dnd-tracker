import * as SheetUI      from '../ui/SheetUI.js';
import { revealFog } from './fog.js';
import * as UI           from '../ui/UI.js';
import * as ActionPicker from '../ui/ActionPicker.js';
import { CharacterSheet } from '../data/CharacterSheet.js';
import { nameFor, castTargetName, isHidden } from '../logic/fog.js';
import { state }          from '../utils/state.js';
import { resizeToBase64 } from '../utils/imageUtils.js';
import { openConditionModal, removeCombatant, rememberHpAction, advanceTurn, spendResources, createEffect } from './core.js';
import { castLogText } from '../logic/effects.js';
import { askConfirm, openSheet } from '../ui/dialogs.js';
import { validBar } from '../logic/actionBar.js';
import { findFeature } from '../logic/actionCatalog.js';
import { preloadSpellData } from '../utils/spellData.js';
import { keepInView } from '../utils/domPreserve.js';
import { spellBookUI, sheetImportView, levelUpUI, iconPicker } from '../utils/lazy.js';
import { pickFile } from '../utils/pickFile.js';
import { ROMAN } from '../logic/actionLink.js';
import { LevelUp }   from '../logic/LevelUp.js';
import { readSheetTab, saveSheetTab, SHEET_TABS, xpSyncAction, sheetMatchesCombatant, tempHpSource } from '../logic/sheetView.js';

// Riposo lungo: gli slot stanno nella scheda privata di ciascuno (characters/{uid}, scrive solo il proprietario),
// quindi chi preme il bottone non può ripristinarli agli altri: ogni client ripristina i propri personaggi in sessione.
// Scrive solo fuori da sessions/ (nessuna transazione di sessione invalidata). Chi è offline al momento del riposo non li recupera.
export function restoreMySpellSlots(combatants) {
  const uid = state.session.currentUid;
  if (!uid) return;
  for (const c of Object.values(combatants || {})) {
    if (c?.type !== 'player' || c.ownerUid !== uid || !c.charId) continue;
    new CharacterSheet(state.db, uid, c.charId).restoreSpellSlots().catch((err) => console.warn('slot non ripristinati', err));
  }
}

let editingInventoryId = null;
const inventoryCallbacks = {
  onRemove: async (id) => { if (await askConfirm({ title: 'Rimuovere l\'oggetto?', confirmLabel: 'Rimuovi', danger: true })) state.sheet.removeInventoryItem(id); },
  onEdit:   (id) => { editingInventoryId = id; SheetUI.renderInventory(state.sheetData.inventory, editingInventoryId, inventoryCallbacks); },
  onBar:    (id) => editBar('inventory', id),
  onCancel: ()    => { editingInventoryId = null; SheetUI.renderInventory(state.sheetData.inventory, editingInventoryId, inventoryCallbacks); },
  onSave:   async (id, data) => {
    try {
      await state.sheet.updateInventoryItem(id, data);
      editingInventoryId = null;
      SheetUI.renderInventory(state.sheetData.inventory, editingInventoryId, inventoryCallbacks);
    } catch (err) {
      UI.showError('Errore salvataggio: ' + err.message);
    }
  }
};

// "Nella barra" a mano per una capacità o un oggetto: costo, risorsa (solo capacità), poi icona.
// Due fogli uno dopo l'altro (i fogli stanno in coda: non se ne apre uno dentro l'altro).
async function editBar(kind, id) {
  const item = state.sheetData?.[kind]?.[id];
  if (!item || !state.sheet) return;
  const cur = validBar(item.bar);
  const COSTS = [['', 'Nessuno'], ['action', 'Azione'], ['bonus', 'Azione bonus'], ['reaction', 'Reazione']];
  const stats = kind === 'classFeatures' ? Object.values(state.sheetData.classStats || {}).map(s => s?.label).filter(l => typeof l === 'string' && l && l.length <= 60) : [];
  let costSel, statSel;
  const r = await openSheet({
    title: `Nella barra: ${item.name}`,
    content: () => {
      const wrap = document.createElement('div'); wrap.className = 'bar-opts';
      const fs = document.createElement('fieldset');
      const lg = document.createElement('legend'); lg.textContent = 'Costo';
      fs.append(lg);
      for (const [v, l] of COSTS) {
        const lb = document.createElement('label');
        const r = document.createElement('input'); r.type = 'radio'; r.name = 'bar-cost'; r.value = v; r.checked = v === (cur?.cost ?? '');
        lb.append(r, document.createTextNode(l)); fs.append(lb);
      }
      costSel = fs; wrap.append(fs);
      if (stats.length) {
        const lb = document.createElement('label'); lb.textContent = 'Risorsa che si consuma ';
        statSel = document.createElement('select'); statSel.className = 'select';
        for (const l of ['', ...stats]) { const o = document.createElement('option'); o.value = l; o.textContent = l || 'Nessuna'; o.selected = l === (cur?.statLabel ?? ''); statSel.append(o); }
        lb.append(statSel); wrap.append(lb);
      }
      return wrap;
    },
    buttons: [{ id: 'next', label: 'Scegli l\'icona', kind: 'primary' }, ...(item.bar ? [{ id: 'off', label: 'Togli dalla barra', kind: 'plain' }] : []), { id: 'cancel', label: 'Annulla', kind: 'plain' }],
    cancelId: 'cancel',
  });
  if (!r) return;
  try {
    if (r.id === 'off') { await state.sheet.setBarConfig(`${kind}/${id}`, null); return; }
    const cost = costSel.querySelector('input:checked')?.value || null;
    const statLabel = statSel?.value || null;
    const icon = await (await iconPicker()).pickIcon({ current: cur?.icon });
    if (!icon) return;
    await state.sheet.setBarConfig(`${kind}/${id}`, { cost, icon, statLabel });
  } catch (err) { UI.showError('Errore salvataggio: ' + err.message); }
}

export async function onDeathSave(type, count) {
  if (!state.sheet) return;
  await state.sheet.setField(`deathSaves/${type}`, count);
  if (type === 'successes' && count >= 3) {
    await state.combatantManager.updateHp(state.myCombatantId, 1);
    revealFog();
    await state.sheet.setField('deathSaves/successes', 0);
    await state.sheet.setField('deathSaves/failures', 0);
  }
}

export function setupSheetListener() {
  if (!state.sheet) return;
  // Stacca il listener di scheda precedente. È raggiungibile da quattro punti
  // (initSheet su entra/rientra/restore + openLibrarySheet) e l'unsubscriber
  // veniva scartato: ogni listener sopravvissuto ha le SUE closure prevAc/
  // prevHpMax/prevName/prevSize/... e pubblica i valori del PROPRIO
  // personaggio su state.myCombatantId. Aprire una scheda dalla libreria e
  // poi rientrare in sessione lasciava più listener che si sovrascrivevano a
  // vicenda nome, HP max, CA e avatar dello stesso combattente.
  try { state._sheetUnsub?.(); } catch { /* già staccato */ }
  state._sheetUnsub = null;

  let populated       = false;
  let prevAc          = undefined;
  let prevHpMax       = undefined;
  let prevLevel       = undefined;
  let prevName        = undefined;
  let prevSize        = undefined;
  let prevSpeed       = undefined;
  let prevAvatarThumb = undefined;
  state._sheetUnsub = state.sheet.listen((snap) => {
    state.sheetData = snap.val() || {};
    ActionPicker.refresh();   // pannello dell'azione aperto: ridisegnato con la scheda nuova

    // Sincronizza AC al combattente solo se effettivamente cambiata
    const ac = state.sheetData.armorClass ?? null;
    if (ac !== null && ac !== prevAc && state.myCombatantId) {
      prevAc = ac;
      state.acMap[state.myUid] = ac;
      state.combatantManager.setArmorClass(state.myCombatantId, ac);
    }

    // Sincronizza hpMax al combattente solo se cambiato e > 0
    const hpMax = state.sheetData.hpMax ?? null;
    if (hpMax !== null && hpMax > 0 && hpMax !== prevHpMax && state.myCombatantId) {
      prevHpMax = hpMax;
      state.combatantManager.setMaxHp(state.myCombatantId, hpMax);
    }

    // Sincronizza velocità al combattente solo se cambiata (usata per il raggio di movimento)
    const speed = state.sheetData.speed ?? null;
    if (speed !== null && speed > 0 && speed !== prevSpeed && state.myCombatantId) {
      prevSpeed = speed;
      state.combatantManager.setSpeed(state.myCombatantId, speed);
    }

    // Sincronizza taglia al combattente solo se cambiata
    const size = state.sheetData.size ?? null;
    if (size !== null && size !== prevSize && state.myCombatantId) {
      prevSize = size;
      state.combatantManager.setSize(state.myCombatantId, size);
    }

    // Sincronizza livello al combattente
    const level = state.sheetData.level ?? null;
    if (level !== null && level !== prevLevel && state.myCombatantId) {
      prevLevel = level;
      state.combatantManager.setLevel(state.myCombatantId, level);
    }

    // Sincronizza nome al combattente
    const charName = state.sheetData.characterName ?? null;
    if (charName !== null && charName !== prevName && state.myCombatantId) {
      prevName = charName;
      state.combatantManager.setName(state.myCombatantId, charName);
    }

    // Sincronizza avatarThumb al combattente
    const avatarThumb = state.sheetData.avatarThumb ?? null;
    if (avatarThumb !== prevAvatarThumb && state.myCombatantId) {
      prevAvatarThumb = avatarThumb;
      state.combatantManager.setAvatarThumb(state.myCombatantId, avatarThumb);
    }

    // Re-render lista combattenti subito per aggiornare death saves senza aspettare il prossimo snapshot sessione
    const combatView = document.getElementById('view-combat');
    if (combatView && !combatView.classList.contains('hidden') && state.snapshot) document.dispatchEvent(new CustomEvent('dnd:sheet-changed'));   // app.js

    if (!populated) {
      populated = true;
      const sheet = state.sheet;
      (async () => {
        // Senza l'elenco delle classi (rete caduta) la scheda si apre lo stesso, con la sua classe nel menu
        const classesData = await LevelUp.load().catch((err) => { console.warn('classi non caricate', err); return null; });
        if (state.sheet !== sheet) return;   // scheda cambiata nel frattempo
        _populateClassSelect(classesData, state.sheetData?.class);
        SheetUI.populateSheet(state.sheetData);
        bindSheetEvents();
      })();
    } else {
      SheetUI.populateSheet(state.sheetData);
    }
    // Popover incantesimi del dock: si ridisegna se aperto (stessi dati della scheda)
    if (state.ui?.spellsOpen) UI.renderSpellsPopover(state.sheetData);
    // Il libro può essere aperto anche dalla scheda, dove dnd:sheet-changed non scatta: lo avviso da qui
    spellBookUI.loaded()?.refreshMarks();
    refreshSessionDerived();
    syncXpWithSession();
    keepInView(document.getElementById('view-character'), _drawSheetLists);
  });
}

function _drawSheetLists() {
  SheetUI.renderSaveChecks(state.sheetData.savingThrows);
  SheetUI.renderSkillProfs(state.sheetData.skills);
  SheetUI.renderDeathSaves(state.sheetData.deathSaves);
  SheetUI.renderSpellSlots(state.sheetData.spellSlots, (lvl, count) => state.sheet.setSpellSlotsUsed(lvl, count), (lvl, val) => state.sheet.setSpellSlotsMax(lvl, val));
  SheetUI.renderAttacks(state.sheetData.attacks, state.sheetData, (id) => state.sheet.removeAttack(id));
  SheetUI.renderCantrips(state.sheetData.cantrips, (id) => state.sheet.removeCantrip(id));
  SheetUI.renderSpellsByLevel(state.sheetData.spells, (lvl, id) => state.sheet.removeSpell(lvl, id), (lvl, id) => state.sheet.toggleSpellPrepared(lvl, id), (lvl, name) => state.sheet.addSpell(lvl, name));
  SheetUI.renderInventory(state.sheetData.inventory, editingInventoryId, inventoryCallbacks);
  SheetUI.renderClassFeatures(
    state.sheetData.classFeatures,
    state.sheetData.classStats,
    (id) => state.sheet.removeClassFeature(id),
    (id) => state.sheet.removeClassStat(id),
    (id, name, desc) => state.sheet.updateClassFeature(id, name, desc),
    (id) => editBar('classFeatures', id),
  );
}

function _populateClassSelect(classesData, currentValue) {
  const sel = document.getElementById('class-select');
  if (!sel) return;
  const add = (name) => {
    if ([...sel.options].some(o => o.value === name)) return;
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    sel.appendChild(opt);
  };
  if (classesData) LevelUp.classNames(classesData).forEach(add);
  else if (currentValue) add(currentValue);
  if (currentValue) sel.value = currentValue;
}

function _updateLevelUpButton(data) {
  const btn = document.getElementById('btn-levelup');
  if (!btn) return;
  const cls   = data?.class;
  const level = data?.level ?? 0;
  if (cls && level > 0 && level < 20) {
    btn.classList.remove('hidden');
  } else {
    btn.classList.add('hidden');
  }
  // Il bottone resta disponibile come prima (il master può concedere il livello a voce),
  // ma è quello PRIMARIO solo quando il livello è davvero pronto
  btn.classList.toggle('btn--primary', SheetUI.isLevelUpReady(data));
}

// Tutto ciò che nella scheda dipende dalla sessione: XP corrente, vita attuale, ispirazione,
// pulsante di livello. Si richiama a ogni snapshot di sessione (evento dnd:session-update), a ogni
// snapshot della scheda e all'apertura. Non scrive mai su Firebase.
// Dove stanno i PV temporanei della scheda aperta: sul combattente in sessione, sulla scheda fuori
function _tempHpOnCombatant() {
  const snap = state.snapshot, id = state.myCombatantId;
  return tempHpSource({
    inSession: !!(snap && id && state.sheetReturnView === 'view-combat'),
    combatantCharId: snap?.combatants?.[id]?.charId,
    sheetCharId: state.myCurrentCharId,
  }) === 'combatant';
}

export function refreshSessionDerived() {
  const snap = state.snapshot, id = state.myCombatantId;
  const inSession = !!(snap && id && state.sheetReturnView === 'view-combat');
  SheetUI.setXpContext({
    inSession,
    sessionXp: inSession ? snap.xp?.[id] : undefined,
    mode:      snap?.progressionMode ?? 'xp',
    granted:   inSession && snap.levelUpGranted?.[id] === true,
  });
  SheetUI.updateComputedValues(state.sheetData);
  SheetUI.updateVitals(inSession ? snap.combatants?.[id] : null, { inSession });
  // In sessione il campo "Temporanei" mostra i PV temporanei del combattente (mai mentre ci si scrive)
  const tempInput = document.getElementById('sheet-temp-hp');
  if (tempInput && _tempHpOnCombatant() && tempInput !== document.activeElement) {
    const t = Math.max(0, parseInt(snap.combatants[id].tempHp) || 0);
    tempInput.value = t > 0 ? String(t) : '';
  }
  _updateLevelUpButton(state.sheetData);
  // L'XP in sessione la assegna il master: il campo della scheda mostra quello e non si modifica
  const xpInput = document.querySelector('#view-character [data-path="xp"]');
  if (xpInput) {
    xpInput.disabled = inSession;
    xpInput.title = inSession ? 'Gli XP li assegna il master' : '';
    if (inSession && xpInput !== document.activeElement) xpInput.value = String(SheetUI.getEffectiveXp(state.sheetData));
  }
}

// XP UNICA tra scheda e combattimento (vedi xpSyncAction in src/logic/sheetView.js). Lo fa il client
// del proprietario: le rules non permettono al master di scrivere sul personaggio di un altro.
// 'seed': la sessione non ha XP o ne ha meno della scheda → si alza la sessione (mai abbassa).
// 'mirror': la sessione ha più XP della scheda → si riporta sulla scheda. Guardie contro i cicli: si ricorda
// l'ultimo valore scritto e si scrive solo se diverso. Non si fa nulla in modalità milestone.
let _seededFor = null;
let _lastMirroredXp = null;
export function syncXpWithSession() {
  const snap = state.snapshot, id = state.myCombatantId;
  if (!state.sheet || !state.sheetData || !snap || !id || state.sheetReturnView === 'view-home') return;
  if ((snap.progressionMode ?? 'xp') !== 'xp') return;
  // La scheda aperta deve essere quella di QUESTO combattente (un rientro da una voce vecchia senza charId
  // lascia aperta un'altra scheda: non le si scrive l'XP della sessione)
  if (!sheetMatchesCombatant({ combatantCharId: snap.combatants?.[id]?.charId, sheetCharId: state.myCurrentCharId })) return;
  const action = xpSyncAction({ sessionXp: snap.xp?.[id], sheetXp: state.sheetData.xp });
  if (action !== 'mirror') _lastMirroredXp = null;   // allineati o in salita: la prossima discesa si riscrive
  if (action !== 'seed') _seededFor = null;
  if (action === 'seed') {
    const key = `${id}:${state.sheetData.xp}`;
    if (_seededFor === key) return;
    _seededFor = key;
    state.session.raiseXpTo(id, state.sheetData.xp).catch(() => { _seededFor = null; });
  } else if (action === 'mirror') {
    const v = snap.xp[id], key = `${id}:${v}`;   // per combattente: lo stesso valore in un'altra sessione si riscrive
    if (_lastMirroredXp === key) return;
    _lastMirroredXp = key;
    state.sheet.setField('xp', v);
  }
}
document.addEventListener('dnd:session-update', syncXpWithSession);
document.addEventListener('dnd:session-update', () => {
  if (document.body.classList.contains('sheet-only') && state.sheetData) refreshSessionDerived();
});

async function _openLevelUpModal() {
  const fromLevel = state.sheetData?.level ?? 1;
  const className = state.sheetData?.class;
  if (!className || fromLevel >= 20) return;
  if (!await askConfirm({ title: 'Salire di livello?', text: `${state.sheetData?.characterName ?? 'Il personaggio'}: ${className} Lv.${fromLevel} → Lv.${fromLevel + 1}`, confirmLabel: 'Sali di livello' })) return;

  const classesData  = await LevelUp.load();
  const resolvedName = LevelUp.resolveClassName(classesData, className);
  if (!resolvedName) { UI.showError(`Classe "${className}" non trovata nel database. Usa il nome inglese (es. Barbarian, Wizard).`); return; }
  const changes = LevelUp.getChanges(classesData, resolvedName, fromLevel, fromLevel + 1);

  changes.conMod = Math.floor(((state.sheetData?.abilities?.con ?? 10) - 10) / 2);

  const sheetAtClick = state.sheet;
  const { LevelUpUI } = await levelUpUI();
  if (state.sheet !== sheetAtClick) return;   // scheda cambiata mentre il modulo arrivava
  LevelUpUI.openLevelUp(changes, fromLevel, className, async (confirmed) => {
    const newHpMax = (state.sheetData?.hpMax ?? 0) + confirmed.hpGained;

    // Aggiorna state.sheetData subito per il render immediato
    state.sheetData = {
      ...state.sheetData,
      level:             fromLevel + 1,
      proficiencyBonus:  confirmed.profBonus,
      hpMax:             newHpMax,
    };
    for (const [slot, max] of Object.entries(confirmed.spellSlots ?? {})) {
      state.sheetData.spellSlots = state.sheetData.spellSlots ?? {};
      state.sheetData.spellSlots[slot] = { ...(state.sheetData.spellSlots[slot] ?? {}), max };
    }

    // Aggiorna subito la UI senza aspettare Firebase
    SheetUI.populateSheet(state.sheetData);
    SheetUI.renderSpellSlots(state.sheetData.spellSlots,
      (lvl, count) => state.sheet.setSpellSlotsUsed(lvl, count),
      (lvl, val)   => state.sheet.setSpellSlotsMax(lvl, val));
    _updateLevelUpButton(state.sheetData);

    // Scrivi su Firebase in background
    state.sheet.setField('level', fromLevel + 1);
    state.sheet.setField('proficiencyBonus', confirmed.profBonus);
    state.sheet.setField('hpMax', newHpMax);
    for (const [slot, max] of Object.entries(confirmed.spellSlots ?? {}))
      state.sheet.setField(`spellSlots/${slot}/max`, max);
    for (const { name, description } of confirmed.features ?? [])
      state.sheet.addClassFeature(name, description, fromLevel + 1);

    if (state.myCombatantId) state.session.clearLevelUpGrant(state.myCombatantId);

    LevelUpUI.close();
  });
}

function _makeCallbacks() {
  return {
    onEndTurn:          ()                                => advanceTurn(),
    // Mai senza conferma: l'icona stava accanto alla X "Chiudi pannello" e un giocatore che
    // rimuoveva per sbaglio il proprio personaggio veniva buttato fuori dalla sessione.
    onRemove: async (id) => {
      const c    = state.snapshot?.combatants?.[id];
      const mine = id === state.myCombatantId && !state.session?.isMaster;
      const ok = await askConfirm({
        title: mine ? 'Lasciare la sessione?' : `Rimuovere ${c?.name ?? 'il combattente'}?`,
        text: mine
          ? 'Il tuo personaggio viene tolto dall\'incontro e torni alla schermata iniziale. La scheda resta nella tua libreria.'
          : 'Sparisce dall\'iniziativa e dalla mappa, per tutti.',
        confirmLabel: mine ? 'Lascia la sessione' : 'Rimuovi',
        danger: true,
      });
      if (!ok) return;
      await removeCombatant(id);
      await state.ship?.removeToken(id);
    },
    onInitiativeChange: (id, val)                         => state.combatantManager.setInitiative(id, val),
    onOpenConditions:   (id)                              => openConditionModal(id, state.snapshot.combatants?.[id]?.conditions),
    onRemoveEffect:       (effectId)           => canRemoveEffect(effectId) && state.session.removeEffect(effectId).catch(err => UI.showError('Effetto non tolto: ' + err.message)),
    onRemoveEffectTarget: (effectId, targetId) => canRemoveEffect(effectId) && state.session.removeEffectTarget(effectId, targetId).catch(err => UI.showError('Effetto non tolto: ' + err.message)),
    onSetAction:        (id, text)                        => state.combatantManager.setAction(id, text),
    // Un'applicazione = uno o più bersagli con la stessa quantità; diventa l'ultima azione annullabile.
    onApplyToTargets:   async (sourceId, targetIds, delta, actionText, { slotLevel = null, spent = null, itemId = null, statLabel = null, effect = null } = {}) => {
      const actor  = nameFor(state.snapshot, sourceId) || 'Qualcuno';
      const unseen = isHidden(state.snapshot, sourceId);   // il nome dell'azione rivelerebbe la creatura
      let using    = actionText || state.snapshot.combatants?.[sourceId]?.currentAction || null;
      // Slot, quantità dell'oggetto, uso della capacità e segnalino si consumano qui, alla conferma
      const used = await spendResources(sourceId, { slotLevel, itemId, itemName: actionText, statLabel, spent });
      if (used.slot) using = `${using ?? 'Incantesimo'} (slot ${ROMAN[slotLevel - 1]})`;
      const amount = Math.abs(delta);
      const entries = [];
      for (const targetId of targetIds) {
        const target = state.snapshot.combatants?.[targetId]?.name ?? 'bersaglio';
        const logTarget = nameFor(state.snapshot, targetId) || target;
        const change = await state.combatantManager.updateHp(targetId, delta);
        if (change) entries.push({ id: targetId, name: target, change });
        await state.session.addActionLog({
          actor,
          target: logTarget,
          action: delta < 0 ? 'ha colpito' : 'ha curato',
          amount,
          type: delta < 0 ? 'damage' : 'heal',
          using: unseen ? null : using
        });
      }
      if (delta > 0) revealFog();
      // Incantesimo con durata: effetto sui bersagli (o su chi lancia, se è un'area o personale)
      const effectId = effect ? await createEffect(effect, sourceId, effect.onCaster ? [] : targetIds) : null;
      const me = state.session.isMaster ? 'Il master' : (state.snapshot.combatants?.[state.myCombatantId]?.name ?? actor);
      rememberHpAction({ delta, actorName: me, entries, ...used, effectId });
    },
    // Finestra "Lancia" (barra azioni, incantesimo senza danni): consumo, effetto sui bersagli spuntati, diario
    onCastBuff: async (sourceId, targetIds, p = {}) => {
      const name = p.effect?.name || p.text || 'Incantesimo';
      const used = await spendResources(sourceId, { slotLevel: p.slotLevel ?? null, itemId: p.itemId ?? null, itemName: name, statLabel: p.statLabel ?? null, spent: p.spent ?? null });
      const effectId = p.effect ? await createEffect(p.effect, sourceId, targetIds) : null;
      const nameOf = (id) => nameFor(state.snapshot, id) || 'qualcuno';
      const me = nameOf(sourceId);
      const slot = used.slot ? ` (slot ${ROMAN[used.slot.level - 1]})` : '';
      rememberHpAction({ delta: 0, actorName: me, entries: [], ...used, effectId, label: name });   // prima del diario: un diario fallito non deve rendere l'effetto non annullabile
      const logged = isHidden(state.snapshot, sourceId) ? 'un incantesimo' : name + slot;
      const targets = targetIds.map((id) => castTargetName(state.snapshot, sourceId, id) || 'qualcuno');
      await state.session.addLogEvent(castLogText(me, logged, targets), 'action', { actor: me });
    },
    onToggleHealthHint: (id, current)                     => state.combatantManager.setHealthHint(id, !current),
    onToggleShowAC:     (id, current)                     => state.combatantManager.setShowAC(id, !current),
    onToggleInspiration: (id, current)                    => state.combatantManager.setInspiration(id, !current),
    onSetMaxHp:         (id, val)                         => state.combatantManager.setMaxHp(id, val),
    onSetAc:            (id, val)                         => state.combatantManager.setArmorClass(id, val),
    onSetTempHp:        (id, val)                         => state.combatantManager.setTempHp(id, val),
    onSetFaction:       (id, faction)                     => state.combatantManager.setFaction(id, faction),
    onOpenSheet:        ()                                => openCharacterSheet(),
    onDeathSave:        async (type, count)               => onDeathSave(type, count),
    onLevelUp:          ()                                => _openLevelUpModal(),
    onGrantLevelUp:     (id)                              => state.session.grantLevelUp(id),
    onUploadAvatar: async (combatantId, charId, ownerUid) => {
      const input = document.getElementById('avatar-file-input');
      if (!input) return;
      input.onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        input.value = '';
        try {
          if (!(charId && ownerUid)) {
            // creatura senza scheda in libreria: il ritratto vive solo sul combattente
            await state.combatantManager.setAvatarThumb(combatantId, await resizeToBase64(file, 72));
            return;
          }
          const isOwn = charId === state.myCurrentCharId && ownerUid === state.myUid;
          const sheet = (isOwn && state.sheet) ? state.sheet : new CharacterSheet(state.db, ownerUid, charId);
          const { thumb } = await sheet.uploadAvatar(file);
          await state.combatantManager.setAvatarThumb(combatantId, thumb);
        } catch (err) {
          UI.showError('Errore upload avatar: ' + err.message);
        }
      };
      input.click();
    },
  };
}

// Stessa regola della X nella card: chi ha creato l'effetto o il master
const canRemoveEffect = (id) => state.session?.isMaster || (state.effects || []).some(e => e.id === id && e.ownerUid && e.ownerUid === state.myUid);

export function makeCallbacks() {
  return _makeCallbacks();
}

export function initSheet(uid, charId) {
  if (!charId) return;
  state.myCurrentCharId = charId;
  state.sheet = new CharacterSheet(state.db, uid, charId);
  document.body.classList.add('has-sheet');
  setupSheetListener();
}

export function openCharacterSheet() {
  if (!state.sheet) return;
  state.sheetReturnView = 'view-combat';
  SheetUI.populateSheet(state.sheetData);
  SheetUI.renderSpellSlots(state.sheetData?.spellSlots, (lvl, count) => state.sheet.setSpellSlotsUsed(lvl, count), (lvl, val) => state.sheet.setSpellSlotsMax(lvl, val));
  SheetUI.renderAttacks(state.sheetData?.attacks, state.sheetData, (id) => state.sheet.removeAttack(id));
  SheetUI.renderCantrips(state.sheetData?.cantrips, (id) => state.sheet.removeCantrip(id));
  SheetUI.renderSpellsByLevel(state.sheetData?.spells, (lvl, id) => state.sheet.removeSpell(lvl, id), (lvl, id) => state.sheet.toggleSpellPrepared(lvl, id), (lvl, name) => state.sheet.addSpell(lvl, name));
  SheetUI.renderInventory(state.sheetData?.inventory, editingInventoryId, inventoryCallbacks);
  bindSheetEvents();
  refreshSessionDerived();
  document.body.classList.add('sheet-only');
  applySheetTab(readSheetTab());   // con la scheda già in vista: su telefono la linguetta attiva può stare fuori dalla fila
  preloadSpellData();   // la scheda ora si vede: i nomi degli incantesimi diventano link appena arriva il JSON
  UI.showView('view-combat');
}

// Il JSON degli incantesimi è appena arrivato: ridisegna i nomi di scheda e dock come link.
export function refreshSpellLinks() {
  if (!state.sheet || !state.sheetData) return;
  SheetUI.renderCantrips(state.sheetData.cantrips, (id) => state.sheet.removeCantrip(id));
  SheetUI.renderSpellsByLevel(state.sheetData.spells, (lvl, id) => state.sheet.removeSpell(lvl, id), (lvl, id) => state.sheet.toggleSpellPrepared(lvl, id), (lvl, name) => state.sheet.addSpell(lvl, name));
  if (state.ui?.spellsOpen) UI.renderSpellsPopover(state.sheetData);
}

export async function openLibrarySheet(charId) {
  try {
    const uid = state.auth.currentUser?.uid;
    if (!uid) return;
    state.myCurrentCharId = charId;
    state.sheet = new CharacterSheet(state.db, uid, charId);
    state.sheetData = (await state.library.getOne(charId)) || {};
    setupSheetListener();
    state.sheetReturnView = 'view-home';
    document.body.classList.add('has-sheet', 'sheet-only');
    preloadSpellData();
    SheetUI.populateSheet(state.sheetData);
    SheetUI.renderSpellSlots(state.sheetData?.spellSlots, (lvl, count) => state.sheet.setSpellSlotsUsed(lvl, count), (lvl, val) => state.sheet.setSpellSlotsMax(lvl, val));
    SheetUI.renderAttacks(state.sheetData?.attacks, state.sheetData, (id) => state.sheet.removeAttack(id));
    SheetUI.renderCantrips(state.sheetData?.cantrips, (id) => state.sheet.removeCantrip(id));
    SheetUI.renderSpellsByLevel(state.sheetData?.spells, (lvl, id) => state.sheet.removeSpell(lvl, id), (lvl, id) => state.sheet.toggleSpellPrepared(lvl, id), (lvl, name) => state.sheet.addSpell(lvl, name));
    SheetUI.renderInventory(state.sheetData?.inventory, editingInventoryId, inventoryCallbacks);
    bindSheetEvents();
    applySheetTab(readSheetTab());
    refreshSessionDerived();
    UI.showView('view-combat');
  } catch (err) {
    UI.showError('Errore apertura scheda: ' + err.message);
  }
}

// ─── Schede della scheda (Combattimento · Incantesimi · Zaino · Capacità · Personaggio) ───
// Sono solo pannelli: i campi restano tutti nel DOM (anche quelli nascosti) e restano agganciati
// come prima. Lo stato è l'attributo data-tab su #view-character; la scelta è ricordata per client.
export function applySheetTab(tab, { focus = false } = {}) {
  const view = document.getElementById('view-character');
  if (!view) return;
  const t = SHEET_TABS.includes(tab) ? tab : 'combat';
  view.dataset.tab = t;
  view.querySelectorAll('.sheet-tab').forEach(b => {
    const on = b.dataset.tab === t;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus();
    if (on) b.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
  });
}

function _bindSheetTabs(view) {
  const bar = view.querySelector('.sheet-tabs');
  if (!bar || bar._sheetBound) return;
  bar._sheetBound = true;
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('.sheet-tab');
    if (!b) return;
    saveSheetTab(b.dataset.tab);
    applySheetTab(b.dataset.tab);
  });
  bar.addEventListener('keydown', (e) => {
    const i = SHEET_TABS.indexOf(view.dataset.tab);
    const next = e.key === 'ArrowRight' ? (i + 1) % SHEET_TABS.length
               : e.key === 'ArrowLeft'  ? (i - 1 + SHEET_TABS.length) % SHEET_TABS.length
               : e.key === 'Home' ? 0 : e.key === 'End' ? SHEET_TABS.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    saveSheetTab(SHEET_TABS[next]);
    applySheetTab(SHEET_TABS[next], { focus: true });
  });
}

export function bindSheetEvents() {
  const view = document.getElementById('view-character');
  _bindSheetTabs(view);

  // Upload avatar dal ritratto nella scheda
  const portraitEl = view.querySelector('.portrait');
  if (portraitEl && !portraitEl._sheetBound) {
    portraitEl._sheetBound = true;
    portraitEl.addEventListener('click', () => {
      const input = document.getElementById('avatar-file-input');
      if (!input || !state.sheet) return;
      input.onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        input.value = '';
        try {
          await state.sheet.uploadAvatar(file);
        } catch (err) {
          UI.showError('Errore upload avatar: ' + err.message);
        }
      };
      input.click();
    });
  }

  view.querySelectorAll('[data-path]').forEach(el => {
    if (el._sheetBound) return;
    el._sheetBound = true;
    const save = () => {
      const sheet = state.sheet;
      if (!sheet || SheetUI.isPopulating()) return;
      const path  = el.dataset.path;
      // data-decimal: la velocità può essere 10,5 m (parseInt la troncava a ogni uscita dal campo)
      const value = el.dataset.number === undefined ? el.value
        : el.dataset.decimal !== undefined ? (parseFloat(el.value) || 0) : (parseInt(el.value) || 0);
      if (path === 'tempHp' && _tempHpOnCombatant()) {
        // In sessione si scrivono sul combattente
        const cur = Math.max(0, parseInt(state.snapshot.combatants[state.myCombatantId]?.tempHp) || 0);
        if (Math.max(0, value) !== cur) state.combatantManager.setTempHp(state.myCombatantId, Math.max(0, value));
        return;
      }
      // blur e change arrivano entrambi, e il blur anche senza modifiche: si scrive solo ciò che è cambiato
      if (SheetUI.isFieldSaved(state.sheetData, path, el.value, value)) return;
      sheet.setField(path, value).catch((err) => UI.showError('Non salvato: ' + err.message, 'error-message-combat'));
    };
    el.addEventListener('blur',   save);
    el.addEventListener('change', save);
  });

  view.querySelectorAll('.skill-prof').forEach(btn => {
    if (btn._sheetBound) return;
    btn._sheetBound = true;
    btn.addEventListener('click', () => {
      const skill   = btn.dataset.skill;
      const current = parseInt(btn.dataset.level ?? '0');
      state.sheet.setSkill(skill, (current + 1) % 3);
    });
  });

  view.querySelectorAll('.save-check').forEach(btn => {
    if (btn._sheetBound) return;
    btn._sheetBound = true;
    btn.addEventListener('click', () => state.sheet.toggleSavingThrow(btn.dataset.ability));
  });

  SheetUI.bindDeathSaves((type, count) => {
    state.sheet.setField(`deathSaves/${type}`, count);
  });

  const importBtn = document.getElementById('btn-import-xlsx');
  if (importBtn && !importBtn._sheetBound) {
    importBtn._sheetBound = true;
    importBtn.addEventListener('click', async () => {
      if (!state.sheet) return;
      const file = await pickFile();   // finestra aperta durante il clic, poi il modulo
      if (file) (await sheetImportView()).importIntoCurrentSheet(file);
    });
  }
  const exportBtn = document.getElementById('btn-export-xlsx');
  if (exportBtn && !exportBtn._sheetBound) {
    exportBtn._sheetBound = true;
    exportBtn.addEventListener('click', () => sheetImportView().then((m) => m.downloadCurrentSheet()));
  }

  const levelupBtn = document.getElementById('btn-levelup');
  if (levelupBtn && !levelupBtn._sheetBound) {
    levelupBtn._sheetBound = true;
    levelupBtn.addEventListener('click', _openLevelUpModal);
  }

  for (const [formId, inputId, reaction] of [['form-add-class-feature', 'cf-new-name', false], ['form-add-reaction', 'reaction-new-name', true]]) {
    const form = document.getElementById(formId);
    if (!form || form._sheetBound) continue;
    form._sheetBound = true;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById(inputId);
      const name = input?.value.trim();
      if (!name) return;
      // se è nel catalogo, costo e icona vengono da lì
      const bar = reaction && !findFeature(name) ? { cost: 'reaction', icon: 'generic-feature' } : null;
      input.value = '';   // subito: un secondo tocco mentre si salva l'aggiungerebbe due volte
      try {
        await state.sheet.addClassFeature(name, '', null, bar);
      } catch (err) { input.value ||= name; UI.showError('Errore salvataggio: ' + err.message); }
    });
  }

  const attackForm = document.getElementById('form-add-attack');
  if (attackForm && !attackForm._sheetBound) {
    attackForm._sheetBound = true;
    attackForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('attack-name')?.value.trim();
      if (!name) return;
      const attack = {
        name,
        damageFormula:       document.getElementById('attack-formula')?.value.trim(),
        damageType:          document.getElementById('attack-type')?.value.trim(),
        ability:             document.getElementById('attack-ability')?.value,
        proficient:          document.getElementById('attack-proficient')?.checked,
        attackBonusOverride: document.getElementById('attack-bonus-override')?.value.trim() || null,
        damageBonusOverride: document.getElementById('attack-dmg-override')?.value.trim() || null,
      };
      attackForm.reset();
      try { await state.sheet.addAttack(attack); }
      catch (err) { UI.showError('Errore salvataggio: ' + err.message); }
    });
  }

  const cantripForm = document.getElementById('form-add-cantrip');
  if (cantripForm && !cantripForm._sheetBound) {
    cantripForm._sheetBound = true;
    cantripForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('cantrip-name')?.value.trim();
      if (!name) return;
      document.getElementById('cantrip-name').value = '';
      try { await state.sheet.addCantrip(name); }
      catch (err) { UI.showError('Errore salvataggio: ' + err.message); }
    });
  }

  const itemForm = document.getElementById('form-add-item');
  if (itemForm && !itemForm._sheetBound) {
    itemForm._sheetBound = true;
    itemForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const nameEl = document.getElementById('item-name');
      const qtyEl  = document.getElementById('item-qty');
      const noteEl = document.getElementById('item-notes');
      
      const name = nameEl?.value.trim();
      if (!name) return;
      
      try {
        const qty = qtyEl?.value;
        const notes = noteEl?.value.trim() || '';
        if (nameEl) nameEl.value = '';
        if (qtyEl)  qtyEl.value  = '1';
        if (noteEl) noteEl.value = '';
        nameEl?.focus();
        await state.sheet.addInventoryItem(name, qty, notes);
      } catch (err) {
        UI.showError('Errore aggiunta oggetto: ' + err.message);
      }
    });
  }
}
