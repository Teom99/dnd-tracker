import * as SheetUI      from '../ui/SheetUI.js';
import { revealFog } from './fog.js';
import * as UI           from '../ui/UI.js';
import * as ActionPicker from '../ui/ActionPicker.js';
import { CharacterSheet } from '../data/CharacterSheet.js';
import { nameFor, castTargetName, isHidden } from '../logic/fog.js';
import { state }          from '../utils/state.js';
import { resizeToBase64 } from '../utils/imageUtils.js';
import { openConditionModal, removeCombatant, rememberHpAction, advanceTurn, spendResources, createEffect, checkConcentration } from './core.js';
import { castLogText } from '../logic/effects.js';
import { askConfirm, openSheet } from '../ui/dialogs.js';
import { validBar } from '../logic/actionBar.js';
import { findFeature } from '../logic/actionCatalog.js';
import { preloadSpellData } from '../utils/spellData.js';
import { keepInView } from '../utils/domPreserve.js';
import { spellBookUI, sheetImportView, levelUpUI, iconPicker } from '../utils/lazy.js';
import { pickFile } from '../utils/pickFile.js';
import { ROMAN, mod } from '../logic/actionLink.js';
import { loadClasses, classOptions, levelChanges, missingStats } from '../logic/LevelUp.js';
import { classKey, className } from '../logic/classes.js';
import { readDeathSaves, isDown, isDead, isStable, deathRollMod } from '../logic/combatantRules.js';
import { restsFromLogs, REST_LABELS, RESOURCES, restRule, statUses } from '../logic/resources.js';
import { rollPool, myDiceColor } from '../logic/dice.js';
import * as DiceUI from '../ui/DiceUI.js';
import { readSheetTab, saveSheetTab, SHEET_TABS, xpSyncAction, sheetMatchesCombatant, tempHpSource, fieldNumber } from '../logic/sheetView.js';

// Riposi: slot, Dadi Vita e risorse stanno nella scheda privata di ciascuno (characters/{uid}, scrive solo il proprietario),
// quindi chi preme il bottone non può ripristinarli agli altri: ogni client applica alle proprie schede i riposi che legge
// nel diario, anche quelli fatti mentre era via. Ognuno vale una volta sola: lo garantisce la transazione (applyRests).
// È l'unica scrittura che parte dal listener di sessione, e scrive fuori da sessions/. live = id delle voci appena arrivate.
const _restsDone = new Map();   // charId → ultimo riposo già passato di qui (evita una transazione a ogni snapshot)
export function applyMyRests(data, live = new Set()) {
  const uid = state.session?.currentUid;
  if (!uid) return;
  const rests = restsFromLogs(data?.logs, live);
  const newest = rests.at(-1)?.id ?? '';
  for (const [id, c] of Object.entries(data?.combatants || {})) {
    if (c?.type !== 'player' || c.ownerUid !== uid || !c.charId || _restsDone.get(c.charId) === newest) continue;
    _restsDone.set(c.charId, newest);
    const run = (left) => new CharacterSheet(state.db, uid, c.charId).applyRests(rests, id).catch((err) => {
      // un campo salvato nello stesso momento annulla la transazione: si riprova
      if (left > 0) { setTimeout(() => run(left - 1), 1500); return; }
      _restsDone.delete(c.charId);
      console.warn('riposo non applicato alla scheda', err);
    });
    run(2);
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

// Risorsa della scheda (Ira, Punti concentrazione…): nome, rimasti, massimo e quando torna. `id` null = nuova.
async function editResource(id) {
  if (!state.sheet) return;
  const sheet = state.sheet, cur = id ? state.sheetData?.classStats?.[id] : null;
  if (id && !cur) return;
  const { left, max } = statUses(cur);
  const auto = (label) => `Come da regole (${REST_LABELS[restRule({ label }, state.sheetData?.level)]})`;
  let name, now, top, rest;
  const r = await openSheet({
    title: cur ? 'Modifica risorsa' : 'Nuova risorsa',
    content: (done) => {
      const wrap = document.createElement('div'); wrap.className = 'res-form';
      wrap.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.target.matches('input')) { e.preventDefault(); done('ok'); } });
      const field = (label, el) => { const lb = document.createElement('label'); lb.append(label, el); return lb; };
      const input = (type, value, extra) => Object.assign(document.createElement('input'), { className: 'input', type, value, ...extra });
      name = input('text', cur?.label ?? '', { maxLength: 60, placeholder: 'es. Ira' });
      now  = input('text', cur ? String(left ?? cur.value ?? '') : '', { maxLength: 20, inputMode: 'numeric', placeholder: '—' });
      top  = input('number', max ?? '', { min: 1, max: 999, inputMode: 'numeric', placeholder: '—' });
      rest = document.createElement('select'); rest.className = 'select';
      for (const [v, l] of [['', auto(cur?.label)], ...Object.entries(REST_LABELS)]) rest.append(new Option(l, v, false, v === (cur?.rest ?? '')));
      name.addEventListener('input', () => { rest.options[0].textContent = auto(name.value); });
      const names = document.createElement('datalist'); names.id = 'res-names';
      for (const x of Object.values(RESOURCES)) names.append(new Option(x.names[0], x.names[0]));
      name.setAttribute('list', 'res-names');
      const pair = document.createElement('div'); pair.className = 'form-2';
      pair.append(field('Rimasti', now), field('Massimo', top));
      wrap.append(field('Nome', name), names, pair, field('Torna con', rest));
      if (!cur) setTimeout(() => name.focus(), 60);
      return wrap;
    },
    buttons: [{ id: 'ok', label: 'Salva', kind: 'primary' }, { id: 'no', label: 'Annulla', kind: 'plain' }],
    cancelId: 'no',
  });
  if (r?.id !== 'ok' || state.sheet !== sheet) return;
  const label = name.value.trim();
  if (!label) { UI.showError('Scrivi il nome della risorsa.', 'error-message-combat'); return; }
  const maxN = parseInt(top.value) > 0 ? Math.min(999, parseInt(top.value)) : null;
  // Rimasti vuoto = piena. Un testo ("1d6") resta com'è: non è un conteggio
  const value = now.value.trim() || String(maxN ?? 1);
  const data = { label, value: /^\d+$/.test(value) && maxN ? String(Math.min(maxN, Number(value))) : value, max: maxN, rest: rest.value || null };
  await (id ? sheet.updateClassStat(id, data) : sheet.addClassStat(data)).catch(_sheetError);
}

// ── Tiri salvezza contro la morte ──
// Stanno sul combattente: li segnano (o li tirano) il giocatore e il master, li vedono tutti.
const _saveError = (err) => UI.showError('Tiro contro la morte non salvato: ' + (err?.message ?? err), 'error-message-combat');

// Nel diario solo ciò che cambia le cose: un colpo a terra, stabile, morto
async function _logDeath(id, before, after, { hit = false } = {}) {
  if (after?.type !== 'player' || !before) return;
  const name = nameFor(state.snapshot, id) || 'Un personaggio';
  const failures = readDeathSaves(after).failures;
  const text = isDead(after) && !isDead(before) ? `${name} muore`
    : isStable(after) && !isStable(before) ? `${name} è stabile`
    : hit && isDown(before) && failures > readDeathSaves(before).failures ? `${name} è a terra: un tiro contro la morte fallito (${failures}/3)` : null;
  if (text) await state.session.addLogEvent(text, 'death', { actor: name });
}

async function onDeathSave(id, type, count) {
  try {
    const before = structuredClone(state.snapshot?.combatants?.[id] ?? null);
    await _logDeath(id, before, await state.combatantManager.setDeathSave(id, type, count));
  } catch (err) { _saveError(err); }
}

let _rollingDeath = false;   // un secondo tocco mentre si scrive il primo tirerebbe due volte
async function onDeathRoll(id) {
  const c = state.snapshot?.combatants?.[id];
  if (_rollingDeath || !isDown(c) || isDead(c) || isStable(c)) return;
  _rollingDeath = true;
  try {
    const name = nameFor(state.snapshot, id) || 'Un personaggio';
    const roll = rollPool({ 20: 1 }, deathRollMod(c));
    const color = myDiceColor(state.snapshot?.diceColors, state.myUid);
    if (color) roll.color = color;
    DiceUI.play(roll, name);
    const d20 = roll.dice[0].v;
    const after = await state.combatantManager.rollDeathSave(id, d20);
    if (!after) return;   // nel frattempo curato, stabile o morto: il tiro non conta
    const s = readDeathSaves(after), ok = d20 !== 1 && roll.total >= 10;
    const res = after.hpCurrent > 0 ? '20 naturale, si rialza con 1 PF'
      : isStable(after) ? 'terzo successo, è stabile'
      : isDead(after) ? `${d20 === 1 ? '1 naturale, ' : ''}terzo fallimento, muore`
      : ok ? `successo (${s.successes}/3)` : d20 === 1 ? `1 naturale, due fallimenti (${s.failures}/3)` : `fallimento (${s.failures}/3)`;
    await state.session.addRollLog(name, roll, `${name}, tiro contro la morte: ${roll.total} — ${res}`);
    if (after.hpCurrent > 0) revealFog();
  } catch (err) { _saveError(err); }
  finally { _rollingDeath = false; }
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
    if (ac !== (prevAc ?? null) && state.myCombatantId) {   // svuotata sulla scheda: sparisce anche in combattimento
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
    if (speed !== (prevSpeed ?? null) && (speed === null || speed > 0) && state.myCombatantId) {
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
        _classes = await loadClasses().catch((err) => { console.warn('classi non caricate', err); return null; });
        if (state.sheet !== sheet) return;   // scheda cambiata nel frattempo
        _populateClassSelect(state.sheetData?.class);
        _drawMissingStats();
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
  _drawDeathSaves();
  SheetUI.renderSpellSlots(state.sheetData.spellSlots, (lvl, count) => state.sheet.setSpellSlotsUsed(lvl, count), (lvl, val) => state.sheet.setSpellSlotsMax(lvl, val));
  SheetUI.renderAttacks(state.sheetData.attacks, state.sheetData, (id) => state.sheet.removeAttack(id));
  SheetUI.renderCantrips(state.sheetData.cantrips, (id) => state.sheet.removeCantrip(id));
  SheetUI.renderSpellsByLevel(state.sheetData.spells, (lvl, id) => state.sheet.removeSpell(lvl, id), (lvl, id) => state.sheet.toggleSpellPrepared(lvl, id), (lvl, name) => state.sheet.addSpell(lvl, name));
  SheetUI.renderInventory(state.sheetData.inventory, editingInventoryId, inventoryCallbacks);
  SheetUI.renderResources(state.sheetData.classStats, state.sheetData.level, {
    onStep:   (id, delta) => state.sheet.stepClassStat(id, delta).catch(_sheetError),
    onEdit:   (id) => editResource(id),
    onRemove: async (id) => {
      const s = state.sheetData?.classStats?.[id];
      if (await askConfirm({ title: 'Rimuovere la risorsa?', text: s?.label ?? '', confirmLabel: 'Rimuovi', danger: true })) state.sheet.removeClassStat(id).catch(_sheetError);
    },
  });
  _drawMissingStats();
  SheetUI.renderClassFeatures(
    state.sheetData.classFeatures,
    (id) => state.sheet.removeClassFeature(id),
    (id, name, desc) => state.sheet.updateClassFeature(id, name, desc),
    (id) => editBar('classFeatures', id),
  );
}
// Scheda senza nemmeno una risorsa della sua classe (Ira, Punti concentrazione…): si aggiungono con un tocco
function _drawMissingStats() {
  const btn = document.getElementById('btn-class-resources');
  if (!btn) return;
  const list = missingStats(_classes, state.sheetData);
  btn.classList.toggle('hidden', !list.length);
  if (!list.length) return;
  btn.textContent = `Aggiungi quelle da ${className(state.sheetData.class).toLowerCase()} (${list.length})`;
  btn.title = list.map(s => s.label).join(', ');
  btn.onclick = () => { btn.classList.add('hidden'); state.sheet.addClassStats(list).catch(_sheetError); };
}

const _sheetError = (err) => UI.showError('Non salvato: ' + (err?.message ?? err), 'error-message-combat');

// Tiri contro la morte nella scheda: quelli del combattente in sessione (toccabili solo a 0 PF), della scheda fuori
function _drawDeathSaves() {
  const c = _tempHpOnCombatant() ? state.snapshot.combatants[state.myCombatantId] : null;
  if (!c) { SheetUI.renderDeathSaves(state.sheetData?.deathSaves); return; }
  SheetUI.renderDeathSaves(readDeathSaves(c), { enabled: isDown(c), note: isDead(c) ? 'Morto' : isStable(c) ? 'Stabile' : isDown(c) ? '' : 'A 0 PF' });
}

// Classi 2024 (json/classes.json): null finché non arrivano, o senza rete
let _classes = null;

function _populateClassSelect(currentValue) {
  const sel = document.getElementById('class-select');
  if (!sel) return;
  const add = (key, name) => {
    if (![...sel.options].some(o => o.value === key)) sel.add(new Option(name, key));
  };
  if (_classes) for (const [key, name] of classOptions(_classes)) add(key, name);
  if (currentValue) { add(currentValue, className(currentValue)); sel.value = currentValue; }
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
// Dove stanno i PF temporanei (e i tiri contro la morte) della scheda aperta: sul combattente in sessione, sulla scheda fuori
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
  // In sessione il campo "Temporanei" mostra i PF temporanei del combattente (mai mentre ci si scrive)
  const tempInput = document.getElementById('sheet-temp-hp');
  if (tempInput && _tempHpOnCombatant() && tempInput !== document.activeElement) {
    const t = Math.max(0, parseInt(snap.combatants[id].tempHp) || 0);
    tempInput.value = t > 0 ? String(t) : '';
  }
  _drawDeathSaves();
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
  const sheet = state.sheet, level = state.sheetData?.level ?? 1, cls = state.sheetData?.class;
  if (!sheet || !cls || level >= 20) return;
  if (!await askConfirm({ title: 'Salire di livello?', text: `${state.sheetData.characterName ?? 'Il personaggio'}: ${className(cls)}, livello ${level} → ${level + 1}`, confirmLabel: 'Avanti' })) return;

  let LevelUpUI;
  try { [_classes, { LevelUpUI }] = await Promise.all([loadClasses(), levelUpUI()]); }
  catch (err) { UI.showError('Serve la connessione: ' + err.message, 'error-message-combat'); return; }
  if (state.sheet !== sheet) return;   // scheda cambiata mentre arrivavano i dati
  const key = classKey(cls);
  if (!key) { UI.showError(`La classe «${cls}» non è nell'elenco: scegline una nella scheda, o cambia il livello a mano.`, 'error-message-combat'); return; }
  LevelUpUI.openLevelUp((subclass) => levelChanges(_classes, key, level + 1, state.sheetData, subclass), mod(state.sheetData.abilities?.con), async (done) => {
    LevelUpUI.close();
    try {
      const hp = Number(state.sheetData?.hpMax) || 0;
      await sheet.levelUp({ ...done, hpMax: hp ? hp + done.hpGained : null });   // mai scritti: quelli guadagnati da soli non sono il massimo
      if (state.myCombatantId && state.snapshot?.levelUpGranted?.[state.myCombatantId]) await state.session.clearLevelUpGrant(state.myCombatantId);
    } catch (err) { _sheetError(err); }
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
    onOpenConditions:   (id)                              => openConditionModal(id),
    onRemoveEffect:       (effectId)           => canRemoveEffect(effectId) && state.session.removeEffect(effectId).catch(err => UI.showError('Effetto non tolto: ' + err.message)),
    onRemoveEffectTarget: (effectId, targetId) => canRemoveEffect(effectId) && state.session.removeEffectTarget(effectId, targetId).catch(err => UI.showError('Effetto non tolto: ' + err.message)),
    onSetAction:        (id, text)                        => state.combatantManager.setAction(id, text),
    // Un'applicazione = uno o più bersagli con la stessa quantità; diventa l'ultima azione annullabile.
    onApplyToTargets:   async (sourceId, targetIds, delta, actionText, { slotLevel = null, spent = null, itemId = null, statLabel = null, statAmount = 1, effect = null } = {}) => {
      const actor  = nameFor(state.snapshot, sourceId) || 'Qualcuno';
      const unseen = isHidden(state.snapshot, sourceId);   // il nome dell'azione rivelerebbe la creatura
      let using    = actionText || state.snapshot.combatants?.[sourceId]?.currentAction || null;
      // Slot, quantità dell'oggetto, uso della capacità e segnalino si consumano qui, alla conferma
      const used = await spendResources(sourceId, { slotLevel, itemId, itemName: actionText, statLabel, statAmount, spent });
      if (used.slot) using = `${using ?? 'Incantesimo'} (slot ${ROMAN[slotLevel - 1]})`;
      const amount = Math.abs(delta);
      const entries = [], conc = [];
      for (const targetId of targetIds) {
        const target = state.snapshot.combatants?.[targetId]?.name ?? 'bersaglio';
        const logTarget = nameFor(state.snapshot, targetId) || target;
        const { change, before, after } = await state.combatantManager.updateHp(targetId, delta);
        if (change) entries.push({ id: targetId, name: target, change });
        await state.session.addActionLog({
          actor,
          target: logTarget,
          action: delta < 0 ? 'ha colpito' : 'ha curato',
          amount,
          type: delta < 0 ? 'damage' : 'heal',
          using: unseen ? null : using
        });
        if (delta < 0) {   // dopo la voce del danno: tiri contro la morte e concentrazione di chi l'ha subito
          await _logDeath(targetId, before, after, { hit: true });
          const ended = await checkConcentration(targetId, amount, after);
          if (ended) conc.push(ended);
        }
      }
      if (delta > 0) revealFog();
      // Incantesimo con durata: effetto sui bersagli (o su chi lancia, se è un'area o personale)
      const effectId = effect ? await createEffect(effect, sourceId, effect.onCaster ? [] : targetIds) : null;
      const me = state.session.isMaster ? 'Il master' : (state.snapshot.combatants?.[state.myCombatantId]?.name ?? actor);
      rememberHpAction({ delta, actorName: me, entries, ...used, effectId, conc });
    },
    // Finestra "Lancia" (barra azioni, incantesimo senza danni): consumo, effetto sui bersagli spuntati, diario
    onCastBuff: async (sourceId, targetIds, p = {}) => {
      const name = p.effect?.name || p.text || 'Incantesimo';
      const used = await spendResources(sourceId, { slotLevel: p.slotLevel ?? null, itemId: p.itemId ?? null, itemName: name, statLabel: p.statLabel ?? null, statAmount: p.statAmount ?? 1, spent: p.spent ?? null });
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
    onDeathSave,
    onDeathRoll,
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
          UI.showError('Ritratto non caricato: ' + err.message);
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
    document.getElementById('view-character').scrollTop = 0;   // un altro personaggio: si parte dall'alto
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
    if (on) _showTab(b);
  });
}
// Porta in vista la linguetta muovendo solo la sua fila: scrollIntoView muoverebbe anche la scheda (sul telefono si apriva a metà)
function _showTab(b) {
  const row = b.parentElement, r = b.getBoundingClientRect(), s = row.getBoundingClientRect();
  if (r.left < s.left) row.scrollLeft += r.left - s.left;
  else if (r.right > s.right) row.scrollLeft += r.right - s.right;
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
          UI.showError('Ritratto non caricato: ' + err.message);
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
      const { number, decimal } = el.dataset;
      const value = number === undefined ? el.value
        : fieldNumber(el.value, { min: el.min, max: el.max, auto: number === 'auto', decimal: decimal !== undefined });
      if (number !== undefined && el.value !== '' && el.value !== String(value)) el.value = value ?? '';   // min e max del campo valgono solo per le freccette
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
    if (_tempHpOnCombatant()) onDeathSave(state.myCombatantId, type, count);
    else state.sheet.setField(`deathSaves/${type}`, count);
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

  const resBtn = document.getElementById('btn-add-resource');
  if (resBtn && !resBtn._sheetBound) {
    resBtn._sheetBound = true;
    resBtn.addEventListener('click', () => editResource(null));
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
