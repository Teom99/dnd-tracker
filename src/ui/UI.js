import { fogView, shownName } from '../logic/fog.js';
import { tokenMark } from '../logic/mapScene.js';
import { captureFocusState, restoreFocusState, keepInView } from '../utils/domPreserve.js';
import { combatantView, healthHintKey, healthHintText, hpBarSegments } from '../logic/visibility.js';
import { icon } from './icons.js';
import { actionIconSvg } from '../utils/actionIcons.js';
import * as ActionPicker from './ActionPicker.js';
import { state } from '../utils/state.js';
import { spellKeyLookup, preloadSpellData, allSpells } from '../utils/spellData.js';
import { num, attr, safeImageUrl } from '../utils/sanitize.js';

import { XP_THRESHOLDS, sheetMatchesCombatant } from '../logic/sheetView.js';
import { actionOptions, matchAction, slotChoices, spellDetail, attackDetail, normName, ROMAN } from '../logic/actionLink.js';
import { safeSceneUrl, sceneAction, sceneRefId } from '../logic/sceneView.js';
import { dataUrlToBlob } from '../utils/imageUtils.js';
import { listSessionNotes, noteDateValue } from '../logic/sessionNotes.js';
import { splitOnCondition } from '../logic/conditionLog.js';
import { CONDITIONS, EXHAUSTION, MAX_EXHAUSTION, findCondition, activeConditions, conditionLevel } from '../logic/conditions.js';
import { isDown, isDead, isStable, readDeathSaves } from '../logic/combatantRules.js';
import { legacyMonsterKey } from '../logic/bestiary.js';
import { effectsOn, concentrationOf, durationLabel, effectColor } from '../logic/effects.js';
import { monsterKeys } from '../utils/monsterData.js';
import { sessionGate } from '../logic/renderGate.js';

let _prevSceneUrl = null;   // ultima scena vista da questo client (vedi renderScene)

export function showView(viewId) {
  document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
  document.getElementById(viewId)?.classList.remove('hidden');
}

// Il riquadro degli errori della schermata che si vede: quello della home in partita è nascosto (e l'errore non si leggeva mai).
function _errorBox(targetId) {
  const el = document.getElementById(targetId);
  if (el && !el.closest('.hidden') && !(targetId !== 'error-message-sheet' && document.body.classList.contains('sheet-only'))) return el;
  const id = document.body.classList.contains('sheet-only') ? 'error-message-sheet' : document.body.classList.contains('in-combat') ? 'error-message-combat' : 'error-message';
  return document.getElementById(id) ?? el;
}

export function showError(message, targetId = 'error-message', ms = 4000) {
  const el = _errorBox(targetId);
  if (!el) return;
  el.textContent = message;   // role="alert": il testo che compare viene letto; vuoto = nascosto (:empty)
  if (el.closest('[inert]')) announce(message);   // sotto una finestra la regione è inert e tace
  clearTimeout(el._hideTimer);
  const hide = () => { el.textContent = ''; };
  el._hideTimer = setTimeout(hide, ms);
  el.onclick = hide;   // sta sopra ai comandi: un tocco lo toglie subito
}

// Container fisso che impila le notifiche verticalmente (flex): creato una
// sola volta, ogni notifica vi si accoda senza bisogno di calcolare offset.
let _notificationStack = null;
function _getNotificationStack() {
  if (!_notificationStack) {
    _notificationStack = document.createElement('div');
    _notificationStack.className = 'notification-stack';
    _notificationStack.setAttribute('role', 'region');
    _notificationStack.setAttribute('aria-label', 'Notifiche');
    document.body.appendChild(_notificationStack);
  }
  return _notificationStack;
}

// Annunciatore unico (aria-live polite, fuori vista): notifiche e cambio turno passano da qui.
let _announcer = null, _announceTimer = null;
const _announceQueue = [];
export function announce(text) {
  if (!text) return;
  if (!_announcer) {
    _announcer = document.createElement('div');
    _announcer.id = 'sr-announcer';   // in KEEP_REACHABLE (dialogs.js): resta udibile sotto le finestre
    _announcer.className = 'visually-hidden';
    _announcer.setAttribute('aria-live', 'polite');
    document.body.appendChild(_announcer);
  }
  // Ogni messaggio è un nodo a sé, aggiunto dopo un attimo: due annunci nello stesso istante si leggono entrambi.
  _announceQueue.push(text);
  if (_announceTimer) return;
  const step = () => {
    const t = _announceQueue.shift();
    if (t === undefined) { _announceTimer = null; setTimeout(() => { if (!_announceTimer) _announcer.textContent = ''; }, 5000); return; }
    const n = document.createElement('div'); n.textContent = t; _announcer.append(n);
    while (_announcer.children.length > 5) _announcer.firstChild.remove();
    _announceTimer = setTimeout(step, 400);
  };
  _announceTimer = setTimeout(step, 50);
}

const NOTIFICATION_RESUME_MS = 2500;
// Un telefono che torna dal blocco riceve in un colpo tutto ciò che è successo: oltre queste, le più vecchie
// lasciano il posto (ogni evento resta comunque nel Diario). Quelle con un bottone o sotto il dito restano.
const notificationMax = () => window.innerHeight < 480 ? 2 : 3;   // telefono in orizzontale: due, o coprono tutto

// action = { label, onClick, icon }: un bottone nella notifica (es. "Annulla"); duration in ms.
export function showNotification(message, type = 'info', iconName = null, { action = null, duration = 3000, resume = NOTIFICATION_RESUME_MS } = {}) {
  const stack = _getNotificationStack();
  const notification = document.createElement('div');
  notification.className = `notification notification-${type}`;
  if (iconName) {
    notification.innerHTML = `${icon(iconName, { size: 16 })} `;
    notification.append(document.createTextNode(message));   // il messaggio resta testo: nessun HTML dai dati
  } else {
    notification.textContent = message;
  }
  let gone = false;
  const dismiss = () => {
    if (gone) return;
    gone = true;
    notification.dataset.closing = '1';
    clearTimeout(timer);
    // Se il fuoco è dentro la notifica, passa alla prossima (o torna a chi lo aveva) invece di cadere sul body.
    if (notification.contains(document.activeElement)) {
      const live = el => el && !el.dataset.closing ? el.querySelector('button') : null;
      const next = live(notification.nextElementSibling) || live(notification.previousElementSibling);
      (next || (prevFocus?.isConnected && prevFocus))?.focus?.();
    }
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!still) notification.style.animation = 'slideOut 0.3s ease-in';
    setTimeout(() => notification.remove(), still ? 0 : 300);
  };
  // Il timer si ferma mentre il puntatore o il fuoco sono sulla notifica e riparte (breve) all'uscita.
  let timer, prevFocus = null, hover = false;
  const arm = ms => { clearTimeout(timer); timer = setTimeout(dismiss, ms); };
  notification.addEventListener('pointerenter', () => { hover = true; clearTimeout(timer); });
  notification.addEventListener('focusin', e => { clearTimeout(timer); if (!notification.contains(e.relatedTarget)) prevFocus = e.relatedTarget; });
  notification.addEventListener('pointerleave', () => { hover = false; if (!gone && !notification.contains(document.activeElement)) arm(resume); });
  notification.addEventListener('focusout', e => { if (!gone && !hover && !notification.contains(e.relatedTarget)) arm(resume); });
  if (action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn--ghost btn--sm notification-action';
    btn.innerHTML = icon(action.icon ?? 'undo', { size: 14 });
    const lbl = document.createElement('span');
    lbl.className = 'lbl';
    lbl.textContent = action.label;
    btn.append(lbl);
    btn.addEventListener('click', () => { dismiss(); action.onClick(); });
    notification.append(btn);
  }
  notification.addEventListener('click', e => { if (!e.target.closest('button')) dismiss(); });   // un tocco la toglie: sul telefono copre la mappa
  notification._dismiss = dismiss;
  if (action) notification.dataset.keep = '1';
  stack.appendChild(notification);
  const live = [...stack.children].filter(n => !n.dataset.closing);
  live.slice(0, Math.max(0, live.length - notificationMax()))
    .filter(n => !n.dataset.keep && !n.matches(':hover, :focus-within'))
    .forEach(n => { n._dismiss(); n.remove(); });
  announce(action ? `${message}. Azioni disponibili` : message);
  arm(duration);
  return dismiss;
}

// Scena in finestra: si apre da sola quando qualcuno carica una scena nuova (mai al primo snapshot,
// così entrando in una sessione non compare una finestra a sorpresa); "Rivedi scena" la riapre.
let _sceneFirst = true;

let _sceneBlob = null;   // { id, url }: ultima immagine scaricata, come indirizzo blob: (apribile in un'altra scheda)

export function resetScene() {
  _sceneFirst = true;
  _prevSceneUrl = null;
  if (_sceneBlob) { _setSceneImage(null); URL.revokeObjectURL(_sceneBlob.url); _sceneBlob = null; }
  document.getElementById('scene-modal')?.classList.add('hidden');
  document.getElementById('btn-view-scene')?.classList.add('hidden');
}

const SCENE_GONE = 'Immagine non disponibile: caricala di nuovo con «Cambia».';

function _setSceneImage(src, text = '') {
  const img = document.getElementById('scene-image'), link = document.getElementById('scene-image-link');
  document.getElementById('scene-msg').textContent = text;
  link.classList.toggle('hidden', !src);
  if (!src) { img.removeAttribute('src'); link.removeAttribute('href'); return; }
  img.onerror = () => _setSceneImage(null, SCENE_GONE);   // es. un vecchio link di Discord, che scade dopo un giorno
  if (img.getAttribute('src') !== src) img.src = src;
  if (src.startsWith('data:')) link.removeAttribute('href');   // Chrome blocca la navigazione verso data:
  else link.href = src;
}

// L'immagine si scarica solo aprendo la finestra: chi entra a partita iniziata non la scarica finché non la chiede
async function _loadScene() {
  const url = _prevSceneUrl, id = sceneRefId(url);
  if (!id) { _setSceneImage(url); return; }
  if (_sceneBlob?.id !== id) {
    _setSceneImage(null, 'Carico l\'immagine…');
    let blob = null;
    try { blob = dataUrlToBlob(safeSceneUrl(await state.session.getSceneImage(id))); } catch { /* messaggio qui sotto */ }
    if (_prevSceneUrl !== url) return;   // sostituita o tolta mentre arrivava
    if (!blob) { _setSceneImage(null, SCENE_GONE); return; }
    if (_sceneBlob) URL.revokeObjectURL(_sceneBlob.url);
    _sceneBlob = { id, url: URL.createObjectURL(blob) };
  }
  _setSceneImage(_sceneBlob.url);
}

export function renderScene(sceneImageUrl, sceneImageName) {
  const modal = document.getElementById('scene-modal');
  const img   = document.getElementById('scene-image');
  const title = document.getElementById('scene-modal-title');
  const view  = document.getElementById('btn-view-scene');
  if (!modal || !img) return;

  const url    = safeSceneUrl(sceneImageUrl);
  const action = sceneAction({ prevUrl: _prevSceneUrl, nextUrl: sceneImageUrl, firstSnapshot: _sceneFirst });
  _sceneFirst = false;
  _prevSceneUrl = url;

  view?.classList.toggle('hidden', !url);
  if (!url) { modal.classList.add('hidden'); return; }

  img.alt = sceneImageName || 'Scena';
  if (title) title.textContent = sceneImageName ? `Scena · ${sceneImageName}` : 'Scena';
  if (action === 'open') {
    modal.classList.remove('hidden');
    _loadScene();
    // Non rubare il fuoco a chi sta scrivendo nel libro o in un foglio: solo se il fuoco è libero o nella mappa
    const ae = document.activeElement;
    const free = !ae || ae === document.body || !!ae.closest?.('#view-combat');
    if (free && !state.ui?.spellbookOpen && !state.ui?.bestiaryOpen && !document.querySelector('.sheet-dialog')) {
      document.getElementById('btn-close-scene')?.focus();
    }
  }
}

export function openSceneLocally()  {
  if (!_prevSceneUrl) return;
  document.getElementById('scene-modal')?.classList.remove('hidden');
  _loadScene();
  document.getElementById('btn-close-scene')?.focus();
}
export function closeSceneLocally() { document.getElementById('scene-modal')?.classList.add('hidden'); }


export function renderSessionNotes(notesObj, canEdit, expandedIds, noteLocks = {}, myUid = null) {
  const container = document.getElementById('session-notes-list');
  if (!container) return;

  const notes = listSessionNotes(notesObj);

  if (notes.length === 0) {
    const active = document.activeElement;
    const isEditingNote = active?.classList.contains('note-textarea') ||
                          active?.classList.contains('note-title-input');
    if (!isEditingNote) container.replaceChildren();
    return;
  }

  let before = null;   // la nota disegnata prima: una nota nuova entra al suo posto, le altre non si spostano (perderebbero il fuoco)
  notes.forEach(note => {
    const isExpanded      = expandedIds.has(note.id);
    const dateVal         = noteDateValue(note.date);
    const lock            = noteLocks[note.id] ?? null;
    const isLockedByOther = lock && lock.uid !== myUid;
    const isEditingByMe   = lock && lock.uid === myUid;
    const disabled        = Boolean(isLockedByOther);

    let el = [...container.querySelectorAll('.note-entry')].find(n => n.dataset.noteId === note.id);   // niente id dentro un selettore
    if (!el) {
      el = document.createElement('div');
      el.className = 'note-entry';
      el.dataset.noteId = note.id;
      if (before) before.after(el); else container.prepend(el);
    }
    before = el;

    // Classe e colore del lock (non tocca mai gli input/textarea sottostanti)
    el.className = 'note-entry' + (isLockedByOther ? ' note-locked' : isEditingByMe ? ' note-editing-self' : '');
    if (lock && /^#[0-9a-fA-F]{6}$/.test(lock.color)) el.style.setProperty('--lock-color', lock.color);
    else      el.style.removeProperty('--lock-color');

    // Presence tag ("✏️ Nome" di chi sta editando)
    let tagEl = el.querySelector('.note-presence-tag');
    if (lock) {
      if (!tagEl) {
        tagEl = document.createElement('div');
        tagEl.className = 'note-presence-tag';
        el.insertAdjacentElement('afterbegin', tagEl);
      }
      if (tagEl.dataset.who !== lock.name) {   // confronto sul nome, non sull'HTML serializzato
        tagEl.dataset.who = lock.name;
        tagEl.innerHTML = `${icon('edit', { size: 12 })} ${attr(lock.name)}`;
      }
    } else if (tagEl) {
      tagEl.remove();
    }

    // Header: chevron, titolo, data, elimina — i nodi esistenti vengono SEMPRE
    // riusati (mai ricreati), così focus/cursore/scroll non saltano mai, a
    // prescindere dal fatto che l'utente ci abbia cliccato dentro o no.
    let headerEl = el.querySelector('.note-header');
    if (!headerEl) {
      headerEl = document.createElement('div');
      headerEl.className = 'note-header';
      headerEl.dataset.action = 'toggle';
      headerEl.dataset.noteId = note.id;
      el.appendChild(headerEl);
    }

    let chevronEl = headerEl.querySelector('.note-chevron');
    if (!chevronEl) {
      chevronEl = document.createElement('span');
      chevronEl.className = 'note-chevron';
      headerEl.appendChild(chevronEl);
    }
    if (!chevronEl.firstChild) chevronEl.innerHTML = icon('chevron', { size: 14 });
    chevronEl.dataset.state = isExpanded ? 'open' : 'closed';   // la rotazione la fa il CSS

    let titleEl = headerEl.querySelector('.note-title-input');
    if (!titleEl) {
      titleEl = document.createElement('input');
      titleEl.className = 'note-title-input';
      titleEl.dataset.noteId = note.id;
      titleEl.title = 'Modifica titolo';
      titleEl.placeholder = 'Senza titolo';
      headerEl.appendChild(titleEl);
    }
    if (document.activeElement !== titleEl && titleEl.value !== note.title) titleEl.value = note.title;
    titleEl.disabled = disabled;

    let dateEl = headerEl.querySelector('.note-date-input');
    if (!dateEl) {
      dateEl = document.createElement('input');
      dateEl.type = 'date';
      dateEl.className = 'note-date-input';
      dateEl.dataset.noteId = note.id;
      headerEl.appendChild(dateEl);
    }
    if (document.activeElement !== dateEl && dateEl.value !== dateVal) {
      dateEl.value = dateVal;
    }
    dateEl.disabled = disabled;

    let delBtn = headerEl.querySelector('.note-delete-btn');
    if (canEdit && !delBtn) {
      delBtn = document.createElement('button');
      delBtn.className = 'btn-remove-sm note-delete-btn';
      delBtn.dataset.action = 'delete';
      delBtn.dataset.noteId = note.id;
      delBtn.title = 'Elimina';
      delBtn.textContent = '×';
      headerEl.appendChild(delBtn);
    } else if (!canEdit && delBtn) {
      delBtn.remove();
    }

    // Body: textarea contenuto — stesso principio, mai ricreata
    let bodyEl = el.querySelector('.note-body');
    if (isExpanded) {
      if (!bodyEl) {
        bodyEl = document.createElement('div');
        bodyEl.className = 'note-body';
        const textarea = document.createElement('textarea');
        textarea.className = 'note-textarea';
        textarea.dataset.noteId = note.id;
        textarea.placeholder = 'Scrivi qui cosa è successo in questa sessione...';
        textarea.rows = 6;
        bodyEl.appendChild(textarea);
        el.appendChild(bodyEl);
      }
      const textarea = bodyEl.querySelector('.note-textarea');
      if (textarea) {
        if (document.activeElement !== textarea && textarea.value !== note.content) textarea.value = note.content;
        textarea.disabled = disabled;
      }
    } else if (bodyEl) {
      bodyEl.remove();
    }
  });

  // Rimuovi note eliminate dal DOM
  container.querySelectorAll('.note-entry[data-note-id]').forEach(el => {
    if (!notesObj?.[el.dataset.noteId]) el.remove();
  });
}

let lastLogId = null;

// Tipo della voce di diario → icona e classe (danno, cura, turno; il resto è una voce generica)
const LOG_KINDS = {
  damage: { icon: 'sword',  cls: 'log-entry--dmg' },
  heal:   { icon: 'heal',   cls: 'log-entry--heal' },
  turn:   { icon: 'd20',    cls: 'log-entry--turn' },
  roll:   { icon: 'd20',    cls: 'log-entry--roll' },
  undo:   { icon: 'undo',   cls: '' },
  condition: { icon: 'condition', cls: 'log-entry--cond' },
  conc:   { icon: 'concentration', cls: '' },
  death:  { icon: 'skull',  cls: 'log-entry--dmg' },
  other:  { icon: 'scroll', cls: '' },
};

export function renderLogs(logsObj) {
  const logContainer = document.getElementById('event-log');
  if (logContainer) keepInView(logContainer, () => _drawLogs(logContainer, logsObj));
}

function _drawLogs(logContainer, logsObj) {
  // Rendi vuoto il container per riscriverlo
  logContainer.replaceChildren();
  
  if (!logsObj) return;

  // Ordina i log per timestamp decrescente (più recenti in alto)
  const logsArray = Object.values(logsObj).sort((a, b) => b.timestamp - a.timestamp);
  
  // Teniamo solo gli ultimi 100 per non appesantire il DOM
  const recentLogs = logsArray.slice(0, 100);

  // L'ID del log più recente in assoluto
  const currentNewestId = recentLogs.length > 0 ? `${recentLogs[0].timestamp}-${recentLogs[0].message}` : null;

  recentLogs.forEach((log, index) => {
    const entry = document.createElement('div');
    const logId = `${log.timestamp}-${log.message}`;
    
    // Animate only if it's the newest AND it's different from the last time we rendered
    const isNew = index === 0 && logId !== lastLogId;
    
    const kind = LOG_KINDS[log.type] ?? LOG_KINDS.other;
    entry.className = `log-entry ${kind.cls}${isNew ? ' anim-in' : ''}`;
    entry.dataset.log = logId;

    const d  = new Date(log.timestamp);
    const ts = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

    // Condizione: icona e nome nel colore della condizione (dalla tabella CONDITIONS, mai dal log: il nome
    // si accetta solo se è uno di quelli noti). Tolta = chip spenta.
    const cond = log.type === 'condition' ? findCondition(log.condition) : null;
    const parts = cond ? splitOnCondition(log.message, log.condition, log.actor) : null;
    if (cond && parts) {
      const off = / ha tolto $/.test(parts[0]) ? ' log-cond--off' : '';
      entry.innerHTML = `<time>${ts}</time><div style="--c:${cond.color};"><span class="log-ico">${icon(kind.icon, { size: 14 })}</span>${attr(parts[0])}<span class="chip log-cond${off}" style="--c:${cond.color};"><i></i>${attr(parts[1])}</span>${attr(parts[2])}</div>`;
    } else {
      entry.innerHTML = `<time>${ts}</time><div><span class="log-ico">${icon(kind.icon, { size: 14 })}</span>${attr(log.message)}</div>`;
    }
    logContainer.appendChild(entry);
    if (isNew) setTimeout(() => entry.classList.remove('anim-in'), 450);   // come la card: niente replay se il diario era nascosto
  });

  lastLogId = currentNewestId;
}

export function renderSessionCode(code) {
  const el = document.getElementById('session-code-display');
  if (el) el.textContent = code;
}

export function renderRound(round, currentCombatantName = null, nextName = null) {
  // Striscia del turno (telefono): "Tocca a X · poi Y"
  const pillName = document.getElementById('turn-pill-name');
  if (pillName) pillName.textContent = currentCombatantName ? `Tocca a ${currentCombatantName}` : 'Nessun turno in corso';
  const pillNext = document.getElementById('turn-pill-next');
  if (pillNext) pillNext.textContent = nextName ? `poi ${nextName}` : '';
  const pillAv = document.getElementById('turn-pill-av');
  // di una creatura mai vista (nameFor in fog.js) non si mostra l'iniziale dell'articolo
  if (pillAv) pillAv.textContent = currentCombatantName === 'una creatura nascosta' ? '?' : currentCombatantName ? tokenMark(currentCombatantName) : '';
  const el = document.getElementById('round-display');
  if (el) el.textContent = `Round ${round}`;
  const banner = document.getElementById('turn-banner');
  if (banner) {
    let nameEl = banner.querySelector('b');
    if (currentCombatantName) {
      if (!nameEl) { nameEl = document.createElement('b'); banner.appendChild(nameEl); }
      nameEl.textContent = currentCombatantName;
    } else if (nameEl) {
      nameEl.remove();
    }
  }
}

export function renderMasterPanel(isMaster) {
  document.getElementById('master-controls')?.classList.toggle('hidden', !isMaster);
  document.getElementById('player-pet-form')?.classList.toggle('hidden', isMaster);
}

// Stato modulo: flag anti-blur, tracking turno attivo per-lista, selezioni bersagli

// ─── Azione dichiarata collegata alla scheda ─────────────────────────────────
// Arma/incantesimo dell'azione dichiarata (card propria e finestra Attacca del dock): se il testo coincide
// con una voce della scheda si mostrano i dettagli e, per gli incantesimi di livello 1+, il livello di slot.
// Nessun dato su Firebase: tutto si ricalcola dal testo dell'input. Vale solo per chi gioca il proprio
// combattente con la scheda giusta; per master, famigli e creature l'input resta libero.
const _slotPick = new Map();   // soggetto ('dock' o id combattente) → livello di slot scelto; sopravvive ai rebuild

// true se `combatantId` è il mio combattente e la scheda aperta è la sua
export function isLinkedAction(combatantId) {
  const snap = state.snapshot;
  if (!snap || !state.sheet || !state.sheetData || !combatantId) return false;
  if (state.myUid === state.session?.masterUid || combatantId !== state.myCombatantId) return false;
  return sheetMatchesCombatant({ combatantCharId: snap.combatants?.[combatantId]?.charId, sheetCharId: state.myCurrentCharId });
}

function _resolveAction(text, subject, combatantId) {
  if (!isLinkedAction(combatantId)) return { opt: null, choices: [], slotLevel: null };
  const opt = matchAction(text, actionOptions(state.sheetData));
  if (!opt || opt.kind !== 'spell') return { opt, choices: [], slotLevel: null };
  const choices = slotChoices(state.sheetData.spellSlots, opt.level);
  if (!choices.length) return { opt, choices, slotLevel: null };
  const want = _slotPick.get(subject);
  const slotLevel = choices.some(c => c.level === want) ? want : choices[0].level;
  return { opt, choices, slotLevel };
}

// Livello di slot da consumare per il testo dato (null = niente slot)
export function selectedSlotLevel(text, subject, combatantId) {
  return _resolveAction(text, subject, combatantId).slotLevel;
}

// Riscrive la riga dei dettagli sotto `input` dentro `box`
export function updateActionDetail(input, box, subject, combatantId) {
  if (!input || !box) return;
  box._ctx = { input, subject, combatantId };
  if (!box._bound) {
    box._bound = true;
    // Le pillole non rubano il focus all'input: niente blur, niente salvataggio a metà
    box.addEventListener('mousedown', (e) => { if (e.target.closest('.slot-pick')) e.preventDefault(); });
    box.addEventListener('click', (e) => {
      const ctx = box._ctx;
      const pick = e.target.closest('.slot-pick');
      if (pick && ctx) {
        _slotPick.set(ctx.subject, Number(pick.dataset.slotLv));
        updateActionDetail(ctx.input, box, ctx.subject, ctx.combatantId);
        return;
      }
      const link = e.target.closest('.spell-link');
      if (link?.dataset.spellKey) {
        document.dispatchEvent(new CustomEvent('dnd:open-spell', { detail: { key: link.dataset.spellKey, from: 'combat' } }));
      }
    });
  }
  const { opt, choices, slotLevel } = _resolveAction(input.value, subject, combatantId);
  box.textContent = '';
  if (!opt) {   // oggetto, capacità o attacco di una creatura scelti dalla barra: il loro testo, finché il nome resta quello
    if (box._note?.text && normName(input.value) === normName(box._note.of)) { const n = document.createElement('small'); n.className = 'ad-notes'; n.textContent = box._note.text; box.append(n); }
    return;
  }
  const line = document.createElement('div');
  line.className = 'ad-line';
  const txt = document.createElement('span');
  if (opt.kind === 'attack') {
    txt.textContent = attackDetail(opt);
    line.append(txt);
    box.append(line);
    if (opt.notes) { const n = document.createElement('small'); n.className = 'ad-notes'; n.textContent = opt.notes; box.append(n); }
    return;
  }
  // Incantesimo o trucchetto: dettagli dal libro, se i dati sono già caricati
  preloadSpellData();
  const key = spellKeyLookup(state.sheetData)(opt.level, opt.id);
  const rec = key ? (allSpells() || []).find(r => r.key === key) : null;
  const base = opt.level === 0 ? 'Trucchetto' : `Livello ${opt.level}`;
  txt.textContent = rec ? `${base} · ${spellDetail(rec, state.sheetData, slotLevel)}` : base;
  line.append(txt);
  if (key) {
    const link = document.createElement('button');
    link.type = 'button';
    link.className = 'spell-link';
    link.dataset.spellKey = key;
    link.title = 'Apri nel libro degli incantesimi';
    link.innerHTML = icon('spellbook', { size: 13 });   // icona fissa (nessun dato); il testo resta textContent
    link.append(' Libro');
    line.append(' ', link);
  }
  box.append(line);
  if (opt.kind === 'spell') {
    const row = document.createElement('div');
    row.className = 'ad-slots';
    if (!choices.length) {
      row.textContent = 'Nessuno slot libero: nessun consumo';
    } else {
      const lab = document.createElement('span');
      lab.textContent = 'Slot';
      row.append(lab);
      for (const c of choices) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'slot-pick' + (c.level === slotLevel ? ' on' : '');
        b.dataset.slotLv = String(c.level);
        b.setAttribute('aria-pressed', c.level === slotLevel ? 'true' : 'false');
        b.title = `${c.free} liberi su ${c.max}`;
        b.textContent = ROMAN[c.level - 1];
        row.append(b);
      }
    }
    box.append(row);
  }
}

// I dettagli degli incantesimi arrivano col JSON del libro: appena caricato si ridisegnano le righe aperte
document.addEventListener('dnd:spells-loaded', () => {
  document.querySelectorAll('.action-detail').forEach(box => {
    const c = box._ctx;
    if (c?.input?.isConnected) updateActionDetail(c.input, box, c.subject, c.combatantId);
  });
});

let _rendering = false;
const _lastActiveTurn  = {};
const _selectedTargets = new Map(); // combatantId (owner) → Set<targetId>

// Flash danno/cura: confronta l'HP col render precedente per decidere se una
// card deve lampeggiare. Persistito qui (non nel DOM) così il flash sopravvive
// anche a un rebuild della lista innescato da un update non correlato.
const _prevHp  = new Map(); // combatantId → ultimo hpCurrent visto
const _hpFlash = new Map(); // combatantId → { dir: 'dmg'|'heal', until: timestamp }
const HP_FLASH_MS = 2500;   // deve combaciare con la durata di dmg-flash/heal-pulse in base.css

// Barra della vita (.hpbar): vita in verde/rosso, PV temporanei in azzurro all'estremità destra
export const hpBarInner = (c) => {
  const s = hpBarSegments(c.hpCurrent, c.hpMax, c.tempHp);
  return `<i class="trail" style="transform:scaleX(${s.hp.toFixed(4)});"></i>
          <i class="fill"  style="transform:scaleX(${s.hp.toFixed(4)});"></i>
          ${s.temp > 0 ? `<i class="temp" style="width:${(s.temp * 100).toFixed(2)}%"></i>` : ''}`;
};

// Sezione "Effetti" della card: effetti su questo combattente e, se lancia una concentrazione, la sua riga.
// X a chi ha creato l'effetto e al master: sul bersaglio toglie solo lui, sulla concentrazione tutta la voce.
export function effectsHtml(effects, c, fullList, myUid, isMaster) {
  const list = effects || [];
  const liveIds = new Set(fullList.map(x => x.id));
  const nameOf = (id) => fullList.find(x => x.id === id)?.name;
  const on = effectsOn(list, c.id, liveIds);
  const conc = concentrationOf(list, c.id);
  if (!on.length && !conc) return '';
  const canRemove = (e) => isMaster || (e.ownerUid && e.ownerUid === myUid);
  const x = (e, action, label) => canRemove(e)
    ? `<button class="btn btn--ghost btn--sm btn--icon fx-x" data-id="${attr(c.id)}" data-effect-id="${attr(e.id)}" data-action="${action}" aria-label="${attr(label)}" title="${attr(label)}">${icon('close', { size: 14 })}</button>` : '';
  const ico = (e) => `<span class="fx-ico" style="--fx:${effectColor(e)};">${actionIconSvg(e.icon, { size: 16 })}</span>`;
  const rows = on.map(e => {
    // casterName è salvato nell'effetto: se chi lancia è stato filtrato perché mai visto, non si usa
    const caster = nameOf(e.casterId) || (fogView(state.snapshot)?.hidden.has(e.casterId) ? 'una creatura nascosta' : e.casterName);
    // "da X" solo senza conteggio: "9 turni di Lyra" dice già chi
    const meta = [e.note, caster && e.turnsLeft == null ? `da ${caster}` : '', durationLabel(e, caster)].filter(Boolean).map(attr).join(' · ');
    return `<li class="fx-row">${ico(e)}<span class="fx-txt"><b>${attr(e.name)}</b><small>${meta}</small></span>${x(e, 'remove-effect-target', `Togli ${e.name} da ${c.name || 'questo combattente'}`)}</li>`;
  });
  if (conc) {
    rows.push(`<li class="fx-row fx-conc">${`<span class="fx-ico" style="--fx:var(--c-heading);">${icon('concentration', { size: 16 })}</span>`}<span class="fx-txt"><b>Concentrazione: ${attr(conc.name)}</b><small>${attr(durationLabel(conc, c.name))}</small></span>${x(conc, 'remove-effect', `Termina ${conc.name}`)}</li>`);
  }
  return `<div class="fx"><span class="fx-head">Effetti</span><ul class="fx-list">${rows.join('')}</ul></div>`;
}

// Condizioni attive di un combattente: nome (col livello, se ne ha) nel suo colore; il testo della regola nel suggerimento
const condChips = (c) => activeConditions(c.conditions)
  .map(x => `<span class="chip" style="--c:${x.color};" title="${attr(x.text)}">${attr(x.label)}</span>`).join('');

// Tiri salvezza contro la morte di un giocatore a 0 PF: li vedono tutti, li segnano lui e il master.
// Tre fallimenti = morto, tre successi = stabile; i pallini restano toccabili, per correggere un errore.
function deathHtml(c, canEdit, { dock = false } = {}) {
  if (!isDown(c)) return '';
  const s = readDeathSaves(c), id = attr(c.id);
  const pips = (type, n, word) => [1, 2, 3].map(i =>
    `<button type="button" class="${i <= n ? 'on' : ''}" data-action="death-save" data-id="${id}" data-type="${type}" data-index="${i - 1}" aria-pressed="${i <= n}" aria-label="${word} ${i} di 3"${canEdit ? '' : ' disabled'}></button>`).join('');
  const state = isDead(c) ? `<span class="death-state is-dead">${icon('skull', { size: 14 })} Morto</span>`
    : isStable(c) ? `<span class="death-state">${icon('heal', { size: 14 })} Stabile</span>`
    : canEdit ? `<button type="button" class="btn btn--sm death-roll" data-action="death-roll" data-id="${id}" title="Tiro salvezza contro la morte: 10 o più è un successo">${icon('d20', { size: 16 })}<span class="lbl">Tira</span></button>` : '';
  return `<div class="death-pips" role="group" aria-label="Tiri salvezza contro la morte">
    <div class="dp-grp"><span>${dock ? 'S' : 'Successi'}</span><div class="pips ok">${pips('successes', s.successes, 'Successo')}</div></div>
    <div class="dp-grp"><span>${dock ? 'F' : 'Fallimenti'}</span><div class="pips ko">${pips('failures', s.failures, 'Fallimento')}</div></div>
    ${state}
  </div>`;
}

export function renderCombatantList(combatants, currentTurnId, myUid, masterUid, callbacks, acMap = {}, progressionData = {}, listId = 'combatant-list', emptyMsgId = 'empty-list-msg', allCombatants = null, selectedDockId = null) {
  sessionGate.forget('lists');   // disegno fuori dal listener: il prossimo snapshot non si salta
  const list     = document.getElementById(listId);
  const emptyMsg = document.getElementById(emptyMsgId);
  if (!list) return;

  const listIsMaster = myUid === masterUid;

  // allCombatants: full sorted list used for target options and global turn numbering
  const fullList = allCombatants ?? combatants;

  // ── Salva scroll, focus e stato action panel prima di distruggere il DOM ──
  const savedScrollY = window.scrollY;
  const focusSnap     = captureFocusState(list);

  // Snapshot quantità di ogni card (il bersaglio è ora in _selectedTargets, persiste da solo)
  const savedPanelState = {};
  list.querySelectorAll('[data-combatant-id]').forEach(card => {
    const cid = card.dataset.combatantId;
    savedPanelState[cid] = { amount: card.querySelector('.attack-amount')?.value ?? '' };
  });

  // ── Rebuild ───────────────────────────────────────────────────────────────
  _rendering = true;
  list.replaceChildren();
  _rendering = false;

  if (combatants.length === 0) {
    emptyMsg?.classList.remove('hidden');
    window.scrollTo(0, savedScrollY);
    return;
  }
  emptyMsg?.classList.add('hidden');

  // scrollIntoView solo quando il turno attivo cambia
  const turnChanged = currentTurnId !== _lastActiveTurn[listId];
  if (turnChanged) _lastActiveTurn[listId] = currentTurnId;

  combatants.forEach((c) => {
    const isActive      = c.id === currentTurnId;
    const isKO          = c.hpCurrent === 0;
    // Cosa può vedere/modificare questo utente: stesse regole della riga dell'iniziativa
    const { isMaster, isCreature, isPet, isOwnCard, isOwnPet, canEdit,
            showFullHp, showHint, canEditMaxHp, canEditAc, canEditConditions, ac, acVisible } = combatantView(c, myUid, masterUid, acMap);
    const cardMonsterKey = isMaster && isCreature ? legacyMonsterKey(c, monsterKeys()) : null;
    const hpPercent     = c.hpMax > 0 ? (c.hpCurrent / c.hpMax) * 100 : 0;
    const condHtml      = condChips(c);
    const hpClass       = hpPercent <= 25 ? 'hp-critical' : hpPercent <= 50 ? 'hp-low' : '';
    const tempHp        = c.tempHp ?? 0;

    // Pulisce bersagli non più validi dalla selezione persistente
    const validIds = new Set(fullList.filter(x => x.hpCurrent > 0 || x.type === 'player' || x.type === 'pet').map(x => x.id));
    validIds.add(c.id);
    const ownerSel = _selectedTargets.get(c.id);
    if (ownerSel) for (const tid of [...ownerSel]) { if (!validIds.has(tid)) ownerSel.delete(tid); }
    const isSel = (targetId) => _selectedTargets.get(c.id)?.has(targetId) ?? false;

    const targetChips = [
      `<button class="target-chip${isSel(c.id) ? ' selected' : ''}" data-action="toggle-target" data-target-id="${c.id}"><i class="chip-dot ${isCreature ? (c.faction === 'good' ? 'ally' : 'foe') : 'pc'}"></i>Sé stesso</button>`,
      ...fullList
        .filter(x => x.id !== c.id && (x.hpCurrent > 0 || x.type === 'player' || x.type === 'pet'))
        .map(x => {
          const dotCls = x.type === 'creature' ? (x.faction === 'good' ? 'ally' : 'foe') : 'pc';
          return `<button class="target-chip${isSel(x.id) ? ' selected' : ''}" data-action="toggle-target" data-target-id="${x.id}"><i class="chip-dot ${dotCls}"></i>${attr(x.name)}</button>`;
        })
    ].join('');

    const li = document.createElement('li');
    const isAlly = !isCreature || c.faction === 'good';

    // Flash danno/cura: solo se avevamo già visto questa card in precedenza
    // (evita che tutte le card lampeggino al primo caricamento della pagina)
    const prevHp = _prevHp.get(c.id);
    if (prevHp !== undefined && prevHp !== c.hpCurrent) {
      _hpFlash.set(c.id, { dir: c.hpCurrent < prevHp ? 'dmg' : 'heal', until: Date.now() + HP_FLASH_MS });
    }
    _prevHp.set(c.id, c.hpCurrent);
    const flash = _hpFlash.get(c.id);
    const flashClass = flash && flash.until > Date.now() ? (flash.dir === 'dmg' ? 'anim-dmg' : 'anim-heal') : '';

    li.className = ['fight-card', isActive ? 'is-active' : '', isKO ? 'is-down' : '', flashClass,
      (listIsMaster && c.id === selectedDockId) ? 'dock-selected' : '']
      .filter(Boolean).join(' ');
    li.dataset.combatantId = c.id;
    // A tempo scaduto la classe va tolta: il cancello può saltare i ridisegni e una card nascosta (display:none)
    // la rianimerebbe quando si apre il dettaglio
    if (flashClass) setTimeout(() => li.classList.remove(flashClass), flash.until - Date.now());

    // ─ XP / level-up (solo player): la barra è la cornice del ritratto (.fc-pframe)
    let xpSectionHtml = '';
    let xpPct         = 0;
    let xpTitle       = '';
    let levelUpReady  = false;
    if (c.type === 'player') {
      const { mode = 'xp', xp = {}, levelUpGranted = {} } = progressionData;
      const combXp = num(xp[c.id]);
      const level  = c.level ?? 1;
      levelUpReady = mode === 'xp'
        ? (level < 20 && combXp >= XP_THRESHOLDS[level])
        : (levelUpGranted[c.id] === true);

      if (mode === 'xp') {
        if (level >= 20) {
          xpPct   = 1;
          xpTitle = `XP: ${combXp.toLocaleString('it')} — Livello massimo`;
        } else {
          const hi = XP_THRESHOLDS[level] ?? XP_THRESHOLDS[19];
          xpPct    = Math.min(1, Math.max(0, combXp / hi)) || 0;
          xpTitle  = `XP: ${combXp.toLocaleString('it')} / ${hi.toLocaleString('it')} per Lv.${level + 1}`;
        }
      }

      if (levelUpReady && isOwnCard) {
        xpSectionHtml += `<button class="btn btn--primary btn--sm" data-id="${c.id}" data-action="levelup">${icon('crown')}<span class="lbl">Sali di livello</span></button>`;
      }

      if (isMaster && mode === 'milestone' && !levelUpGranted[c.id]) {
        xpSectionHtml += `<button class="btn btn--sm" data-id="${c.id}" data-action="grant-levelup">${icon('crown')}<span class="lbl">Concedi il livello</span></button>`;
      }
    }

    const subtitleParts = [
      isCreature ? 'Creatura' : isPet ? 'Famiglio' : 'PG',
      (c.type === 'player' && c.level) ? `Lv.${c.level}` : null,
      canEditAc ? `<button class="ac-edit-btn" data-id="${c.id}" data-action="edit-ac" data-ac="${ac ?? ''}" title="Modifica la CA">${acLabel(ac)}</button>`
        : (acVisible && ac !== null) ? acLabel(ac) : null,
    ].filter(Boolean).join(' · ');

    const portraitIcon     = isCreature ? icon('monster', { size: 20 }) : isPet ? icon('paw', { size: 20 }) : attr((c.name || '?').trim().charAt(0).toUpperCase());
    const canUploadAvatar  = canEdit && (c.charId || c.type === 'creature');
    const rawThumb         = c.avatarThumb;
    const avatarSrc        = safeImageUrl(rawThumb);
    const portraitContent  = avatarSrc ? `<img src="${attr(avatarSrc)}" class="fc-avatar" alt="">` : portraitIcon;
    const uploadAttrs      = canUploadAvatar ? ` data-action="upload-avatar" data-id="${attr(c.id)}" data-char-id="${attr(c.charId || '')}" data-owner-uid="${attr(c.ownerUid || '')}"` : '';
    const uploadClass      = canUploadAvatar ? ' fc-portrait--upload' : '';

    const portraitHtml  = c.type === 'player'
      ? `<div class="fc-pframe${levelUpReady ? ' lvlup' : ''}" style="--xp:${(levelUpReady ? 1 : xpPct).toFixed(3)};"${xpTitle ? ` title="${xpTitle}"` : ''}>
           <div class="fc-portrait${uploadClass}" style="display:flex;align-items:center;justify-content:center;color:var(--c-gold);"${uploadAttrs}>${portraitContent}</div>
         </div>`
      : `<div class="fc-portrait${uploadClass}" style="display:flex;align-items:center;justify-content:center;border:1px solid ${isAlly ? 'var(--c-pc)' : 'var(--c-foe)'};color:${isAlly ? 'var(--c-gold)' : 'var(--c-foe)'};"${uploadAttrs}>${portraitContent}</div>`;

    li.innerHTML = `
      <div class="fc-top">
        ${portraitHtml}
        <div class="fc-name">
          <b>${attr(c.name)}</b>
          <span>${subtitleParts}</span>
        </div>
        <div class="fc-init">
          ${canEdit
            ? `<button class="fc-init-b" data-id="${c.id}" data-action="edit-initiative">${c.initiative}</button>`
            : `<b>${c.initiative}</b>`}
          <span>init</span>
        </div>
        ${canEdit
          ? `<button class="btn btn--ghost btn--sm btn--icon" data-id="${c.id}" data-action="remove" aria-label="Rimuovi dalla sessione" title="Rimuovi dalla sessione">${icon('trash', { size: 16 })}</button>`
          : `<span></span>`}
      </div>

      ${showFullHp ? `
        <div class="hpbar ${isAlly ? 'hpbar--ally' : ''}">
          ${hpBarInner(c)}
        </div>
        <div class="fc-hp">
          <span class="hp-text ${hpClass}">${c.hpCurrent} / ${canEditMaxHp
            ? `<button class="hp-max-btn" data-id="${c.id}" data-action="edit-hp-max" title="Modifica i PF massimi">${c.hpMax}</button>`
            : c.hpMax}</span>
          ${tempHp > 0 && !canEdit ? `<span class="chip chip--iron" style="font-size:11px;padding:1px 6px;">+${tempHp} temp.</span>` : ''}
          ${canEdit ? `<button class="btn btn--ghost btn--sm temp-hp-btn${tempHp > 0 ? ' active' : ''}" data-id="${c.id}" data-action="edit-temp-hp" data-temp-hp="${tempHp}" title="Punti ferita temporanei">${tempHpLabel(tempHp)}</button>` : ''}
        </div>
        ${isMaster && isCreature ? `
          <div class="fc-controls" style="gap:5px;margin-top:1px;">
            <button class="btn btn--ghost btn--sm ${c.showHealthHint ? 'hint-active' : ''}" data-id="${c.id}" data-action="toggle-health-hint">${icon('eye', { size: 14 })}<span class="lbl">Mostra PF</span></button>
            ${ac !== null ? `<button class="btn btn--ghost btn--sm ${c.showAC === true ? 'hint-active' : ''}" data-id="${c.id}" data-action="toggle-show-ac">${icon('shield', { size: 14 })}<span class="lbl">Mostra CA</span></button>` : ''}
          </div>
        ` : ''}
      ` : showHint ? `
        <p class="fc-action-note hint-${healthHintKey(hpPercent)}">${healthHintText(hpPercent)}</p>
      ` : ''}

      ${condHtml ? `<div class="fc-conds">${condHtml}</div>` : ''}

      ${effectsHtml(state.effects, c, fullList, myUid, listIsMaster)}

      ${xpSectionHtml}

      ${canEdit && !isMaster ? `
        <div class="ap-wrap">
          <input type="text" class="action-input input input--sm" data-id="${c.id}"
            placeholder="Arma o incantesimo (es. Ascia da guerra)"
            value="${attr(c.currentAction || '')}"
            autocomplete="off" style="width:100%;">
          ${isLinkedAction(c.id) ? `<button type="button" class="ap-toggle" tabindex="-1" aria-label="Scegli dalla scheda" title="Scegli dalla scheda" aria-expanded="false"></button>` : ''}
        </div>
        ${isLinkedAction(c.id) ? `<div class="action-detail" data-id="${c.id}"></div>` : ''}
        <div class="target-chips" data-id="${c.id}">${targetChips}</div>
        ${isActive ? `
        <div class="fc-controls">
          <input type="number" class="attack-amount input input--num" data-id="${c.id}" placeholder="0" min="1" max="9999">
          <button class="btn btn--danger btn--sm" data-id="${c.id}" data-action="apply-damage">${icon('sword')}<span class="lbl">Danno</span></button>
          <button class="btn btn--sm" data-id="${c.id}" data-action="apply-heal" style="color:var(--c-heal);">${icon('heal')}<span class="lbl">Cura</span></button>
        </div>
        ` : ''}
      ` : c.currentAction ? `
        <p class="fc-action-note">${icon('sword', { size: 13 })} ${attr(c.currentAction)}</p>
      ` : ''}

      ${deathHtml(c, canEdit)}

      <div class="fc-controls">
        <button class="btn btn--ghost btn--sm insp-btn${c.inspiration ? ' active' : ''}" data-id="${c.id}" data-action="toggle-inspiration" title="${canEdit ? (c.inspiration ? 'Rimuovi ispirazione' : 'Concedi ispirazione') : (c.inspiration ? 'Ha ispirazione' : 'Nessuna ispirazione')}"${canEdit ? '' : ' disabled'}>${icon('star', { size: 14 })}<span class="lbl">Ispirazione</span></button>
        ${canEditConditions ? `<button class="btn btn--ghost btn--sm" data-id="${c.id}" data-action="open-conditions">${icon(condHtml ? 'edit' : 'plus', { size: 14 })}<span class="lbl">Condizioni</span></button>` : ''}
        ${isMaster && isCreature ? `
          <div class="faction-switch">
            <button class="faction-btn evil ${(c.faction || 'evil') === 'evil' ? 'active' : ''}" data-id="${c.id}" data-action="set-faction" data-faction="evil">Avv.</button>
            <button class="faction-btn good ${c.faction === 'good' ? 'active' : ''}" data-id="${c.id}" data-action="set-faction" data-faction="good">Alleato</button>
          </div>
        ` : ''}
        ${isMaster && isCreature && cardMonsterKey ? `<button class="btn btn--ghost btn--sm" data-id="${attr(c.id)}" data-monster-key="${attr(cardMonsterKey)}" data-action="view-stat-block">${icon('monster', { size: 14 })}<span class="lbl">Scheda mostro</span></button>` : ''}
        ${isOwnCard ? `<button class="btn btn--ghost btn--sm" data-id="${c.id}" data-action="open-sheet">${icon('scroll', { size: 14 })}<span class="lbl">Scheda</span></button>` : ''}
        ${isActive && (isOwnCard || isOwnPet) ? `<button class="btn btn--primary btn--sm" data-id="${c.id}" data-action="end-turn" style="margin-left:auto;"><span class="lbl">Fine turno</span></button>` : ''}
      </div>
    `;

    // ── Ripristina quantità (il bersaglio persiste in _selectedTargets) ────────
    const saved = savedPanelState[c.id];
    if (saved?.amount) {
      const amountInput = li.querySelector('.attack-amount');
      if (amountInput) amountInput.value = saved.amount;
    }

    list.appendChild(li);

    // Salva l'azione dichiarata su blur — skip durante re-render per non triggerare Firebase
    const actionInput = li.querySelector('.action-input');
    if (actionInput) {
      const detailBox = li.querySelector('.action-detail');
      // Prima del keydown di Invio: se il selettore ha una voce attiva la sceglie e ferma l'evento
      ActionPicker.attach(actionInput, {
        key: 'card:' + c.id,
        isLinked: () => isLinkedAction(c.id),
        onPick: (name, inp) => {
          inp.value = name;
          const box = inp.closest('li')?.querySelector('.action-detail');
          if (box) updateActionDetail(inp, box, c.id, c.id);
          inp.focus();   // prima della scrittura: il rebuild che ne segue ripristina il focus
          try { inp.setSelectionRange(name.length, name.length); } catch { /* ignora */ }
          callbacks.onSetAction(c.id, name.trim());
        },
      });
      actionInput.addEventListener('blur',    () => { if (_rendering) return; callbacks.onSetAction(c.id, actionInput.value.trim()); });
      actionInput.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) actionInput.blur(); });
      if (detailBox) actionInput.addEventListener('input', () => updateActionDetail(actionInput, detailBox, c.id, c.id));
    }

    // scrollIntoView solo al cambio di turno, non ad ogni re-render
    if (isActive && turnChanged) li.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

  // ── Ripristina editor inline pendente (iniziativa/HP max/HP temp/CA) ───────
  // Questi bottoni si trasformano in <input> al click, fuori dal normale ciclo
  // di render: il rebuild li rimpiazza sempre col bottone di default, quindi
  // vanno ricreati esplicitamente prima di poter ripristinare focus/cursore.
  if (_activeInlineEdit) {
    const { id, field } = _activeInlineEdit;
    const actionByField = { initiative: 'edit-initiative', hpMax: 'edit-hp-max', tempHp: 'edit-temp-hp', ac: 'edit-ac' };
    const btn = list.querySelector(`[data-id="${id}"][data-action="${actionByField[field]}"]`);
    if (btn) {
      if      (field === 'initiative') openInitiativeEdit(btn, id, callbacks.onInitiativeChange, true);
      else if (field === 'hpMax')      openHpMaxEdit(btn, id, callbacks.onSetMaxHp, true);
      else if (field === 'tempHp')     openTempHpEdit(btn, id, callbacks.onSetTempHp, true);
      else if (field === 'ac')         openAcEdit(btn, id, callbacks.onSetAc, true);
    }
  }

  // ── Ripristina scroll e focus ─────────────────────────────────────────────
  window.scrollTo(0, savedScrollY);
  restoreFocusState(list, focusSnap);

  // Selettore dell'azione aperto su una card: la card è stata ricostruita, il pannello passa al nuovo input
  const pickerKey = ActionPicker.openKey();
  if (pickerKey?.startsWith('card:')) {
    const id = pickerKey.slice(5);
    ActionPicker.reattach(pickerKey, [...list.querySelectorAll('.action-input')].find(el => el.dataset.id === id) || null);
  }

  // Righe dei dettagli dell'azione: dal VALORE attuale dell'input (può essere a metà, non ancora salvato)
  list.querySelectorAll('.action-detail[data-id]').forEach(box => {
    const inp = list.querySelector(`.action-input[data-id="${box.dataset.id}"]`);
    updateActionDetail(inp, box, box.dataset.id, box.dataset.id);
  });

  list.onclick = (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) {
      // Click sul corpo della carta (master): seleziona il soggetto del dock
      if (listIsMaster && !e.target.closest('input, select, button')) {
        const card = e.target.closest('.fight-card');
        if (card?.dataset.combatantId) {
          const cid = card.dataset.combatantId;
          document.dispatchEvent(new CustomEvent('dnd:dock-select', { detail: { id: cid } }));
        }
      }
      return;
    }
    const id     = btn.dataset.id;
    const action = btn.dataset.action;

    if (action === 'upload-avatar') {
      const charId   = btn.dataset.charId;
      const ownerUid = btn.dataset.ownerUid;
      callbacks.onUploadAvatar?.(id, charId || null, ownerUid || null);
      return;
    }
    if (action === 'toggle-target') {
      const ownerId  = btn.closest('.target-chips')?.dataset.id;
      const targetId = btn.dataset.targetId;
      if (!ownerId || !targetId) return;
      if (!_selectedTargets.has(ownerId)) _selectedTargets.set(ownerId, new Set());
      const sel = _selectedTargets.get(ownerId);
      if (sel.has(targetId)) sel.delete(targetId); else sel.add(targetId);
      btn.classList.toggle('selected');
      return;
    }
    if (action === 'apply-damage' || action === 'apply-heal') {
      const sel   = _selectedTargets.get(id);
      const input = list.querySelector(`.attack-amount[data-id="${id}"]`);
      const actionInput = list.querySelector(`.action-input[data-id="${id}"]`);
      const amt   = parseInt(input?.value);
      const actionText = actionInput?.value.trim() || null;
      
      if (!sel || sel.size === 0) { _flashError(btn, 'Scegli un bersaglio'); return; }
      if (!amt || amt <= 0)       { _flashError(btn, 'Inserisci una quantità'); return; }
      callbacks.onApplyToTargets(id, [...sel], action === 'apply-damage' ? -amt : amt, actionText, { slotLevel: selectedSlotLevel(actionText, id, id) });
      _selectedTargets.delete(id);
      if (input) input.value = '';
      return;
    }
    if (action === 'toggle-health-hint') {
      const c = list.querySelector(`[data-id="${id}"][data-action="toggle-health-hint"]`);
      callbacks.onToggleHealthHint(id, c?.classList.contains('hint-active'));
      return;
    }
    if (action === 'toggle-show-ac') {
      callbacks.onToggleShowAC?.(id, btn.classList.contains('hint-active'));
      return;
    }
    if (action === 'toggle-inspiration') {
      callbacks.onToggleInspiration?.(id, btn.classList.contains('active'));
      return;
    }
    if (action === 'end-turn')        { callbacks.onEndTurn?.(); return; }
    if (action === 'death-save') {
      const index  = parseInt(btn.dataset.index);
      const filled = btn.classList.contains('on');
      callbacks.onDeathSave?.(id, btn.dataset.type, filled ? index : index + 1);
      return;
    }
    if (action === 'death-roll')      { callbacks.onDeathRoll?.(id); return; }
    if (action === 'remove')          { callbacks.onRemove(id); return; }
    if (action === 'set-faction') {
      const faction = btn.dataset.faction;
      callbacks.onSetFaction(id, faction);
      return;
    }
    if (action === 'open-conditions') { callbacks.onOpenConditions(id); return; }
    if (action === 'remove-effect')        { callbacks.onRemoveEffect?.(btn.dataset.effectId); return; }
    if (action === 'remove-effect-target') { callbacks.onRemoveEffectTarget?.(btn.dataset.effectId, id); return; }
    if (action === 'edit-initiative') { openInitiativeEdit(btn, id, callbacks.onInitiativeChange); return; }
    if (action === 'edit-hp-max')     { openHpMaxEdit(btn, id, callbacks.onSetMaxHp); return; }
    if (action === 'edit-ac')         { openAcEdit(btn, id, callbacks.onSetAc); return; }
    if (action === 'edit-temp-hp')    { openTempHpEdit(btn, id, callbacks.onSetTempHp); return; }
    if (action === 'open-sheet')      { callbacks.onOpenSheet?.(); return; }
    if (action === 'levelup')         { callbacks.onLevelUp?.(id); return; }
    if (action === 'grant-levelup')   { callbacks.onGrantLevelUp?.(id); return; }
  };
}

// L'avviso prende per un attimo il posto dell'etichetta, poi torna il bottone di prima (icona compresa).
// Un secondo tocco nel frattempo rinnova l'avviso: l'etichetta da rimettere resta quella vera.
const _flashing = new WeakMap();   // bottone → { label: nodi originali, timer }
function _flashError(btn, message) {
  const f = _flashing.get(btn) ?? { label: [...btn.childNodes] };
  clearTimeout(f.timer);
  btn.replaceChildren(message);
  btn.style.opacity = '0.7';
  announce(message);
  f.timer = setTimeout(() => {
    _flashing.delete(btn);
    btn.style.opacity = '';
    if (btn.textContent === message) btn.replaceChildren(...f.label);   // cambiato da altri nel frattempo: resta il nuovo
  }, 2000);
  _flashing.set(btn, f);
}

// Editor inline (iniziativa/PF massimi/PF temporanei/CA): tiene traccia di quale campo è
// in editing e col suo valore corrente, così un rebuild della lista (innescato
// da un update Firebase non correlato, es. un altro giocatore che agisce)
// può ricreare l'editor com'era invece di perderlo — vedi renderCombatantList.
let _activeInlineEdit = null; // { id, field, value }

function _openInlineNumberEdit(btn, id, field, initialValue, { min, max, placeholder, className = 'hp-max-edit-input', beforeReplace, onConfirm }, restoring = false) {
  const input = document.createElement('input');
  input.type      = 'number';
  input.className = className;
  input.dataset.id        = id;
  input.dataset.editField = field;
  if (min !== undefined)   input.min = min;
  if (max !== undefined)   input.max = max;
  if (placeholder)         input.placeholder = placeholder;

  input.value = (restoring && _activeInlineEdit?.id === id && _activeInlineEdit?.field === field)
    ? _activeInlineEdit.value
    : String(initialValue);

  input.addEventListener('input', () => { _activeInlineEdit = { id, field, value: input.value }; });

  const confirm = () => {
    const n = parseInt(input.value);
    const val = isNaN(n) ? NaN : Math.min(max ?? n, Math.max(min ?? n, n));   // min e max del campo valgono solo per le freccette
    _activeInlineEdit = null;
    beforeReplace(val, isNaN(val));
    input.replaceWith(btn);
    if (!isNaN(val)) onConfirm(val);
  };

  // Chrome emette blur quando l'input viene rimosso da list.innerHTML = '' (ridisegno per un
  // aggiornamento di un altro giocatore): non è l'utente che ha finito di scrivere. Si ignora,
  // _activeInlineEdit resta e renderCombatantList ricrea l'editor col valore e il cursore.
  input.onblur    = () => { if (_rendering) return; confirm(); };
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); input.blur(); }
    if (e.key === 'Escape') { _activeInlineEdit = null; input.value = String(initialValue); input.blur(); }
  };

  btn.replaceWith(input);
  if (restoring) {
    // Focus/cursore vengono ripristinati subito dopo da restoreFocusState
    // in renderCombatantList (stesso meccanismo usato per gli altri input).
  } else {
    _activeInlineEdit = { id, field, value: input.value };
    input.focus();
    input.select();
  }
  return input;
}

function openInitiativeEdit(btn, id, onInitiativeChange, restoring = false) {
  const original = parseInt(btn.textContent.trim());
  return _openInlineNumberEdit(btn, id, 'initiative', original, {
    beforeReplace: (val, invalid) => { btn.textContent = invalid ? String(original) : String(val); },
    onConfirm:     (val) => { if (val !== original) onInitiativeChange(id, val); },
  }, restoring);
}

function openHpMaxEdit(btn, id, onSetMaxHp, restoring = false) {
  const original = parseInt(btn.textContent.trim());
  return _openInlineNumberEdit(btn, id, 'hpMax', original, {
    min: 1, max: 9999,
    beforeReplace: (val, invalid) => { btn.textContent = invalid ? String(original) : String(val); },
    onConfirm:     (val) => { if (val !== original) onSetMaxHp(id, val); },
  }, restoring);
}

const tempHpLabel = (n) => (n > 0 ? `+${n} temp.` : '+ PF temp.');

function openTempHpEdit(btn, id, onSetTempHp, restoring = false) {
  const original = parseInt(btn.dataset.tempHp ?? '0') || 0;
  return _openInlineNumberEdit(btn, id, 'tempHp', original, {
    min: 0, max: 9999, placeholder: '0 = rimuovi',
    beforeReplace: (val, invalid) => {
      const v = invalid ? original : Math.max(0, val);
      btn.dataset.tempHp = v;
      btn.textContent    = tempHpLabel(v);
      btn.classList.toggle('active', v > 0);
    },
    onConfirm: (val) => { const v = Math.max(0, val); if (v !== original) onSetTempHp(id, v); },
  }, restoring);
}

const acLabel = (ac) => `CA ${ac ?? '—'}`;

function openAcEdit(btn, id, onSetAc, restoring = false) {
  const original = btn.dataset.ac ? Number(btn.dataset.ac) : null;   // null: creatura aggiunta senza CA
  return _openInlineNumberEdit(btn, id, 'ac', original ?? '', {
    min: 0, max: 30, placeholder: 'CA',
    beforeReplace: (val, invalid) => { btn.textContent = acLabel(invalid ? original : val); },
    onConfirm:     (val) => { if (val !== original) onSetAc(id, val); },
  }, restoring);
}

// ─── Finestra Condizioni ─────────────────────────────────────────────────────
// Chiunque le cambia a chiunque: si aggiorna da sola a ogni snapshot (refreshConditionModal). Un tocco mette o toglie;
// l'indebolimento ha i livelli. Il riquadro in basso dice cosa fa la condizione sotto il mouse (o col fuoco da
// tastiera), altrimenti quelle attive, l'ultima messa per prima. Ha un'altezza fissa: i bottoni non si muovono mai.
let _cond = null;   // { id, onSet, hint, last } finché è aperta

export function openConditionModal(combatantId, onSet) {
  const modal = document.getElementById('condition-modal'), list = document.getElementById('condition-list');
  if (!modal || !list || !state.snapshot?.combatants?.[combatantId]) return;
  _cond = { id: combatantId, onSet, hint: null, last: null };
  const extra = activeConditions(state.snapshot.combatants[combatantId].conditions).filter(x => !findCondition(x.name));   // nomi sconosciuti: si possono togliere
  list.innerHTML = [...CONDITIONS.filter(c => !c.levels), ...extra].map(c =>
    `<button type="button" class="condition-option" data-condition="${attr(c.name)}" aria-pressed="false" style="--c:${c.color}">${attr(c.name)}</button>`).join('');
  if (!modal._bound) {
    modal._bound = true;
    modal.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-condition]');
      if (!btn || !_cond) return;
      const name = btn.dataset.condition, step = Number(btn.dataset.step) || 0;
      _cond.last = name;
      _cond.onSet(_cond.id, name, step ? (lv) => Math.max(0, Math.min(MAX_EXHAUSTION, lv + step)) : (lv) => (lv ? 0 : 1));
    });
    const hint = (name) => { if (_cond && _cond.hint !== name) { _cond.hint = name; _drawConditions(); } };
    const nameAt = (e) => e.target.closest?.('[data-condition]')?.dataset.condition ?? null;
    modal.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') hint(nameAt(e)); });
    modal.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) hint(nameAt(e)); });
  }
  _drawConditions();
  modal.classList.remove('hidden');
}

export function closeConditionModal() {
  _cond = null;
  document.getElementById('condition-modal')?.classList.add('hidden');
}
export const refreshConditionModal = () => { if (_cond) _drawConditions(); };

function _drawConditions() {
  const raw = state.snapshot?.combatants?.[_cond.id];
  if (!raw) { closeConditionModal(); return; }   // non è più in sessione
  document.getElementById('condition-modal-title').textContent = `Condizioni di ${shownName(state.snapshot, _cond.id, state.session?.isMaster) || 'una creatura'}`;
  for (const b of document.querySelectorAll('#condition-list [data-condition]')) {
    const on = conditionLevel(raw.conditions, b.dataset.condition) > 0;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  }
  const lv = conditionLevel(raw.conditions, EXHAUSTION);
  const row = document.getElementById('condition-exhaustion');
  row.classList.toggle('active', lv > 0);
  row.style.setProperty('--c', findCondition(EXHAUSTION).color);
  row.querySelector('output').textContent = String(lv);
  row.querySelector('[data-step="-1"]').disabled = lv === 0;
  row.querySelector('[data-step="1"]').disabled = lv === MAX_EXHAUSTION;
  const hint = findCondition(_cond.hint);
  const on = activeConditions(raw.conditions);
  const shown = hint ? [{ ...hint, label: hint.name }]
    : [...on.filter(x => x.name === _cond.last), ...on.filter(x => x.name !== _cond.last)];
  document.getElementById('condition-info').innerHTML = shown.length
    ? shown.map(x => `<p><b>${attr(x.label)}</b>${x.text ? ` ${attr(x.text)}` : ''}</p>`).join('')
    : '<p class="t-mut">Nessuna condizione attiva. Toccane una per metterla e leggere cosa fa.</p>';
}

// Progressione del ritratto del dock (anello XP): condivisa con la barra azioni
export function dockXp(c, progressionData = {}) {
  const { mode = 'xp', xp = {}, levelUpGranted = {} } = progressionData;
  const combXp = num(xp[c.id]);
  const level  = c.level ?? 1;
  const levelUpReady = mode === 'xp'
    ? (level < 20 && combXp >= XP_THRESHOLDS[level])
    : (levelUpGranted[c.id] === true);
  let xpPct = 0;
  let xpText = '';
  if (mode === 'xp') {
    if (level >= 20) {
      xpPct  = 1;
      xpText = `XP ${combXp.toLocaleString('it')} · liv. max`;
    } else {
      const hi = XP_THRESHOLDS[level] ?? XP_THRESHOLDS[19];
      xpPct  = Math.min(1, Math.max(0, combXp / hi)) || 0;
      xpText = `XP ${combXp.toLocaleString('it')} / ${hi.toLocaleString('it')}`;
    }
  }
  return { mode, level, levelUpReady, xpPct, xpText };
}

// Ritratto con l'anello XP (dock e barra azioni)
export function dockFrame(c, { levelUpReady, xpPct, xpText }) {
  const dockRawThumb = c.avatarThumb;
  const dockAvatar   = safeImageUrl(dockRawThumb);
  const dockPortrait = dockAvatar
    ? `<img src="${attr(dockAvatar)}" class="fc-avatar" alt="">`
    : (c.type === 'pet' ? icon('paw', { size: 20 }) : c.type === 'creature' ? icon('monster', { size: 22 }) : attr((c.name || '?').trim().charAt(0).toUpperCase()));
  return `<div class="fc-pframe dock-pframe${levelUpReady ? ' lvlup' : ''}" style="--xp:${(levelUpReady ? 1 : xpPct).toFixed(3)};"${xpText ? ` title="${xpText}"` : ''}>
      <div class="dock-portrait">${dockPortrait}</div>
    </div>`;
}

export function renderPlayerDock(combatant, isActive, progressionData = {}) {
  const dock = document.getElementById('my-dock');
  if (!dock) return;
  if (!combatant) { dock.replaceChildren(); return; }

  const c      = combatant;
  const tempHp = num(c.tempHp);
  const conds  = condChips(c);

  const { mode, level, levelUpReady, xpPct, xpText } = dockXp(c, progressionData);

  const dockAc = c.armorClass == null ? null : num(c.armorClass, null);

  dock.innerHTML = `
    ${dockFrame(c, { levelUpReady, xpPct, xpText })}
    <div class="dock-id">
      <b>${attr(c.name)}</b>
      <span>${level ? `Livello ${num(level, 1)}` : (c.type === 'pet' ? 'Compagno' : '')}</span>
    </div>
    <div class="dock-vitals">
      <div style="display:flex;align-items:center;gap:6px;">
        <div class="hpbar hpbar--ally" style="flex:1;height:8px;">
          ${hpBarInner(c)}
        </div>
        <span style="font-size:12px;font-weight:700;color:var(--c-text);font-variant-numeric:tabular-nums;">${num(c.hpCurrent)}<span style="color:var(--c-mute);font-weight:400">/${num(c.hpMax)}</span></span>
        ${tempHp > 0 ? `<span class="chip chip--iron" style="font-size:11px;padding:1px 5px;">+${tempHp}</span>` : ''}
      </div>
      ${mode === 'xp' && level < 20 ? `<div class="xp-bar-track" style="margin-top:2px;"><div class="xp-bar-fill" style="width:${Math.round(xpPct * 100)}%"></div></div>` : ''}
      ${xpText ? `<span class="dock-xp">${xpText}</span>` : ''}
      ${deathHtml(c, true, { dock: true })}
      ${conds ? `<div class="dock-conds">${conds}</div>` : ''}
    </div>
    <div class="dock-stat">${dockAc !== null ? `<b>${dockAc}</b><span>CA</span>` : ''}</div>
    <div class="dock-actions">
      ${isActive ? `<button class="btn btn--sm" data-action="dock-attack">${icon('sword')}<span class="lbl">Attacca</span></button>` : ''}
      ${isActive ? `<button class="btn btn--sm" data-action="dock-heal">${icon('heal')}<span class="lbl">Cura</span></button>` : ''}
      <button class="btn btn--sm dock-extra" data-action="dock-spells" aria-haspopup="dialog">${icon('spellbook')}<span class="lbl">Incantesimi</span></button>
      <button class="btn btn--sm dock-extra" data-action="dock-conditions">${icon('condition')}<span class="lbl">Condizioni</span></button>
      <button class="btn btn--sm dock-extra" data-action="dock-sheet">${icon('scroll')}<span class="lbl">Scheda</span></button>
      <button class="btn btn--sm dock-extra" data-action="dock-notes" aria-haspopup="dialog">${icon('edit')}<span class="lbl">Note</span></button>
      <button class="btn btn--sm dock-more-btn" data-action="dock-more" aria-haspopup="true">${icon('plus')}<span class="lbl">Altro</span></button>
      ${isActive ? `<button class="btn btn--primary btn--sm dock-end" data-action="dock-end-turn"><span class="lbl">Fine turno</span></button>` : ''}
    </div>`;
}

export function renderMasterDock(combatant) {
  const dock = document.getElementById('my-dock');
  if (!dock) return;
  if (!combatant) {
    dock.innerHTML = `<span class="dock-hint">Scegli chi agisce dall'iniziativa o dalla mappa.</span>`;
    return;
  }

  const c     = combatant;
  const cardMonsterKey = state.session?.isMaster && c.type === 'creature' ? legacyMonsterKey(c, monsterKeys()) : null;
  const isKO  = c.hpCurrent === 0;
  const tempHp = num(c.tempHp);
  const conds = condChips(c);

  const portraitFallback = c.type === 'pet' ? icon('paw', { size: 20 }) : c.type === 'creature' ? icon('monster', { size: 22 }) : attr((c.name || '?').trim().charAt(0).toUpperCase());
  const kind = c.type === 'creature' ? 'Creatura' : c.type === 'pet' ? 'Famiglio' : 'PG';
  const subtitle = [kind, c.type === 'creature' && c.faction === 'good' ? 'alleato' : (c.type === 'creature' ? 'nemico' : null)].filter(Boolean).join(' · ');
  const masterRawThumb = c.avatarThumb;
  const masterAvatar   = safeImageUrl(masterRawThumb);
  const masterPortrait = masterAvatar
    ? `<img src="${attr(masterAvatar)}" class="fc-avatar" alt="">`
    : portraitFallback;

  dock.innerHTML = `
    <div class="dock-portrait${isKO ? ' is-down' : ''}">${isKO ? icon('skull', { size: 22 }) : masterPortrait}</div>
    <div class="dock-id">
      <b>${attr(c.name)}</b>
      <span>${subtitle}</span>
    </div>
    <div class="dock-vitals">
      <div style="display:flex;align-items:center;gap:6px;">
        <div class="hpbar hpbar--ally" style="flex:1;height:8px;">
          ${hpBarInner(c)}
        </div>
        <span style="font-size:12px;font-weight:700;color:var(--c-text);font-variant-numeric:tabular-nums;">${num(c.hpCurrent)}<span style="color:var(--c-mute);font-weight:400">/${num(c.hpMax)}</span></span>
        ${tempHp > 0 ? `<span class="chip chip--iron" style="font-size:11px;padding:1px 5px;">+${tempHp}</span>` : ''}
      </div>
      ${deathHtml(c, true, { dock: true })}
      ${conds ? `<div class="dock-conds">${conds}</div>` : ''}
    </div>
    <div class="dock-stat">${c.armorClass ? `<b>${num(c.armorClass)}</b><span>CA</span>` : ''}</div>
    <div class="dock-actions">
      <button class="btn btn--sm" data-action="dock-attack">${icon('sword')}<span class="lbl">Attacca</span></button>
      <button class="btn btn--sm" data-action="dock-heal">${icon('heal')}<span class="lbl">Cura</span></button>
      <button class="btn btn--sm" data-action="dock-conditions">${icon('condition')}<span class="lbl">Condizioni</span></button>
      ${cardMonsterKey ? `<button class="btn btn--sm" data-action="view-stat-block" data-monster-key="${attr(cardMonsterKey)}" data-id="${attr(c.id)}">${icon('monster')}<span class="lbl">Scheda mostro</span></button>` : ''}
    </div>`;
}

// ─── Modale azione dock (attacca / cura) ─────────────────────────────────────
let _dockActionMode = 'damage';
let _dockActionMyId = null;
let _dockActionCb   = null;
let _dockActionPreset = null;
const _dockActionSel = new Set();

export function isDockActionOpen() {
  return !!document.getElementById('dock-action-modal') && !document.getElementById('dock-action-modal').classList.contains('hidden');
}

// Clic su un segnalino della mappa o una riga dell'iniziativa a finestra aperta: spunta/toglie il bersaglio
export function toggleDockTarget(id) {
  const c = [...document.querySelectorAll('#dock-action-targets .target-chip')].find(x => x.dataset.targetId === id);
  if (!c) return;   // non bersagliabile (es. creatura a 0 PF)
  if (_dockActionSel.has(id)) _dockActionSel.delete(id); else _dockActionSel.add(id);
  c.classList.toggle('selected', _dockActionSel.has(id));
}

export function closeDockAction() {
  ActionPicker.close();
  document.getElementById('dock-action-modal')?.classList.add('hidden');
  _dockActionPreset = null;
  _dockActionMyId = null;
  _dockActionSel.clear();
}

// Attacca ↔ Cura nella finestra: titolo e interruttore (bersagli, testo e quantità restano)
function _setDockMode(mode) {
  _dockActionMode = mode;
  const isDmg = mode === 'damage';
  document.getElementById('dock-action-title').innerHTML = `${icon(isDmg ? 'sword' : 'heal')} ${isDmg ? 'Attacca' : 'Cura'}`;
  for (const b of document.querySelectorAll('#dock-action-mode [data-mode]')) {
    b.classList.toggle('on', b.dataset.mode === mode);
    b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  }
}

// preset (barra azioni): { text, note, targets, slotLevel, spent, itemId, statLabel, pool, docked, switchable }. Con `docked` la
// finestra sta sopra la barra senza velo: la mappa resta cliccabile (clic su un segnalino = bersaglio).
// pool: riserva di punti (Imposizione delle mani), si spende tanto quanto si cura a ogni bersaglio.
export function openDockActionModal(mode, myId, combatants, callbacks, preset = null) {
  const modal = document.getElementById('dock-action-modal');
  if (!modal) return;

  _dockActionMode = mode;
  _dockActionMyId = myId;
  _dockActionCb   = callbacks;
  _dockActionPreset = preset;
  _dockActionSel.clear();

  const isBuff     = mode === 'buff';   // "Lancia": incantesimo senza danni, nessuna quantità, bersagli facoltativi
  const confirmBtn = document.getElementById('btn-dock-action-confirm');
  const fx = preset?.effect;
  _setDockMode(mode);
  if (isBuff) document.getElementById('dock-action-title').innerHTML =
    `${actionIconSvg(fx?.icon, { size: 20 }) || icon('scroll')} Lancia ${attr(fx?.name ?? preset?.text ?? '')}`;
  document.getElementById('dock-action-mode').classList.toggle('hidden', !preset?.switchable);
  document.getElementById('dock-action-amount').style.display = isBuff ? 'none' : '';
  confirmBtn.textContent = isBuff ? 'Lancia' : 'Conferma';
  confirmBtn.className   = 'btn btn--primary grow';

  const me    = combatants.find(c => c.id === myId);
  const valid = combatants.filter(x => x.hpCurrent > 0 || x.type === 'player' || x.type === 'pet');
  const chip  = (id, label) => `<button class="target-chip" data-target-id="${attr(id)}">${label}</button>`;
  const dot = (x) => `<i class="chip-dot ${x.type === 'creature' ? (x.faction === 'good' ? 'ally' : 'foe') : 'pc'}"></i>`;
  const chips = [chip(myId, `${me ? dot(me) : ''}Sé stesso`)];
  valid.filter(x => x.id !== myId).forEach(x => {
    chips.push(chip(x.id, `${dot(x)}${attr(x.name)}`));
  });
  document.getElementById('dock-action-targets').innerHTML = chips.join('');
  for (const t of preset?.targets ?? []) toggleDockTarget(t);
  document.getElementById('dock-action-text').value   = preset ? (preset.text ?? '') : (me?.currentAction || '');
  if (preset?.slotLevel) _slotPick.set('dock', preset.slotLevel);
  const amountEl = document.getElementById('dock-action-amount');
  amountEl.value = preset?.amount ?? '';   // creature: danno medio
  amountEl.placeholder = preset?.pool != null ? `Quantità (nella riserva: ${preset.pool})` : 'Quantità';
  const dockInput = document.getElementById('dock-action-text');
  const dockBox   = document.getElementById('dock-action-detail');
  ActionPicker.close();
  ActionPicker.attach(dockInput, {
    key: 'dock',
    isLinked: () => isLinkedAction(_dockActionMyId),
    onPick: (name, inp) => {
      inp.value = name;
      updateActionDetail(inp, dockBox, 'dock', _dockActionMyId);
      document.getElementById('dock-action-amount')?.focus();   // il passo successivo
    },
  });
  dockBox._note = { of: dockInput.value, text: preset?.note ?? '' };
  updateActionDetail(dockInput, dockBox, 'dock', myId);

  if (!modal._bound) {
    dockInput.addEventListener('input', () => updateActionDetail(dockInput, dockBox, 'dock', _dockActionMyId));
    modal._bound = true;
    document.getElementById('dock-action-targets').addEventListener('click', (e) => {
      const c = e.target.closest('.target-chip');
      if (!c) return;
      const tid = c.dataset.targetId;
      if (_dockActionSel.has(tid)) _dockActionSel.delete(tid); else _dockActionSel.add(tid);
      c.classList.toggle('selected');
    });
    document.getElementById('dock-action-mode').addEventListener('click', (e) => {
      const b = e.target.closest('[data-mode]');
      if (b) _setDockMode(b.dataset.mode);
    });
    document.getElementById('btn-dock-action-cancel').addEventListener('click', closeDockAction);
    amountEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); confirmBtn.click(); } });
    modal.addEventListener('click', (e) => { if (e.target === modal) closeDockAction(); });
    // Esc chiude (anche dal campo: il selettore dell'azione, se aperto, si prende Esc prima e si ferma lì)
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isDockActionOpen() && !state.ui.plotOpen) closeDockAction(); });
    confirmBtn.addEventListener('click', () => {
      const amt        = parseInt(document.getElementById('dock-action-amount').value);
      const actionText = document.getElementById('dock-action-text').value.trim() || null;
      const p = _dockActionPreset || {};
      if (_dockActionMode === 'buff') {   // senza bersagli l'effetto va su chi lancia
        _dockActionCb?.onCastBuff(_dockActionMyId, [..._dockActionSel], { ...p, slotLevel: selectedSlotLevel(actionText, 'dock', _dockActionMyId) });
        closeDockAction();
        return;
      }
      if (_dockActionSel.size === 0) { _flashError(confirmBtn, 'Scegli un bersaglio'); return; }
      if (!amt || amt <= 0)          { _flashError(confirmBtn, 'Inserisci una quantità'); return; }
      const points = p.pool !== undefined ? amt * _dockActionSel.size : 1;
      if (p.pool != null && points > p.pool) { _flashError(confirmBtn, `Nella riserva: ${p.pool}`); return; }
      const delta = _dockActionMode === 'damage' ? -amt : amt;
      _dockActionCb?.onApplyToTargets(_dockActionMyId, [..._dockActionSel], delta, actionText, {
        slotLevel: selectedSlotLevel(actionText, 'dock', _dockActionMyId),
        spent: p.spent ?? null, itemId: p.itemId ?? null, statLabel: p.statLabel ?? null, statAmount: points, effect: p.effect ?? null,
      });
      closeDockAction();
    });
  }

  modal.classList.toggle('is-docked', !!preset?.docked);
  modal.setAttribute('aria-modal', preset?.docked ? 'false' : 'true');
  // Senza barra azioni (preferenza spenta, niente scheda) si sta sopra il dock
  const bar = ['action-bar', 'my-dock'].map(id => document.getElementById(id)).find(el => el?.offsetParent);
  const barTop = preset?.docked && bar ? bar.getBoundingClientRect().top : null;
  modal.style.setProperty('--dock-bottom', barTop != null ? `${Math.max(0, window.innerHeight - barTop + 8)}px` : '');
  modal.classList.remove('hidden');
  setTimeout(() => document.getElementById(isBuff ? 'btn-dock-action-confirm' : 'dock-action-amount')?.focus(), 50);
}


// ─── Popover Incantesimi (dal dock): slot e incantesimi preparati ─────────────
// Sola lettura tranne i rombi degli slot, che riusano la stessa scrittura della scheda
// (state.sheet.setSpellSlotsUsed, una runTransaction). Nessun campo di testo qui dentro:
// si può ricostruire per intero a ogni cambio della scheda senza perdere focus.
const ROMAN_LV = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];

export function renderSpellsPopover(sheetData) {
  const pop = document.getElementById('spells-pop');
  if (!pop) return;
  const head = `<div class="pop-head"><h3 class="rule-head">${icon('spellbook')} Incantesimi</h3>
    <button type="button" id="btn-spells-close" class="btn btn--ghost btn--sm btn--icon" aria-label="Chiudi">${icon('close')}</button></div>`;
  if (!sheetData) {
    pop.innerHTML = head + `<p class="empty-hint">Nessuna scheda collegata a questo personaggio.</p>`;
    return;
  }
  const slots = sheetData.spellSlots || {};
  const slotRows = ROMAN_LV.map((_, i) => i + 1).filter(lvl => (slots[lvl]?.max ?? 0) > 0).map(lvl => {
    const max = slots[lvl].max, used = Math.min(max, slots[lvl].used ?? 0), free = max - used;
    const dias = Array.from({ length: max }, (_, k) =>
      `<button type="button" class="dia ${k < free ? 'free' : 'used'}" data-slot-level="${lvl}" aria-label="${k < free ? 'Usa uno slot' : 'Recupera uno slot'} di livello ${lvl}"></button>`).join('');
    return `<div class="slot"><span>${ROMAN_LV[lvl - 1]} livello</span><span class="dias">${dias}</span><small>${free} su ${max}</small></div>`;
  }).join('');

  preloadSpellData();
  const keyOf = spellKeyLookup(sheetData);
  const nameHtml = (name, key) => (key
    ? `<button type="button" class="spell-link" data-spell-key="${attr(key)}">${attr(name)}</button>`
    : attr(name));
  const cantrips = Object.entries(sheetData.cantrips || {}).filter(([, n]) => typeof n === 'string' && n);
  const spellsByLvl = ROMAN_LV.map((_, i) => i + 1).map(lvl => ({
    lvl, items: Object.entries(sheetData.spells?.[lvl] || {}).filter(([, sp]) => sp?.prepared && sp.name),
  })).filter(g => g.items.length);

  const list = [
    ...cantrips.map(([id, n]) => `<div class="sp-it"><span>${nameHtml(n, keyOf(0, id))}</span><small>trucchetto</small></div>`),
    ...spellsByLvl.flatMap(g => g.items.map(([id, sp]) => `<div class="sp-it"><span>${nameHtml(sp.name, keyOf(g.lvl, id))}</span><small>${ROMAN_LV[g.lvl - 1]}</small></div>`)),
  ].join('');

  pop.innerHTML = head
    + (slotRows || '<p class="empty-hint">Nessuno slot incantesimo sulla scheda.</p>')
    + (list ? `<div class="sp-list">${list}</div>` : '<p class="empty-hint">Nessun incantesimo preparato.</p>')
    + `<button type="button" id="btn-spells-book" class="btn btn--sm btn--block">${icon('spellbook')}<span class="lbl">Libro degli incantesimi</span></button>`
    + `<button type="button" id="btn-spells-sheet" class="btn btn--sm btn--block">${icon('scroll')}<span class="lbl">Apri la scheda</span></button>`;
}
