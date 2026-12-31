// Service worker: rende il sito installabile (PWA) e tiene una copia dei file per quando la rete manca.
// Strategia "prima la rete": ogni richiesta dello stesso sito va in rete (con rivalidazione, così un push
// si vede subito e non dopo i 10 minuti della cache HTTP di GitHub Pages) e la risposta si salva; la copia
// salvata serve SOLO se la rete non risponde o non risponde in tempo. Mai file vecchi quando si è online.
// Al tavolo la rete spesso c'è ma non passa niente ("lie-fi"): dopo PAGE_WAIT la pagina si apre dalla copia, e per
// COPY_FOR anche i suoi file, senza aspettare di nuovo per ognuno (e senza mescolare file di versioni diverse).
// Fanno eccezione i file di libreria di Firebase (www.gstatic.com, versione nell'indirizzo: non cambiano mai) e i
// caratteri di Google Fonts: copia salvata per prima, rete solo se mancano, in una copia a parte che resta da una
// versione all'altra. Gli altri siti esterni (database, accesso Google, API) non passano di qui: le sessioni restano legate alla rete.
const CACHE = 'combat-tracker-v23';
const LIBS  = 'combat-tracker-libs';

// Siti esterni con file che non cambiano: SDK di Firebase (versione nell'URL) e caratteri
const STATIC_HOSTS = new Set(['www.gstatic.com', 'fonts.googleapis.com', 'fonts.gstatic.com']);
const PAGE_WAIT = 4000, FILE_WAIT = 10000, COPY_FOR = 30000;
const HOME = new URL('./', self.registration.scope).href;
let copyUntil = 0;   // fino a quando servire la copia senza provare prima la rete

// I moduli si scoprono uno dopo l'altro (app.js ne importa uno, che ne importa un altro…) e ogni gradino costa un giro di
// rete: sul telefono, secondi. Dalla visita prima si sa già quali servono (START, vedi warm): appena parte la pagina si
// chiedono tutti insieme, e quando lei li vuole stanno già arrivando. Sempre dalla rete, quindi sempre l'ultima versione.
const START = HOME + '__start';
const early = new Map();   // indirizzo → risposta in arrivo

async function askAll(cache) {
  const list = await cache.match(START).then((r) => r?.json()).catch(() => null);
  early.clear();
  for (const url of Array.isArray(list) ? list : []) {
    const net = fetch(url, { cache: 'no-cache' });
    net.catch(() => {});
    early.set(url, net);
  }
  setTimeout(() => early.clear(), FILE_WAIT);
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms, null));

async function fromLibs(event, req) {
  const cache = await caches.open(LIBS);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  // ok, oppure "opaque" (i fogli di stile dei caratteri arrivano senza CORS e non si possono leggere ma si possono servire)
  if (res.ok || res.type === 'opaque') event.waitUntil(cache.put(req, res.clone()).catch(() => {}));
  return res;
}

async function fromApp(event, req) {
  const cache = await caches.open(CACHE), page = req.mode === 'navigate';
  // Pagina mai vista con quell'indirizzo: si apre la home
  const copy = async () => await cache.match(req, { ignoreSearch: true }) || (page ? await cache.match(HOME) || await cache.match('index.html') : undefined);

  if (!page && Date.now() < copyUntil) { const hit = await copy(); if (hit) return hit; }

  if (page) event.waitUntil(askAll(cache));
  const ready = early.get(req.url);
  early.delete(req.url);   // una risposta si può usare una volta sola
  const net = (ready ?? fetch(req, { cache: 'no-cache' })).then((res) => {
    if (res.ok) event.waitUntil(cache.put(req, res.clone()).catch(() => {}));
    return res;
  });
  let failed = false, res = null;
  try { res = await Promise.race([net, wait(page ? PAGE_WAIT : FILE_WAIT)]); } catch { failed = true; }
  if (res && res.status < 500 && res.status !== 429) { if (page) copyUntil = 0; return res; }

  const hit = await copy();
  if (hit) {
    copyUntil = Date.now() + COPY_FOR;
    net.catch(() => {});
    return hit;
  }
  if (res) return res;
  if (!failed) { try { return await net; } catch { /* caduta mentre si aspettava */ } }
  return new Response('Sei offline e questa pagina non è ancora salvata.', {
    status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // La copia della versione prima passa in questa: sono file appena presi dalla rete, e buttarli lascerebbe l'app
    // senza copia fino alla visita dopo
    const app = await caches.open(CACHE), libs = await caches.open(LIBS);
    for (const k of await caches.keys()) {
      if (k === CACHE || k === LIBS) continue;
      const old = await caches.open(k);
      await Promise.all((await old.keys()).map(async (r) => {
        const to = new URL(r.url).origin === self.location.origin ? app : libs;
        if (!await to.match(r)) await to.put(r, await old.match(r));
      })).catch(() => { /* spazio pieno: si riempirà navigando */ });
      await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) event.respondWith(fromApp(event, req));
  else if (STATIC_HOSTS.has(url.hostname)) event.respondWith(fromLibs(event, req));
  // ogni altro sito esterno: lo gestisce il browser
});

// boot.js dice quali file ha caricato la pagina: quelli arrivati prima del service worker mancano dalla copia
self.addEventListener('message', (event) => {
  if (event.data?.type === 'warm' && Array.isArray(event.data.urls)) event.waitUntil(warm(event.data.urls));
});

async function warm(urls) {
  const app = await caches.open(CACHE), libs = await caches.open(LIBS);
  // SDK di una versione che la pagina non usa più
  const sdk = urls.filter((u) => u.includes('/firebasejs/'));
  if (sdk.length) for (const r of await libs.keys()) if (r.url.includes('/firebasejs/') && !sdk.includes(r.url)) await libs.delete(r);
  const start = [...new Set(urls)].filter((u) => u.startsWith(HOME) && /\.(js|css)$/.test(u));
  if (start.length) await app.put(START, new Response(JSON.stringify(start)));
  await Promise.all([...new Set(urls)].map(async (u) => {
    const lib = STATIC_HOSTS.has(new URL(u).hostname), cache = lib ? libs : app;
    if (!lib && !u.startsWith(HOME)) return;
    if (await cache.match(u)) return;
    try {
      const res = await fetch(u, lib ? { mode: 'cors' } : { cache: 'force-cache' });   // di solito è già nella cache del browser
      if (res.ok) await cache.put(u, res);
    } catch { /* si riproverà alla prossima apertura */ }
  }));
}
