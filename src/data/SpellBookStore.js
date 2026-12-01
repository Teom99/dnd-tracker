import {
  ref, set, push, remove, runTransaction, serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';

import { applyCustomEdit } from '../logic/spellBook.js';

// Incantesimi aggiunti a mano, condivisi nella sessione: sessions/{code}/customSpells/{id}.
// Nessun listener: arrivano con lo snapshot di sessione già ascoltato (vedi app.js).
// La sanificazione (sanitizeCustomSpell) spetta alla UI.
export class SpellBookStore {
  constructor(db, code) {
    this._db   = db;
    this._code = code;
  }

  _ref(path = '') {
    const base = `sessions/${this._code}/customSpells`;
    return ref(this._db, path ? `${base}/${path}` : base);
  }

  // id null = nuovo (riceve createdByName; createdByUid lo porta già `data`).
  // Con un id la modifica è una transazione che si annulla se il record non esiste più (eliminato da un altro
  // giocatore nel frattempo): ritorna null e nulla rinasce. Sostituisce il record: chi chiama deve rimandare
  // indietro i campi createdBy*. Il nodo è già in cache (listener di sessione), quindi il primo giro non vede null.
  async saveCustom(id, data, byName) {
    if (id == null) {
      const r = push(this._ref());
      await set(r, { ...data, createdByName: byName, updatedByName: byName, updatedAt: serverTimestamp() });
      return r.key;
    }
    const res = await runTransaction(
      this._ref(id),
      (cur) => applyCustomEdit(cur, { ...data, updatedByName: byName, updatedAt: serverTimestamp() }),
      { applyLocally: false });
    return res.committed ? id : null;
  }

  async removeCustom(id) {
    await remove(this._ref(id));
  }
}
