// Entrate delle Trame: sezione della home (carte dei grafi, nuova/apri/rinomina/elimina) e
// foglio "Trame" del menu del master in partita. La home legge solo plotGraphs/{uid}/index:
// il grafo intero lo carica l'editor (PlotGraphUI) quando lo si apre.
import { state } from '../utils/state.js';
import { icon } from '../ui/icons.js';
import { askText, askConfirm, openSheet } from '../ui/dialogs.js';
import { showNotification } from '../ui/UI.js';
import { plotGraphUI, whenStill } from '../utils/lazy.js';
import { PlotGraphStore, isPermissionError, RULE_MSG } from '../data/PlotGraphStore.js';
import { LIMITS, exportGraph, importGraph, plotFileName } from '../logic/plotGraph.js';
import { lastSeenLabel } from '../logic/homeView.js';
import { esc } from './core.js';

const errText = (err, what) => (isPermissionError(err) ? RULE_MSG : err?.message || what);
const plotMeta = (g) => [g.nodeCount === 1 ? '1 nodo' : `${g.nodeCount} nodi`, lastSeenLabel(g.updatedAt) && `modificata ${lastSeenLabel(g.updatedAt)}`].filter(Boolean).join(' · ');

let _store = null, _unsub = null, _list = [], _uid = null, _loaded = false;

// Chiamata a ogni cambio di utente (anche null all'uscita): stacca il listener precedente
export function loadPlotLibrary(user) {
  _unsub?.(); _unsub = null; _list = []; _loaded = false;
  if (user?.uid !== _uid) plotGraphUI.loaded()?.close();   // cambio di account: l'editor aperto era di un altro uid
  _uid = user?.uid ?? null;
  const section = document.getElementById('plot-library-section');
  if (!section) return;
  if (!user) { plotGraphUI.loaded()?.close(); section.classList.add('hidden'); _store = null; return; }
  _store = new PlotGraphStore(state.db, user.uid);
  section.classList.remove('hidden');
  document.getElementById('plot-anon-note')?.classList.toggle('hidden', !!state.session.isGoogleUser);
  _bind(section);
  _renderList(null);
  _unsub = _store.listenIndex(
    (list) => { _list = list; _loaded = true; _renderList(null); },
    (err) => { _list = []; _loaded = true; _renderList(errText(err, 'Impossibile leggere le trame.')); });
}

function _renderList(error) {
  const list = document.getElementById('plot-library-list');
  if (!list) return;
  const full = _list.length >= LIMITS.graphs;
  const btn = document.getElementById('btn-new-plot'), imp = document.getElementById('btn-import-plot');
  const why = full ? `Al massimo ${LIMITS.graphs} trame: eliminane una per crearne un'altra.` : '';
  if (btn) { btn.disabled = !!error || full; btn.title = why; }
  if (imp) { imp.disabled = !!error || full; imp.title = why || 'Crea una trama da un file .json'; }
  if (error) { list.innerHTML = `<p class="lib-empty" style="grid-column:1/-1">${esc(error)}</p>`; return; }
  if (!_loaded) { list.innerHTML = '<p class="lib-empty" style="grid-column:1/-1">Caricamento…</p>'; return; }
  if (!_list.length) { list.innerHTML = '<p class="lib-empty" style="grid-column:1/-1">Nessuna trama. Disegna i luoghi, gli incontri e le scelte della tua campagna.</p>'; return; }
  list.innerHTML = _list.map((g) => {
    const t = esc(g.title || 'Senza titolo');
    return `
  <div class="lib-card plot-card" data-id="${esc(g.id)}">
    <span class="lib-avatar plot-mark" aria-hidden="true">${icon('quill', { size: 22 })}</span>
    <div>
      <div class="lib-name">${t}</div>
      <div class="lib-meta">${esc(plotMeta(g))}</div>
    </div>
    <button type="button" class="btn btn--ghost btn--sm btn--icon" data-action="plot-delete" aria-label="Elimina ${t}" title="Elimina">${icon('trash')}</button>
    <div class="lib-actions">
      <button type="button" class="btn btn--sm" data-action="plot-open">${icon('scroll')} Apri</button>
      <button type="button" class="btn btn--ghost btn--sm" data-action="plot-rename">${icon('edit')} Rinomina</button>
      <button type="button" class="btn btn--ghost btn--sm" data-action="plot-export" title="Scarica la trama come file .json">${icon('copy')} Esporta</button>
    </div>
  </div>`;
  }).join('');
}

function _bind(section) {
  if (section._plotBound) return;
  section._plotBound = true;
  document.getElementById('btn-new-plot')?.addEventListener('click', async () => {
    const id = _store && await createPlot(_store);
    if (id) (await plotGraphUI()).open(id);
  });
  document.getElementById('btn-import-plot')?.addEventListener('click', () => _store && importPlot(_store));
  section.addEventListener('click', async (e) => {
    if (e.target.closest('[data-action="plot-upgrade"]')) { document.getElementById('btn-upgrade-google')?.click(); return; }
    const b = e.target.closest('[data-action^="plot-"]');
    const id = b?.closest('.plot-card')?.dataset.id;
    const g = _list.find((x) => x.id === id);
    if (!g || !_store) return;
    const name = g.title || 'Senza titolo';
    try {
      if (b.dataset.action === 'plot-open') (await plotGraphUI()).open(id);
      else if (b.dataset.action === 'plot-export') downloadJson(exportGraph(await _store.read(id)), plotFileName(g.title));
      else if (b.dataset.action === 'plot-rename') {
        const t = await askText({ title: 'Rinomina la trama', label: 'Titolo', value: g.title, maxLength: LIMITS.title, confirmLabel: 'Rinomina' });
        if (t && t !== g.title) await _store.rename(id, t);
      } else if (b.dataset.action === 'plot-delete') {
        if (await askConfirm({ title: `Eliminare "${name}"?`, text: 'Nodi, rami e percorso della trama saranno persi.', confirmLabel: 'Elimina', danger: true })) {
          if (plotGraphUI.loaded()?.context().graphId === id) plotGraphUI.loaded().close();
          await _store.remove(id);
        }
      }
    } catch (err) { showNotification(errText(err, 'Operazione non riuscita.'), 'error'); }
  });
}

// "Nuova trama": titolo con askText, poi crea; ritorna l'id o null (annullata o errore già mostrato)
async function createPlot(store) {
  const title = await askText({ title: 'Nuova trama', label: 'Titolo', maxLength: LIMITS.title, confirmLabel: 'Crea' });
  if (!title) return null;
  try { return await store.create(title); }
  catch (err) { showNotification(errText(err, 'Creazione non riuscita.'), 'error'); return null; }
}

const MAX_FILE_BYTES = 2 * 1024 * 1024;

function pickJsonFile() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
}

function downloadJson(data, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

// "Importa .json": sempre una trama nuova (create), mai una sovrascrittura
async function importPlot(store) {
  const file = await pickJsonFile();
  if (!file) return;
  let g;
  try {
    if (file.size > MAX_FILE_BYTES) throw new Error('Il file è troppo grande per essere una trama.');
    let raw;
    try { raw = JSON.parse(await file.text()); } catch { throw new Error('Il file non è un JSON valido.'); }
    g = importGraph(raw);
  } catch (err) { showNotification('Import non riuscito: ' + err.message, 'error'); return; }
  const title = g.title || file.name.replace(/\.json$/i, '').slice(0, LIMITS.title) || 'Trama importata';
  try {
    await store.create(title, g);
    const n = Object.keys(g.nodes).length, e = Object.keys(g.edges).length;
    showNotification(`Trama "${title}" importata: ${n === 1 ? '1 nodo' : `${n} nodi`}, ${e === 1 ? '1 ramo' : `${e} rami`}.`);
  } catch (err) { showNotification(errText(err, 'Import non riuscito.'), 'error'); }
}

// Menu del master in partita: elenco delle trame in un foglio → editor sopra la mappa
export async function openPlotPicker() {
  const store = new PlotGraphStore(state.db, state.session.currentUid);
  let list = null, error = null;
  try { list = await store.listIndex(); } catch (err) { error = errText(err, 'Impossibile leggere le trame.'); }
  const full = (list?.length ?? 0) >= LIMITS.graphs;
  const r = await openSheet({
    title: 'Trame',
    text: error || (list.length ? '' : 'Nessuna trama: creane una qui o dalla home.'),
    content: list?.length ? (done) => {
      const box = document.createElement('div');
      box.className = 'plot-pick';
      for (const g of list) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn--ghost plot-pick-item';
        const t = document.createElement('span'); t.className = 'lib-name'; t.textContent = g.title || 'Senza titolo';
        const m = document.createElement('span'); m.className = 'lib-meta'; m.textContent = plotMeta(g);
        b.append(t, m);
        b.addEventListener('click', () => done('open', g.id));
        box.append(b);
      }
      return box;
    } : null,
    buttons: [
      ...(error || full ? [] : [{ id: 'new', label: 'Nuova trama', icon: 'plus', kind: 'plain-action' }]),
      { id: 'no', label: 'Chiudi', kind: 'plain' },
    ],
  });
  const id = r?.id === 'open' ? r.value : r?.id === 'new' ? await createPlot(store) : null;
  if (id) plotGraphUI().then(whenStill((m) => m.open(id, { inSession: true })));
}
