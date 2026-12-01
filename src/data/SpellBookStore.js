import {
  ref, set, push, remove, onValue, serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';

// Incantesimi personali per utente: spellbook/{uid}/custom/{id}.
// Restituisce mappe GREZZE: la sanificazione (sanitizeCustomSpell) spetta alla UI.
export class SpellBookStore {
  constructor(db, uid) {
    this._db  = db;
    this._uid = uid;
  }

  _ref(path = '') {
    const base = `spellbook/${this._uid}/custom`;
    return ref(this._db, path ? `${base}/${path}` : base);
  }

  listen(cb, onError) {
    return onValue(this._ref(), snap => cb(snap.val()), onError);
  }

  async saveCustom(id, data) {
    const payload = { ...data, updatedAt: serverTimestamp() };
    if (id == null) {
      const r = push(this._ref());
      await set(r, payload);
      return r.key;
    }
    await set(this._ref(id), payload);
    return id;
  }

  async removeCustom(id) {
    await remove(this._ref(id));
  }
}
