import {
  ref, set, get, push, remove, update, runTransaction, query, orderByChild, equalTo
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js';
import { applyMaxHp, applyFields, applyHpDelta, hpChange, applyHpRevert, applyTurnUse, applyDeathSave, applyDeathRoll, restFields } from '../logic/combatantRules.js';
import { withCondition, conditionLevel } from '../logic/conditions.js';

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

  // Restituisce { change, before, after }: change = il cambio reale (hpChange, null se nulla è cambiato), serve ad
  // "Annulla"; before/after = PF e tiri contro la morte (null se il combattente non c'è più). Vengono dall'ultima
  // esecuzione dell'updater, cioè quella che la transazione ha confermato.
  async updateHp(id, delta) {
    let before = null, after = null;
    const view = (c) => ({ type: c.type, hpCurrent: c.hpCurrent, tempHp: c.tempHp, deathSaves: c.deathSaves ?? null });
    const { committed } = await runTransaction(
      ref(this._db, `sessions/${this._code}/combatants/${id}`),
      (current) => {
        if (current == null) { before = after = null; return current; }
        before = view(current);
        applyHpDelta(current, delta);
        after  = view(current);
        return current;
      }
    );
    return committed ? { change: hpChange(before, after), before, after } : { change: null, before: null, after: null };
  }

  // Tiri salvezza contro la morte: pallino toccato a mano, o tiro del d20. Ritornano il combattente com'è dopo
  // (null = non a 0 PF, morto, stabile o non più in sessione: niente scritto).
  async _deathTx(id, updater) {
    const { committed, snapshot } = await runTransaction(this._ref(id), updater, NO_OPTIMISTIC);
    return committed ? snapshot.val() : null;
  }
  setDeathSave(id, type, count) { return this._deathTx(id, (c) => applyDeathSave(c, type, count)); }
  rollDeathSave(id, d20)        { return this._deathTx(id, (c) => applyDeathRoll(c, d20)); }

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

  // Condizioni: `levelOf(livello attuale)` dà il livello nuovo (0 = tolta). Ritorna { before, after }, dall'ultima
  // esecuzione dell'updater (giusto anche con due clic concorrenti); null = combattente rimosso o transazione non andata.
  async setCondition(id, condition, levelOf) {
    let out = null;
    const { committed } = await runTransaction(this._ref(id), (current) => {
      out = null;
      if (current == null) return current;
      const before = conditionLevel(current.conditions, condition);
      current.conditions = withCondition(current.conditions, condition, levelOf(before));
      out = { before, after: conditionLevel(current.conditions, condition) };
      return current;
    });
    return committed ? out : null;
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
    const n = parseInt(ac);
    await this._patch(id, { armorClass: Number.isNaN(n) ? null : n });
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
    const n = parseFloat(speed);   // 7,5 m esistono; null = quella di partenza (9 m)
    await this._patch(id, { speed: Number.isNaN(n) ? null : Math.max(0, n) });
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

  // Riposo di giocatori e famigli (regole in restFields). Scrittura multi-path in un'unica chiamata.
  async restParty(kind) {
    const snap = await get(this._ref());
    const updates = {};
    for (const [id, c] of Object.entries(snap.val() || {})) {
      for (const [k, v] of Object.entries(restFields(c, kind))) updates[`${id}/${k}`] = v;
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
