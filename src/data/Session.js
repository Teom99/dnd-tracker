import { applyNextTurn, applyPrevTurn, applyJumpTurn, applyFields } from '../logic/combatantRules.js';
import { applyDiceColorClaim } from '../logic/dice.js';
import * as fx from '../logic/effects.js';
import { LEGACY_AREA_KEY } from '../logic/areas.js';
import { outsideKeys, droppedTokens } from '../logic/mapBuild.js';
import { sceneRef } from '../logic/sceneView.js';
import { ref, set, get, update, remove, onValue, onDisconnect, runTransaction, push, serverTimestamp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js';
import {
  signInAnonymously, signInWithPopup, linkWithPopup, signInWithCredential, GoogleAuthProvider
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';

export class Session {
  constructor(db, auth) {
    this._db       = db;
    this._auth     = auth;
    this._provider = new GoogleAuthProvider();
    this.code      = null;
    this.masterUid = null;
    this._cursorDisconnectArmed = false;
  }

  // Presenza volatile (cursori, lock delle note) FUORI da sessions/{code}.
  // Motivo: un onValue su sessions/{code} scatta per QUALUNQUE discendente,
  // quindi scrivere qui ogni 120ms (un cursore che si muove) faceva
  // (1) rieseguire tutta la pipeline di render su ogni client ~8 volte al
  //     secondo, SVG della griglia distrutto e ricostruito incluso, e
  // (2) invalidare in continuazione la runTransaction di nextTurnAtomic, che
  //     gira proprio su sessions/{code}: l'SDK riprova 25 volte e poi falla,
  //     ed è la causa di "Fine Turno non ha fatto niente / ha avanzato due
  //     volte / ci ha messo tre secondi".
  // Richiede la regola: "presence": { "$code": { ".read": true, ".write": "auth != null" } }
  _presenceRef(path) {
    return ref(this._db, `presence/${this.code}/${path}`);
  }

  get isMaster()     { return this._auth.currentUser?.uid === this.masterUid; }
  get currentUid()   { return this._auth.currentUser?.uid ?? null; }
  get isGoogleUser() { return this._auth.currentUser?.providerData[0]?.providerId === 'google.com'; }
  get displayName()  { return this._auth.currentUser?.displayName ?? null; }

  // ─── Auth ────────────────────────────────────────────────────────────────────

  async ensureAuth() {
    // Timeout 3s: evita che la pagina resti vuota se Firebase Auth è lento
    const ready = this._auth.authStateReady?.() ?? Promise.resolve();
    await Promise.race([ready, new Promise(r => setTimeout(r, 3000))]);
    return this._auth.currentUser;
  }

  async signInWithGoogle() {
    const { user } = await signInWithPopup(this._auth, this._provider);
    return user;
  }

  // Ospite -> Google: collega l'account Google all'utente anonimo (stesso uid,
  // libreria e sessioni restano). Se quell'account Google esiste già, il
  // collegamento non è possibile: si entra direttamente con l'account Google.
  async upgradeToGoogle() {
    const current = this._auth.currentUser;
    if (!current?.isAnonymous) return this.signInWithGoogle();
    try {
      const { user } = await linkWithPopup(current, this._provider);
      await user.reload();
      return user;
    } catch (err) {
      if (err.code !== 'auth/credential-already-in-use') throw err;
      const cred = GoogleAuthProvider.credentialFromError(err);
      if (!cred) throw err;
      const { user } = await signInWithCredential(this._auth, cred);
      return user;
    }
  }

  async signInAnonymous() {
    const { user } = await signInAnonymously(this._auth);
    return user;
  }

  async signOut() {
    await this._auth.signOut();
  }

  // ─── Session lifecycle ───────────────────────────────────────────────────────

  async create(options = {}) {
    if (!this._auth.currentUser) await signInAnonymously(this._auth);
    const uid  = this._auth.currentUser.uid;
    let code = this._generateCode();
    while (await this.masterOf(code)) code = this._generateCode();   // già in uso: il set qui sotto cancellerebbe quella partita

    await set(ref(this._db, `sessions/${code}`), {
      masterUid:       uid,
      round:           1,
      currentTurnId:   null,
      combatants:      {},
      logs:            {},
      progressionMode: options.progressionMode ?? 'xp',
      shipEnabled:     false,   // la nave c'è solo nelle campagne che la usano: la accende il master
      ship: {
        hp:      200,
        hpMax:   200,
        weapons: {
          ballista: { state: 'ready' },
          mangonel: { state: 'ready' },
        },
      },
    });

    this.code      = code;
    this._cursorDisconnectArmed = false; // nuovo codice → onDisconnect va riarmato sul nuovo path
    this.masterUid = uid;
    localStorage.setItem('dnd_session_code', code);
    return code;
  }

  // uid del master, null se la sessione non c'è. Per sapere se una sessione esiste si legge questo e non sessions/{code}:
  // quello scarica tutto (diario, mappa, ritratti), e la home lo faceva per ogni sessione dell'elenco.
  async masterOf(code) {
    return (await get(ref(this._db, `sessions/${code}/masterUid`))).val() ?? null;
  }

  async join(code) {
    if (!this._auth.currentUser) await signInAnonymously(this._auth);
    const masterUid = await this.masterOf(code);
    if (!masterUid) throw new Error('Sessione non trovata. Controlla il codice.');

    this.code      = code;
    this._cursorDisconnectArmed = false; // nuovo codice → onDisconnect va riarmato sul nuovo path
    this.masterUid = masterUid;
    localStorage.setItem('dnd_session_code', code);
    return this._auth.currentUser.uid;
  }

  // wanted: chi ha lasciato perdere mentre si aspettava la rete non deve ritrovarsi la sessione cambiata sotto
  async restore(code, wanted = () => true) {
    await this._auth.authStateReady();
    if (!this._auth.currentUser) return false;

    const masterUid = await this.masterOf(code);
    if (!masterUid || !wanted()) return false;

    this.code      = code;
    this._cursorDisconnectArmed = false; // nuovo codice → onDisconnect va riarmato sul nuovo path
    this.masterUid = masterUid;
    return this._auth.currentUser.uid;
  }

  listen(callback, onError) {
    return onValue(ref(this._db, `sessions/${this.code}`), callback, onError);
  }

  async setRound(round) {
    await set(ref(this._db, `sessions/${this.code}/round`), round);
  }

  async setCurrentTurnId(id) {
    await set(ref(this._db, `sessions/${this.code}/currentTurnId`), id ?? null);
  }

  // Avanza turno in modo atomico: legge currentTurnId e round dal nodo Firebase
  // e li aggiorna in un'unica transazione, evitando race condition.
  async nextTurnAtomic(order, expectedTurnId) {
    if (!order.some(c => c.on)) return false;
    const { committed } = await runTransaction(
      ref(this._db, `sessions/${this.code}`),
      (session) => applyNextTurn(session, order, expectedTurnId)
    );
    return committed;   // false = il turno era già avanzato (doppio clic): non si è fatto nulla
  }

  // Torna al turno precedente, stessa transazione e stesse garanzie di nextTurnAtomic
  async prevTurnAtomic(order, expectedTurnId) {
    if (!order.some(c => c.on)) return false;
    const { committed } = await runTransaction(
      ref(this._db, `sessions/${this.code}`),
      (session) => applyPrevTurn(session, order, expectedTurnId)
    );
    return committed;   // false = già cambiato da un altro, o si era al primo turno del round 1
  }

  // Porta il turno su un combattente preciso ("Il mio turno"), stessa transazione e garanzie di nextTurnAtomic
  async jumpTurnAtomic(order, targetId, expectedTurnId) {
    const { committed } = await runTransaction(
      ref(this._db, `sessions/${this.code}`),
      (session) => applyJumpTurn(session, order, targetId, expectedTurnId)
    );
    return committed;
  }

  // Effetti attivi: transazioni sul nodo effects (updater puri in logic/effects.js; undefined = annulla)
  async _fxTx(updater) {
    const { committed } = await runTransaction(ref(this._db, `sessions/${this.code}/effects`), updater, { applyLocally: false });
    return committed;
  }
  async addEffect(record) {
    const id = push(ref(this._db, `sessions/${this.code}/effects`)).key;
    return (await this._fxTx((raw) => fx.addEffect(raw, id, record))) ? id : null;
  }
  // casterIds: di chi comincia il turno, e di chi si è saltato (una creatura morta non ha più turni, i suoi effetti sì)
  tickEffects(casterIds)             { return this._fxTx((raw) => fx.tickEffects(raw, casterIds)); }
  untickEffects(casterIds)           { return this._fxTx((raw) => fx.tickEffects(raw, casterIds, -1)); }
  removeEffect(id)                   { return this._fxTx((raw) => fx.removeEffect(raw, id)); }
  putEffect(id, record)              { return this._fxTx((raw) => fx.putEffect(raw, id, record)); }
  removeEffectTarget(id, targetId)   { return this._fxTx((raw) => fx.removeEffectTarget(raw, id, targetId)); }
  dropCombatantEffects(combatantId)  { return this._fxTx((raw) => fx.dropCombatant(raw, combatantId)); }
  restEffects(kind)                  { return this._fxTx((raw) => fx.restEffects(raw, kind)); }
  async clearEffects() { await set(ref(this._db, `sessions/${this.code}/effects`), null); }

  async setGridPosition(combatantId, col, row) {
    await set(ref(this._db, `sessions/${this.code}/grid/${combatantId}`), { col, row });
  }

  async clearGridPosition(combatantId) {
    await set(ref(this._db, `sessions/${this.code}/grid/${combatantId}`), null);
  }

  async clearAllGridPositions() {
    await set(ref(this._db, `sessions/${this.code}/grid`), null);
  }

  async setGridConfig(cols, rows) {
    const c = Math.max(1, Math.min(60, parseInt(cols) || 20));
    const r = Math.max(1, Math.min(60, parseInt(rows) || 20));
    await set(ref(this._db, `sessions/${this.code}/gridConfig`), { cols: c, rows: r });

    // Drop tokens whose footprint no longer fits, and out-of-bounds map cells.
    const snap = await get(ref(this._db, `sessions/${this.code}`));
    const data = snap.val() || {};
    for (const id of droppedTokens(data, c, r)) await set(ref(this._db, `sessions/${this.code}/grid/${id}`), null);

    await this.buildCells(outsideKeys(data, c, r));
  }

  // Mappa costruita (vedi logic/mapBuild.js): una modifica = una sola update() multi-path
  async buildCells(updates) {
    if (!this.code || !Object.keys(updates || {}).length) return;
    await update(ref(this._db, `sessions/${this.code}`), updates);
  }

  // Transazione: aprire o chiudere non ricrea una porta che il master ha appena tolto
  async setDoor(key, value) {
    if (!this.code || (value !== 'open' && value !== 'closed')) return;
    await runTransaction(ref(this._db, `sessions/${this.code}/doors/${key}`),
      (door) => (door == null ? door : value), { applyLocally: false });
  }

  async setAutoTorches(on) {
    await set(ref(this._db, `sessions/${this.code}/autoTorches`), on ? null : false);   // assente = accese
  }

  async setPaintCell(cellKey, color) {
    const value = (color && /^#[0-9a-fA-F]{6}$/.test(color)) ? color.toLowerCase() : null;
    await set(ref(this._db, `sessions/${this.code}/paint/${cellKey}`), value);
  }

  // Scrittura batch per il secchiello: tutte le celle riempite in un'unica
  // update() multi-path, invece di una scrittura singola per cella.
  async setPaintCells(cellKeys, color) {
    if (!this.code || !cellKeys?.length) return;
    const value = (color && /^#[0-9a-fA-F]{6}$/.test(color)) ? color.toLowerCase() : null;
    const updates = {};
    for (const key of cellKeys) updates[`paint/${key}`] = value;
    await update(ref(this._db, `sessions/${this.code}`), updates);
  }

  async clearPaint() {
    await set(ref(this._db, `sessions/${this.code}/paint`), null);
  }

  // Scrittura batch con un colore diverso per cella (undo/redo del disegno:
  // una pennellata può aver sovrascritto celle che partivano da colori diversi).
  async setPaintMap(cellColorMap) {
    if (!this.code || !cellColorMap) return;
    const keys = Object.keys(cellColorMap);
    if (!keys.length) return;
    const updates = {};
    for (const key of keys) {
      const color = cellColorMap[key];
      updates[`paint/${key}`] = (color && /^#[0-9a-fA-F]{6}$/.test(color)) ? color.toLowerCase() : null;
    }
    await update(ref(this._db, `sessions/${this.code}`), updates);
  }

  async resetGrid() {
    await update(ref(this._db, `sessions/${this.code}`), {
      grid: null, walls: null, wallMat: null, floors: null, doors: null, props: null, explored: null, seen: null,
    });
    await this.clearAllTrajectories();
  }

  // Nebbia di guerra (vedi logic/fog.js)
  async setFog(patch) {
    if (this.code) await update(ref(this._db, `sessions/${this.code}/fog`), patch);
  }
  async hideAll() {
    if (this.code) await update(ref(this._db, `sessions/${this.code}`), { explored: null, seen: null });
  }
  async reveal(updates) {
    if (this.code) await update(ref(this._db, `sessions/${this.code}`), updates);
  }

  // Traiettorie: più per giocatore, sessions/{code}/trajectories/{chiave push}:
  // { fromId, toId | toCol+toRow, ownerUid, createdAt }. Le voci vecchie hanno per chiave l'uid.
  // Si scrivono solo da azioni utente (tracciare, cambio turno, reset), mai dal listener.
  // `dropKeys`: le più vecchie del giocatore da togliere nella stessa scrittura (limite per giocatore).
  async addTrajectory(uid, data, dropKeys = []) {
    if (!this.code || !uid || !data?.fromId) return null;
    const clean = { fromId: String(data.fromId), ownerUid: uid, createdAt: Date.now() };
    if (data.toId != null) clean.toId = String(data.toId);
    else if (Number.isInteger(data.toCol) && Number.isInteger(data.toRow)) { clean.toCol = data.toCol; clean.toRow = data.toRow; }
    else return null;
    const key = push(ref(this._db, `sessions/${this.code}/trajectories`)).key;
    const updates = { [`trajectories/${key}`]: clean };
    for (const k of dropKeys) updates[`trajectories/${k}`] = null;
    await update(ref(this._db, `sessions/${this.code}`), updates);
    return key;
  }

  async clearTrajectory(key) {
    if (!this.code || !key) return;
    await set(ref(this._db, `sessions/${this.code}/trajectories/${key}`), null);
  }

  // Più traiettorie in una sola scrittura
  async clearTrajectories(keys) {
    if (!this.code || !keys?.length) return;
    const updates = {};
    for (const k of keys) updates[`trajectories/${k}`] = null;
    await update(ref(this._db, `sessions/${this.code}`), updates);
  }

  async clearAllTrajectories() {
    if (!this.code) return;
    await set(ref(this._db, `sessions/${this.code}/trajectories`), null);
  }

  // Aree incantesimo: più per giocatore, sessions/{code}/templates/{chiave push}:
  // { shape, originCol, originRow, size, angleDeg, ownerUid, createdAt }. Il vecchio nodo singolo
  // `template` (chiave `legacy` in src/logic/areas.js) si legge ancora e si toglie scrivendo null.
  // Si scrivono solo da azioni utente, mai dal listener. `dropKeys`: le più vecchie del giocatore
  // da togliere nella stessa scrittura (limite per giocatore).
  async addArea(uid, data, dropKeys = []) {
    if (!this.code || !uid || !data) return null;
    const clean = {
      shape: data.shape, originCol: data.originCol, originRow: data.originRow,
      size: data.size, angleDeg: data.angleDeg ?? 0, ownerUid: uid, createdAt: Date.now(),
    };
    const key = push(ref(this._db, `sessions/${this.code}/templates`)).key;
    const updates = { [`templates/${key}`]: clean };
    for (const k of dropKeys) updates[k === LEGACY_AREA_KEY ? 'template' : `templates/${k}`] = null;
    await update(ref(this._db, `sessions/${this.code}`), updates);
    return key;
  }

  // Più aree in una sola scrittura (la chiave legacy toglie il vecchio nodo singolo)
  async removeAreas(keys) {
    if (!this.code || !keys?.length) return;
    const updates = {};
    for (const k of keys) updates[k === LEGACY_AREA_KEY ? 'template' : `templates/${k}`] = null;
    await update(ref(this._db, `sessions/${this.code}`), updates);
  }

  async clearAllAreas() {
    if (!this.code) return;
    await update(ref(this._db, `sessions/${this.code}`), { templates: null, template: null });
  }

  async addLogEvent(message, type = 'info', meta = {}) {
    message = String(message).replace(/^una creatura nascosta/, 'Una creatura nascosta');
    if (!this.code) return;
    const newRef = push(ref(this._db, `sessions/${this.code}/logs`));
    await set(newRef, {
      message,
      type,
      actor: meta.actor ?? null,
      target: meta.target ?? null,
      amount: Number.isFinite(meta.amount) ? meta.amount : null,
      roll: meta.roll ?? null,
      condition: typeof meta.condition === 'string' ? meta.condition : null,   // solo type 'condition'
      rest: meta.rest === 'long' || meta.rest === 'short' ? meta.rest : null,   // riposo: ognuno lo applica alle proprie schede (vedi applyMyRests)
      createdByUid: this.currentUid,
      timestamp: serverTimestamp(),
      clientTimestamp: Date.now()
    });
  }

  // Helper per messaggi azione comuni (danno/cura/etc.)
  async addActionLog({ actor, target, action, amount, type = 'info', using = null }) {
    if (!actor || !action) return;
    const hasTarget = Boolean(target);
    const hasAmount = Number.isFinite(amount);
    const hasUsing  = Boolean(using);
    
    const verb = action.trim();
    const usingPart = hasUsing ? ` con ${using}` : '';
    const amountPart = hasAmount
      ? (type === 'heal' ? ` curandolo di ${amount}` : ` infliggendogli ${amount} danni`)
      : '';
      
    const message = hasTarget
      ? `${actor} ${verb} ${target}${usingPart}${amountPart}`
      : `${actor} ${verb}${usingPart}${amountPart}`;

    await this.addLogEvent(message, type, { actor, target: target ?? null, amount: hasAmount ? amount : null });
  }

  // Tiro di dadi: voce di diario con il tiro completo, così ogni client lo rianima (app.js)
  async addRollLog(actor, roll, message) {
    if (!roll?.dice?.length) return;
    await this.addLogEvent(message, 'roll', { actor, amount: roll.total, roll });
  }

  // Colore dei dadi: esclusivo nella sessione. false = già preso da un altro (transazione annullata).
  async claimDiceColor(color, name) {
    if (!this.code) return false;
    const uid = this.currentUid;
    const { committed } = await runTransaction(
      ref(this._db, `sessions/${this.code}/diceColors`),
      (current) => applyDiceColorClaim(current, uid, color, name),
      { applyLocally: false }
    );
    return committed;
  }

  async clearLogs() {
    if (!this.code) return;
    await set(ref(this._db, `sessions/${this.code}/logs`), null);
  }

  // L'immagine NON sta in sessions/{code}: il passaggio del turno (nextTurnAtomic) riscrive tutta la sessione e se la
  // porterebbe dietro ogni volta. Prima l'immagine, poi l'avviso: chi lo riceve la trova già.
  async setSceneImage(image, name) {
    if (!this.code) return;
    const code = this.code, node = this._presenceRef('scene'), id = push(node).key;
    await set(node, { id, image });
    this._scene = { id, image };
    // un solo update: gli altri client non vedono mai la scena nuova col titolo della vecchia
    await update(ref(this._db, `sessions/${code}`), { sceneImageUrl: sceneRef(id), sceneImageName: String(name ?? '').slice(0, 120) });
  }

  // L'immagine (data:image) di quella scena, null se nel frattempo è stata sostituita o tolta
  async getSceneImage(id) {
    if (this._scene?.id !== id) {
      const v = (await get(this._presenceRef('scene'))).val();
      if (v?.id !== id) return null;
      this._scene = { id, image: v.image };
    }
    return this._scene.image;
  }

  async clearSceneImage() {
    if (!this.code) return;
    const node = this._presenceRef('scene');
    await update(ref(this._db, `sessions/${this.code}`), { sceneImageUrl: null, sceneImageName: null });
    await set(node, null);
  }

  async addSessionNote() {
    if (!this.code) return null;
    const notesRef = ref(this._db, `sessions/${this.code}/sessionNotes`);
    const snap     = await get(notesRef);
    const count    = snap.val() ? Object.keys(snap.val()).length : 0;
    const noteRef  = push(notesRef);
    await set(noteRef, {
      title:     `Sessione ${count + 1}`,
      content:   '',
      date:      Date.now(),
      createdBy: this._auth.currentUser?.uid ?? '',
      createdAt: Date.now(),
    });
    return noteRef.key;
  }

  // Solo su una nota che esiste ancora: una `set` sul singolo campo la ricreava a pezzi (senza data) quando il
  // salvataggio in attesa partiva dopo l'eliminazione, e quel pezzo fermava gli aggiornamenti a tutti.
  async updateSessionNote(noteId, fields) {
    if (!this.code || !noteId) return;
    await runTransaction(ref(this._db, `sessions/${this.code}/sessionNotes/${noteId}`), (cur) => applyFields(cur, fields));
  }

  async deleteSessionNote(noteId) {
    if (!this.code) return;
    await remove(ref(this._db, `sessions/${this.code}/sessionNotes/${noteId}`));
  }

  async setShipEnabled(on) {
    await set(ref(this._db, `sessions/${this.code}/shipEnabled`), !!on);
  }

  async setProgressionMode(mode) {
    await set(ref(this._db, `sessions/${this.code}/progressionMode`), mode);
  }

  async addXp(combatantId, amount) {
    await runTransaction(
      ref(this._db, `sessions/${this.code}/xp/${combatantId}`),
      (current) => (current ?? 0) + amount
    );
  }

  // Alza l'XP di sessione di un combattente fino a `xp` se è assente o più basso: non lo abbassa mai.
  // Serve a non perdere l'XP della scheda (entrata in una sessione nuova o con meno XP).
  async raiseXpTo(combatantId, xp) {
    if (!this.code || !combatantId || !Number.isFinite(xp) || xp <= 0) return;
    await runTransaction(
      ref(this._db, `sessions/${this.code}/xp/${combatantId}`),
      (current) => (typeof current === 'number' && current >= xp ? current : xp),
      { applyLocally: false }
    );
  }

  async grantLevelUp(combatantId) {
    await set(ref(this._db, `sessions/${this.code}/levelUpGranted/${combatantId}`), true);
  }

  async clearLevelUpGrant(combatantId) {
    await set(ref(this._db, `sessions/${this.code}/levelUpGranted/${combatantId}`), null);
  }

  async acquireNoteLock(noteId, uid, name, color) {
    if (!this.code) return;
    const r = this._presenceRef(`noteLocks/${noteId}`);
    await set(r, { uid, name, color });
    onDisconnect(r).remove();
  }

  async releaseNoteLock(noteId) {
    if (!this.code) return;
    await set(this._presenceRef(`noteLocks/${noteId}`), null);
  }

  // Restituisce l'unsubscriber, come listen(): serve a staccare il listener
  // all'uscita dalla sessione (vedi detachSessionListeners in views/core.js).
  listenNoteLocks(callback) {
    if (!this.code) return null;
    return onValue(this._presenceRef('noteLocks'), snap => {
      callback(snap.val() || {});
    });
  }

  async setCursorPosition(uid, col, row, name, color) {
    if (!this.code) return;
    const r = this._presenceRef(`cursors/${uid}`);
    await set(r, { col, row, name, color });
    // Armato una sola volta per client/sessione: a differenza del lock delle
    // note (scritture rare, su focus) qui si scrive di continuo, ri-registrare
    // onDisconnect ad ogni chiamata sarebbe inutile.
    if (!this._cursorDisconnectArmed) {
      this._cursorDisconnectArmed = true;
      onDisconnect(r).remove();
    }
  }

  async clearCursorPosition(uid) {
    if (!this.code) return;
    await set(this._presenceRef(`cursors/${uid}`), null);
  }

  listenCursors(callback) {
    if (!this.code) return null;
    return onValue(this._presenceRef('cursors'), snap => {
      callback(snap.val() || {});
    });
  }

  // Il codice è la chiave della sessione: caso crittografico, non Math.random (prevedibile). 32 simboli: ogni byte ne vale uno, senza preferenze.
  _generateCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    return Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => chars[b % chars.length]).join('');
  }
}
