import { ref, update, push, set, onValue, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import { listWhispers } from '../logic/whispers.js';
export { isPermissionError } from './PlotGraphStore.js';

export const RULE_MSG_WHISPERS = 'Manca la regola di Firebase per i messaggi (vedi CLAUDE.md)';

// Messaggi privati: whispers/{code}/{uid destinatario}/{pushId}, fuori da sessions/
export class WhisperStore {
  constructor(db, code, myUid) { this.db = db; this.code = code; this.myUid = myUid; }
  _ref(uid) { return ref(this.db, `whispers/${this.code}/${uid}`); }

  // onError: lettura rifiutata (regola mancante, isPermissionError)
  listen(cb, onError) {
    return onValue(this._ref(this.myUid), (snap) => cb(listWhispers(snap.val())), onError);
  }

  send(toUid, record) {
    return set(push(this._ref(toUid)), { ...record, createdAt: serverTimestamp() });
  }

  // Solo la propria casella
  remove(ids) {
    if (!ids?.length) return Promise.resolve();
    return update(this._ref(this.myUid), Object.fromEntries(ids.map((id) => [id, null])));
  }
}
