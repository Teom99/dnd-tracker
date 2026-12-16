// Service worker: rende il sito installabile (PWA) e tiene una copia dei file per quando la rete manca.
// Strategia "prima la rete": ogni richiesta dello stesso sito va in rete (con rivalidazione, così un push
// si vede subito e non dopo i 10 minuti della cache HTTP di GitHub Pages) e la risposta si salva; la copia
// salvata serve SOLO se la rete non risponde. Mai file vecchi quando si è online.
// Fanno eccezione i file di libreria di Firebase (www.gstatic.com, versione nell'indirizzo: non cambiano mai) e i
// caratteri di Google Fonts: copia salvata per prima, rete solo se mancano. Senza, offline l'app non partirebbe.
// Gli altri siti esterni (database, accesso Google, API) non passano di qui. Le sessioni restano legate alla rete.
const CACHE = 'combat-tracker-v20';

// Siti esterni con file che non cambiano: SDK di Firebase (versione nell'URL) e caratteri
const STATIC_HOSTS = new Set(['www.gstatic.com', 'fonts.googleapis.com', 'fonts.gstatic.com']);

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  // ok, oppure "opaque" (i fogli di stile dei caratteri arrivano senza CORS e non si possono leggere ma si possono servire)
  if (res.ok || res.type === 'opaque') cache.put(req, res.clone()).catch(() => {});
  return res;
}

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);   // versioni vecchie della cache
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) {
    if (STATIC_HOSTS.has(url.hostname)) event.respondWith(cacheFirst(req));
    return;   // ogni altro sito esterno: lo gestisce il browser
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      // Pagina aperta senza rete e mai vista con quell'indirizzo: si apre la home
      if (req.mode === 'navigate') {
        const home = await cache.match(new URL('./', self.registration.scope).href) || await cache.match('index.html');
        if (home) return home;
      }
      return new Response('Sei offline e questa pagina non è ancora salvata.', {
        status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
  })());
});
