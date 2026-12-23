// Prova automatica: node scripts/smoke.mjs [--record]
// Percorre i controlli dell'interfaccia (solo ?perf e pagine di test: nessun clic che scrive su Firebase),
// registra una firma della pagina dopo ogni azione e la confronta con docs/perf/smoke-baseline.json.
// Uscita 1 se la firma cambia o compaiono errori nuovi. Solo moduli di Node, come perf.mjs.
import { readFileSync, writeFileSync } from 'node:fs';
import { startServer, launch, evalJs, sleep, BASE } from './cdp.mjs';

const RECORD = process.argv.includes('--record');
const FILE = new URL('../docs/perf/smoke-baseline.json', import.meta.url);
const VIEWPORTS = { desktop: { w: 1280, h: 800, mobile: false }, phone: { w: 390, h: 844, mobile: true } };
const NET_NOISE = /firebaseio\.com|googleapis\.com|gstatic\.com|google\.com/;   // rete verso Firebase/Google: esclusa per dominio

// Passi: 'c:SEL' clic (JS) · 'k:Tasto' tasto vero · 'h:SEL' passaggio del mouse · 'w:ms' attesa · 'js:ESPR' codice
const MENU = (id, ...after) => ['c:#btn-menu', `c:${id}`, ...after];
const TOOLS = ['c:#tool-area', 'c:#btn-template-circle', 'c:#btn-template-cone', 'c:#btn-template-line', 'c:#btn-area-cancel',
  'c:#tool-traj', 'c:#btn-traj-cancel', 'c:#tool-draw', 'c:#btn-draw-eraser', 'c:#tool-brush', 'c:#btn-draw-bucket',
  'c:#btn-draw-tool-rect', 'c:#btn-draw-fill', 'c:#btn-draw-tool-square', 'c:#btn-draw-tool-circle', 'c:#tool-brush',
  "js:(() => { const s = document.getElementById('select-draw-size'); s.value = '3'; s.dispatchEvent(new Event('change', { bubbles: true })); })()",
  'c:#btn-draw-shape-round', 'c:#btn-draw-shape-square', 'c:#tool-move'];
const RENDER = ['js:window.__perf.renderSnapshot(window.__perf.makeSnapshot())', 'js:window.__perf.renderSnapshot(window.__perf.makeSnapshot())'];
const SCENARIOS = {
  home: { url: 'index.html', steps: ['w:300', 'c:#btn-theme-toggle-home', 'c:#btn-theme-toggle-home'], home: true },
  master: { url: 'index.html?perf', perf: true, steps: [
    'c:#btn-menu', 'c:#btn-menu', ...TOOLS,
    'c:#btn-dice', 'c:#btn-dice', 'c:#btn-open-log', 'c:#btn-open-log',
    ...MENU('#btn-open-add-creature', 'w:200', 'c:#btn-add-creature-cancel'),
    ...MENU('#btn-open-bestiary', 'w:900', 'k:Escape'),
    ...MENU('#btn-open-spellbook', 'w:900', 'k:Escape'),
    ...MENU('#btn-view-scene', 'w:200', 'k:Escape'),
    ...MENU('#xp-award-section', 'w:400', 'c:#xp-award-modal'),
    'c:#grid-initiative-list > *', 'w:300',
    'c:#btn-zoom-in', 'c:#btn-zoom-out', 'c:#btn-zoom-reset',
    'c:#turn-pill', 'c:#turn-pill', 'c:#turn-pill', ...RENDER,
    ...MENU('#btn-upload-scene', 'w:400', 'c:#btn-scene-cancel'),
    ...MENU('#btn-toggle-ship', 'w:400'), ...MENU('#btn-toggle-ship', 'w:200')] },
  player: { url: 'index.html?perf=player', perf: true, steps: [
    'w:300', 'c:.ab-tab:nth-child(2)', 'c:.ab-tab:nth-child(1)', 'h:#action-bar .ab-ic', 'w:200', 'h:#action-bar .ab-gl',
    'c:[data-action="dock-more"]', 'c:[data-action="dock-more"]', 'c:[data-action="dock-spells"]', 'c:[data-action="dock-spells"]',
    ...MENU('#btn-open-add-pet', 'w:200', 'c:#btn-add-pet-cancel'), 'c:#turn-pill', 'c:#turn-pill', 'c:#turn-pill', ...RENDER] },
  componenti: { url: 'test/componenti.html', steps: ['w:300'] },
  bar: { url: 'test/componenti.html?bar', steps: ['w:300'] },
  barPhone: { url: 'test/componenti.html?bar=390', steps: ['w:300'] },
};

// Firma nella pagina: attributi di #view-combat, id visibili, lunghezze dei testi, nodi della mappa
const SIG = `(() => {
  const vis = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const v = document.getElementById('view-combat');
  const ids = [...document.querySelectorAll('#view-combat [id], body > .veil[id], #view-home [id]')].filter(vis).map((e) => e.id).sort();
  const len = (id) => document.getElementById(id)?.textContent.length ?? -1;
  return { theme: document.documentElement.dataset.theme ?? '',
    data: v ? Object.fromEntries([...v.attributes].filter((a) => a.name.startsWith('data-')).map((a) => [a.name, a.value]).sort()) : null,
    ids, text: Object.fromEntries(['creature-list', 'player-list', 'my-dock', 'action-bar', 'grid-initiative-list'].map((i) => [i, len(i)])),
    nodes: document.querySelectorAll('#grid-container svg *').length, all: document.querySelectorAll('*').length,
    perf: typeof window.__perf, modal: !!document.querySelector('.veil:not(.hidden), .sheet-dialog'), focus: document.activeElement?.id ?? '' };
})()`;

async function step(c, s) {
  const i = s.indexOf(':'), kind = s.slice(0, i), arg = s.slice(i + 1);
  if (kind === 'w') return void await sleep(+arg);
  if (kind === 'k') {
    for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: arg, code: arg, windowsVirtualKeyCode: 27 });
    return void await sleep(150);
  }
  if (kind === 'js') { const r = await evalJs(c, arg); return typeof r === 'number' ? 'number' : r; }
  if (kind === 'c') {
    const hit = await evalJs(c, `(() => { const e = document.querySelector(${JSON.stringify(arg)}); if (!e) return false; e.click(); return true; })()`);
    await sleep(150); return hit ? 'click' : 'assente';
  }
  if (kind === 'h') {   // il mouse vero sul centro dell'elemento (fuori campo = nessun passaggio)
    const p = await evalJs(c, `(() => { const e = document.querySelector(${JSON.stringify(arg)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    if (p) await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...p });
    await sleep(150); return p ? 'hover' : 'assente';
  }
  throw new Error('passo sconosciuto: ' + s);
}

const server = await startServer();
const result = { scenarios: {}, errors: [] };
try {
  for (const [vp, P] of Object.entries(VIEWPORTS)) {
    const c = await launch({ quiet: true });
    let where = '';
    const note = (text) => { if (!NET_NOISE.test(text)) result.errors.push(`${where}: ${text.split('\n')[0].slice(0, 240)}`); };
    c.on((m) => {
      if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; note('eccezione ' + (d.exception?.description ?? d.text) + ' ' + (d.url ?? '')); }
      else if (m.method === 'Runtime.consoleAPICalled' && /^(error|warning)$/.test(m.params.type)) {
        const frames = (m.params.stackTrace?.callFrames ?? []).map((f) => f.url).join(' ');
        note(m.params.type + ' ' + m.params.args.map((a) => a.value ?? a.description ?? '').join(' ') + ' ' + frames);
      } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') note('log ' + m.params.entry.text + ' ' + (m.params.entry.url ?? ''));
    });
    try {
      for (const d of ['Page', 'Network', 'Runtime', 'Log']) await c.send(d + '.enable');
      await c.send('Network.setCacheDisabled', { cacheDisabled: true });
      await c.send('Network.setBypassServiceWorker', { bypass: true });
      await c.send('Emulation.setDeviceMetricsOverride', { width: P.w, height: P.h, deviceScaleFactor: 1, mobile: P.mobile });
      for (const [name, sc] of Object.entries(SCENARIOS)) {
        where = `${vp}/${name}`;
        await c.send('Page.navigate', { url: 'about:blank' });
        await c.send('Page.navigate', { url: BASE + sc.url });
        if (sc.perf) await evalJs(c, `new Promise((r, j) => { const t0 = Date.now(); const go = () => window.__perf ? r() : Date.now() - t0 > 20000 ? j(new Error('__perf non compare')) : setTimeout(go, 50); go(); })`);
        // la home non ha un segnale proprio: senza cache Firebase arriva dalla rete, si aspetta il caricamento vero e non un tempo fisso
        else await evalJs(c, `new Promise((r) => { const go = () => location.href !== 'about:blank' && document.readyState === 'complete' ? r() : setTimeout(go, 50); go(); })`);
        await sleep(sc.perf ? 800 : 1500);
        if (sc.perf) { await evalJs(c, 'window.__perf.renderSnapshot(window.__perf.makeSnapshot())'); await sleep(500); }
        const log = [['carica', await evalJs(c, SIG)]];
        for (const s of sc.steps) log.push([s, { r: await step(c, s), ...await evalJs(c, SIG) }]);
        // le liste di id si salvano come differenza dal passo prima (il file resta leggibile e piccolo)
        let prev = [];
        result.scenarios[where] = log.map(([label, sig]) => {
          const ids = sig.ids; const add = ids.filter((x) => !prev.includes(x)), del = prev.filter((x) => !ids.includes(x)); prev = ids;
          return { label, ...sig, ids: label === 'carica' ? ids : { add, del } };
        });
      }
    } finally { await c.close(); }
  }
} finally { server.close(); }
result.errors = [...new Set(result.errors)].sort();

if (RECORD) { writeFileSync(FILE, JSON.stringify(result, null, 1) + '\n'); console.log(`riferimento scritto: ${Object.keys(result.scenarios).length} scenari, ${result.errors.length} errori noti`); process.exit(0); }
const base = JSON.parse(readFileSync(FILE, 'utf8'));
const diffs = [];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
for (const [k, steps] of Object.entries(base.scenarios)) {
  const now = result.scenarios[k] ?? [];
  steps.forEach((s, i) => { if (!same(s, now[i])) diffs.push(`${k} #${i} "${s.label}":\n  atteso ${JSON.stringify(s)}\n  ottenuto ${JSON.stringify(now[i])}`); });
  if (now.length !== steps.length) diffs.push(`${k}: ${now.length} passi invece di ${steps.length}`);
}
const fresh = result.errors.filter((e) => !base.errors.includes(e));
diffs.push(...fresh.map((e) => 'errore nuovo ' + e));
console.log(diffs.length ? diffs.join('\n') : `smoke ok: ${Object.keys(base.scenarios).length} scenari identici al riferimento, ${result.errors.length} errori noti`);
process.exit(diffs.length ? 1 : 0);
