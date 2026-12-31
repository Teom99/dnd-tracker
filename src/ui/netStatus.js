// Connessione al database: quando manca da qualche secondo lo si dice con una striscia in cima (#net-pill), in home e in
// partita. Senza, l'app sembra ferma o, peggio, sembra aver salvato: le scritture restano in coda nella pagina e partono
// quando la rete torna. Le interruzioni brevi, normali su un telefono che si riaccende, non si segnalano.
import { ref, onValue, goOffline, goOnline } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js';

const WAIT_MS = 3000, RETRY_MS = 30000;
let _up = false, _timer = 0;

export const isConnected = () => _up;

export function watchConnection(db) {
  const say = (text) => { const pill = document.getElementById('net-pill'); if (pill) pill.textContent = text; };
  const check = () => {
    clearTimeout(_timer);
    say('');
    if (!_up && !document.hidden) _timer = setTimeout(say, WAIT_MS, 'Senza connessione. Non chiudere: riprendo appena torna.');
  };
  onValue(ref(db, '.info/connected'), (snap) => { _up = snap.val() === true; check(); });
  // Firebase riprova a intervalli sempre più lunghi, fino a 5 minuti, e se la pagina si è aperta già senza rete non si
  // accorge che è tornata. Staccare e riattaccare fa ripartire subito il tentativo.
  const retry = () => { if (!_up && !document.hidden) { goOffline(db); goOnline(db); } };
  window.addEventListener('online', retry);
  setInterval(retry, RETRY_MS);
  // Tornando in primo piano si riapre in un attimo: si aspetta di nuovo prima di dirlo
  document.addEventListener('visibilitychange', () => { retry(); check(); });
  check();
}
