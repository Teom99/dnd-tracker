// boot.js — script classico caricato nel <head> prima di tutto: tema prima del primo paint, velo del rientro, avviso se
// l'app non parte, service worker. Sta in un file a parte perché la Content-Security-Policy di
// index.html vieta gli script in linea. Sintassi vecchia apposta: deve girare anche dove i moduli non partono.

// Tema prima del primo paint (niente lampo chiaro in tema notte).
// Duplicato minimo di resolveTheme e applyTheme in src/utils/theme.js: tenere allineati (lo prova test/theme.html).
(function () {
  var saved = null;
  try { saved = localStorage.getItem('dnd-theme'); } catch (e) {}
  var theme = (saved === 'light' || saved === 'night') ? saved
    : (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'light');
  document.documentElement.dataset.theme = theme;
  // schema dei controlli nativi prima del CSS e colore della barra secondo il tema scelto
  var scheme = theme === 'night' ? 'dark' : 'light';
  document.querySelector('meta[name="color-scheme"]').content = scheme;
  document.querySelectorAll('meta[name="theme-color"][data-scheme]').forEach(function (m) { m.media = m.dataset.scheme === scheme ? 'all' : 'not all'; });
})();

// Caratteri: aggiunti da qui non fermano la pagina. Se Google non risponde si vedono quelli del sistema, non uno schermo vuoto.
(function () {
  var link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=Alegreya:ital,wght@0,500;0,600;0,700;1,500&family=Alegreya+SC:wght@500;700&display=swap';
  document.head.appendChild(link);
})();

// Rientro all'avvio: se c'è una sessione salvata la home resta nascosta finché app.js non ha deciso
// (entra nella sessione o, se non è più valida, toglie data-restoring e la home compare). Niente lampo.
try { if (localStorage.getItem('dnd_session_code')) document.documentElement.dataset.restoring = '1'; } catch (e) {}

// Avvio sorvegliato: se un modulo non arriva (rete assente, sito bloccato) la pagina resterebbe vuota e muta.
// app.js chiama window.__dndReady() quando è partita; prima di allora un errore, o 12 secondi di silenzio, mostrano #boot-help.
(function () {
  var done = false, timer = 0;
  var show = function (text) {
    var box = document.getElementById('boot-help');
    if (done || !box) return;
    document.getElementById('boot-help-text').textContent = text;
    box.hidden = false;
  };
  var NET = 'Non riesco a caricare l\'app: controlla la connessione e riprova.';
  window.__dndReady = function () {
    done = true;
    clearTimeout(timer);
    var box = document.getElementById('boot-help');
    if (box) box.hidden = true;
  };
  window.addEventListener('error', function (e) {
    if (done) return;
    if (e.target && e.target.tagName === 'SCRIPT') show(NET);
    // solo errori dei nostri file: quelli delle estensioni del browser non fermano l'app
    else if (e.filename && e.filename.indexOf(location.origin) === 0) show('L\'app non è partita: ricarica la pagina. Se succede ancora, aggiorna il browser.');
  }, true);
  // non DOMContentLoaded: con un modulo che non arriva mai non scatta
  timer = setTimeout(show, 12000, NET);
  document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('#btn-boot-retry')) location.reload(); });
})();

// Service worker (sw.js): solo su https o localhost; un errore qui non deve mai toccare l'app
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('sw.js').then(function () { return navigator.serviceWorker.ready; }).then(function (reg) {
      // I file arrivati prima che entrasse in funzione (tutti, la prima volta): glieli si dice, così la copia è completa
      // e l'app appena messa sulla schermata Home si apre anche senza rete
      setTimeout(function () {
        var urls = performance.getEntriesByType('resource').map(function (r) { return r.name; });
        if (reg.active) reg.active.postMessage({ type: 'warm', urls: [location.href.split('#')[0]].concat(urls) });
      }, 4000);
    }).catch(function () {});
  });
}
