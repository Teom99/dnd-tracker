// Note personali del personaggio (#notes-pop, bottone "Note" del dock).
// Sono lo stesso campo "Note libere" della scheda: characters/{uid}/{charId}/notes, quindi private
// (le security rules di characters/ fanno leggere/scrivere solo il proprietario) e visibili anche
// nella scheda, scheda "Capacità". Il markup è statico in index.html e non viene mai ricreato:
// il testo si aggiorna dalla scheda solo quando chi scrive non ci sta lavorando.
import { state } from '../utils/state.js';
import * as CombatChrome from './CombatChrome.js';

const SAVE_DELAY = 700;   // ms dopo l'ultimo tasto

let _timer   = null;
let _dirty   = false;     // testo modificato e non ancora salvato
let _saving  = false;
let _charKey = null;      // uid/charId della scheda a cui si riferisce il testo nel campo

const $ = (id) => document.getElementById(id);
const _sheetKey = () => (state.sheet ? `${state.sheet._uid}/${state.sheet._charId}` : null);

function _status(text) {
  const el = $('notes-pop-status');
  if (el) el.textContent = text;
}

async function _save() {
  clearTimeout(_timer);
  _timer = null;
  const ta = $('notes-pop-text');
  if (!ta || !_dirty || !state.sheet || _sheetKey() !== _charKey) return;
  _dirty  = false;
  _saving = true;
  _status('Salvataggio…');
  try {
    await state.sheet.setField('notes', ta.value);
    _status(_dirty ? '' : 'Salvato');
  } catch (err) {
    _dirty = true;   // si riprova al prossimo tasto o all'uscita dal campo
    _status('Non salvato: ' + (err?.message ?? err));
  } finally {
    _saving = false;
  }
}

// Riporta nel campo il testo della scheda, a meno che lo si stia scrivendo
export function refresh() {
  const ta    = $('notes-pop-text');
  const empty = $('notes-pop-empty');
  if (!ta) return;
  const key = _sheetKey();
  ta.hidden = !key;
  if (empty) empty.hidden = !!key;
  if (!key) { _charKey = null; return; }
  const switched = key !== _charKey;
  if (switched) { _charKey = key; _dirty = false; clearTimeout(_timer); _status(''); }
  if (!switched && (_dirty || _saving || document.activeElement === ta)) return;
  const text = typeof state.sheetData?.notes === 'string' ? state.sheetData.notes : '';
  if (ta.value !== text) ta.value = text;
}

export function toggle() {
  const open = !state.ui.notesOpen;
  if (!open) _save();
  else refresh();
  CombatChrome.set({ notesOpen: open, spellsOpen: false, moreOpen: false });
  if (open) setTimeout(() => $('notes-pop-text')?.focus({ preventScroll: true }), 30);
}

// Chiamata all'uscita dalla sessione: salva ciò che resta in sospeso e dimentica la scheda
export function flush() {
  _save();
  _charKey = null;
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
  window.addEventListener('beforeunload', () => { if (_dirty) _save(); });
}
