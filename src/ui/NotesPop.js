// Diario personale del giocatore per questa sessione (#notes-pop, bottone "Note" del dock/barra).
// NON sono le note della scheda: stanno in userSessions/{uid}/{code}/notes, privato per le security
// rules di userSessions/ (solo il proprietario legge e scrive). Il markup è statico in index.html e
// non viene mai ricreato; il testo si legge da Firebase a ogni apertura (nessun listener).
import { ref, get, set } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import { state } from '../utils/state.js';
import * as CombatChrome from './CombatChrome.js';

const SAVE_DELAY = 700;   // ms dopo l'ultimo tasto

let _timer   = null;
let _dirty   = false;     // testo modificato e non ancora salvato
let _saving  = false;
let _path    = null;      // percorso a cui si riferisce il testo nel campo
let _loadSeq = 0;         // scarta le letture superate da un'apertura più recente

const $ = (id) => document.getElementById(id);
const _notesPath = () => (state.db && state.myUid && state.session?.code && state.snapshot)
  ? `userSessions/${state.myUid}/${state.session.code}/notes` : null;

function _status(text) {
  const el = $('notes-pop-status');
  if (el) el.textContent = text;
}

async function _save() {
  clearTimeout(_timer);
  _timer = null;
  const ta = $('notes-pop-text');
  if (!ta || !_dirty || !_path) return;
  _dirty  = false;
  _saving = true;
  _status('Salvataggio…');
  try {
    await set(ref(state.db, _path), ta.value || null);
    _status(_dirty ? '' : 'Salvato');
  } catch (err) {
    _dirty = true;   // si riprova al prossimo tasto o all'uscita dal campo
    _status('Non salvato: ' + (err?.message ?? err));
  } finally {
    _saving = false;
  }
}

// Legge il diario di questa sessione, a meno che lo si stia scrivendo
export async function refresh() {
  const ta    = $('notes-pop-text');
  const empty = $('notes-pop-empty');
  if (!ta) return;
  const path = _notesPath();
  ta.hidden = !path;
  if (empty) empty.hidden = !!path;
  if (!path) { _path = null; return; }
  if (path !== _path) { _path = path; _dirty = false; clearTimeout(_timer); ta.value = ''; }
  if (_dirty || _saving) return;
  const seq = ++_loadSeq;
  _status('Caricamento…');
  try {
    const snap = await get(ref(state.db, path));
    if (seq !== _loadSeq || path !== _path || _dirty) return;
    const text = typeof snap.val() === 'string' ? snap.val() : '';
    if (ta.value !== text) ta.value = text;
    _status('');
  } catch (err) {
    if (seq === _loadSeq) _status('Non caricato: ' + (err?.message ?? err));
  }
}

export function toggle() {
  const open = !state.ui.notesOpen;
  if (!open) _save();
  else refresh();
  CombatChrome.set({ notesOpen: open, spellsOpen: false, moreOpen: false });
  if (open) setTimeout(() => $('notes-pop-text')?.focus({ preventScroll: true }), 30);
}

// Chiamata all'uscita dalla sessione: salva ciò che resta in sospeso e dimentica il percorso
export function flush() {
  _save().finally(() => { _path = null; });
}

export function init() {
  const ta = $('notes-pop-text');
  if (!ta || ta._notesBound) return;
  ta._notesBound = true;
  ta.addEventListener('input', () => {
    _dirty = true;
    _status('');
    clearTimeout(_timer);
    _timer = setTimeout(_save, SAVE_DELAY);
  });
  ta.addEventListener('blur', _save);
  // Chiudere (X, clic fuori, Esc dal pannello) non deve perdere l'ultimo pezzo scritto
  document.addEventListener('click', () => { if (!state.ui.notesOpen && _dirty) _save(); });
  // Chiusura della pagina o app messa da parte: su iPhone 'beforeunload' non arriva
  const saveNow = () => { if (_dirty) _save(); };
  window.addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });
}
