// Voce del diario per una condizione messa o tolta (logica pura, nessun DOM, nessun Firebase).
// Le condizioni le cambia chiunque su chiunque (canEditConditions in visibility.js): il diario dice chi
// ha cambiato cosa. Il colore NON viaggia nel log: lo decide chi disegna, dal nome della condizione
// (chiunque autenticato può scrivere su sessions/{code}, il nome si accetta solo se è tra quelli noti).
//
//   conditionLogMessage({ actor, target, condition, added }) → testo della voce
//   splitOnCondition(message, condition, actor)              → [prima, condizione, dopo] | null

export function conditionLogMessage({ actor, target, condition, added }) {
  const who = String(actor ?? '').trim() || 'Qualcuno';
  const tgt = String(target ?? '').trim() || 'qualcuno';
  const cond = String(condition ?? '').trim();
  // Su di sé: "a sé", forma neutra (le condizioni sono aggettivi al maschile, i personaggi di qualunque genere)
  const to = who === tgt ? 'sé' : tgt;
  return added ? `${who} ha messo ${cond} a ${to}` : `${who} ha tolto ${cond} a ${to}`;
}

// Per colorare la condizione dentro il testo: la prima occorrenza DOPO il nome di chi agisce (il testo comincia
// sempre con lui; il nome del bersaglio, che viene dopo la condizione, può contenere la stessa parola)
export function splitOnCondition(message, condition, actor = '') {
  const msg = String(message ?? '');
  const cond = String(condition ?? '');
  if (!cond) return null;
  const who = String(actor ?? '').trim();
  const from = who && msg.startsWith(who) ? who.length : 0;
  const i = msg.indexOf(cond, from);
  if (i < 0) return null;
  return [msg.slice(0, i), cond, msg.slice(i + cond.length)];
}
