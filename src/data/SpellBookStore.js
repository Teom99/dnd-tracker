import {
  ref, set, push, remove, serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';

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
  // Con un id, `set` SOSTITUISCE il record: chi chiama deve rimandare indietro i campi createdBy*.
  async saveCustom(id, data, byName) {
    if (id == null) {
      const r = push(this._ref());
      await set(r, { ...data, createdByName: byName, updatedByName: byName, updatedAt: serverTimestamp() });
      return r.key;
    }
    await set(this._ref(id), { ...data, updatedByName: byName, updatedAt: serverTimestamp() });
    return id;
  }

  async removeCustom(id) {
    await remove(this._ref(id));
  }
}
