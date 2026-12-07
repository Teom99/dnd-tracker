import {
  ref, set, get, push, remove, update, runTransaction, query, orderByChild, equalTo
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import { applyMaxHp, applyFields, applyHpDelta, hpChange, applyHpRevert, applyTurnUse } from '../logic/combatantRules.js';

// Queste transazioni partono dalla sincronizzazione della scheda, spesso PRIMA che il
// listener di sessione abbia il combattente in cache: la prima esecuzione vede null e
// restituisce null (= "non esiste, non toccare"). Con l'applicazione locale di default
// quel null viene mostrato subito ai listener come "combattente rimosso" (il rientro in
// sessione lo scambiava per una rimozione vera e tornava alla home). Senza applicazione
// locale gli eventi scattano solo a transazione conclusa, con i dati veri.
const NO_OPTIMISTIC = { applyLocally: false };

export class Combatant {
  constructor(db, sessionCode) {
    this._db   = db;
    this._code = sessionCode;
  }

  _ref(path = '') {
    const base = `sessions/${this._code}/combatants`;
    return ref(this._db, path ? `${base}/${path}` : base);
  }

  // Scrive campi solo su un combattente che esiste ancora (vedi applyFields).
  async _patch(id, fields) {
    await runTransaction(
      ref(this._db, `sessions/${this._code}/combatants/${id}`),
      (current) => applyFields(current, fields),
      NO_OPTIMISTIC
    );
  }

  // false = combattente non più in sessione (transazione annullata)
  async setTurnUse(id, updater) {
    const r = await runTransaction(
      ref(this._db, `sessions/${this._code}/combatants/${id}`),
      (current) => applyTurnUse(current, updater),
      NO_OPTIMISTIC
    );
    return r.committed;
  }

  async add(name, initiative, hpMax, type, ownerUid, charId = null, armorClass = null, monsterKey = null, size = 'medium', speed = null) {
    const newRef = push(this._ref());
    const data = {
      name,
      initiative: parseInt(initiative) || 0,
      hpMax:      parseInt(hpMax)      || 1,
      hpCurrent:  parseInt(hpMax)      || 1,
      type,
      conditions: {},
      ownerUid,
      faction: 'evil',
      charId: charId ?? null,
      size: size || 'medium',
    };
    // hpMax null = non ancora noto (lo dirà la scheda): segnaposto 1/1, vedi applyMaxHp
    if (hpMax == null) data.hpPending = true;
    if (armorClass !== null && armorClass !== '') data.armorClass = parseInt(armorClass) || 0;
    if (monsterKey) data.monsterKey = monsterKey;
    if (typeof speed === 'number' && speed > 0) data.speed = speed;
    await set(newRef, data);
    return newRef.key;
  }

  // Più combattenti in una sola update() multi-path (una push-key per voce); ritorna le chiavi.
  async addMany(entries) {
    const updates = {}, keys = [];
    for (const data of entries) {
      const key = push(this._ref()).key;
      keys.push(key);
      updates[key] = data;
    }
    if (keys.length) await update(this._ref(), updates);
    return keys;
  }

  // Restituisce il cambio reale ({hp, temp} di hpChange, null se nulla è cambiato): serve ad "Annulla".
  // before/after vengono dall'ultima esecuzione dell'updater, cioè quella che la transazione ha confermato.
  async updateHp(id, delta) {
    let before = null, after = null;
    const { committed } = await runTransaction(
      ref(this._db, `sessions/${this._code}/combatants/${id}`),
      (current) => {
        if (current == null) { before = after = null; return current; }
        before = { hpCurrent: current.hpCurrent, tempHp: current.tempHp };
        applyHpDelta(current, delta);
        after  = { hpCurrent: current.hpCurrent, tempHp: current.tempHp };
        return current;
      }
    );
    return committed ? hpChange(before, after) : null;
  }

  // Annulla un cambio restituito da updateHp (relativo: i colpi di altri arrivati dopo restano).
  // false se il combattente non esiste più.
  async revertHp(id, change) {
    let existed = false;
    await runTransaction(
      ref(this._db, `sessions/${this._code}/combatants/${id}`),
      (current) => { existed = current != null; return applyHpRevert(current, change); },
      NO_OPTIMISTIC
    );
    return existed;
  }

  async setInitiative(id, initiative) {
    await set(ref(this._db, `sessions/${this._code}/combatants/${id}/initiative`), parseInt(initiative) || 0);
  }

  // true = messa, false = tolta (dal valore finale della transazione: giusto anche con due clic
  // concorrenti), null = transazione non andata
  async toggleCondition(id, condition) {
    const r = await runTransaction(
      ref(this._db, `sessions/${this._code}/combatants/${id}/conditions/${condition}`),
      (current) => (current ? null : true)
    );
    return r.committed ? r.snapshot.val() === true : null;
  }

  async setHealthHint(id, visible) {
    await set(ref(this._db, `sessions/${this._code}/combatants/${id}/showHealthHint`), visible);
  }

  async setShowAC(id, visible) {
    await set(ref(this._db, `sessions/${this._code}/combatants/${id}/showAC`), visible);
  }

  async setInspiration(id, value) {
    await set(ref(this._db, `sessions/${this._code}/combatants/${id}/inspiration`), Boolean(value));
  }

  async setArmorClass(id, ac) {
    await this._patch(id, { armorClass: parseInt(ac) || 0 });
  }

  async setSize(id, size) {
    const valid = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];
    const s = valid.includes(size) ? size : 'medium';
    await this._patch(id, { size: s });
  }

  async setLevel(id, level) {
    await this._patch(id, { level: parseInt(level) || 1 });
  }

  async setSpeed(id, speed) {
    await this._patch(id, { speed: Math.max(0, parseInt(speed) || 0) });
  }

  async setCharId(id, charId) {
    await this._patch(id, { charId: charId || null });
  }

  async setName(id, name) {
    await this._patch(id, { name: name || '' });
  }

  async setFaction(id, faction) {
    await set(ref(this._db, `sessions/${this._code}/combatants/${id}/faction`), faction || 'evil');
  }

  async setAvatarThumb(id, thumb) {
    await this._patch(id, { avatarThumb: thumb || null });
  }

  async setAction(id, text) {
    await set(ref(this._db, `sessions/${this._code}/combatants/${id}/currentAction`), text || null);
  }

  async setTempHp(id, val) {
    const hp = Math.max(0, parseInt(val) || 0);
    await runTransaction(
      ref(this._db, `sessions/${this._code}/combatants/${id}`),
      (current) => {
        if (current == null) return current;
        current.tempHp = hp;
        return current;
      }
    );
  }

  async setMaxHp(id, val) {
    const hp = Math.max(1, parseInt(val) || 1);
    await runTransaction(
      ref(this._db, `sessions/${this._code}/combatants/${id}`),
      (current) => applyMaxHp(current, hp),
      NO_OPTIMISTIC
    );
  }

  // Riposo breve: cura tutti i PG/famigli di metà del loro hpMax (cap all'hpMax).
  // Riposo lungo: li porta a piena vita. Scrittura multi-path in un'unica chiamata.
  async restParty(kind) {
    const snap = await get(this._ref());
    const all  = snap.val() || {};
    const updates = {};
    for (const [id, c] of Object.entries(all)) {
      if (c.type !== 'player' && c.type !== 'pet') continue;
      const hpMax = c.hpMax ?? 0;
      if (hpMax <= 0) continue;
      const current = c.hpCurrent ?? hpMax;
      const newHp = kind === 'long' ? hpMax : Math.min(hpMax, current + Math.floor(hpMax / 2));
      if (newHp !== current) updates[`${id}/hpCurrent`] = newHp;
      if (kind === 'long' && (c.tempHp ?? 0) > 0) updates[`${id}/tempHp`] = 0;
    }
    if (Object.keys(updates).length > 0) await update(this._ref(), updates);
  }

  async findByOwner(uid) {
    const q    = query(this._ref(), orderByChild('ownerUid'), equalTo(uid));
    const snap = await get(q);
    if (!snap.exists()) return null;
    const entries = Object.entries(snap.val());
    // Restituisce solo i PG (non creature), prende il primo trovato
    const pg = entries.find(([, v]) => v.type === 'player');
    if (!pg) return null;
    return { id: pg[0], ...pg[1] };
  }

  async remove(id) {
    await remove(this._ref(id));
  }

  async removeAll() {
    await set(this._ref(), {});
  }
}
