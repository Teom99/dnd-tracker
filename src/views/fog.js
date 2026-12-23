// Nebbia di guerra: chi compie un'azione (muove, apre, costruisce) scrive subito dopo ciò che si è scoperto.
// Si chiama solo dalle azioni utente, mai dal listener di sessione.
import { state } from '../utils/state.js';
import { revealUpdates } from '../logic/fog.js';

export async function revealFog() {
  try {
    const updates = revealUpdates(state.snapshot);   // nebbia spenta = {}: nessuna scrittura
    if (Object.keys(updates).length) await state.session.reveal(updates);
  } catch (err) { console.warn('scoperta non scritta', err); }
}
