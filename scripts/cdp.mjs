// Server statico con gzip e Chrome headless via CDP, condivisi da perf.mjs e smoke.mjs. Solo moduli di Node.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { extname, normalize, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const PORT = 8765, BASE = `http://localhost:${PORT}/`;
export const sleep = ms => new Promise(r => setTimeout(r, ms));

// Server statico proprio (python3 http.server perde connessioni sotto la raffica dei moduli ES)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
export function startServer() {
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

export async function launch({ quiet = false, args = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'perf-'));
  const proc = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-port=9333', ...args, `--user-data-dir=${dir}`, 'about:blank'], { stdio: 'ignore' });
  let targets;
  for (let i = 0; i < 50; i++) { await sleep(200); try { targets = await (await fetch('http://localhost:9333/json')).json(); break; } catch {} }
  if (!targets) throw new Error('Chrome non parte');
  const version = (await (await fetch('http://localhost:9333/json/version')).json()).Browser;
  const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  let id = 0; const pending = new Map(), listeners = [];
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown' && !quiet) console.error('eccezione in pagina:', m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
    else listeners.forEach(l => l(m));
  });
  const send = (method, params = {}) => new Promise((res, rej) => { pending.set(++id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
  const close = async () => { try { ws.close(); proc.kill(); } catch {} await sleep(500); try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} };
  return { send, on: l => listeners.push(l), version, close };
}

export const evalJs = async (c, expression) => {
  const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'errore in pagina');
  return r.result.value;
};

