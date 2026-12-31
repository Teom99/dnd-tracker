import {
  ref, set, get, push, remove, onValue
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js';
import { buildImportUpdate } from '../logic/sheetImport.js';

export class CharacterLibrary {
  constructor(db, uid) {
    this._db  = db;
    this._uid = uid;
  }

  _ref(path = '') {
    const base = `characters/${this._uid}`;
    return ref(this._db, path ? `${base}/${path}` : base);
  }

  async create(name, type = 'player') {
    const newRef = push(this._ref());
    await set(newRef, { name: name.trim(), type });
    return newRef.key;
  }

  async delete(charId) {
    await remove(this._ref(charId));
  }

  async getAll() {
    const snap = await get(this._ref());
    return snap.val() ?? {};
  }

  listen(callback) {
    return onValue(this._ref(), callback);
  }

  async getOne(charId) {
    const snap = await get(this._ref(charId));
    return snap.val();
  }

  // Personaggio nuovo da un foglio Excel: la voce nasce già completa (una sola scrittura)
  async createFromImport(data) {
    const newRef = push(this._ref());
    const fields = buildImportUpdate(data, () => push(this._ref()).key);
    const record = { type: 'player' };
    for (const [k, v] of Object.entries(fields)) if (v !== null) record[k] = v;
    record.name = record.name || 'Senza nome';
    await set(newRef, record);
    return newRef.key;
  }

  // Personaggio dalla creazione guidata (LevelUpUI.openCreation): una sola scrittura, già completo
  async createWithData(d) {
    const newRef = push(this._ref());
    const listOf = (items) => Object.fromEntries(items.map(v => [push(this._ref()).key, v]));
    await set(newRef, {
      type: 'player', name: d.name, characterName: d.name, class: d.className, subclass: d.subclass || null, level: d.level,
      hpMax: d.hpMax, armorClass: d.armorClass, proficiencyBonus: d.profBonus, hitDiceType: d.hitDiceType, abilities: d.abilities,
      savingThrows: Object.fromEntries(d.saves.map(k => [k, true])), spellcastingAbility: d.spellAbility,
      spellSlots: Object.fromEntries(Object.entries(d.spellSlots).map(([lv, max]) => [lv, { max, used: 0 }])),
      classFeatures: listOf(d.features), classStats: listOf(d.stats),
    });
    return newRef.key;
  }
}
