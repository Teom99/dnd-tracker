// Versione nuova del sito a pagina aperta. Un'app sulla schermata Home resta aperta per giorni e su iPhone non ha un
// pulsante per ricaricare: tornando in primo piano dopo un po' si confronta la data di questa pagina con quella pubblicata
// (GitHub Pages dà a tutti i file la data della pubblicazione). In home si ricarica da sola, se non c'è niente di aperto o
// scritto a metà; in partita e sulla scheda si propone, perché ricaricare fa perdere quello che si sta guardando.
import { showNotification } from './UI.js';
import { isConnected } from './netStatus.js';

const AWAY_MS = 10 * 60 * 1000;
// Le modifiche fatte senza rete partono appena il database risponde: ricaricare prima le butterebbe via
const SETTLE_MS = 4000;

const _atHome = () => !document.body.matches('.in-combat, .sheet-only');
const _busy = () => !!document.querySelector('.veil:not(.hidden), input:focus, textarea:focus, select:focus')
  || [...document.querySelectorAll('#view-home :is(input, textarea)')].some((f) => f.value !== f.defaultValue);

export function watchVersion() {
  const mine = Date.parse(document.lastModified);
  let left = 0, told = 0;
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) { left = Date.now(); return; }
    if (!left || Date.now() - left < AWAY_MS) return;
    let published = 0;
    try { published = Date.parse((await fetch(location.pathname, { method: 'HEAD', cache: 'no-store' })).headers.get('last-modified')); } catch { return; }
    if (!(published - mine > 1000)) return;
    await new Promise((r) => setTimeout(r, SETTLE_MS));
    if (document.hidden || !isConnected()) return;
    if (_atHome()) { if (!_busy()) location.reload(); return; }
    if (told === published) return;
    told = published;
    showNotification('C\'è una versione nuova dell\'app.', 'info', null,
      { duration: 15000, action: { label: 'Aggiorna', icon: 'redo', onClick: () => location.reload() } });
  });
}
