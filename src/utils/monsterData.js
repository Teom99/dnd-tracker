// Dati del bestiario condivisi tra la finestra, la card e il modulo "Aggiungi creatura".
// Vive in utils/ senza dipendere da nessuna UI (stesso schema di spellData.js).
import { sanitizeMonster } from '../logic/bestiary.js';

let _promise = null;   // promise del JSON (in cache)
let _list = null;      // mostri puliti, null finché non sono caricati
let _byKey = null;     // key → mostro
let _keys = null;      // Set delle chiavi (una volta sola, da trattare come sola lettura)
let _preloaded = false; // il caricamento automatico si tenta una volta per pagina
let _notified = false; // dnd:monsters-loaded parte una volta sola

export function loadMonsterData() {
  if (!_promise) {
    _promise = fetch(new URL('../../data/monsters-2024.json', import.meta.url))
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((j) => {
        _list = (Array.isArray(j && j.monsters) ? j.monsters : []).map(sanitizeMonster).filter((m) => m.key);
        _byKey = new Map(_list.map((m) => [m.key, m]));
        _keys = new Set(_byKey.keys());
        if (!_notified) { _notified = true; document.dispatchEvent(new CustomEvent('dnd:monsters-loaded')); }
        return _list;
      })
      .catch((e) => { _promise = null; throw e; });
  }
  return _promise;
}

// Dopo il caricamento; prima risponde null.
export function monsterByKey(key) {
  return (_byKey && _byKey.get(key)) || null;
}

// Stesso Set a ogni chiamata (non va modificato); vuoto prima del caricamento.
const EMPTY = new Set();
export function monsterKeys() {
  return _keys || EMPTY;
}

// Caricamento automatico (card "Scheda mostro"): un solo tentativo per pagina.
// Le azioni esplicite dell'utente chiamano loadMonsterData e possono ritentare.
export function preloadMonsterData() {
  if (_preloaded) return;
  _preloaded = true;
  loadMonsterData().catch(() => {});
}

export function allMonsters() {
  return _list || [];
}
