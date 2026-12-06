// Updater puri per le runTransaction sul nodo combattente (vedi Combatant.js).
// Stanno qui, senza import Firebase, per poterli testare da soli.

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
  current.hpPending = null;
  return current;
}

// Aggiorna alcuni campi solo se il combattente esiste ancora. Una `set` su un
// path figlio ricreerebbe un combattente parziale (senza type/ownerUid/HP)
// quando l'id è rimasto in mano a un client dopo la rimozione.
export function applyFields(current, fields) {
  if (current == null) return current;
  return Object.assign(current, fields);
}

// Alterna una risorsa del turno (azione, azione bonus, reazione): `economy/{chiave}: true` = usata.
// Nodo assente → nulla (come applyFields); chiave non valida → transazione annullata.
export function applyEconomyToggle(current, key) {
  if (current == null) return current;
  if (!['action', 'bonus', 'reaction'].includes(key)) return undefined;
  const economy = { ...(current.economy || {}) };
  if (economy[key]) delete economy[key]; else economy[key] = true;
  if (Object.keys(economy).length) current.economy = economy; else delete current.economy;
  return current;
}

// All'inizio del turno di chi lo prende le risorse tornano disponibili (la reazione anche).
// Non lo fa "Turno precedente": tornare indietro corregge, non deve cancellare ciò che è stato segnato.
function startTurn(session, id) {
  if (id && session.combatants?.[id]) delete session.combatants[id].economy;
  return session;
}

// Updater della transazione "Fine turno". `expectedTurnId` è il turno che chi clicca vedeva: se nel frattempo è
// già cambiato (doppio clic, due client) la transazione si annulla restituendo undefined, invece di avanzare di due.
// Con expectedTurnId === undefined si avanza comunque (compatibilità).
export function applyNextTurn(session, aliveIds, expectedTurnId) {
  if (session == null) return session;
  const currentId = session.currentTurnId ?? null;
  if (expectedTurnId !== undefined && currentId !== expectedTurnId) return undefined;
  const currentIndex = aliveIds.indexOf(currentId);
  if (currentIndex === -1) {
    session.currentTurnId = aliveIds[0];
    return startTurn(session, aliveIds[0]);
  }
  const nextIndex = (currentIndex + 1) % aliveIds.length;
  if (nextIndex === 0) session.round = (session.round ?? 1) + 1;
  session.currentTurnId = aliveIds[nextIndex];
  return startTurn(session, aliveIds[nextIndex]);
}

// Updater della transazione "Turno precedente", speculare ad applyNextTurn: dal primo dell'ordine si torna
// all'ultimo del round prima. Non fa nulla (undefined = transazione annullata) se il turno corrente non è più
// quello che chi clicca vedeva, se non c'è un turno in corso, se il corrente non è tra i vivi, o se si è già
// al primo turno del round 1 (prima non c'è niente).
export function applyPrevTurn(session, aliveIds, expectedTurnId) {
  if (session == null) return session;
  const currentId = session.currentTurnId ?? null;
  if (expectedTurnId !== undefined && currentId !== expectedTurnId) return undefined;
  const currentIndex = aliveIds.indexOf(currentId);
  if (currentIndex === -1) return undefined;
  const round = session.round ?? 1;
  if (currentIndex === 0) {
    if (round <= 1) return undefined;
    session.round = round - 1;
    session.currentTurnId = aliveIds[aliveIds.length - 1];
    return session;
  }
  session.currentTurnId = aliveIds[currentIndex - 1];
  return session;
}

// Updater della transazione "Il mio turno": porta il turno su targetId senza toccare il round.
// Annullata (undefined) se il turno è già cambiato rispetto a quello che chi clicca vedeva, se è già di
// targetId, o se targetId non è tra chi può avere il turno (vivi + PG a terra, come per l'avanzamento).
export function applyJumpTurn(session, aliveIds, targetId, expectedTurnId) {
  if (session == null) return session;
  const currentId = session.currentTurnId ?? null;
  if (expectedTurnId !== undefined && currentId !== expectedTurnId) return undefined;
  if (!targetId || currentId === targetId || !aliveIds.includes(targetId)) return undefined;
  session.currentTurnId = targetId;
  if (session.round == null) session.round = 1;
  return startTurn(session, targetId);
}

// Danno (delta < 0) o cura (delta > 0): il danno consuma prima gli HP temporanei, la cura
// non supera il massimo e niente scende sotto 0. Usato da Combatant.updateHp.
export function applyHpDelta(current, delta) {
  if (current == null) return current;
  const hpMax = current.hpMax ?? 1;
  const hp    = current.hpCurrent ?? hpMax;
  if (delta < 0) {
    const dmg      = -delta;
    const temp     = current.tempHp ?? 0;
    const absorbed = Math.min(temp, dmg);
    current.tempHp    = temp - absorbed;
    current.hpCurrent = Math.max(0, hp - (dmg - absorbed));
  } else {
    current.hpCurrent = Math.max(0, Math.min(hpMax, hp + delta));
  }
  return current;
}

// Quanto ha cambiato davvero un danno/una cura (prima → dopo), al netto di HP temporanei e limiti:
// 10 danni su un bersaglio a 4 HP valgono -4, non -10. È ciò che "Annulla" deve restituire.
export function hpChange(before, after) {
  if (!before || !after) return null;
  const hp   = (after.hpCurrent ?? 0) - (before.hpCurrent ?? 0);
  const temp = (after.tempHp ?? 0)    - (before.tempHp ?? 0);
  return hp === 0 && temp === 0 ? null : { hp, temp };
}

// Annulla un cambio registrato da hpChange. Relativo, non "torna al valore di prima": se nel frattempo
// un altro giocatore ha colpito lo stesso bersaglio, il suo colpo resta. HP entro 0..max, temp mai sotto 0.
// Combattente rimosso: resta rimosso (null). Non tocca i tiri salvezza contro la morte (come le cure normali).
export function applyHpRevert(current, change) {
  if (current == null || !change) return current;
  const hpMax = current.hpMax ?? 1;
  current.hpCurrent = Math.max(0, Math.min(hpMax, (current.hpCurrent ?? hpMax) - (change.hp ?? 0)));
  current.tempHp    = Math.max(0, (current.tempHp ?? 0) - (change.temp ?? 0));
  return current;
}
