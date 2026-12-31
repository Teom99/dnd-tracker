import { initializeApp }      from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import { getDatabase, ref, get, remove } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';

import { FIREBASE_CONFIG } from './config.js';
import { getSpellList, getConditionDescriptions } from './src/utils/DndApi.js';
import { Session }           from './src/data/Session.js';
import * as UI               from './src/ui/UI.js';
import * as GridUI           from './src/ui/GridUI.js';
import { state }             from './src/utils/state.js';
import { initCombatManagers, exitToHome, closeConditionModal, detachSessionListeners, setJoinBusy, undoLastHpAction, advanceTurn, previousTurn, takeMyTurn, refreshMyTurnButton } from './src/views/core.js';
import { renderGrid, rerenderGridFromSnapshot, toggleTemplatePlacement, toggleDrawMode, setDrawColor, clearPaint, setDrawTool, toggleDrawFill, setDrawSize, setDrawShape, undoPaint, redoPaint, undoBuild, redoBuild } from './src/logic/grid.js';
import { initSheet, makeCallbacks, refreshSpellLinks, restoreMySpellSlots } from './src/views/sheet.js';
import { LevelUp }   from './src/logic/LevelUp.js';
import { Ship }    from './src/data/Ship.js';
import { playerColor } from './src/utils/presence.js';
import { initTheme, toggleTheme } from './src/utils/theme.js';
import { icon } from './src/ui/icons.js';
import { num } from './src/utils/sanitize.js';
import { askConfirm, askText } from './src/ui/dialogs.js';
import * as CombatChrome from './src/ui/CombatChrome.js';
import { outsideKeys, droppedTokens, TERRAINS, WALL_MATS, PROP_KINDS } from './src/logic/mapBuild.js';
import { initKbdModality } from './src/ui/kbdModality.js';
import { initVeilFocus } from './src/ui/veilFocus.js';
import { watchKeyboard } from './src/utils/viewport.js';
import { watchConnection } from './src/ui/netStatus.js';
import { watchVersion } from './src/ui/update.js';
import { inAppNote } from './src/utils/browser.js';
import { isPermissionError } from './src/data/PlotGraphStore.js';
import { keepInView } from './src/utils/domPreserve.js';
import * as InitSheet from './src/ui/InitSheet.js';
import * as NotesPop from './src/ui/NotesPop.js';
import * as DiceUI from './src/ui/DiceUI.js';
import { spellBookUI, bestiaryUI, sheetImportView, levelUpUI, shipView, joinView, creaturesView, sceneUploadView, xpAwardView, encountersView, map3dUI, whenStill } from './src/utils/lazy.js';
import { pickFile } from './src/utils/pickFile.js';
import { preloadMonsterData, monsterByKey, monsterKeys } from './src/utils/monsterData.js';
import { buildMonsterBar, monsterAttacksMax } from './src/logic/monsterBar.js';
import { legacyMonsterKey } from './src/logic/bestiary.js';
import { startWhispers, refreshWhispers, openWhisperPicker } from './src/views/whispers.js';
import { rollPool, rollMessage, sanitizeRoll, myDiceColor, diceColorMap } from './src/logic/dice.js';
import { toolTransition, toolFromState, nextInTurnOrder, isShipEnabled, readActionBarPref, saveActionBarPref, turnAnnouncement, readDensity, progressionOf } from './src/logic/combatChrome.js';
import { sessionGate, gateKey } from './src/logic/renderGate.js';
import { readFog, listable, shownName } from './src/logic/fog.js';
import { revealFog, seesAll, turnFogOn } from './src/views/fog.js';
import * as ActionBarUI from './src/ui/ActionBarUI.js';
import { activate as activateBarItem } from './src/views/actionBar.js';
import { buildBar } from './src/logic/actionBar.js';
import { attacksPerAction } from './src/logic/actionCatalog.js';
import { readTurn, toggleTurn } from './src/logic/turnUse.js';
import { actionOptions } from './src/logic/actionLink.js';
import { spellKeyLookup, allSpells } from './src/utils/spellData.js';
import { listEffects } from './src/logic/effects.js';
import { noteDateFrom } from './src/logic/sessionNotes.js';
import { actionIconExists, preloadActionIcons } from './src/utils/actionIcons.js';
import { trajectoryClearButtons, trajectoryKeysOf } from './src/logic/trajectory.js';
import { listAreas, removableAreas, areaLabel, areaAuthor } from './src/logic/areas.js';
import { updateHomeAuthUI, loadCharacterLibrary, populateJoinPicker, populateCreaturePicker, saveUserSession, loadUserSessions } from './src/views/home.js';
import { openPlotPicker } from './src/views/plots.js';

// --- Tema chiaro/notte ---
// Il bottone mostra il tema a cui si passa: sole in notte, luna in chiaro.
function _syncThemeButtons() {
  const night = document.documentElement.dataset.theme === 'night';
  const label = night ? 'Tema chiaro' : 'Tema notte';
  const ico   = icon(night ? 'sun' : 'crescent');
  const home   = document.getElementById('btn-theme-toggle-home');
  const auth   = document.getElementById('btn-theme-toggle-auth');   // schermata di accesso (la topbar della home ha il suo, ma nascosto finché non si è dentro)
  const combat = document.getElementById('btn-theme-toggle-combat');
  home.innerHTML   = ico;
  auth.innerHTML   = ico;
  combat.innerHTML = `${ico}<span class="lbl">${label}</span>`;
  for (const b of [home, auth, combat]) { b.setAttribute('aria-label', label); b.title = label; }
}
document.getElementById('btn-theme-toggle-home').addEventListener('click', toggleTheme);
document.getElementById('btn-theme-toggle-auth').addEventListener('click', toggleTheme);
document.getElementById('btn-theme-toggle-combat').addEventListener('click', toggleTheme);
initTheme();
CombatChrome.init();
initKbdModality();
initVeilFocus();
watchKeyboard();
InitSheet.init();
// data-theme cambia anche senza click (cambio tema di sistema): si osserva l'attributo
new MutationObserver(_syncThemeButtons).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
_syncThemeButtons();

// --- Firebase init ---
const firebaseApp = initializeApp(FIREBASE_CONFIG);
const db          = getDatabase(firebaseApp);
const auth        = getAuth(firebaseApp);

// --- Inject Firebase instances into shared state ---
state.db   = db;
state.auth = auth;
state.session = new Session(db, auth);

// ─── HOME: Auth ───────────────────────────────────────────────────────────────

// La home si ridisegna quando cambia l'utente, comunque sia cambiato: un accesso
// col popup che si completa dopo che la promessa ha già fallito (succede quando
// il risultato arriva in ritardo dal dominio firebaseapp.com), un logout, un
// rientro. Deduplicato sull'uid per non rileggere libreria e sessioni due volte
// (avvio, click e listener chiamano tutti questa funzione).
let _authUiKey;
function _renderAuthUI(user) {
  const key = user ? `${user.uid}:${user.isAnonymous ? 'anon' : 'google'}` : null;
  if (key === _authUiKey) return;
  _authUiKey = key;
  if (!user) state.library = null;
  updateHomeAuthUI(user);
}
onAuthStateChanged(auth, user => _renderAuthUI(user));

// Molte scritture partono da un tocco senza che nessuno ne aspetti l'esito: se il database ne rifiuta una,
// la modifica sparirebbe in silenzio (la pagina torna da sola ai dati di prima)
window.addEventListener('unhandledrejection', (e) => {
  if (isPermissionError(e.reason)) UI.showError('Modifica non salvata: il database l\'ha rifiutata.');
});

// Errore dell'accesso Google -> messaggio leggibile. null = niente da dire
// (l'utente ha annullato o ha aperto un secondo popup).
function _googleAuthMessage(err) {
  if (inAppNote() && err?.code !== 'auth/network-request-failed') return inAppNote();
  switch (err?.code) {
    case 'auth/cancelled-popup-request':
      return null;
    case 'auth/popup-closed-by-user':
      return "La finestra di Google si è chiusa senza completare l'accesso. Se non l'hai chiusa tu, " +
             'il browser o un\'estensione (blocco tracker, privacy) potrebbe impedire il passaggio dei dati: ' +
             'riprova, oppure prova con le estensioni disattivate o un altro browser.';
    case 'auth/popup-blocked':
      return 'Il browser ha bloccato la finestra di accesso: consenti i popup per questo sito e riprova.';
    case 'auth/unauthorized-domain':
      return 'Questo indirizzo non è autorizzato per l\'accesso Google (Firebase → Authentication → Domini autorizzati).';
    case 'auth/network-request-failed':
      return 'Connessione assente o instabile: riprova.';
    case 'auth/web-storage-unsupported':
      return 'Il browser blocca lo storage necessario all\'accesso (cookie/dati dei siti): controlla le impostazioni di privacy.';
    default:
      return `Errore accesso Google${err?.code ? ` (${err.code})` : ''}: ${err?.message ?? err}`;
  }
}

// Il popup può fallire lato promessa mentre l'accesso va comunque a buon fine
// (risultato arrivato in ritardo): prima di mostrare un errore si aspetta un
// attimo e si guarda se nel frattempo l'utente è entrato.
async function _googleSignIn(run) {
  try {
    await run();
    _renderAuthUI(auth.currentUser);
    return true;
  } catch (err) {
    console.error('[auth] accesso Google fallito:', err.code, err);
    await new Promise(r => setTimeout(r, 1500));
    const u = auth.currentUser;
    if (u && !u.isAnonymous) {
      _renderAuthUI(u);
      return true;
    }
    const msg = _googleAuthMessage(err);
    if (msg) UI.showError(msg, 'error-message', 10000);
    return false;
  }
}

if (inAppNote()) {
  const note = document.getElementById('auth-inapp');
  note.textContent = inAppNote();
  note.classList.remove('hidden');
}

document.getElementById('btn-google-signin').addEventListener('click', async () => {
  const btn = document.getElementById('btn-google-signin');
  const html = btn.innerHTML;   // il logo com'è in index.html
  btn.disabled = true;
  btn.textContent = 'Accesso in corso...';
  await _googleSignIn(() => state.session.signInWithGoogle());
  btn.disabled = false;
  btn.innerHTML = html;
});

document.getElementById('btn-anon-signin').addEventListener('click', async () => {
  try {
    await state.session.signInAnonymous();
    _renderAuthUI(auth.currentUser);
  } catch (err) {
    UI.showError('Errore: ' + err.message);
  }
});

document.getElementById('btn-sign-out').addEventListener('click', async () => {
  await state.session.signOut();
  _renderAuthUI(null);
});

document.getElementById('btn-upgrade-google').addEventListener('click', async () => {
  const btn = document.getElementById('btn-upgrade-google');
  btn.disabled = true;
  await _googleSignIn(() => state.session.upgradeToGoogle());
  btn.disabled = false;
});

// ─── HOME: Libreria personaggi ────────────────────────────────────────────────

document.getElementById('btn-create-player').addEventListener('click', async () => {
  if (!state.library) return;
  const [classesData, { LevelUpUI }] = await Promise.all([LevelUp.load(), levelUpUI()]);
  LevelUpUI.openCreation(classesData, async (confirmed) => {
    const btn = document.getElementById('btn-levelup-confirm');
    if (btn.disabled) return;
    btn.disabled = true;   // un secondo tocco mentre si salva creerebbe due personaggi
    try {
      await state.library.createWithData(confirmed.name, 'player', confirmed);
      LevelUpUI.close();
    } catch (err) {
      UI.showNotification('Personaggio non creato: ' + err.message, 'error');
    } finally { btn.disabled = false; }
    loadCharacterLibrary();
    populateJoinPicker();
  });
});

document.getElementById('btn-import-character').addEventListener('click', async () => {
  if (!state.library) return;
  const file = await pickFile();   // finestra aperta durante il clic, poi il modulo
  if (file && await (await sheetImportView()).importNewCharacter(file)) { loadCharacterLibrary(); populateJoinPicker(); }
});

document.getElementById('btn-create-creature').addEventListener('click', async () => {
  const name = await askText({ title: 'Nuova creatura', label: 'Nome della creatura', confirmLabel: 'Aggiungi' });
  if (!name) return;
  await state.library.create(name, 'creature');
  loadCharacterLibrary();
});

// ─── HOME: Crea sessione (master) ─────────────────────────────────────────────

document.getElementById('btn-create-session').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;   // un secondo tocco mentre si aspetta la rete aprirebbe due sessioni
  try {
    const progressionMode = document.getElementById('select-progression-mode')?.value ?? 'xp';
    const code = await state.session.create({ progressionMode });
    state.myUid = state.session.currentUid;
    initCombatManagers(code);
    await saveUserSession(state.myUid, code, null, null, 'master', null);
    _enterCombatView(code, true);
  } catch (err) {
    UI.showError('Errore nella creazione della sessione: ' + err.message);
  } finally {
    btn.disabled = false;
  }
});

// ─── HOME: Entra nella sessione (giocatore) ───────────────────────────────────

document.getElementById('form-join').addEventListener('submit', async (e) => {
  e.preventDefault();

  const code       = document.getElementById('input-session-code').value.trim().toUpperCase();
  const name       = document.getElementById('input-pg-name').value.trim();
  const initiative = document.getElementById('input-pg-initiative').value || '0';

  if (!code || !name) {
    UI.showError('Inserisci codice sessione e nome personaggio.');
    return;
  }

  setJoinBusy(true);

  try {
    await joinView().then((m) => m.joinAsCharacter(code, name, state.selectedJoinCharId ?? null, initiative, { enterCombatView: _enterCombatView }));
  } catch (err) {
    if (!err.cancelled) UI.showError(err.message);
    setJoinBusy(false);
  }
});

// Tasto "Entra" diretto sotto ogni personaggio della libreria (bypassa il
// form/picker principale — usa il charId della card, nessuna ambiguità).
document.addEventListener('dnd:join-with-character', async (e) => {
  const { code, charId, name } = e.detail;
  if (!code || !charId) return;
  try {
    await joinView().then((m) => m.joinAsCharacter(code, name, charId, undefined, { enterCombatView: _enterCombatView }));
  } catch (err) {
    if (!err.cancelled) UI.showError(err.message);
    // riattiva campo e tasto della carta SENZA ricaricare la libreria: il codice digitato resta lì
    const form = [...document.querySelectorAll('.char-lib-join')].find(f => f.dataset.id === charId);
    form?.querySelectorAll('input, button').forEach(el => { el.disabled = false; });
    if (!form) loadCharacterLibrary();
  }
});

// ─── COMBAT: Aggiungi creatura (solo master) ──────────────────────────────────

document.getElementById('btn-open-add-creature').addEventListener('click', () => creaturesView().then(whenStill((m) => m.openAddCreature())));

// ─── COMBAT: Aggiungi compagno (player only) ──────────────────────────────────

document.getElementById('btn-open-add-pet').addEventListener('click', () => creaturesView().then(whenStill((m) => m.openAddPet())));

// Dock giocatore — azioni rapide (condizioni, scheda, fine turno, death saves)
function _onDockClick(e) {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  if (action === 'dock-more') { CombatChrome.set({ moreOpen: !state.ui.moreOpen, spellsOpen: false }); return; }
  if (btn.closest('#dock-more')) CombatChrome.set({ moreOpen: false });
  const cb = makeCallbacks();
  // Per il master il soggetto del dock è la creatura/PG selezionato da carte o iniziativa; per il player è il proprio combattente
  const subjectId = state.session?.isMaster ? state.selectedDockId : state.myCombatantId;
  if (!subjectId) return;
  if (action === 'dock-conditions') { cb.onOpenConditions?.(subjectId); return; }
  if (action === 'dock-spells') {
    const open = !state.ui.spellsOpen;
    if (open) UI.renderSpellsPopover(state.sheet ? (state.sheetData || {}) : null);
    CombatChrome.set({ spellsOpen: open });
    return;
  }
  if (action === 'view-stat-block') {
    _openMonsterPane(btn.dataset.monsterKey);
    return;
  }
  if (action === 'dock-sheet') {
    // Seconda pressione con la scheda aperta: la richiude come "Indietro"
    if (document.body.classList.contains('sheet-only')) document.getElementById('btn-back-to-combat').click();
    else cb.onOpenSheet?.();
    return;
  }
  if (action === 'dock-spellbook')  { spellBookUI().then(whenStill((m) => m.open({ from: 'combat' }))); return; }
  if (action === 'dock-notes')      { NotesPop.toggle(); return; }
  if (action === 'dock-end-turn')   { cb.onEndTurn?.(); return; }
  if (action === 'dock-attack' || action === 'dock-heal') {
    const combatants = listable(state.snapshot, Object.entries(state.snapshot?.combatants ?? {})
      .map(([id, c]) => ({ id, ...c })), state.session?.isMaster);
    UI.openDockActionModal(action === 'dock-attack' ? 'damage' : 'heal', subjectId, combatants, cb);
    return;
  }
  if (action === 'death-save') {
    const type  = btn.dataset.type;
    const index = parseInt(btn.dataset.index);
    const on    = btn.classList.contains('on');
    cb.onDeathSave?.(type, on ? index : index + 1);
    return;
  }
}
document.getElementById('my-dock')?.addEventListener('click', _onDockClick);
document.getElementById('action-bar')?.addEventListener('click', _onDockClick);
document.getElementById('dock-more')?.addEventListener('click', _onDockClick);

// Popover incantesimi: i rombi degli slot (stessa scrittura della scheda) e i comandi del popover
document.getElementById('spells-pop')?.addEventListener('click', (e) => {
  // composedPath: il popover si ridisegna a ogni snapshot, il bersaglio del clic può essere già staccato
  const hit = (sel) => {
    for (const n of e.composedPath()) {
      if (n === e.currentTarget) break;
      if (n.matches?.(sel)) return n;
    }
    return null;
  };
  const dia = hit('[data-slot-level]');
  if (dia) {
    const lvl  = dia.dataset.slotLevel;
    const slot = state.sheetData?.spellSlots?.[lvl] || {};
    const max  = slot.max ?? 0, used = slot.used ?? 0;
    const next = dia.classList.contains('free') ? used + 1 : used - 1;   // rombo pieno = libero → lo uso
    state.sheet?.setSpellSlotsUsed(lvl, Math.max(0, Math.min(max, next)));
    return;
  }
  const link = hit('[data-spell-key]');
  if (link) {
    CombatChrome.set({ spellsOpen: false });
    document.dispatchEvent(new CustomEvent('dnd:open-spell', { detail: { key: link.dataset.spellKey, from: 'combat' } }));
    return;
  }
  if (hit('#btn-spells-book')) { CombatChrome.set({ spellsOpen: false }); spellBookUI().then(whenStill((m) => m.open({ from: 'combat' }))); return; }
  if (hit('#btn-spells-close')) { CombatChrome.set({ spellsOpen: false }); return; }
  if (hit('#btn-spells-sheet')) { CombatChrome.set({ spellsOpen: false }); makeCallbacks().onOpenSheet?.(); }
});

// Dock master: mostra il combattente selezionato (da carte o tabella iniziativa)
function _refreshMasterDock() {
  if (!state.session?.isMaster) return;
  const id  = state.selectedDockId;
  const raw = id ? state.snapshot?.combatants?.[id] : null;
  UI.renderMasterDock(raw ? { ...raw, id } : null);
}

// Imposta il soggetto del dock (indipendente dalla selezione/movimento griglia)
function _setDockSubject(id) {
  state.selectedDockId = id;
  _renderMyDock();             // dock del master o barra della creatura
  _renderCombatLists();        // aggiorna l'evidenziazione delle carte
  rerenderGridFromSnapshot(); // aggiorna l'evidenziazione della tabella iniziativa
}

document.addEventListener('dnd:dock-select', (e) => _setDockSubject(e.detail?.id ?? null));

// Dalla riga dell'iniziativa: stella dell'ispirazione (il numero si modifica solo dal dettaglio)
document.addEventListener('dnd:toggle-inspiration', (e) => {
  makeCallbacks().onToggleInspiration?.(e.detail.id, e.detail.current);
});
document.addEventListener('dnd:rerender-grid', () => rerenderGridFromSnapshot());
document.addEventListener('dnd:grid-mode-changed', () => _syncGridModeUI());

// ─── Bestiario: scheda mostro accanto alla mappa (solo master) ────────────────

function _openMonsterPane(key) {
  if (!key || !state.session?.isMaster) return;
  CombatChrome.set({ drawer: 'monster', monsterKey: key, menuOpen: false });
}

// Bottone "Scheda mostro" nelle card creature
document.getElementById('creature-list').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action="view-stat-block"]');
  if (btn) _openMonsterPane(btn.dataset.monsterKey);
});
document.getElementById('btn-monster-open-book')?.addEventListener('click', () => {
  if (state.ui.monsterKey) { const monsterKey = state.ui.monsterKey; bestiaryUI().then(whenStill((m) => m.open({ monsterKey }))); }
});
// I dati arrivano dopo il primo render: ridisegna card, dock e titolo del pannello
document.addEventListener('dnd:monsters-loaded', () => {
  sessionGate.reset();   // dati nuovi: il prossimo snapshot ridisegna tutto
  if (!state.snapshot) return;
  _renderCombatLists();
  _renderMyDock();
  CombatChrome.apply();
});

// ─── D&D API: Spell Autocomplete (custom floating dropdown) ──────────────────

{
  let _spellList        = null;
  let _activeSpellInput = null;

  // Preload in background: ready when the user opens the sheet
  getSpellList().then(list => { _spellList = list; }).catch(() => {});

  // Box flotante — stile completamente inline per evitare conflitti con .api-suggestions
  const _spellBox = document.createElement('ul');
  _spellBox.id = 'spell-suggestions';
  _spellBox.style.cssText = [
    'position:fixed', 'z-index:200', 'list-style:none', 'display:none',
    `background:var(--c-paper)`, `border:1px solid var(--c-rule)`,
    `border-radius:0 0 var(--r) var(--r)`,
    'max-height:220px', 'overflow-y:auto',
    `box-shadow:0 4px 14px var(--c-shadow)`, 'margin:0', 'padding:0',
  ].join(';');
  document.body.appendChild(_spellBox);

  function _hideSpellBox() { _spellBox.style.display = 'none'; }
  function _showSpellBox()  { _spellBox.style.display = 'block'; }

  async function _showSpellSuggestions(input, q) {
    _activeSpellInput = input;
    _spellBox.replaceChildren();
    if (q.length < 1) { _hideSpellBox(); return; }

    if (!_spellList) _spellList = await getSpellList().catch(() => []);
    const matches = _spellList.filter(s => s.name.toLowerCase().includes(q.toLowerCase())).slice(0, 8);
    if (!matches.length) { _hideSpellBox(); return; }

    const rect = input.getBoundingClientRect();
    _spellBox.style.top   = `${rect.bottom + window.scrollY}px`;
    _spellBox.style.left  = `${rect.left}px`;
    _spellBox.style.width = `${rect.width}px`;
    _spellBox.style.right = 'auto';

    matches.forEach(s => {
      const li = document.createElement('li');
      li.className   = 'api-suggestion-item';
      li.textContent = s.name;
      li.addEventListener('mousedown', (e) => {
        e.preventDefault();
        if (_activeSpellInput) _activeSpellInput.value = s.name;
        _hideSpellBox();
      });
      _spellBox.appendChild(li);
    });
    _showSpellBox();
  }

  // Event delegation su tutto il documento — funziona anche dopo re-render di SheetUI
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.id === 'cantrip-name' || el.closest('form[data-spell-level]')) {
      _showSpellSuggestions(el, el.value);
    }
  });

  document.addEventListener('focusout', (e) => {
    if (e.target === _activeSpellInput)
      setTimeout(() => _hideSpellBox(), 150);
  });

  document.addEventListener('click', (e) => {
    if (e.target !== _activeSpellInput && !_spellBox.contains(e.target))
      _hideSpellBox();
  });
}

// ─── D&D API: Condition Descriptions (background) ────────────────────────────

let _conditionDescriptions = null;

setTimeout(async () => {
  try { _conditionDescriptions = await getConditionDescriptions(); }
  catch { /* graceful degradation */ }
}, 3000);

{
  const condList = document.getElementById('condition-list');
  const descEl   = document.getElementById('condition-api-desc');

  condList.addEventListener('mouseover', (e) => {
    const btn = e.target.closest('[data-condition]');
    if (!btn || !descEl) return;
    const desc = _conditionDescriptions?.get(btn.dataset.condition) ?? '';
    descEl.textContent  = desc;
    descEl.style.opacity = desc ? '1' : '0';
  });

  condList.addEventListener('mouseleave', (e) => {
    if (descEl?.contains(e.relatedTarget)) return;
    if (descEl) descEl.style.opacity = '0';
  });

  descEl?.addEventListener('mouseleave', (e) => {
    if (condList.contains(e.relatedTarget)) return;
    if (descEl) descEl.style.opacity = '0';
  });
}

// ─── COMBAT: Turno, Reset, Copia, Esci ───────────────────────────────────────

document.getElementById('btn-next-turn').addEventListener('click', () => advanceTurn());
document.getElementById('btn-prev-turn').addEventListener('click', () => previousTurn());
document.getElementById('btn-my-turn').addEventListener('click', () => takeMyTurn());

document.getElementById('btn-reset').addEventListener('click', async () => {
  if (!await askConfirm({ title: 'Resettare l\'incontro?', text: 'Tutti i combattenti verranno rimossi dall\'incontro.', confirmLabel: 'Resetta', danger: true })) return;
  await state.combatantManager.removeAll();
  // Senza questo, grid/ restava pieno di voci orfane: i combattenti erano
  // spariti ma le loro celle risultavano ancora occupate — e siccome il token
  // non viene più disegnato, erano celle occupate INVISIBILI che bloccavano
  // per sempre piazzamento e muri.
  await state.session.clearAllGridPositions();
  if (state.snapshot?.seen) {   // le creature viste non ci sono più
    try { await state.session.reveal({ seen: null }); } catch (err) { console.warn('creature viste non cancellate', err); }
  }
  try { await state.session.clearEffects(); } catch (err) { console.warn('effetti non cancellati', err); }
  await state.tracker.reset();
  await state.session.addLogEvent('Incontro resettato - tutti i combattenti rimossi', 'turn');
});

document.getElementById('btn-undo-hp').addEventListener('click', () => undoLastHpAction());

// Riposo breve/lungo: conferma, cura del gruppo, effetti a scadenza, diario
async function _rest(kind, { title, text, log }) {
  if (!await askConfirm({ title, text, confirmLabel: title })) return;
  await state.combatantManager.restParty(kind);
  revealFog();   // un eroe rialzato torna a vedere
  try { await state.session.restEffects(kind); } catch (err) { console.warn('effetti non aggiornati dal riposo', err); }
  await state.session.addLogEvent(log, 'heal', { rest: kind });
  if (kind === 'long') restoreMySpellSlots(state.snapshot?.combatants);   // gli altri lo fanno quando vedono la voce del diario
}
document.getElementById('btn-rest-short').addEventListener('click', () => _rest('short', {
  title: 'Riposo breve', text: 'Tutti i giocatori (e i famigli) recuperano metà della loro vita massima.',
  log: 'Riposo breve — il gruppo recupera metà della vita massima' }));
document.getElementById('btn-rest-long').addEventListener('click', () => _rest('long', {
  title: 'Riposo lungo', text: 'Tutti i giocatori (e i famigli) recuperano tutta la vita e perdono gli HP temporanei.',
  log: 'Riposo lungo — il gruppo recupera tutta la vita' }));

document.getElementById('btn-copy-code').addEventListener('click', () => {
  const code = state.session.code;
  Promise.resolve().then(() => navigator.clipboard.writeText(code)).then(() => {   // appunti assenti (http, browser interni): stesso avviso del rifiuto
    const lbl = document.querySelector('#btn-copy-code .lbl');
    if (!lbl) return;
    lbl.textContent = 'Codice copiato';
    setTimeout(() => (lbl.textContent = 'Copia codice'), 2000);
  }).catch(() => UI.showNotification(`Copia non riuscita: il codice è ${code}`, 'info', 'copy', { duration: 6000 }));
});

document.getElementById('btn-whisper').addEventListener('click', openWhisperPicker);

document.getElementById('btn-exit-session').addEventListener('click', async () => {
  if (!await askConfirm({ title: 'Uscire dalla sessione?', text: 'Potrai rientrare dalla home con lo stesso codice.', confirmLabel: 'Esci' })) return;
  exitToHome();
});

document.getElementById('btn-clear-log').addEventListener('click', async () => {
  if (await askConfirm({ title: 'Svuotare il diario?', text: 'Le voci verranno cancellate per tutta la compagnia.', confirmLabel: 'Svuota', danger: true })) {
    state.session.clearLogs();
  }
});

function _setShipPanelOpen(open) {
  state.shipPanelOpen = open;
  document.querySelector('.combat-shell').classList.toggle('hidden', open);
  document.getElementById('ship-panel').classList.toggle('hidden', !open);
  if (open) { const still = whenStill((m) => state.shipPanelOpen && m.renderShipPanel());
    shipView().then((m) => { m.bindShipEvents(); still(m); }); }   // gestori sempre (idempotenti): il listener può disegnare il pannello dopo
}

document.getElementById('btn-toggle-ship').addEventListener('click', () => {
  _setShipPanelOpen(!state.shipPanelOpen);
});

document.getElementById('toggle-ship-enabled').addEventListener('change', (e) => {
  if (state.session) state.session.setShipEnabled(e.target.checked);
});

// Nebbia di guerra (solo master)
const _fogRadius = document.getElementById('select-fog-radius');
_fogRadius.replaceChildren(...Array.from({ length: 29 }, (_, i) => new Option(`${i + 2} caselle`, i + 2)));

function _applyFogUI() {
  const { on, radius } = readFog(state.snapshot);
  if (!on) state.fogPreview = false;
  document.getElementById('toggle-fog').checked = on;
  _fogRadius.value = radius;
  const preview = document.getElementById('btn-fog-preview');
  preview.disabled = !on;
  preview.classList.toggle('active', state.fogPreview);
  preview.setAttribute('aria-pressed', String(state.fogPreview));
  document.getElementById('btn-fog-reset').disabled = !on;
}

const _fogFailed = (err) => UI.showError('Nebbia non salvata: ' + err.message);
const _setFog = (patch) => { if (state.session?.isMaster) state.session.setFog(patch).then(revealFog).catch(_fogFailed); };
document.getElementById('toggle-fog').addEventListener('change', (e) => {
  if (!e.target.checked) return _setFog({ on: false });
  if (!state.session?.isMaster) return;
  turnFogOn().then((on) => (on ? revealFog() : _applyFogUI())).catch(_fogFailed);
});
_fogRadius.addEventListener('change', () => _setFog({ radius: Number(_fogRadius.value) }));
document.getElementById('btn-fog-preview').addEventListener('click', () => {
  state.fogPreview = !state.fogPreview;
  _applyFogUI();
  rerenderGridFromSnapshot();
  // l'anteprima vale anche per card e titolo del turno (dock, barra e bersagli del master restano interi)
  if (state.snapshot) {
    _renderCombatLists();
    _renderTurnTitle(state.snapshot, state.tracker.sortedCombatants(state.snapshot.combatants));
    CombatChrome.apply();
  }
  if (state.shipPanelOpen) shipView.loaded()?.renderShipPanel();
});
document.getElementById('btn-fog-reset').addEventListener('click', async () => {
  if (!state.session?.isMaster) return;
  if (!await askConfirm({ title: 'Nascondere di nuovo tutto?', text: 'Le caselle esplorate e le creature già viste tornano nascoste. Resta in vista solo ciò che gli eroi vedono adesso.', confirmLabel: 'Nascondi', danger: true })) return;
  state.session.hideAll().then(revealFog).catch(_fogFailed);
});

const _expandedNoteIds = new Set();
let   _noteLocks       = {};

// Salvataggi in attesa delle cronache: 'idNota/campo' → { timer, run }. Partono da soli dopo una pausa, oppure subito
// uscendo dalla sessione o mettendo via l'app (iPhone la può chiudere senza avvisare); eliminando la nota si scartano.
const _noteWrites = new Map();
function _saveNoteLater(noteId, field, value, ms) {
  const key = `${noteId}/${field}`, session = state.session;
  clearTimeout(_noteWrites.get(key)?.timer);
  const run = () => {
    clearTimeout(_noteWrites.get(key)?.timer);
    _noteWrites.delete(key);
    session.updateSessionNote(noteId, { [field]: value }).catch(err => UI.showError('Nota non salvata: ' + err.message, 'error-message-combat'));
  };
  _noteWrites.set(key, { timer: setTimeout(run, ms), run });
}
const _flushNotes = () => { for (const w of [..._noteWrites.values()]) w.run(); };
const _dropNoteWrites = (noteId) => { for (const [k, w] of _noteWrites) if (k.startsWith(noteId + '/')) { clearTimeout(w.timer); _noteWrites.delete(k); } };
document.addEventListener('dnd:session-leaving', () => {
  _flushNotes();
  for (const [id, l] of Object.entries(_noteLocks)) if (l?.uid === state.myUid) state.session.releaseNoteLock(id).catch(() => {});   // se no resta bloccata per gli altri
  _expandedNoteIds.clear();
  _noteLocks = {};
});
document.addEventListener('visibilitychange', () => { if (document.hidden) _flushNotes(); });
window.addEventListener('pagehide', _flushNotes);

function _renderSessionNotes() {
  UI.renderSessionNotes(
    state.snapshot?.sessionNotes ?? {},
    true,
    _expandedNoteIds,
    _noteLocks,
    state.myUid
  );
}

// ─── SCENA ────────────────────────────────────────────────────────────────────

// Finestra di caricamento della scena: al primo uso (src/views/sceneUpload.js). Qui restano i gestori che leggono
// il file durante l'evento (scelta, trascina, incolla): il browser lo concede solo lì.
const _inputSceneImage   = document.getElementById('input-scene-image');
const _sceneUploadModal  = document.getElementById('scene-upload-modal');
const _sceneDropZone     = document.getElementById('scene-drop-zone');
const _openSceneUpload = () => sceneUploadView().then(whenStill((m) => m.openSceneUpload()));
const _handleSceneFile = (file, name) => sceneUploadView().then((m) => m.handleSceneFile(file, name));

document.getElementById('btn-upload-scene').addEventListener('click', _openSceneUpload);
document.getElementById('btn-change-scene').addEventListener('click', _openSceneUpload);

// File picker: vale tutto il riquadro (il clic sul bottone arriva fin qui)
_sceneDropZone.addEventListener('click', () => _inputSceneImage.click());
_inputSceneImage.addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  e.target.value = '';
  await _handleSceneFile(file);
});

// Drag & drop
_sceneDropZone.addEventListener('dragover',  (e) => { e.preventDefault(); _sceneDropZone.classList.add('drag-over'); });
_sceneDropZone.addEventListener('dragleave', ()  => { _sceneDropZone.classList.remove('drag-over'); });
_sceneDropZone.addEventListener('drop', async (e) => {
  e.preventDefault();
  _sceneDropZone.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file?.type.startsWith('image/')) await _handleSceneFile(file);
});

// Paste (scoped al modal aperto)
document.addEventListener('paste', async (e) => {
  if (_sceneUploadModal.classList.contains('hidden')) return;
  const imageItem = Array.from(e.clipboardData?.items ?? []).find(i => i.type.startsWith('image/'));
  if (!imageItem) return;
  await _handleSceneFile(imageItem.getAsFile(), 'Immagine incollata');
});

// Scena in finestra: chiunque può caricarla, cambiarla ed eliminarla; chiudere vale solo per chi chiude.
document.getElementById('btn-clear-scene').addEventListener('click', () => sceneUploadView().then(whenStill((m) => m.deleteScene())));
document.getElementById('btn-close-scene').addEventListener('click', UI.closeSceneLocally);
// Libro degli incantesimi: si apre dal menu e da qualunque punto con dnd:open-spell
document.getElementById('btn-open-bestiary')?.addEventListener('click', () => bestiaryUI().then(whenStill((m) => m.open())));
document.getElementById('btn-open-plots')?.addEventListener('click', () => { if (state.session?.isMaster) openPlotPicker(); });
document.getElementById('btn-save-encounter')?.addEventListener('click', () => { if (state.session?.isMaster) encountersView().then(whenStill((m) => m.saveCurrentEncounter())); });
document.getElementById('btn-open-encounters')?.addEventListener('click', () => { if (state.session?.isMaster) encountersView().then(whenStill((m) => m.openEncounterPicker())); });
document.getElementById('btn-open-spellbook').addEventListener('click', () => spellBookUI().then(whenStill((m) => m.open({ from: 'combat' }))));
document.getElementById('btn-sheet-spellbook')?.addEventListener('click', () => spellBookUI().then(whenStill((m) => m.open({ from: 'sheet' }))));
document.addEventListener('dnd:open-spell', (e) => { const { key, from } = e.detail || {}; if (key) spellBookUI().then(whenStill((m) => m.open({ spellKey: key, from }))); });
// Il JSON del libro è arrivato: i nomi di scheda e dock diventano link
document.addEventListener('dnd:spells-loaded', () => { refreshSpellLinks(); sessionGate.reset(); _renderMyDock(); });
document.getElementById('btn-view-scene').addEventListener('click', UI.openSceneLocally);
document.getElementById('scene-modal').addEventListener('click', (e) => { if (e.target.id === 'scene-modal') UI.closeSceneLocally(); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || state.ui.plotOpen) return;   // sopra c'è l'editor delle Trame: l'Esc è suo
  const upload = document.getElementById('scene-upload-modal');
  if (!upload.classList.contains('hidden')) { upload.classList.add('hidden'); return; }   // prima il caricamento, poi la scena
  UI.closeSceneLocally();
});

// ─── CRONACHE: Note di sessione collaborative ─────────────────────────────────

document.getElementById('btn-add-session-note').addEventListener('click', async () => {
  if (!state.session) return;
  const newId = await state.session.addSessionNote();
  if (newId) {
    _expandedNoteIds.add(newId);
    // Firebase listener potrebbe aver già re-renderizzato prima che newId fosse in _expandedNoteIds;
    // forziamo subito un secondo render con la nota espansa.
    _renderSessionNotes();
    document.getElementById('session-notes-list')
      ?.querySelector(`[data-note-id="${newId}"] .note-textarea`)
      ?.focus();
  }
});

document.getElementById('session-notes-list').addEventListener('click', async (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

  // Delete va controllato PRIMA di toggle: il bottone × è dentro l'header toggle
  const deleteEl = e.target.closest('[data-action="delete"]');
  if (deleteEl) {
    if (await askConfirm({ title: 'Eliminare la nota?', text: 'La nota sparirà per tutta la compagnia.', confirmLabel: 'Elimina', danger: true })) {
      const id = deleteEl.dataset.noteId;
      _expandedNoteIds.delete(id);
      _dropNoteWrites(id);
      state.session.releaseNoteLock(id).catch(() => {});
      await state.session.deleteSessionNote(id).catch(err => UI.showError('Nota non eliminata: ' + err.message, 'error-message-combat'));
    }
    return;
  }

  const toggleEl = e.target.closest('[data-action="toggle"]');
  if (toggleEl) {
    const id = toggleEl.dataset.noteId;
    _expandedNoteIds.has(id) ? _expandedNoteIds.delete(id) : _expandedNoteIds.add(id);
    _renderSessionNotes();
  }
});

document.getElementById('session-notes-list').addEventListener('input', (e) => {
  const noteId = e.target.dataset.noteId;
  if (!noteId || !state.session) return;

  if (e.target.classList.contains('note-textarea'))    _saveNoteLater(noteId, 'content', e.target.value, 1200);
  if (e.target.classList.contains('note-title-input')) _saveNoteLater(noteId, 'title', e.target.value, 800);
  if (e.target.classList.contains('note-date-input')) {
    const date = noteDateFrom(e.target.value);   // data svuotata o a metà: si tiene quella di prima
    if (date !== null) _saveNoteLater(noteId, 'date', date, 600);
  }
});

document.getElementById('session-notes-list').addEventListener('focusin', (e) => {
  const el = e.target.closest('.note-textarea, .note-title-input');
  if (!el || !state.session || !state.myUid) return;
  const noteId = el.dataset.noteId;
  const lock = _noteLocks[noteId];
  if (lock && lock.uid !== state.myUid) return;
  const name  = state.sheetData?.characterName || state.session.displayName || 'Giocatore';
  state.session.acquireNoteLock(noteId, state.myUid, name, playerColor(state.myUid));
});

document.getElementById('session-notes-list').addEventListener('focusout', (e) => {
  const el = e.target.closest('.note-textarea, .note-title-input');
  if (!el || !state.session) return;
  const noteId    = el.dataset.noteId;
  const noteEntry = e.target.closest('.note-entry');
  // Rilascia solo se il focus esce dalla nota intera (es. da textarea a titolo = mantieni lock)
  if (noteEntry && noteEntry.contains(e.relatedTarget)) return;
  state.session.releaseNoteLock(noteId);
});

// Modal archivio note (aperto da home.js tramite evento)
document.getElementById('btn-notes-archive-close').addEventListener('click', () => {
  document.getElementById('notes-archive-modal').classList.add('hidden');
});
document.getElementById('notes-archive-modal').addEventListener('click', (e) => {
  if (e.target === document.getElementById('notes-archive-modal'))
    document.getElementById('notes-archive-modal').classList.add('hidden');
});

// ─── PROGRESSIONE: Modalità e assegnazione XP ────────────────────────────────

document.getElementById('select-progression-mode-live').addEventListener('change', (e) => {
  if (state.session) state.session.setProgressionMode(e.target.value);
});

document.getElementById('xp-award-section').addEventListener('click', () => xpAwardView().then(whenStill((m) => m.openXpAward())));

// ─── SCHEDA: Torna indietro ───────────────────────────────────────────────────

document.getElementById('btn-back-to-combat').addEventListener('click', () => {
  document.body.classList.remove('sheet-only');
  const embedded = window.matchMedia('(min-width: 1100px)').matches
    && document.body.classList.contains('has-sheet')
    && document.body.classList.contains('in-combat');
  if (embedded) return;
  if (state.sheetReturnView === 'view-home') {
    document.body.classList.remove('has-sheet');
    UI.showView('view-home');
    loadCharacterLibrary();
  } else {
    UI.showView('view-combat');
  }
});

// ─── MODAL Condizioni ─────────────────────────────────────────────────────────

document.getElementById('btn-close-modal').addEventListener('click', closeConditionModal);
document.getElementById('condition-modal').addEventListener('click', (e) => {
  if (e.target === document.getElementById('condition-modal')) closeConditionModal();
});

// ─── Rejoin via evento custom da home.js ─────────────────────────────────────

document.addEventListener('dnd:home-refresh', () => {
  const uid = auth.currentUser?.uid;
  if (uid) { loadUserSessions(uid); loadCharacterLibrary(); populateJoinPicker(); }
});

document.addEventListener('dnd:rejoin', (e) => {
  const { code, combatantId, role, charId } = e.detail;
  _rejoinSession(code, combatantId, role, charId);
});

// ─── Core orchestration ───────────────────────────────────────────────────────

function _enterCombatView(code, isMaster) {
  UI.renderSessionCode(code);
  UI.renderMasterPanel(isMaster);
  if (isMaster) populateCreaturePicker();
  state.sheetReturnView    = 'view-combat';
  state.ship               = new Ship(db, code);
  state.shipData           = null;
  state.shipPanelOpen      = false;
  state._selectedShipToken = null;
  document.body.classList.add('in-combat');
  document.body.classList.toggle('is-master', isMaster);
  // Un solo bottone pieno per schermata: per i giocatori lo è "Fine turno" del dock
  document.getElementById('btn-next-turn')?.classList.toggle('btn--primary', isMaster);
  _startListening();
  GridUI.initGridControls(async () => {
    if (await askConfirm({ title: 'Svuotare la mappa?', text: 'Segnalini, muri, porte, oggetti, terreni e traiettorie vengono tolti per tutti. Il disegno resta.', confirmLabel: 'Svuota', danger: true })) state.session.resetGrid();
  });
  GridUI.setReRenderCallback(() => rerenderGridFromSnapshot());
  _restoreMapView();
  const _btnGridReset = document.getElementById('btn-grid-reset');
  if (_btnGridReset) _btnGridReset.style.display = isMaster ? '' : 'none';
  _initGridMasterControls(isMaster);
  CombatChrome.apply();
  UI.showView('view-combat');
}

// Vista 3D, al primo uso: finché carica il bottone è occupato e ignora altri clic; la scelta si riapre al primo disegno
const _btnMapView = document.getElementById('btn-map-view');
const _mapViewBusy = (on) => (on ? _btnMapView.setAttribute('aria-busy', 'true') : _btnMapView.removeAttribute('aria-busy'));
function _mapView(action) {
  _mapViewBusy(true);
  if (!map3dUI.loaded()) UI.announce('Carico la vista 3D');
  map3dUI().then(whenStill(action)).finally(() => _mapViewBusy(false));
}
_btnMapView.addEventListener('click', () => { if (!_btnMapView.hasAttribute('aria-busy')) _mapView((m) => m.toggle()); });
document.addEventListener('dnd:map3d-failed', () => { _mapViewBusy(false); try { localStorage.setItem('dnd-map-view', '2d'); } catch { /* storage non disponibile */ } });
let _offMapView = null;
function _restoreMapView() {
  _offMapView?.();
  _offMapView = GridUI.onSceneChange(() => {
    _offMapView();
    let pref = null;
    try { pref = localStorage.getItem('dnd-map-view'); } catch { /* storage non disponibile */ }
    if (pref === '3d') _mapView((m) => m.open());
  });
}

let _gridMasterBound = false;
function _initGridMasterControls(isMaster) {
  const wrap    = document.getElementById('grid-master-controls');
  const editBtn = document.getElementById('btn-grid-edit');
  if (wrap)    wrap.style.display    = isMaster ? 'flex' : 'none';
  if (editBtn) editBtn.style.display = isMaster ? '' : 'none';
  const buildBtn = document.getElementById('tool-walls');
  if (buildBtn) buildBtn.style.display = isMaster ? '' : 'none';
  if (!isMaster) { state.gridEditMode = false; _applyGridEditUI(); return; }
  if (_gridMasterBound) { _applyGridEditUI(); return; }
  _gridMasterBound = true;

  editBtn?.addEventListener('click', () => {
    const turningOff = state.gridEditMode;
    state.gridEditMode = !state.gridEditMode;
    if (turningOff) _applyGridDims();   // commit eventuali dimensioni in sospeso
    else { state.templatePlacingShape = null; state.templateOrigin = null; state.drawMode = false; } // mutuamente esclusivo col piazzamento template e col disegno
    _syncGridModeUI();
    rerenderGridFromSnapshot();
  });

  for (const [id, table] of [['select-wall-mat', WALL_MATS], ['select-floor', TERRAINS], ['select-prop', PROP_KINDS]]) {
    document.getElementById(id)?.replaceChildren(...Object.entries(table).map(([key, label]) => new Option(label, key)));
  }
  document.getElementById('build-brushes')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-brush]');
    if (btn) _setBuild('type', btn.dataset.brush);
  });
  document.querySelectorAll('.opt-walls [data-build]').forEach((el) => el.addEventListener('change', () => {
    _setBuild(el.dataset.build, el.dataset.build === 'size' ? Number(el.value) : el.value);
  }));
  document.getElementById('toggle-auto-torches')?.addEventListener('change', (e) => state.session.setAutoTorches(e.target.checked));

  // Le dimensioni si applicano al blur / Enter (change), senza tasto dedicato
  ['input-grid-cols', 'input-grid-rows'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', _applyGridDims);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); _applyGridDims(); el.blur(); }
    });
  });

  document.getElementById('select-token-size')?.addEventListener('change', (e) => {
    const id = state.selectedGridTokenId;
    if (id) state.combatantManager.setSize(id, e.target.value).then(revealFog);
  });

  _applyGridEditUI();
}

function _setBuild(key, value) {
  state.build[key] = value;
  _applyBuildUI();
  rerenderGridFromSnapshot();
}

function _applyBuildUI() {
  const row = document.querySelector('.opt-walls');
  if (!row) return;
  row.dataset.brush = state.build.type;
  row.querySelectorAll('[data-brush]').forEach((btn) => {
    const on = btn.dataset.brush === state.build.type;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
  });
  row.querySelectorAll('[data-build]').forEach((el) => { el.value = state.build[el.dataset.build]; });
}

// Restringere la mappa toglie segnalini e caselle costruite che non ci stanno più, per tutti: si chiede prima
async function _confirmShrink(cols, rows) {
  const cur = { cols: 20, rows: 20, ...state.snapshot?.gridConfig };
  if (cols >= cur.cols && rows >= cur.rows) return true;
  const built = Object.keys(outsideKeys(state.snapshot, cols, rows)).some((k) => !k.startsWith('explored/'));
  if (!droppedTokens(state.snapshot, cols, rows).length && !built) return true;
  return askConfirm({ title: 'Restringere la mappa?', text: `La mappa passa da ${cur.cols}×${cur.rows} a ${cols}×${rows} caselle: i segnalini, i muri e tutto ciò che è costruito fuori dai nuovi bordi verranno tolti, per tutti.`, confirmLabel: 'Restringi', danger: true });
}

// Il foglio aperto toglie il fuoco al campo, che rilancia il change (e anche cambiare strumento passa di qui): una domanda sola
let _askingDims = false;
async function _applyGridDims() {
  const colsInput = document.getElementById('input-grid-cols');
  const rowsInput = document.getElementById('input-grid-rows');
  if (_askingDims || !colsInput?.value || !rowsInput?.value) return;
  const current = () => ({ cols: 20, rows: 20, ...state.snapshot?.gridConfig });
  const clamp = (v) => Math.max(1, Math.min(60, parseInt(v) || 20));
  const cols = clamp(colsInput.value), rows = clamp(rowsInput.value);
  if (cols === current().cols && rows === current().rows) return;
  _askingDims = true;
  try {
    if (await _confirmShrink(cols, rows)) state.session.setGridConfig(cols, rows).then(revealFog);
    else { colsInput.value = current().cols; rowsInput.value = current().rows; }
  } finally { _askingDims = false; }
}

function _applyGridEditUI() {
  _applyBuildUI();
  const on       = state.gridEditMode;
  const editBtn  = document.getElementById('btn-grid-edit');
  if (editBtn) {
    const lbl = editBtn.querySelector('.lbl');
    if (lbl) lbl.textContent = on ? 'Fine modifica mappa' : 'Muri e dimensioni mappa';
    editBtn.classList.toggle('active', on);
  }
  // Il testo di #grid-hint è gestito da GridUI.renderGrid (contestuale a modifica/selezione)
}

// Tiene sincronizzati i tre pannelli mutuamente esclusivi della toolbar griglia
// (modifica muri / template / disegno) ad ogni cambio di modalità.
function _syncGridModeUI() {
  _applyGridEditUI();
  _applyTemplateControlsUI();
  _applyDrawControlsUI();
  // Una modalità può cambiare anche da codice esistente (es. area piazzata, modifica muri dal menu):
  // lo strumento mostrato segue sempre lo stato reale.
  _applyTrajControlsUI();
  const tool = toolFromState({
    gridEditMode: state.gridEditMode, drawMode: state.drawMode,
    templatePlacingShape: state.templatePlacingShape, currentTool: state.ui.tool,
  });
  if (tool !== state.ui.tool) state.ui.tool = tool;
  // Il primo punto della traiettoria vale solo mentre si usa lo strumento (anche se la modalità
  // cambia da un'altra via, es. "Muri e dimensioni" dal menu)
  if (state.ui.tool !== 'traj' && state.trajectoryFrom) { state.trajectoryFrom = null; rerenderGridFromSnapshot(); }
  CombatChrome.apply();
}

function _applyTrajControlsUI() {
  const steps = document.getElementById('traj-steps');
  if (steps) steps.dataset.step = state.trajectoryFrom ? '2' : '1';
  const clear = trajectoryClearButtons(state.snapshot?.trajectories, state.myUid, !!state.session?.isMaster);
  const show = (id, on) => { const el = document.getElementById(id); if (el) el.style.display = on ? '' : 'none'; };
  show('btn-traj-cancel',    !!state.trajectoryFrom);
  show('btn-traj-clear',     clear.mine);
  show('btn-traj-clear-all', clear.all);
}
document.getElementById('btn-traj-cancel')?.addEventListener('click', () => {
  state.trajectoryFrom = null; _syncGridModeUI(); rerenderGridFromSnapshot();
});
document.getElementById('btn-traj-clear')?.addEventListener('click', () => state.session.clearTrajectories(trajectoryKeysOf(state.snapshot?.trajectories, state.myUid)));
document.getElementById('btn-traj-clear-all')?.addEventListener('click', () => state.session.clearAllTrajectories());

// Clic su uno dei quattro strumenti. Cambiando strumento si annulla ciò che
// il precedente aveva a metà (origine area, primo punto della traiettoria, ecc.).
function _selectTool(next) {
  const { tool, reset } = toolTransition(state.ui.tool, next);
  if (reset.includes('gridEditMode')) _applyGridDims();   // commit di eventuali dimensioni in sospeso
  for (const key of reset) {
    state[key] = (key === 'drawMode' || key === 'gridEditMode') ? false : null;
  }
  state.ui.tool = tool;
  if (tool === 'walls') {                                  // "Costruisci": stessa modalità di "Muri e dimensioni" nel menu
    state.gridEditMode = true;
    state.drawMode = false;
    state.templatePlacingShape = null;
    state.templateOrigin = null;
  }
  if (tool === 'draw' && !state.drawMode) {
    toggleDrawMode();                                      // esclusivo con muri e area, come sempre
  }
  if (tool === 'area') {                                   // area: nessuna forma finché non se ne sceglie una
    state.drawMode = false;
    state.gridEditMode = false;
  }
  _syncGridModeUI();
  rerenderGridFromSnapshot();
}
document.getElementById('grid-tools')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-tool]');
  if (btn) _selectTool(btn.dataset.tool);
});
// "Adatta allo spazio": tiene le righe e sceglie le colonne in modo che la mappa riempia il rettangolo
document.getElementById('btn-grid-fit')?.addEventListener('click', async () => {
  const box = document.getElementById('grid-container')?.getBoundingClientRect();
  if (!box || !box.width || !box.height) return;
  const rows = Math.max(1, Math.min(60, state.snapshot?.gridConfig?.rows ?? 20));
  const cols = Math.max(1, Math.min(60, Math.round(rows * box.width / box.height)));
  if (!await _confirmShrink(cols, rows)) return;
  state.session.setGridConfig(cols, rows).then(revealFog);
});
document.getElementById('btn-walls-done')?.addEventListener('click', () => document.getElementById('btn-grid-edit')?.click());

// ─── TEMPLATE AD AREA (cerchio/cono/linea) ───────────────────────────────────

function _applyTemplateControlsUI() {
  document.querySelectorAll('#grid-template-controls button[data-shape]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.shape === state.templatePlacingShape);
  });
  // Passo corrente della guida: 1 forma · 2 origine · 3 orientamento e conferma
  const step = !state.templatePlacingShape ? 1 : !state.templateOrigin ? 2 : 3;
  const steps = document.getElementById('area-steps');
  if (steps) steps.dataset.step = String(step);
  const cancel = document.getElementById('btn-area-cancel');
  if (cancel) cancel.style.display = state.templatePlacingShape ? '' : 'none';
  _renderAreaList();
}

// Chip per ogni area che posso togliere (il master tutte) + "Rimuovi tutte" al master con 2 o più aree.
// Si ricostruisce a ogni snapshot: sono solo bottoni, nessun campo da preservare. Testi via textContent.
function _renderAreaList() {
  const box = document.getElementById('area-list');
  if (!box) return;
  const isMaster = !!state.session?.isMaster;
  const all = listAreas(state.snapshot);
  const mine = removableAreas(all, state.myUid, isMaster);
  const frag = document.createDocumentFragment();
  for (const item of mine) {
    const author = areaAuthor(item.area.ownerUid, state.snapshot?.combatants);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip chip--blood area-chip';
    btn.dataset.areaKey = item.key;
    const txt = `${areaLabel(item.area)}${author ? ' · ' + author : ''}`;
    const span = document.createElement('span');
    span.textContent = txt;
    btn.append(span);
    btn.insertAdjacentHTML('beforeend', icon('close', { size: 14 }));
    const lbl = `Rimuovi l'area ${areaLabel(item.area)}${author ? ' di ' + author : ''}`;
    btn.setAttribute('aria-label', lbl);
    btn.title = lbl;
    frag.append(btn);
  }
  if (isMaster && all.length >= 2) {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = 'btn-area-clear-all';
    b.className = 'btn btn--sm btn--ghost';
    b.textContent = 'Rimuovi tutte';
    frag.append(b);
  }
  box.replaceChildren(frag);
}

document.getElementById('btn-area-cancel')?.addEventListener('click', () => {
  state.templatePlacingShape = null;
  state.templateOrigin = null;
  state.templatePreset = null;       // anche l'incantesimo della barra che aspettava l'area
  state.pendingAreaAction = null;
  _syncGridModeUI();
  rerenderGridFromSnapshot();
});

document.getElementById('grid-template-controls')?.addEventListener('click', (e) => {
  const shapeBtn = e.target.closest('[data-shape]');
  if (shapeBtn) {
    state.templatePreset = null;       // forma scelta a mano: misura libera, nessuna finestra dopo
    state.pendingAreaAction = null;
    toggleTemplatePlacement(shapeBtn.dataset.shape);
    _syncGridModeUI();
    return;
  }
});

document.getElementById('area-list')?.addEventListener('click', (e) => {
  // composedPath: il bersaglio può essere già stato ricostruito dal listener di sessione
  const path = e.composedPath();
  const chip = path.find(n => n?.dataset?.areaKey);
  if (chip) { state.session.removeAreas([chip.dataset.areaKey]); return; }
  if (path.some(n => n?.id === 'btn-area-clear-all')) state.session.clearAllAreas();
});

// ─── DISEGNO SULLA MAPPA (colorazione caselle) ───────────────────────────────

// Mentre il color picker nativo è aperto, document.activeElement su
// #input-draw-custom non è affidabile (su alcuni browser/OS, es. macOS, il
// pannello colore è una finestra separata e l'input perde il focus "visto"
// dal DOM pur restando in modifica) — un re-render concorrente (ad ogni
// snapshot Firebase, quindi ad ogni azione di qualsiasi giocatore) sovrascrive
// altrimenti .value col colore precedente mentre l'utente sta ancora
// scegliendo. Flag esplicito su focus/blur come difesa aggiuntiva.
let _customColorPicking = false;
let _lastBrushColor = state.drawColor || '#e74c3c'; // per tornare al pennello dopo la gomma

function _applyDrawControlsUI() {
  const palette = document.getElementById('grid-draw-palette');

  document.querySelectorAll('#grid-draw-palette .draw-swatch:not(.draw-eraser)').forEach(sw => {
    sw.classList.toggle('active', state.drawColor === sw.dataset.color);
    sw.setAttribute('aria-pressed', String(state.drawColor === sw.dataset.color));
  });
  document.getElementById('btn-draw-eraser')?.classList.toggle('active', state.drawColor === null);

  const dot = document.getElementById('bucket-color-dot');
  if (dot) {
    dot.classList.toggle('is-eraser', state.drawColor === null);
    dot.style.background = state.drawColor || '';
  }

  const shapeTool = GridUI.isShapeTool(state.drawTool);
  document.querySelectorAll('#grid-draw-palette [data-draw-tool]').forEach(btn => {
    // il pennello è attivo solo con un colore: senza colore è la gomma
    const on = state.drawTool === btn.dataset.drawTool && (btn.dataset.drawTool !== 'brush' || state.drawColor !== null);
    btn.classList.toggle('active', on);
  });
  if (palette) {
    // quali gruppi di opzioni hanno senso per lo strumento scelto lo decide il CSS da questi attributi
    palette.dataset.tool  = state.drawTool;
    palette.dataset.shape = shapeTool ? '1' : '';
    palette.dataset.fill  = state.drawFill;
  }
  const fillBtn = document.getElementById('btn-draw-fill');
  if (fillBtn) {
    const filled = state.drawFill === 'filled';
    fillBtn.toggleAttribute('disabled', !shapeTool); // contorno/pieno vale solo per le forme
    fillBtn.classList.toggle('active', shapeTool && filled);
    fillBtn.innerHTML = icon(filled ? 'fill' : 'outline') + `<span class="lbl">${filled ? 'Piena' : 'Contorno'}</span>`;
    fillBtn.title = filled ? 'Forma piena (clicca per solo contorno)' : 'Solo contorno (clicca per forma piena)';
  }

  const sizeSel = document.getElementById('select-draw-size');
  if (sizeSel) {
    // la dimensione non si applica al secchiello né alle forme piene (per il contorno è lo spessore)
    sizeSel.disabled = state.drawTool === 'bucket' || (shapeTool && state.drawFill === 'filled');
    if (document.activeElement !== sizeSel) sizeSel.value = String(state.drawSize || 1);
  }

  const brushActive = state.drawTool === 'brush'; // la forma del pennello vale solo per il pennello
  document.getElementById('btn-draw-shape-square')?.classList.toggle('active', brushActive && state.drawShape !== 'round');
  document.getElementById('btn-draw-shape-round')?.classList.toggle('active', brushActive && state.drawShape === 'round');
  document.getElementById('btn-draw-shape-square')?.toggleAttribute('disabled', !brushActive);
  document.getElementById('btn-draw-shape-round')?.toggleAttribute('disabled', !brushActive);

  const customInput = document.getElementById('input-draw-custom');
  if (customInput && state.drawColor && !_customColorPicking && document.activeElement !== customInput) {
    customInput.value = state.drawColor;
  }
}


document.getElementById('grid-draw-palette')?.addEventListener('click', async (e) => {
  const toolBtn = e.target.closest('[data-draw-tool]');
  if (toolBtn) {
    setDrawTool(toolBtn.dataset.drawTool);
    // "Pennello" dopo la gomma torna all'ultimo colore usato
    if (toolBtn.dataset.drawTool === 'brush' && state.drawColor === null) setDrawColor(_lastBrushColor);
    _applyDrawControlsUI();
    return;
  }
  if (e.target.closest('#btn-draw-fill')) {
    toggleDrawFill();
    _applyDrawControlsUI();
    return;
  }
  const shapeBtn = e.target.closest('[data-draw-shape]');
  if (shapeBtn) {
    setDrawShape(shapeBtn.dataset.drawShape);
    _applyDrawControlsUI();
    return;
  }
  const swatch = e.target.closest('.draw-swatch:not(.draw-eraser)');
  if (swatch) {
    _lastBrushColor = swatch.dataset.color;
    setDrawColor(swatch.dataset.color);
    _applyDrawControlsUI();
    return;
  }
  if (e.target.closest('#btn-draw-eraser')) {
    setDrawColor(null);
    _applyDrawControlsUI();
    return;
  }
  if (e.target.closest('#btn-paint-clear')) {
    if (!await askConfirm({ title: 'Cancellare il disegno?', text: 'Tutto il disegno sulla mappa verrà cancellato, per tutti.', confirmLabel: 'Cancella', danger: true })) return;
    clearPaint();
    return;
  }
  if (e.target.closest('#btn-draw-undo')) {
    undoPaint();
    return;
  }
  if (e.target.closest('#btn-draw-redo')) {
    redoPaint();
    return;
  }
  if (e.target.closest('#btn-build-undo')) {
    undoBuild();
    return;
  }
  if (e.target.closest('#btn-build-redo')) {
    redoBuild();
    return;
  }
});

document.getElementById('input-draw-custom')?.addEventListener('focus', () => {
  _customColorPicking = true;
});
document.getElementById('input-draw-custom')?.addEventListener('blur', () => {
  _customColorPicking = false;
});
document.getElementById('input-draw-custom')?.addEventListener('input', (e) => {
  const css = getComputedStyle(document.documentElement);
  const color = GridUI.unblendPaint(e.target.value, Object.values(state.snapshot?.paint ?? {}),
    ['--c-map', '--c-wall'].map(v => css.getPropertyValue(v).trim()));
  _lastBrushColor = color;
  setDrawColor(color);
  _applyDrawControlsUI();
});

document.getElementById('select-draw-size')?.addEventListener('change', (e) => {
  setDrawSize(e.target.value);
  _applyDrawControlsUI();
});

// Il dock (proprio personaggio o soggetto del master). Va ridisegnato anche quando cambia la
// scheda, non solo a ogni snapshot di sessione: i tiri salvezza contro la morte vivono nella scheda.
// ── Dadi ──
// Chi tira vede il lancio subito (niente attesa del giro su Firebase); gli altri lo vedono
// arrivare come voce 'roll' del diario, rianimata dal listener di sessione.
function _diceActorName() {
  if (state.session?.isMaster) return 'Master';
  return state.snapshot?.combatants?.[state.myCombatantId]?.name || 'Giocatore';
}
function _rollDice({ pool, mod, adv }) {
  if (!state.session?.code) return;
  const roll  = rollPool(pool, mod, adv);
  const color = myDiceColor(state.snapshot?.diceColors, state.myUid);
  if (color) roll.color = color;
  const actor = _diceActorName();
  CombatChrome.set({ diceOpen: false });
  DiceUI.play(roll, actor);
  state.session.addRollLog(actor, roll, rollMessage(actor, roll))
    .catch(err => UI.showError('Tiro non condiviso: ' + err.message));
}
// Colore dei dadi: esclusivo, prenotato con una transazione (vince chi arriva prima)
async function _pickDiceColor(color) {
  if (!state.session?.code) return;
  try {
    const ok = await state.session.claimDiceColor(color, _diceActorName());
    if (!ok) UI.showNotification('Quel colore l\'ha appena preso un altro giocatore.', 'info', 'lock');
  } catch (err) {
    UI.showError('Colore non salvato: ' + err.message);
  }
}
DiceUI.initTray({ onRoll: _rollDice, onPickColor: _pickDiceColor });
NotesPop.init();

// Barra azioni a icone: al posto del dock per il giocatore con la scheda collegata (preferenza accesa).
// KO: resta il dock, che ha i tiri salvezza contro la morte.
// Master: barra della creatura selezionata (state.selectedDockId) se viva e col mostro del bestiario caricato.
function _renderActionBar() {
  sessionGate.forget('dock');   // disegno fuori dal listener (anche le linguette): il prossimo snapshot non si salta
  if (state.session?.isMaster) { _renderMasterBar(); return; }
  const el = document.getElementById('action-bar');
  const data = state.snapshot;
  const id = state.myCombatantId;
  const myRaw = id ? data?.combatants?.[id] : null;
  const live = !!el && !!myRaw && readActionBarPref() === 'on'
    && UI.isLinkedAction(id) && num(myRaw.hpCurrent) > 0;
  if (live !== state.ui.barLive) CombatChrome.set({ barLive: live });
  if (!live) { if (el?.firstChild) ActionBarUI.clear(el); return; }
  const sheet = state.sheetData;
  const keyOf = spellKeyLookup(sheet);
  const byName = new Map(actionOptions(sheet).filter(o => o.kind !== 'attack').map(o => [o.name, keyOf(o.level, o.id)]));
  const all = allSpells();
  const attacksMax = attacksPerAction(sheet);
  const groups = buildBar(sheet, {
    spellKeyOf: (n) => byName.get(n) ?? null,
    spellsByKey: all ? new Map(all.map(r => [r.key, r])) : null,
    iconExists: actionIconExists,
  });
  ActionBarUI.render(el, groups, readTurn(myRaw.turnUse, attacksMax), {
    onActivate: activateBarItem,
    onToggleTurn: (which) => state.combatantManager.setTurnUse(id, (raw) => toggleTurn(raw, which, attacksMax))
      .catch(err => UI.showError('Segnalino non salvato: ' + err.message)),
    tab: state.ui.barTab,
    onTab: (tab) => { CombatChrome.set({ barTab: tab }); _renderActionBar(); },
    combatant: { ...myRaw, id },
    progressionData: progressionOf(data),
    slots: sheet.spellSlots,
    onSlot: (level, delta) => state.sheet?.useSpellSlot(level, delta)
      .catch(err => UI.showError('Slot non salvato: ' + err.message)),
    attacksMax,
    isActive: id === data.currentTurnId,
  });
}
function _renderMasterBar() {
  const el = document.getElementById('action-bar');
  const data = state.snapshot;
  const id = state.selectedDockId;
  const raw = id ? data?.combatants?.[id] : null;
  const key = raw?.type === 'creature' ? legacyMonsterKey(raw, monsterKeys()) : null;
  const monster = key ? monsterByKey(key) : null;
  const live = !!el && !!monster && readActionBarPref() === 'on' && num(raw.hpCurrent) > 0;
  if (live !== state.ui.barLive) CombatChrome.set({ barLive: live });
  document.getElementById('dock-more')?.classList.toggle('is-monster', live);   // in Altro niente Incantesimi/Scheda
  if (!live) { if (el?.firstChild) ActionBarUI.clear(el); return; }
  const attacksMax = monsterAttacksMax(monster);
  ActionBarUI.render(el, buildMonsterBar(monster, { iconExists: actionIconExists }), readTurn(raw.turnUse, attacksMax), {
    onActivate: (item) => activateBarItem(item, id),
    onToggleTurn: (which) => state.combatantManager.setTurnUse(id, (r) => toggleTurn(r, which, attacksMax))
      .catch(err => UI.showError('Segnalino non salvato: ' + err.message)),
    tab: state.ui.barTab,
    onTab: (tab) => { CombatChrome.set({ barTab: tab }); _renderActionBar(); },
    combatant: { ...raw, id },
    progressionData: { mode: 'milestone' },   // niente anello XP per le creature
    slots: null,
    attacksMax,
    isActive: id === data.currentTurnId,
    monsterKey: key,
  });
}
// Icone pronte: gli effetti letti prima avevano l'icona di riserva (listEffects controlla che l'icona esista); nessuna scrittura
document.addEventListener('dnd:action-icons-loaded', () => {
  sessionGate.reset();
  if (state.snapshot) state.effects = listEffects(state.snapshot.effects, actionIconExists);
  _renderMyDock();
  _renderCombatLists();
  rerenderGridFromSnapshot();
});
document.getElementById('btn-toggle-action-bar')?.addEventListener('click', () => {
  saveActionBarPref(readActionBarPref() === 'on' ? 'off' : 'on');
  CombatChrome.apply();
  _renderMyDock();
});

function _renderMyDock() {
  const data = state.snapshot;
  if (!data) return;
  refreshMyTurnButton();
  _renderActionBar();
  if (state.session.isMaster) { _refreshMasterDock(); return; }
  if (!state.myCombatantId) { UI.renderPlayerDock(null, false); return; }
  const progressionData = progressionOf(data);
  const myRaw = data.combatants?.[state.myCombatantId];
  const myC   = myRaw ? { ...myRaw, id: state.myCombatantId } : null;
  UI.renderPlayerDock(myC, state.myCombatantId === data.currentTurnId, progressionData, state.sheetData?.deathSaves ?? null);
}
// Dalla scheda (src/views/sheet.js): ridisegna card, dock e riga dell'iniziativa con i dati nuovi
document.addEventListener('dnd:sheet-changed', () => {
  if (!state.snapshot) return;
  _renderCombatLists();
  _renderMyDock();
  rerenderGridFromSnapshot();
});

function _renderCombatLists() {
  // il bottone "Scheda mostro" ha bisogno dei dati: li carica la prima volta (solo master)
  const data = state.snapshot;
  if (!data) return;
  // solo se qualche creatura ha una scheda, e un solo tentativo per pagina
  if (state.session?.isMaster && Object.values(data.combatants || {}).some((c) => c && (c.monsterKey || c.monsterApiIndex))) preloadMonsterData();
  const sorted    = listable(data, state.tracker.sortedCombatants(data.combatants), seesAll());
  const creatures = sorted.filter(c => c.type === 'creature');
  const players   = sorted.filter(c => c.type === 'player' || c.type === 'pet');
  const callbacks = makeCallbacks();
  const progressionData = progressionOf(data);
  keepInView(document.getElementById('cards-scroll'), () => {
    UI.renderCombatantList(creatures, data.currentTurnId ?? null, state.myUid, state.session.masterUid, callbacks, state.acMap, null,                               progressionData, 'creature-list', 'empty-creatures-msg', sorted, state.selectedDockId);
    UI.renderCombatantList(players,   data.currentTurnId ?? null, state.myUid, state.session.masterUid, callbacks, state.acMap, state.sheetData?.deathSaves ?? null, progressionData, 'player-list',   'empty-players-msg', sorted, state.selectedDockId);
  });
}

// solo in locale: il sito pubblicato ignora ?perf
const _PERF = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('perf');   // misura del ridisegno, vedi _perfMode
let _lastTurnId;   // undefined = primo snapshot: il turno non sposta la selezione
let _lastCustomSpellsJson = null;   // ultimo customSpells visto dal listener di sessione

function _startListening() {
  _lastCustomSpellsJson = null;
  sessionGate.reset();   // il DOM può essere stato svuotato (rientro nella stessa sessione)
  _lastTurnId = undefined;
  // Stacca sempre prima di riattaccare: questa funzione è raggiungibile da
  // quattro punti (crea / entra / rientra dalla lista / restore all'avvio) e
  // senza questo ogni passaggio lasciava attivo il listener precedente.
  // Farlo qui copre tutti e quattro i percorsi in una riga sola.
  detachSessionListeners();
  if (!_PERF) startWhispers();   // ?perf: nessun listener Firebase

  state._sessionUnsubs.push(state.session.listenNoteLocks(locks => {
    _noteLocks = locks;
    _renderSessionNotes();
  }));

  state._sessionUnsubs.push(state.session.listenCursors(cursors => {
    GridUI.setCursors(cursors, state.myUid);
  }));

  state._sessionUnsubs.push(state.session.listen((snap) => {
    const data = snap.val();
    if (!data) return;
    _onSessionData(data);
  }, (err) => UI.showError('La sessione non si aggiorna più: ' + err.message)));
}

// Titolo del turno: l'ordine è quello intero, di una creatura mai vista si tace solo il nome
function _renderTurnTitle(data, sorted) {
  const name = (c) => (c ? shownName(data, c.id, seesAll()) : null);
  UI.renderRound(data.round ?? 1, name(sorted.find(c => c.id === data.currentTurnId)), name(nextInTurnOrder(sorted, data.currentTurnId)));
}

// Un pezzo del ridisegno che va in errore (un nodo rovinato nel database) non deve fermare gli altri: senza,
// una sola voce storta bloccava turni, scena e scheda a tutta la compagnia finché qualcuno non la toglieva.
function _part(name, fn) {
  try { return fn(); } catch (err) { console.error(`[sessione] ${name}:`, err); return undefined; }
}

// Corpo del listener di sessione (estratto per poterlo misurare senza Firebase: vedi ?perf)
function _onSessionData(data) {
  state.snapshot = data;

  // Incantesimi aggiunti (condivisi nella sessione): unica reazione del libro a questo listener.
  // Il libro si ridisegna solo se il sottoalbero è davvero cambiato.
  {
    const custom = data.customSpells || {};
    const json = JSON.stringify(custom);
    state.customSpells = custom;
    if (json !== _lastCustomSpellsJson) { _lastCustomSpellsJson = json; spellBookUI.loaded()?.refreshCustom(); refreshSpellLinks(); }
  }

  if (data.effects && Object.keys(data.effects).length) preloadActionIcons();   // senza barra le icone non partirebbero mai
  state.effects = listEffects(data.effects, actionIconExists);   // sola lettura: la scadenza gira solo da advanceTurn/takeMyTurn

  // La barra del master segue il turno, anche se a passarlo è un altro client: stato locale, nessuna scrittura
  if (_lastTurnId !== undefined && data.currentTurnId !== _lastTurnId && state.session?.isMaster
      && data.combatants?.[data.currentTurnId]?.type === 'creature') state.selectedDockId = data.currentTurnId;
  if (_lastTurnId !== undefined && (data.currentTurnId ?? null) !== _lastTurnId && data.currentTurnId) {
    UI.announce(turnAnnouncement(shownName(data, data.currentTurnId, seesAll()), data.currentTurnId === state.myCombatantId));   // solo voce locale, nessuna scrittura
  }
  _lastTurnId = data.currentTurnId ?? null;

  // Cancelli (src/logic/renderGate.js): dopo il passo del turno, che può spostare selectedDockId
  _part('diario', () => sessionGate.run('logs', gateKey('logs', data, state), () => UI.renderLogs(data.logs || {})));
  _part('colori', () => {
    DiceUI.setColors(data.diceColors, state.myUid);
    GridUI.setCursorColors(diceColorMap(data.diceColors));   // cursori degli altri nel colore dei loro dadi
    refreshWhispers();   // nomi e colori dei riquadri seguono la sessione
  });

  // Popup di riepilogo attacco/cura, visibile a tutti: diff delle voci di
  // log non ancora viste da questo client (nessuna scrittura Firebase qui).
  const logs = data.logs || {};
  if (state.seenLogIds === null) {
    // Primo snapshot visto da questo client: registra lo storico senza notificare
    state.seenLogIds = new Set(Object.keys(logs));
  } else {
    for (const [logId, entry] of Object.entries(logs)) {
      if (state.seenLogIds.has(logId)) continue;
      state.seenLogIds.add(logId);
      // Tiro di un altro: si rianima qui; il proprio è già partito al clic (_rollDice)
      if (entry.type === 'roll' && entry.createdByUid !== state.myUid) {
        const roll = sanitizeRoll(entry.roll);
        if (roll) DiceUI.play(roll, entry.actor);
        continue;
      }
      // Annullamento di un altro: lo si vede comparire (il proprio ha già la sua notifica)
      if (entry.type === 'undo' && entry.createdByUid !== state.myUid) {
        UI.showNotification(entry.message, 'info', 'undo');
        continue;
      }
      // Riposo lungo di un altro: ripristino dei propri slot (unica scrittura dal listener, fuori da sessions/)
      if (entry.rest === 'long' && entry.createdByUid !== state.myUid) restoreMySpellSlots(data.combatants);
      if ((entry.type === 'damage' || entry.type === 'heal') && entry.actor && entry.target) {
        UI.showNotification(entry.message, entry.type, entry.type === 'damage' ? 'sword' : 'heal');
      }
    }
  }

  const combatants = data.combatants || {};
  if (!state.session.isMaster && state.myCombatantId && !combatants[state.myCombatantId]) {
    exitToHome('Il tuo personaggio è stato rimosso dalla sessione.');
    return;
  }

  if (state.myCombatantId && combatants[state.myCombatantId]) {
    const currentHp = combatants[state.myCombatantId].hpCurrent;
    if (state.lastKnownHp !== null && state.lastKnownHp !== currentHp) {
      const delta  = currentHp - state.lastKnownHp;
      const amount = Math.abs(delta);
      if (delta < 0) {
        UI.showNotification(`Hai ricevuto ${amount} danni!`, 'damage', 'sword');
      } else if (delta > 0) {
        UI.showNotification(`Hai ricevuto ${amount} punti vita!`, 'heal', 'heal');
      }
    }
    state.lastKnownHp = currentHp;
  }

  const sorted   = state.tracker.sortedCombatants(data.combatants);
  _part('turno', () => _renderTurnTitle(data, sorted));
  _part('schede', () => sessionGate.run('lists', gateKey('lists', data, state), _renderCombatLists));

  _part('dock', () => sessionGate.run('dock', gateKey('dock', data, state, [readActionBarPref()]), _renderMyDock));   // misurato: ~3 ms a snapshot per il giocatore

  _part('mappa', () => sessionGate.run('grid', gateKey('grid', data, state, [readDensity()]),
    () => renderGrid(data.grid || {}, data.combatants || {}, data.currentTurnId ?? null, sorted, data.gridConfig || null, data.walls || {})));
  _syncGridModeUI();

  if (state.session.isMaster) {
    const cfg = data.gridConfig || { cols: 20, rows: 20 };
    const colsInput = document.getElementById('input-grid-cols');
    const rowsInput = document.getElementById('input-grid-rows');
    if (colsInput && document.activeElement !== colsInput) colsInput.value = cfg.cols;
    if (rowsInput && document.activeElement !== rowsInput) rowsInput.value = cfg.rows;
  }

  const isMaster = data.masterUid === state.myUid;
  _part('scena', () => UI.renderScene(data.sceneImageUrl ?? null, data.sceneImageName ?? null));

  // Progressione: aggiorna controlli master
  const selLive = document.getElementById('select-progression-mode-live');
  if (selLive) selLive.value = data.progressionMode ?? 'xp';
  document.getElementById('xp-award-section')?.classList.toggle('hidden', !isMaster || (data.progressionMode ?? 'xp') !== 'xp');

  // Nave: c'è solo se il master l'ha accesa. Spenta, la voce sparisce a tutti e
  // chi aveva il pannello aperto torna al combattimento (solo UI locale, nessuna scrittura)
  const shipOn = isShipEnabled(data);
  document.getElementById('btn-toggle-ship')?.classList.toggle('hidden', !shipOn);
  const shipToggle = document.getElementById('toggle-ship-enabled');
  if (shipToggle) shipToggle.checked = shipOn;
  _applyFogUI();
  state.shipData = data.ship ?? null;
  if (!shipOn && state.shipPanelOpen) _setShipPanelOpen(false);
  else if (state.shipPanelOpen) _part('nave', () => shipView.loaded()?.renderShipPanel());

  _part('cronache', _renderSessionNotes);
  CombatChrome.apply();
  // La scheda (se aperta) rilegge XP, vita attuale e ispirazione: nessuna scrittura qui
  document.dispatchEvent(new CustomEvent('dnd:session-update'));
}

// Voci di userSessions vecchie o incomplete possono non avere charId: il combattente della sessione lo ha
// (combatants/{id}/charId), quindi si recupera da lì invece di restare senza scheda.
async function _resolveCharId(code, combatantId, savedCharId) {
  if (savedCharId || !combatantId) return savedCharId ?? null;
  try {
    const snap = await get(ref(db, `sessions/${code}/combatants/${combatantId}/charId`));
    return snap.val() ?? null;
  } catch { return null; }
}

async function _rejoinSession(code, savedCombatantId, role, savedCharId = null) {
  try {
    const uid = await state.session.restore(code);
    if (!uid) {
      UI.showError('La sessione non è più disponibile.');
      const owner = state.myUid || auth.currentUser?.uid;   // uid vuoto: mai userSessions/null/…
      if (owner) await remove(ref(db, `userSessions/${owner}/${code}`));
      await loadUserSessions(owner);
      return;
    }
    const isMaster = role === 'master';
    if (!isMaster && !savedCombatantId) {
      UI.showError('Non è possibile recuperare il personaggio.');
      return;
    }
    // Il combattente può essere stato rimosso mentre eravamo via (reset
    // incontro, rimozione dal master): rientrare con quell'id lo farebbe
    // ricreare a pezzi dalla sincronizzazione della scheda.
    if (!isMaster && !(await get(ref(db, `sessions/${code}/combatants/${savedCombatantId}`))).exists()) {
      UI.showError('Il tuo personaggio non è più in questa sessione. Rientra con il codice per ricrearlo.');
      await remove(ref(db, `userSessions/${uid}/${code}`));
      await loadUserSessions(uid);
      return;
    }
    state.myUid         = uid;
    state.myCombatantId = savedCombatantId || null;
    state.lastKnownHp   = null;
    state.seenLogIds    = null;
    localStorage.setItem('dnd_session_code', code);
    if (savedCombatantId) localStorage.setItem('dnd_combatant_id', savedCombatantId);
    initCombatManagers(code);
    if (!isMaster) initSheet(uid, await _resolveCharId(code, savedCombatantId, savedCharId));
    _enterCombatView(code, isMaster);
  } catch (err) {
    UI.showError('Errore nel rientro: ' + err.message);
  }
}

// ─── Avvio ────────────────────────────────────────────────────────────────────

// Fine del rientro all'avvio: toglie il velo "Rientro nella sessione…" (riesca o no il rientro)
function _endRestoring() { clearTimeout(_restoreSlow); delete document.documentElement.dataset.restoring; }
// Rete lenta o assente: dopo qualche secondo il velo lo dice e lascia andare alla home. Chi ci va non viene più portato
// via da un rientro che si completa in ritardo (la sessione resta comunque nell'elenco e al prossimo avvio si riprende).
let _restoreLeft = false;
const _restoreSlow = setTimeout(() => document.getElementById('restore-slow')?.classList.remove('hidden'), 4000);
document.getElementById('btn-restore-home')?.addEventListener('click', () => { _restoreLeft = true; _endRestoring(); });

// ?perf: misura del ridisegno (scripts/perf.mjs). Mostra il combattimento con una sessione finta,
// senza Firebase; senza il parametro non esiste nulla di tutto questo.
async function _perfMode() {
  const noop = () => () => {};
  const { makeSnapshot, makeSheet, MASTER, PLAYERS, PERF_CHAR } = await import('./test/perf-snapshot.js');
  const player = new URLSearchParams(location.search).get('perf') === 'player';   // ?perf=player: il primo giocatore con una scheda finta collegata
  const me = player ? PLAYERS[0] : MASTER;
  Object.assign(state.session, { code: 'PERF', masterUid: MASTER, listen: noop, listenNoteLocks: noop, listenCursors: noop });
  Object.defineProperty(state.session, 'isMaster', { value: !player });
  Object.defineProperty(state.session, 'currentUid', { value: me });
  state.myUid = me;
  initCombatManagers('PERF');
  if (player) {
    Object.assign(state, { myCombatantId: 'pc1', myCurrentCharId: PERF_CHAR, sheetData: makeSheet(), sheet: { useSpellSlot: async () => {} } });
    localStorage.removeItem('dnd-action-bar');   // effetto collaterale solo di sviluppo (localhost, ?perf=player)   // barra accesa (predefinito)
  }
  _enterCombatView('PERF', !player);
  window.__perf = {
    makeSnapshot,
    renderSnapshot(data) { const t = performance.now(); _onSessionData(data); return performance.now() - t; },
  };
  _endRestoring();
}

if (_PERF) _perfMode();   // senza Firebase
else {
  watchConnection(db);
  watchVersion();
  _restoreOnStartup().finally(_endRestoring);
}
window.__dndReady?.();   // boot.js: l'app è partita

async function _restoreOnStartup() {
  try {
    await state.session.ensureAuth();
  } catch { /* nessun auth state — gestito come non autenticato */ }
  _renderAuthUI(auth.currentUser);

  const savedCode        = localStorage.getItem('dnd_session_code');
  const savedCombatantId = localStorage.getItem('dnd_combatant_id');
  if (!savedCode) return;

  try {
    const uid = await state.session.restore(savedCode, () => !_restoreLeft);
    if (_restoreLeft) return;
    if (!uid) {
      localStorage.removeItem('dnd_session_code');
      localStorage.removeItem('dnd_combatant_id');
      return;
    }

    if (!state.session.isMaster && !savedCombatantId) {
      localStorage.removeItem('dnd_session_code');
      return;
    }

    if (!state.session.isMaster &&
        !(await get(ref(db, `sessions/${savedCode}/combatants/${savedCombatantId}`))).exists()) {
      localStorage.removeItem('dnd_session_code');
      localStorage.removeItem('dnd_combatant_id');
      return;
    }

    let savedCharId = null;
    const userSessionSnap = await get(ref(db, `userSessions/${uid}/${savedCode}`));
    if (userSessionSnap.exists()) savedCharId = userSessionSnap.val().charId ?? null;
    if (_restoreLeft) return;

    state.myUid         = uid;
    state.myCombatantId = savedCombatantId;
    initCombatManagers(savedCode);
    if (!state.session.isMaster) initSheet(uid, await _resolveCharId(savedCode, savedCombatantId, savedCharId));
    _enterCombatView(savedCode, state.session.isMaster);
  } catch (err) {
    // Un errore di rete non deve far dimenticare la sessione: solo se le regole la negano non c'è più niente da riprendere
    if (isPermissionError(err)) {
      localStorage.removeItem('dnd_session_code');
      localStorage.removeItem('dnd_combatant_id');
    } else UI.showError('Non riesco a rientrare nella sessione: ' + (err?.message ?? err), 'error-message', 8000);
  }
}
