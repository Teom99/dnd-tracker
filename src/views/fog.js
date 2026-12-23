// Nebbia di guerra: chi compie un'azione (muove, apre, costruisce) scrive subito dopo ciò che si è scoperto.
// Si chiama solo dalle azioni utente, mai dal listener di sessione.
import { state } from '../utils/state.js';
import { revealUpdates } from '../logic/fog.js';

// Chi guarda elenchi e titoli: il master li vede interi, salvo "Guarda come i giocatori"
export const seesAll = () => !!state.session?.isMaster && !state.fogPreview;

export async function revealFog() {
  try {
    const updates = revealUpdates(state.snapshot);   // nebbia spenta = {}: nessuna scrittura
    if (Object.keys(updates).length) await state.session.reveal(updates);
  } catch (err) { console.warn('scoperta non scritta', err); }
}
