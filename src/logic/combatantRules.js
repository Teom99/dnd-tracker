// Updater puri per le runTransaction sul nodo combattente (vedi Combatant.js).
// Stanno qui, senza import Firebase, per poterli testare da soli.
import { restConditions, conditionLevel, EXHAUSTION } from './conditions.js';

// Applica un nuovo HP massimo.
// - Chi entra in sessione prima che la scheda abbia detto il suo HP max viene
//   creato col segnaposto 1/1 e hpPending: alla prima sincronizzazione parte a
//   piena vita (altrimenti restava a 1 HP su N). Il segnaposto vale una volta.
// - In ogni altro caso gli HP correnti vengono solo limitati al nuovo massimo:
//   alzare il massimo non cura mai (né abbassarlo e rialzarlo).
// Un combattente inesistente (null) resta inesistente: un `?? 0` qui faceva
// rinascere a 0 HP — cioè morto — un combattente già rimosso dalla sessione.
export function applyMaxHp(current, hp) {
  if (current == null) return current;
  const fresh = current.hpPending === true || current.hpCurrent == null;
  current.hpMax     = hp;
  current.hpCurrent = fresh ? hp : Math.min(current.hpCurrent, hp);
  if (fresh && current.deathSaves) current.deathSaves = null;   // colpito prima di sapere quanti PF ha
  current.hpPending = null;
  return current;
}

// Danni (< 0) o cure (> 0) da annunciare al giocatore tra due snapshot; prev = { hp, max } o null (primo snapshot).
// Se cambia anche il massimo non è successo niente in gioco: è la scheda che arriva (dal segnaposto 1/1) o che si corregge.
export function hpNotice(prev, c) {
  return !prev || !c || prev.max !== c.hpMax ? 0 : (c.hpCurrent ?? 0) - (prev.hp ?? 0);
}

// Aggiorna alcuni campi solo se il combattente esiste ancora. Una `set` su un
// path figlio ricreerebbe un combattente parziale (senza type/ownerUid/HP)
// quando l'id è rimasto in mano a un client dopo la rimozione.
export function applyFields(current, fields) {
  if (current == null) return current;
  return Object.assign(current, fields);
}

// ── Ordine dei turni ──
// Hanno un turno chi è in piedi e i giocatori a 0 PF (tirano contro la morte); creature a 0 PF e giocatori morti no.
export const takesTurns = (c) => !!c && (c.hpCurrent > 0 || (c.type === 'player' && !isDead(c)));

// L'ordine INTERO, con chi può avere il turno (on). Chi è di turno può essere una creatura appena morta: cercandola
// tra i soli vivi non si trovava, e il turno ripartiva dal primo invece di passare a chi viene dopo.
export const turnOrder = (sorted) => (sorted || []).map(c => ({ id: c.id, on: takesTurns(c) }));

// Dal turno di currentId al prossimo (dir 1) o al precedente (dir -1). wrap = si è passata la fine dell'ordine: cambia
// il round; passed = i saltati nel mezzo. Nessun turno in corso, o di uno non più in sessione: si parte dal primo.
// null = nessuno può avere il turno.
export function turnStep(order, currentId, dir = 1) {
  const n = order.length;
  const from = order.findIndex(c => c.id === currentId);
  if (from === -1) {
    const first = order.find(c => c.on);
    return first ? { id: first.id, wrap: false, passed: [] } : null;
  }
  const passed = [];
  for (let k = 1; k <= n; k++) {
    const raw = from + dir * k;
    const c = order[((raw % n) + n) % n];
    if (c.on) return { id: c.id, wrap: raw < 0 || raw >= n, passed };
    passed.push(c.id);
  }
  return null;
}

// Updater della transazione "Fine turno". `expectedTurnId` è il turno che chi clicca vedeva: se nel frattempo è
// già cambiato (doppio clic, due client) la transazione si annulla restituendo undefined, invece di avanzare di due.
// Con expectedTurnId === undefined si avanza comunque (compatibilità).
export function applyNextTurn(session, order, expectedTurnId) {
  if (session == null) return session;
  const currentId = session.currentTurnId ?? null;
  if (expectedTurnId !== undefined && currentId !== expectedTurnId) return undefined;
  const step = turnStep(order, currentId);
  if (!step) return undefined;
  if (step.wrap) session.round = (session.round ?? 1) + 1;
  session.currentTurnId = step.id;
  return session;
}

// Updater della transazione "Turno precedente", speculare ad applyNextTurn: dal primo dell'ordine si torna
// all'ultimo del round prima. Non fa nulla (undefined = transazione annullata) se il turno corrente non è più
// quello che chi clicca vedeva, se non c'è un turno in corso, o se si è già al primo turno del round 1
// (prima non c'è niente).
export function applyPrevTurn(session, order, expectedTurnId) {
  if (session == null) return session;
  const currentId = session.currentTurnId ?? null;
  if (expectedTurnId !== undefined && currentId !== expectedTurnId) return undefined;
  if (!order.some(c => c.id === currentId)) return undefined;
  const step = turnStep(order, currentId, -1);
  const round = session.round ?? 1;
  if (!step || (step.wrap && round <= 1)) return undefined;
  if (step.wrap) session.round = round - 1;
  session.currentTurnId = step.id;
  return session;
}

// Updater della transazione "Il mio turno": porta il turno su targetId senza toccare il round.
// Annullata (undefined) se il turno è già cambiato rispetto a quello che chi clicca vedeva, se è già di
// targetId, o se targetId non è tra chi può avere il turno (come per l'avanzamento).
export function applyJumpTurn(session, order, targetId, expectedTurnId) {
  if (session == null) return session;
  const currentId = session.currentTurnId ?? null;
  if (expectedTurnId !== undefined && currentId !== expectedTurnId) return undefined;
  if (!targetId || currentId === targetId || !order.some(c => c.on && c.id === targetId)) return undefined;
  session.currentTurnId = targetId;
  if (session.round == null) session.round = 1;
  return session;
}

// ── Tiri salvezza contro la morte ──
// Solo i giocatori: un mostro a 0 PF è morto. Stanno sul combattente (combatants/{id}/deathSaves = { successes,
// failures, stable }): così cambiano nella stessa transazione dei PF, chiunque dia il danno o la cura.
const upTo3 = (n) => Math.max(0, Math.min(3, Math.floor(Number(n) || 0)));
export function readDeathSaves(c) {
  const d = c?.deathSaves;
  return { successes: upTo3(d?.successes), failures: upTo3(d?.failures), stable: d?.stable === true };
}
export const isDown = (c) => c?.type === 'player' && !(c.hpCurrent > 0);
export const isDead = (c) => isDown(c) && readDeathSaves(c).failures >= 3;
export const isStable = (c) => isDown(c) && !isDead(c) && readDeathSaves(c).stable;

// Al terzo successo si è stabili: a 0 PF, senza altri tiri, coi contatori a zero
function putSaves(current, { successes, failures }) {
  const s = upTo3(successes), f = upTo3(failures);
  current.deathSaves = f < 3 && s >= 3 ? { stable: true } : s || f ? { successes: s, failures: f } : null;
  return current;
}

// Pallino toccato a mano: `count` successi o fallimenti. Vale solo a 0 PF (undefined = niente da fare).
export function applyDeathSave(current, type, count) {
  if (current == null) return current;
  if (!isDown(current) || !['successes', 'failures'].includes(type)) return undefined;
  return putSaves(current, { ...readDeathSaves(current), [type]: count });
}

// L'indebolimento toglie 2 per livello a ogni tiro di d20, anche a questo
export const deathRollMod = (c) => -2 * conditionLevel(c?.conditions, EXHAUSTION) || 0;

// Tiro del d20: 10 o più è un successo; un 1 naturale vale due fallimenti, un 20 naturale fa recuperare 1 PF
export function applyDeathRoll(current, d20) {
  if (current == null) return current;
  if (!isDown(current) || isDead(current) || isStable(current)) return undefined;
  if (d20 === 20) { current.hpCurrent = 1; current.deathSaves = null; return current; }
  const s = readDeathSaves(current);
  return putSaves(current, d20 !== 1 && d20 + deathRollMod(current) >= 10
    ? { ...s, successes: s.successes + 1 } : { ...s, failures: s.failures + (d20 === 1 ? 2 : 1) });
}

// Danno (delta < 0) o cura (delta > 0): il danno consuma prima gli HP temporanei, la cura
// non supera il massimo e niente scende sotto 0. Usato da Combatant.updateHp.
// Giocatori: un colpo a 0 PF è un tiro contro la morte fallito, un danno che dopo lo 0 vale ancora tutti i PF
// massimi uccide sul colpo, tornare sopra lo 0 azzera i tiri.
export function applyHpDelta(current, delta) {
  if (current == null) return current;
  const hpMax = current.hpMax ?? 1;
  const hp    = current.hpCurrent ?? hpMax;
  if (delta < 0) {
    const dmg      = -delta;
    const temp     = current.tempHp ?? 0;
    const absorbed = Math.min(temp, dmg);
    const left     = dmg - absorbed;
    current.tempHp    = temp - absorbed;
    current.hpCurrent = Math.max(0, hp - left);
    if (current.type === 'player' && left > 0) {
      const s = hp > 0 ? { successes: 0, failures: 0 } : readDeathSaves(current);
      if (left - hp >= hpMax && !current.hpPending) putSaves(current, { ...s, failures: 3 });   // col segnaposto 1/1 non si sa
      else if (hp <= 0) putSaves(current, { ...s, failures: s.failures + 1 });
      else if (current.deathSaves) current.deathSaves = null;
    }
  } else {
    current.hpCurrent = Math.max(0, Math.min(hpMax, hp + delta));
    if (current.deathSaves && current.hpCurrent > 0) current.deathSaves = null;
  }
  return current;
}

// Quanto ha cambiato davvero un danno/una cura (prima → dopo), al netto di HP temporanei e limiti:
// 10 danni su un bersaglio a 4 HP valgono -4, non -10. È ciò che "Annulla" deve restituire.
// deathSaves: com'erano prima, solo se sono cambiati (un colpo a 0 PF non toglie PF ma conta).
export function hpChange(before, after) {
  if (!before || !after) return null;
  const hp   = (after.hpCurrent ?? 0) - (before.hpCurrent ?? 0);
  const temp = (after.tempHp ?? 0)    - (before.tempHp ?? 0);
  const saves = JSON.stringify(readDeathSaves(before)) !== JSON.stringify(readDeathSaves(after));
  return hp === 0 && temp === 0 && !saves ? null : { hp, temp, ...(saves ? { deathSaves: before.deathSaves ?? null } : {}) };
}

// Annulla un cambio registrato da hpChange. Relativo, non "torna al valore di prima": se nel frattempo
// un altro giocatore ha colpito lo stesso bersaglio, il suo colpo resta. HP entro 0..max, temp mai sotto 0.
// Combattente rimosso: resta rimosso (null). I tiri contro la morte tornano com'erano, se si è ancora a 0 PF.
export function applyHpRevert(current, change) {
  if (current == null || !change) return current;
  const hpMax = current.hpMax ?? 1;
  current.hpCurrent = Math.max(0, Math.min(hpMax, (current.hpCurrent ?? hpMax) - (change.hp ?? 0)));
  current.tempHp    = Math.max(0, (current.tempHp ?? 0) - (change.temp ?? 0));
  if (current.hpCurrent > 0) { if (current.deathSaves) current.deathSaves = null; }
  else if ('deathSaves' in change) current.deathSaves = change.deathSaves;
  return current;
}

// ── Riposo di un combattente: i soli campi che cambiano ({} = niente da scrivere) ──
// Breve: metà della vita massima (regola della casa, al posto dei Dadi Vita). Lungo: tutta la vita, via i PF temporanei,
// un livello di indebolimento in meno. Chi è morto non si rialza riposando.
export function restFields(c, kind) {
  const out = {};
  const hpMax = c?.hpMax ?? 0;
  if ((c?.type !== 'player' && c?.type !== 'pet') || hpMax <= 0 || isDead(c)) return out;
  const hp = c.hpCurrent ?? hpMax;
  const next = kind === 'long' ? hpMax : Math.min(hpMax, hp + Math.max(1, Math.floor(hpMax / 2)));
  if (next !== hp) out.hpCurrent = next;
  if (c.deathSaves) out.deathSaves = null;
  if (kind === 'long') {
    if ((c.tempHp ?? 0) > 0) out.tempHp = 0;
    const less = restConditions(c.conditions);
    if (less) out.conditions = less;
  }
  return out;
}

// Segnalini del turno: applica `updater(turnUse)` solo se il combattente esiste ancora (null toglie il campo).
export function applyTurnUse(current, updater) {
  if (current == null) return undefined;
  current.turnUse = updater(current.turnUse ?? null);
  return current;
}
