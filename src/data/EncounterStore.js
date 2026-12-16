import { ref, get, update, push, remove, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import { sanitizeEncounterList, ENCOUNTER_LIMITS } from '../logic/encounters.js';

// Incontri preparati del master: plotGraphs/{uid}/encounters (stessa regola delle Trame), fuori da sessions/.
export class EncounterStore {
  constructor(db, uid) { this._db = db; this._uid = uid; }
  _ref(path = '') { return ref(this._db, `plotGraphs/${this._uid}/encounters${path ? '/' + path : ''}`); }

  async list() { return sanitizeEncounterList((await get(this._ref())).val()); }

  async save(encounter) {
    if ((await this.list()).length >= ENCOUNTER_LIMITS.encounters) throw new Error(`Al massimo ${ENCOUNTER_LIMITS.encounters} incontri: eliminane uno.`);
    const r = push(this._ref());
    await update(r, { ...encounter, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    return r.key;
  }

  rename(id, title) { return update(this._ref(id), { title, updatedAt: serverTimestamp() }); }
  remove(id) { return remove(this._ref(id)); }
}
