// Dati del libro degli incantesimi condivisi tra la finestra del libro, la scheda e il dock.
// Vive in utils/ (senza dipendere da nessuna UI) per evitare import circolari: SheetUI e UI
// leggono da qui senza importare SpellBookUI, che a sua volta usa questo modulo.
import { state } from './state.js';
import { sanitizeCustomSpell, sheetSpellIndex } from '../logic/spellBook.js';

let _promise = null;   // promise del JSON (in cache)
let _base = null;      // record SRD, null finché non sono caricati
let _notified = false; // dnd:spells-loaded parte una volta sola, da chiunque abbia avviato il caricamento

export function loadSpellData() {
  if (!_promise) {
    _promise = fetch(new URL('../../data/spells-2024.json', import.meta.url))
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((j) => {
        _base = j.spells;
        if (!_notified) { _notified = true; document.dispatchEvent(new CustomEvent('dnd:spells-loaded')); }
        return _base;
      })
      .catch((e) => { _promise = null; throw e; });
  }
  return _promise;
}

// Avvia il caricamento in background (idempotente); a fine caricamento avvisa chi mostra i nomi.
export function preloadSpellData() {
  if (_base || _promise) return;
  loadSpellData().catch(() => { /* resta testo */ });
}

// SRD + personali, oppure null se il JSON non è ancora arrivato.
export function allSpells(base = _base) {
  if (!base) return null;
  const custom = Object.entries(state.customSpells || {}).map(([id, r]) => sanitizeCustomSpell(id, r)).filter(Boolean);
  return [...base, ...custom];
}

// Per i renderer: (level, id) di una voce della scheda → chiave dell'incantesimo nel libro, o null.
// Sempre una funzione (anche prima del caricamento, quando risponde null): niente rami nei chiamanti.
export function spellKeyLookup(sheetData) {
  const all = allSpells();
  if (!all) return () => null;
  const rev = new Map();
  for (const [key, v] of sheetSpellIndex(sheetData, all)) {
    for (const e of v.entries) if (e.id != null) rev.set(`${e.level}/${e.id}`, key);
  }
  return (level, id) => rev.get(`${Number(level)}/${id}`) || null;
}
