import {
  ref, set, push, remove, onValue, runTransaction, update
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import { resizeToBase64 } from '../utils/imageUtils.js';
import { buildImportUpdate } from '../logic/sheetImport.js';
import { applySlotUse } from '../logic/actionLink.js';
import { applyItemUse, applyStatUse } from '../logic/actionBar.js';
import { applyLongRestSlots } from '../logic/sheetView.js';

export class CharacterSheet {
  constructor(db, uid, charId) {
    this._db     = db;
    this._uid    = uid;
    this._charId = charId;
  }

  _ref(path = '') {
    const base = `characters/${this._uid}/${this._charId}`;
    return ref(this._db, path ? `${base}/${path}` : base);
  }

  listen(callback) {
    return onValue(this._ref(), callback);
  }

  async setField(path, value) {
    await set(this._ref(path), value === '' ? null : value);
  }

  async setAbility(name, score) {
    await set(this._ref(`abilities/${name}`), parseInt(score) || 10);
  }

  async setSkill(name, level) {
    await set(this._ref(`skills/${name}`), parseInt(level) || 0);
  }

  // Preferito per personaggio: null rimuove la voce (il nodo non si riempie di false).
  async toggleSpellFavorite(key) {
    await runTransaction(
      this._ref(`spellFavorites/${key}`),
      (cur) => (cur ? null : true)
    );
  }

  async toggleSavingThrow(ability) {
    await runTransaction(
      this._ref(`savingThrows/${ability}`),
      (current) => !current
    );
  }

  async setSpellSlotsUsed(level, count) {
    await runTransaction(this._ref(`spellSlots/${level}`), (current) => {
      const node = current ?? {};
      const max  = node.max ?? 0;
      return { ...node, used: Math.max(0, Math.min(max, count)) };
    });
  }

  // Riposo lungo: tutti gli slot liberi (transazione sull'intero nodo, il massimo resta)
  async restoreSpellSlots() {
    await runTransaction(this._ref('spellSlots'), applyLongRestSlots, { applyLocally: false });
  }

  // Usa (+1) o restituisce (−1) uno slot in modo relativo; annulla se il livello non esiste. true = scritto
  async useSpellSlot(level, delta) {
    const result = await runTransaction(this._ref(`spellSlots/${level}`), (cur) => applySlotUse(cur, delta), { applyLocally: false });
    return result.committed;
  }

  // Quantità di un oggetto: delta −1 lo usa, +1 lo restituisce. false = voce assente o già a 0
  async useItem(id, delta) {
    const r = await runTransaction(this._ref(`inventory/${id}`), (cur) => applyItemUse(cur, delta), { applyLocally: false });
    return r.committed;
  }

  // Usi di una capacità in classStats, per etichetta: delta −1 ne spende uno, +1 lo restituisce
  async useStat(label, delta) {
    const r = await runTransaction(this._ref('classStats'), (cur) => applyStatUse(cur, label, delta), { applyLocally: false });
    return r.committed;
  }

  async setSpellSlotsMax(level, max) {
    await runTransaction(this._ref(`spellSlots/${level}`), (current) => {
      const node    = current ?? {};
      const newMax  = Math.max(0, Math.min(9, max));
      const newUsed = Math.min(node.used ?? 0, newMax);
      return { ...node, max: newMax, used: newUsed };
    });
  }

  async addCantrip(name) {
    const newRef = push(this._ref('cantrips'));
    await set(newRef, name.trim());
    return newRef.key;
  }

  async removeCantrip(id) {
    await remove(this._ref(`cantrips/${id}`));
  }

  async addSpell(level, name, prepared = false) {
    const newRef = push(this._ref(`spells/${level}`));
    await set(newRef, { name: name.trim(), prepared });
    return newRef.key;
  }

  async removeSpell(level, id) {
    await remove(this._ref(`spells/${level}/${id}`));
  }

  async toggleSpellPrepared(level, id) {
    await runTransaction(
      this._ref(`spells/${level}/${id}/prepared`),
      (current) => !current
    );
  }

  async addInventoryItem(name, qty = 1, notes = '') {
    const newRef = push(this._ref('inventory'));
    await set(newRef, { name: name.trim(), quantity: parseInt(qty) || 1, notes: notes.trim() });
    return newRef.key;
  }

  async removeInventoryItem(id) {
    await remove(this._ref(`inventory/${id}`));
  }

  async updateInventoryItem(id, data) {
    // update dei soli campi del modulo: `bar` (icona/costo della barra azioni) resta
    await update(this._ref(`inventory/${id}`), {
      name: data.name.trim(),
      quantity: parseInt(data.quantity) || 1,
      notes: (data.notes || '').trim()
    });
  }

  // "Nella barra" a mano: `path` = classFeatures/{id} o inventory/{id}. cfg null toglie solo `bar`.
  async setBarConfig(path, cfg) {
    if (!/^(classFeatures|inventory)\/[\w-]+$/.test(path)) throw new Error('percorso non valido');
    const bar = cfg ? { cost: cfg.cost || null, icon: cfg.icon, ...(cfg.statLabel ? { statLabel: cfg.statLabel } : {}) } : null;
    await update(this._ref(path), { bar });
  }

  async addAttack(attackData) {
    const newRef = push(this._ref('attacks'));
    await set(newRef, {
      name:                attackData.name.trim(),
      damageFormula:       attackData.damageFormula?.trim() || '',
      damageType:          attackData.damageType?.trim() || '',
      ability:             attackData.ability || 'str',
      proficient:          !!attackData.proficient,
      attackBonusOverride: attackData.attackBonusOverride?.trim() || null,
      damageBonusOverride: attackData.damageBonusOverride?.trim() || null,
    });
    return newRef.key;
  }

  async removeAttack(id) {
    await remove(this._ref(`attacks/${id}`));
  }

  async addClassFeature(name, description, level, bar = null) {
    const newRef = push(this._ref('classFeatures'));
    await set(newRef, { name: name.trim(), description: (description ?? '').trim(), level: level ?? 1, ...(bar ? { bar } : {}) });
    return newRef.key;
  }

  async updateClassFeature(id, name, description) {
    await update(this._ref(`classFeatures/${id}`), { name: name.trim(), description: (description ?? '').trim() });
  }

  async removeClassFeature(id) {
    await remove(this._ref(`classFeatures/${id}`));
  }

  async addClassStat(label, value) {
    const newRef = push(this._ref('classStats'));
    await set(newRef, { label: label.trim(), value: String(value ?? '') });
    return newRef.key;
  }

  async removeClassStat(id) {
    await remove(this._ref(`classStats/${id}`));
  }

  // Import da Excel: sostituisce in UNA scrittura tutti i campi gestiti dall'import (buildImportUpdate in
  // src/logic/sheetImport.js; null = svuota). Ritratto, XP, taglia e preferiti non sono nella mappa e restano.
  async importData(data) {
    const paths = buildImportUpdate(data, () => push(this._ref('attacks')).key);
    await update(this._ref(), paths);
  }

  async uploadAvatar(file) {
    const [thumb, full] = await Promise.all([
      resizeToBase64(file, 72),
      resizeToBase64(file, 128),
    ]);
    await this.setField('avatarThumb', thumb);
    await this.setField('avatarFull',  full);
    return { thumb, full };
  }
}
