// Misura di partenza: node scripts/perf.mjs [--runs N] [--cache] [--base https://…/] [--out file.json]
// --base: il caricamento a freddo si misura su quell'indirizzo (es. il sito pubblicato, HTTP/2); il ridisegno resta in locale
// Solo moduli integrati di Node (fetch e WebSocket inclusi). Chrome headless via CDP.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { extname, normalize } from 'node:path';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args[i + 1]; };
const RUNS = Number(opt('--runs', 5)), OUT = opt('--out', null), RENDERS = 20, CACHE = args.includes('--cache');   // --cache: cache attiva ma svuotata a ogni caricamento (con la cache disattivata il modulepreload non si abbina e scarica due volte)
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 8765, BASE = `http://localhost:${PORT}/`, COLD_BASE = opt('--base', BASE);
const PROFILES = {
  desktop: { w: 1280, h: 800, cpu: 1, net: null },
  phone: { w: 390, h: 844, cpu: 4, net: { offline: false, latency: 562, downloadThroughput: 180 * 1024, uploadThroughput: 84 * 1024 } },
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const med = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const p90 = a => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil(s.length * 0.9) - 1)]; };
const round = n => Math.round(n * 10) / 10;

// Server statico proprio (python3 http.server perde connessioni sotto la raffica dei moduli ES)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
function startServer() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const srv = createServer(async (req, res) => {
    try {
      let p = normalize(decodeURIComponent(new URL(req.url, BASE).pathname));
      if (p.endsWith('/')) p += 'index.html';
      const body = await readFile(join(root, p));
      const type = TYPES[extname(p)] ?? 'application/octet-stream';
      // come GitHub Pages: testo compresso con gzip se il browser lo accetta
      if (/gzip/.test(req.headers['accept-encoding'] ?? '') && /^(text\/|application\/(json|manifest)|image\/svg)/.test(type)) res.writeHead(200, { 'content-type': type, 'content-encoding': 'gzip' }).end(gzipSync(body));
      else res.writeHead(200, { 'content-type': type }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  return new Promise(r => srv.listen(PORT, () => r(srv)));
}

async function launch() {
  const dir = mkdtempSync(join(tmpdir(), 'perf-'));
  const proc = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-port=9333', `--user-data-dir=${dir}`, 'about:blank'], { stdio: 'ignore' });
  let targets;
  for (let i = 0; i < 50; i++) { await sleep(200); try { targets = await (await fetch('http://localhost:9333/json')).json(); break; } catch {} }
  if (!targets) throw new Error('Chrome non parte');
  const version = (await (await fetch('http://localhost:9333/json/version')).json()).Browser;
  const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  let id = 0; const pending = new Map(), listeners = [];
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') console.error('eccezione in pagina:', m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
    else listeners.forEach(l => l(m));
  });
  const send = (method, params = {}) => new Promise((res, rej) => { pending.set(++id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
  const close = async () => { try { ws.close(); proc.kill(); } catch {} await sleep(500); try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} };
  return { send, on: l => listeners.push(l), version, close };
}

async function setup(c, prof) {
  const P = PROFILES[prof];
  await c.send('Page.enable'); await c.send('Network.enable'); await c.send('Runtime.enable');
  await c.send('Network.setCacheDisabled', { cacheDisabled: !CACHE });
  await c.send('Network.setBypassServiceWorker', { bypass: true });
  await c.send('Emulation.setDeviceMetricsOverride', { width: P.w, height: P.h, deviceScaleFactor: 1, mobile: prof === 'phone' });
  await c.send('Emulation.setCPUThrottlingRate', { rate: P.cpu });
  await c.send('Network.emulateNetworkConditions', P.net ?? { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
}

const evalJs = async (c, expression) => {
  const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'errore in pagina');
  return r.result.value;
};

async function coldLoad(c, prof) {
  let requests = 0, bytes = 0, data = new Set();
  c.on(m => {
    if (m.method === 'Network.requestWillBeSent') { requests++; const f = m.params.request.url.match(/\/data\/[^?]+\.json/); if (f) data.add(f[0]); }
    if (m.method === 'Network.loadingFailed') console.error('rete fallita:', m.params.errorText);
    if (m.method === 'Network.loadingFinished') bytes += m.params.encodedDataLength;
  });
  const runs = [];
  for (let i = 0; i < RUNS; i++) {
    requests = 0; bytes = 0; data.clear();
    if (CACHE) await c.send('Network.clearBrowserCache');
    await c.send('Page.navigate', { url: 'about:blank' }); await sleep(300);
    await c.send('Page.navigate', { url: COLD_BASE + 'index.html' });
    await evalJs(c, `new Promise(r => { const go = () => document.readyState === 'complete' && document.getElementById('view-home') && !document.getElementById('view-home').classList.contains('hidden') ? r() : setTimeout(go, 50); go(); })`).catch(() => {});
    await sleep(500);
    const m = await evalJs(c, `new Promise(r => { const n = performance.getEntriesByType('navigation')[0]; let lcp = null;
      try { new PerformanceObserver(l => { lcp = l.getEntries().at(-1).startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch {}
      setTimeout(() => r({ loadMs: n.loadEventEnd, domContentLoadedMs: n.domContentLoadedEventEnd, lcpMs: lcp }), 100); })`);
    runs.push({ ...m, requests, transferKB: bytes / 1024, dataFiles: [...data] });
  }
  const k = f => round(med(runs.map(r => r[f]).filter(v => v != null)) ?? 0);
  return { loadMs: k('loadMs'), domContentLoadedMs: k('domContentLoadedMs'), requests: k('requests'), transferKB: k('transferKB'), lcpMs: runs.some(r => r.lcpMs != null) ? k('lcpMs') : null, runs: RUNS, dataFiles: [...new Set(runs.flatMap(r => r.dataFiles))] };   // JSON di data/ partiti durante il caricamento della home
}

// Scenari del ridisegno: ognuno parte da uno snapshot già disegnato e ne cambia una cosa (i tre stateful accumulano)
const SCENARIOS = {
  hp: (s, i, role) => { (role === 'player' ? s.combatants.pc2 : s.combatants.cr1).hpCurrent = 30 - ((i + 1) % 25); },   // il giocatore non vede la vita dei nemici: cambia un PG
  move: (s, i) => { s.grid.cr1.col = 2 + ((i + 1) % 2); },
  log: (s, i) => { s.logs[`l9${String(i).padStart(3, '0')}`] = { message: `Eroe 2 ha colpito Creatura 2 infliggendogli ${i % 9 + 1} danni`, type: 'damage', actor: 'Eroe 2', target: 'Creatura 2', amount: i % 9 + 1, createdByUid: 'perf-p2', clientTimestamp: 200000 + i }; },   // include la notifica broadcast
  identical: () => {},
  mixed: (s, i, role) => { (role === 'player' ? s.combatants.pc2 : s.combatants.cr1).hpCurrent = 30 - ((i + 1) % 25); s.paint['0_29'] = (i + 1) % 2 ? '#c0392b' : '#2e86c1'; },
};

async function renderPerf(c) {
  await c.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });  // la rete non conta per il ridisegno
  await c.send('Page.navigate', { url: BASE + 'index.html' });   // senza ?perf nessun simbolo globale
  await sleep(1500);
  if (await evalJs(c, 'typeof window.__perf') !== 'undefined') throw new Error('window.__perf esiste senza ?perf');
  const sockets = [];
  c.on(m => { if (m.method === 'Network.webSocketCreated') sockets.push(m.params.url); });
  const out = {};
  for (const role of ['master', 'player']) {
    await c.send('Page.navigate', { url: BASE + 'index.html?perf' + (role === 'player' ? '=player' : '') });
    await evalJs(c, `new Promise((r, j) => { const t0 = Date.now(); const go = () => window.__perf ? r() : Date.now() - t0 > 20000 ? j(new Error('__perf non compare')) : setTimeout(go, 50); go(); })`);
    await sleep(500);
    out[role] = await evalJs(c, `(async () => {
      const scenarios = ${JSON.stringify(Object.fromEntries(Object.entries(SCENARIOS).map(([k, f]) => [k, f.toString()])))};
      const res = {};
      for (const [name, src] of Object.entries(scenarios)) {
        const fn = eval('(' + src + ')');
        let snap = window.__perf.makeSnapshot();
        window.__perf.renderSnapshot(snap);
        const t = [];
        for (let i = 0; i < ${RENDERS}; i++) {
          snap = structuredClone(snap); fn(snap, i, '${role}');
          t.push(window.__perf.renderSnapshot(snap));
          await new Promise(r => setTimeout(r, 30));
        }
        res[name] = t;
      }
      const sane = document.querySelectorAll('#grid-container svg circle, #grid-container svg [data-c]').length;
      const bar = document.getElementById('action-bar');
      if (!document.getElementById('view-combat') || document.getElementById('view-combat').classList.contains('hidden') || sane < 16) throw new Error('vista combattimento non disegnata (' + sane + ')');
      if (${role === 'player'} && !(bar && bar.querySelector('button'))) throw new Error('barra azioni del giocatore non disegnata');
      return res; })()`);
  }
  if (sockets.length) throw new Error('?perf ha aperto connessioni Firebase: ' + sockets.join(' '));
  const stats = o => Object.fromEntries(Object.entries(o).map(([k, t]) => [k, { medianMs: round(med(t)), p90Ms: round(p90(t)), runs: t.length }]));
  const roles = { master: stats(out.master), player: stats(out.player) };
  return { ...roles.master.mixed, roles };   // medianMs/p90Ms in cima = scenario misto del master (confrontabile con le misure vecchie)
}

const server = await startServer();
const result = { cold: { home: {} }, render: {} };
let version;
try {
  for (const prof of Object.keys(PROFILES)) {
    const c = await launch(); version = c.version;
    try {
      await setup(c, prof);
      result.cold.home[prof] = await coldLoad(c, prof);
      result.render[prof] = await renderPerf(c);
    } finally { await c.close(); }
    await sleep(500);
  }
} finally { server.close(); }
result.meta = { chrome: version, date: new Date().toISOString(), coldBase: COLD_BASE };
console.log(JSON.stringify(result, null, 2));
if (OUT) writeFileSync(OUT, JSON.stringify(result, null, 2) + '\n');
process.exit(0);
