// Nebbia di guerra: chi compie un'azione (muove, apre, costruisce) scrive subito dopo ciò che si è scoperto.
// Si chiama solo dalle azioni utente, mai dal listener di sessione.
import { state } from '../utils/state.js';
import { revealUpdates, unseenOnMap } from '../logic/fog.js';
import { askChoice } from '../ui/dialogs.js';

// Chi guarda elenchi e titoli: il master li vede interi, salvo "Guarda come i giocatori"
export const seesAll = () => !!state.session?.isMaster && !state.fogPreview;

export async function revealFog() {
  try {
    const updates = revealUpdates(state.snapshot);   // nebbia spenta = {}: nessuna scrittura
    if (Object.keys(updates).length) await state.session.reveal(updates);
  } catch (err) { console.warn('scoperta non scritta', err); }
}

// Accensione dall'interruttore. false = annullata, la nebbia resta spenta. `ask` si sostituisce nei test.
export async function turnFogOn(ask = askChoice) {
  const session = state.session, code = session.code;
  const known = unseenOnMap(state.snapshot);
  let keep = false;
  if (known.length) {
    const choice = await ask({
      title: 'I giocatori hanno già visto le creature sulla mappa?',
      primaryLabel: 'Sì, restano in iniziativa', secondaryLabel: 'No, tienile nascoste',
    });
    if (!choice || state.session !== session || session.code !== code) return false;
    keep = choice === 'primary';
  }
  const updates = { 'fog/on': true };
  if (keep) for (const id of known) updates[`seen/${id}`] = true;   // una sola update: nessuno le vede sparire
  await session.reveal(updates);
  return true;
}
