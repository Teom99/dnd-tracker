// Pannello del nodo delle Trame (#plot-node-panel, dentro l'editor; su telefono foglio dal basso).
// Il guscio si costruisce una volta e non si ricrea: un aggiornamento remoto (refresh) riscrive titolo,
// tipo e note solo se non li si sta scrivendo, e ridisegna gli elenchi (fatti solo di bottoni).
// Nessuna scrittura da refresh: si scrive solo da azioni dell'utente.
import { addedLog } from '../logic/fog.js';
import { revealFog } from '../views/fog.js';
import { state } from '../utils/state.js';
import { attr as esc } from '../utils/sanitize.js';
import { icon } from './icons.js';
import { askConfirm, openSheet } from './dialogs.js';
import { captureFocusState, restoreFocusState } from '../utils/domPreserve.js';
import { KIND_LABELS, NODE_KINDS, LIMITS, encounterLogText } from '../logic/plotGraph.js';
import { suggestMonsters, buildCreatureEntries, crLabel } from '../logic/bestiary.js';
import { loadMonsterData, allMonsters, monsterByKey } from '../utils/monsterData.js';
import { isPermissionError, RULE_MSG } from '../data/PlotGraphStore.js';
import * as PlotGraphUI from './PlotGraphUI.js';
import { bestiaryUI, whenStill } from '../utils/lazy.js';
import { showNotification } from './UI.js';

const SAVE_DELAY = 700;   // ms dopo l'ultimo tasto, come le Note

let _el = null;
let _gid = null, _nid = null, _store = null;   // nodo mostrato: tenuti qui, l'editor li azzera chiudendosi
let _notesTimer = 0, _notesDirty = false, _notesSaving = false;
let _lib = null, _libFor = null;               // libreria del master: Map charId → nome, letta all'apertura di una trama

const q = (c) => _el.querySelector(c);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const ib = (act, ico, label, id = '') => `<button type="button" class="btn btn--ghost btn--icon btn--sm" data-act="${act}"${id ? ` data-id="${esc(id)}"` : ''} aria-label="${esc(label)}" title="${esc(label)}">${icon(ico, { size: 16 })}</button>`;

export function isOpen() { return !!_nid; }

function _node() {
  const { graph, graphId } = PlotGraphUI.context();
  return graphId === _gid && graph ? graph.nodes[_nid] || null : null;
}

function _fail(err) {
  console.error('[Trame]', err);
  showNotification(isPermissionError(err) ? RULE_MSG : err?.message || 'Salvataggio non riuscito.', 'error');
}
function _write(patch) {
  if (!_nid || !_node()) return Promise.resolve();   // nodo sparito: una update sul figlio lo ricreerebbe a pezzi
  return _store.updateNode(_gid, _nid, patch).catch(_fail);
}

// ── Note: salvataggio 0,7 s dopo l'ultimo tasto e all'uscita dal campo ──────────────────────────
function _status(t) { q('.pn-status').textContent = t; }
async function _saveNotes() {
  clearTimeout(_notesTimer); _notesTimer = 0;
  if (!_notesDirty || !_nid) return;
  const gid = _gid, nid = _nid, store = _store, text = q('.pn-notes').value.slice(0, LIMITS.notes);
  const g = PlotGraphUI.context();
  if (g.graphId === gid && !g.graph?.nodes?.[nid]) { _notesDirty = false; return; }   // nodo eliminato
  _notesDirty = false; _notesSaving = true;
  _status('Salvataggio…');
  try {
    await store.updateNode(gid, nid, { notes: text });
    if (_nid === nid) _status(_notesDirty ? '' : 'Salvato');
  } catch (err) {
    if (_nid === nid) { _notesDirty = true; _status(isPermissionError(err) ? RULE_MSG : 'Non salvato: ' + (err?.message ?? err)); }
  } finally { _notesSaving = false; }
}

// ── Mostra / nascondi ─────────────────────────────────────────────────────────────────────────────
function _onSelect(e) {
  const { graphId, nodeId } = e.detail || {};
  if (nodeId && graphId === _gid && nodeId === _nid) return;
  _saveNotes();                                       // l'ultimo pezzo scritto va al nodo di prima
  if (!nodeId) { _hide(); return; }
  _build();
  _gid = graphId; _nid = nodeId; _store = PlotGraphUI.context().store;
  _notesDirty = false;
  const n = _node();
  if (!n) { _hide(); return; }
  q('.pn-title').value = n.title;
  q('.pn-notes').value = n.notes;
  _status('');
  q('.pn-cq').value = ''; _renderResults();
  q('.pn-pname').value = ''; q('.pn-iname').value = ''; q('.pn-inote').value = '';
  _el.hidden = false;
  _el.scrollTop = 0;
  if (_libFor !== graphId) _loadLibrary(graphId);
  refresh();
}

function _hide() {
  _nid = null;
  if (_el) _el.hidden = true;
}

async function _loadLibrary(graphId) {
  _libFor = graphId; _lib = null;
  try {
    const all = (await state.library?.getAll()) || {};
    if (_libFor !== graphId) return;
    _lib = new Map(Object.entries(all).filter(([, c]) => c && typeof c.name === 'string' && c.name.trim())
      .map(([id, c]) => [id, c.name.trim().slice(0, LIMITS.name)]).sort((a, b) => a[1].localeCompare(b[1])));
  } catch { _lib = new Map(); }
  if (_nid) refresh();
}

// Dati → campi. Chiamata dal listener dell'editor: mai una scrittura, mai un campo che si sta scrivendo.
export function refresh() {
  if (!_nid || !_el) return;
  const n = _node();
  if (!n) { _notesDirty = false; return; }            // l'editor deseleziona: niente salvataggi verso il vuoto
  const ctx = PlotGraphUI.context();
  const active = document.activeElement;
  const title = q('.pn-title'), kind = q('.pn-kind'), notes = q('.pn-notes');
  if (active !== title) title.value = n.title;
  if (active !== kind) kind.value = n.kind;
  if (active !== notes && !_notesDirty && !_notesSaving && notes.value !== n.notes) notes.value = n.notes;

  const cur = ctx.graph.path.current;
  q('[data-act="here"]').disabled = cur === _nid;
  q('[data-act="back"]').hidden = cur !== _nid;
  const canAdd = ctx.inSession && state.session?.isMaster;
  const enc = q('[data-act="encounter"]');
  enc.hidden = !canAdd;
  enc.disabled = !Object.values(n.creatures).some((c) => c.monsterKey);

  _list('.pn-creatures', Object.entries(n.creatures), ([id, c]) => `
    <li><span class="pn-name">${esc(c.name || 'Creatura')}</span>
      <span class="pn-qty">${ib('cminus', 'minus', 'Una in meno', id)}<b aria-label="Quantità">${c.count}</b>${ib('cplus', 'plus', 'Una in più', id)}</span>
      ${c.monsterKey ? `<button type="button" class="btn btn--ghost btn--sm" data-act="cbook" data-id="${esc(id)}">Scheda</button>` : ''}
      ${ib('cdel', 'trash', 'Togli la creatura', id)}</li>`, 'Nessuna creatura.');
  const lib = _lib || new Map();
  _list('.pn-people', Object.entries(n.people), ([id, p]) => `
    <li><span class="pn-name">${esc(p.name || 'Senza nome')}${p.note ? `<small>${esc(p.note)}</small>` : ''}</span>
      ${p.charId && lib.has(p.charId) && !ctx.inSession ? `<button type="button" class="btn btn--ghost btn--sm" data-act="psheet" data-id="${esc(id)}">Apri scheda</button>` : ''}
      ${ib('pnote', 'edit', 'Modifica la nota', id)}${ib('pdel', 'trash', 'Togli il personaggio', id)}</li>`, 'Nessun personaggio.');
  _list('.pn-items', Object.entries(n.items), ([id, i]) => `
    <li><span class="pn-name">${esc(i.name || 'Senza nome')}${i.note ? `<small>${esc(i.note)}</small>` : ''}</span>
      ${ib('inote', 'edit', 'Modifica la nota', id)}${ib('idel', 'trash', 'Togli l\'oggetto', id)}</li>`, 'Nessun oggetto.');

  const sel = q('.pn-plib');
  if (active !== sel) {
    sel.innerHTML = '<option value="">Dalla libreria…</option>' + [...lib].map(([id, nm]) => `<option value="${esc(id)}">${esc(nm)}</option>`).join('');
    sel.disabled = !lib.size;
  }
}

function _list(sel, rows, row, empty) {
  const ul = q(sel);
  const snap = captureFocusState(ul);
  ul.innerHTML = rows.length ? rows.map(row).join('') : `<li class="pn-none">${empty}</li>`;
  restoreFocusState(ul, snap);
}

// ── Creature ─────────────────────────────────────────────────────────────────────────────────────
function _renderResults() {
  const ul = q('.pn-results');
  const t = q('.pn-cq').value.trim();
  if (t.length < 2) { ul.hidden = true; ul.replaceChildren(); return; }
  const found = suggestMonsters(allMonsters(), t);   // Invio aggiunge il primo: deve essere quello col nome scritto
  ul.innerHTML = found.length
    ? found.map((m) => `<li><button type="button" class="pn-result" data-act="cadd" data-id="${esc(m.key)}">${esc(m.name)}<small>GS ${esc(crLabel(m.cr))}</small></button></li>`).join('')
    : `<li class="pn-none">${allMonsters().length ? 'Nessun mostro con questo nome.' : 'Apertura del bestiario…'}</li>`;
  ul.hidden = false;
}

async function _encounter() {
  const n = _node();
  if (!n || !state.session?.isMaster || !state.snapshot) return;
  try { await loadMonsterData(); } catch { showNotification('Impossibile caricare il bestiario.', 'error'); return; }
  const list = Object.values(n.creatures).map((c) => ({ c, m: c.monsterKey ? monsterByKey(c.monsterKey) : null })).filter((x) => x.m);
  if (!list.length) return;
  const inputs = [];
  const r = await openSheet({
    title: 'Aggiungi allo scontro',
    text: 'Quante ne entrano adesso? Nomi numerati, PF medi, iniziativa tirata.',
    content: () => {
      const box = document.createElement('div');
      box.className = 'pn-enc';
      for (const { c } of list) {
        const lab = document.createElement('label');
        const name = document.createElement('span'); name.textContent = c.name;
        const inp = document.createElement('input');
        Object.assign(inp, { type: 'number', min: 1, max: LIMITS.count, step: 1, value: c.count, className: 'input input--num' });
        inp.setAttribute('aria-label', 'Quantità di ' + c.name);
        lab.append(name, inp); box.append(lab); inputs.push(inp);
      }
      return box;
    },
    buttons: [{ id: 'ok', label: 'Aggiungi', kind: 'primary' }, { id: 'no', label: 'Annulla', kind: 'plain' }],
  });
  if (r?.id !== 'ok' || !state.snapshot) return;
  const existing = Object.values(state.snapshot.combatants || {}).map((x) => x && x.name);
  const groups = [], entries = [];
  list.forEach(({ c, m }, i) => {
    const e = buildCreatureEntries({ monster: m, name: c.name, hp: '', qty: inputs[i].value, ownerUid: state.myUid, existingNames: existing });
    existing.push(...e.map((x) => x.name));
    entries.push(...e);
    groups.push({ base: c.name || m.name, names: e.map((x) => x.name) });
  });
  try { await state.combatantManager.addMany(entries); } catch { showNotification('Impossibile aggiungere al combattimento.', 'error'); return; }
  revealFog();
  const text = encounterLogText(groups);
  try { await state.session.addLogEvent(addedLog(state.snapshot, text), 'turn'); } catch { /* l'aggiunta è riuscita: il diario non la smentisce */ }
  showNotification(text, 'info');
}

// ── Nota di personaggi e oggetti, elimina nodo ───────────────────────────────────────────────────
async function _editNote(kind, id) {
  const cur = _node()?.[kind]?.[id];
  if (!cur) return;
  const r = await openSheet({
    title: cur.name || 'Nota', field: { label: 'Nota', value: cur.note, maxLength: LIMITS.notes },
    buttons: [{ id: 'ok', label: 'Salva', kind: 'primary' }, { id: 'no', label: 'Annulla', kind: 'plain' }],
  });
  if (r?.id === 'ok' && _node()?.[kind]?.[id]) _write({ [`${kind}/${id}/note`]: String(r.value ?? '').trim().slice(0, LIMITS.notes) });
}

// Anche da Canc/Backspace sulla tela (PlotGraphUI)
export async function confirmDelete(graphId, nodeId) {
  const { graph, store } = PlotGraphUI.context();
  const n = graph?.nodes[nodeId];
  if (!n) return;
  const ok = await askConfirm({ title: 'Eliminare il nodo?', text: `«${n.title || 'Senza titolo'}» e i suoi rami spariscono. Non si può annullare.`, confirmLabel: 'Elimina nodo', danger: true });
  const now = PlotGraphUI.context();
  if (!ok || now.graphId !== graphId || !now.graph?.nodes[nodeId]) return;
  if (_nid === nodeId) _notesDirty = false;
  store.deleteNode(graphId, now.graph, nodeId).catch(_fail);
}

async function _onClick(e) {
  const b = e.target.closest('button[data-act]');
  if (!b || b.disabled) return;
  const id = b.dataset.id, n = _node();
  if (!n) return;
  const nid = _nid;
  switch (b.dataset.act) {
    case 'close': PlotGraphUI.selectNode(null); return;
    case 'here': _store.advance(_gid, nid).catch(_fail); return;
    case 'back': _store.retreat(_gid).catch(_fail); return;
    case 'link': PlotGraphUI.startLink(nid); return;
    case 'delete': confirmDelete(_gid, nid); return;
    case 'encounter': _encounter(); return;
    case 'cadd': {
      const m = monsterByKey(id);
      if (m) _write({ [`creatures/${uid()}`]: { monsterKey: m.key, name: m.name.slice(0, LIMITS.name), count: 1 } });
      q('.pn-cq').value = ''; _renderResults(); q('.pn-cq').focus();
      return;
    }
    case 'cminus': case 'cplus': {
      const c = n.creatures[id];
      if (!c) return;
      const v = Math.min(LIMITS.count, Math.max(1, c.count + (b.dataset.act === 'cplus' ? 1 : -1)));
      if (v !== c.count) _write({ [`creatures/${id}/count`]: v });
      return;
    }
    case 'cbook': { const monsterKey = n.creatures[id]?.monsterKey; if (monsterKey) bestiaryUI().then(whenStill((m) => m.open({ monsterKey }))); return; }
    case 'cdel': _write({ [`creatures/${id}`]: null }); return;
    case 'padd': {
      const name = q('.pn-pname').value.trim().slice(0, LIMITS.name);
      if (name) { _write({ [`people/${uid()}`]: { name, note: '' } }); q('.pn-pname').value = ''; }
      return;
    }
    case 'pnote': _editNote('people', id); return;
    case 'pdel': _write({ [`people/${id}`]: null }); return;
    case 'psheet': {
      const charId = n.people[id]?.charId;
      if (!charId || !_lib?.has(charId) || PlotGraphUI.context().inSession) return;
      PlotGraphUI.close();
      const { openLibrarySheet } = await import('../views/sheet.js');
      openLibrarySheet(charId);
      return;
    }
    case 'iadd': {
      const name = q('.pn-iname').value.trim().slice(0, LIMITS.name);
      if (name) { _write({ [`items/${uid()}`]: { name, note: q('.pn-inote').value.trim().slice(0, LIMITS.notes) } }); q('.pn-iname').value = ''; q('.pn-inote').value = ''; }
      return;
    }
    case 'inote': _editNote('items', id); return;
    case 'idel': _write({ [`items/${id}`]: null }); return;
  }
}

// ── Guscio (una volta) ──────────────────────────────────────────────────────────────────────────
function _build() {
  if (_el?.isConnected) return;
  _el = document.getElementById('plot-node-panel');
  _el.setAttribute('aria-label', 'Nodo');
  _el.innerHTML = `
    <div class="pn-head">
      <select class="select pn-kind" aria-label="Tipo di nodo">${NODE_KINDS.map((k) => `<option value="${k}">${KIND_LABELS[k]}</option>`).join('')}</select>
      ${ib('close', 'close', 'Chiudi il pannello')}
    </div>
    <input class="input pn-title" type="text" maxlength="${LIMITS.title}" placeholder="Titolo del nodo" aria-label="Titolo del nodo" spellcheck="false">
    <div class="pn-path">
      <button type="button" class="btn btn--sm" data-act="here">${icon('crown', { size: 16 })}<span>I giocatori sono qui</span></button>
      <button type="button" class="btn btn--sm btn--ghost" data-act="back">${icon('undo', { size: 16 })}<span>Togli dal percorso</span></button>
    </div>
    <div class="field">
      <label class="pn-notes-lab">Note <small class="pn-status" role="status"></small></label>
      <textarea class="input pn-notes" rows="6" maxlength="${LIMITS.notes}" aria-label="Note del nodo"></textarea>
    </div>
    <section><h3 class="rule-head">Creature</h3>
      <ul class="pn-list pn-creatures"></ul>
      <input class="input pn-cq" type="search" placeholder="Cerca nel bestiario" aria-label="Cerca una creatura nel bestiario" autocomplete="off" spellcheck="false">
      <ul class="pn-results" hidden></ul>
      <button type="button" class="btn btn--primary pn-enc-btn" data-act="encounter" hidden>${icon('sword', { size: 16 })}<span>Aggiungi allo scontro</span></button>
    </section>
    <section><h3 class="rule-head">Personaggi</h3>
      <ul class="pn-list pn-people"></ul>
      <div class="pn-addrow">
        <input class="input pn-pname" type="text" maxlength="${LIMITS.name}" placeholder="Nome" aria-label="Nome del personaggio">
        <button type="button" class="btn btn--sm" data-act="padd">Aggiungi</button>
      </div>
      <select class="select pn-plib" aria-label="Personaggio dalla libreria"></select>
    </section>
    <section><h3 class="rule-head">Oggetti</h3>
      <ul class="pn-list pn-items"></ul>
      <div class="pn-addrow">
        <input class="input pn-iname" type="text" maxlength="${LIMITS.name}" placeholder="Oggetto" aria-label="Nome dell'oggetto">
        <input class="input pn-inote" type="text" maxlength="${LIMITS.notes}" placeholder="Nota" aria-label="Nota dell'oggetto">
        <button type="button" class="btn btn--sm" data-act="iadd">Aggiungi</button>
      </div>
    </section>
    <div class="pn-foot">
      <button type="button" class="btn btn--sm" data-act="link">${icon('arrow-flight', { size: 16 })}<span>Collega a…</span></button>
      <button type="button" class="btn btn--sm btn--danger" data-act="delete">${icon('trash', { size: 16 })}<span>Elimina nodo</span></button>
    </div>`;
  _el.addEventListener('click', _onClick);
  const title = q('.pn-title');
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) title.blur(); });
  title.addEventListener('change', () => {
    const t = title.value.trim().slice(0, LIMITS.title);
    if (t !== _node()?.title) _write({ title: t });
  });
  q('.pn-kind').addEventListener('change', (e) => { if (NODE_KINDS.includes(e.target.value)) _write({ kind: e.target.value }); });
  const notes = q('.pn-notes');
  notes.addEventListener('input', () => {
    _notesDirty = true; _status('');
    clearTimeout(_notesTimer); _notesTimer = setTimeout(_saveNotes, SAVE_DELAY);
  });
  notes.addEventListener('blur', () => { _saveNotes(); if (!_notesDirty) refresh(); });   // senza modifiche, il campo mostra l'ultimo testo remoto
  const cq = q('.pn-cq');
  cq.addEventListener('input', () => {
    _renderResults();
    if (!allMonsters().length) loadMonsterData().then(_renderResults).catch(() => { q('.pn-results').innerHTML = '<li class="pn-none">Impossibile caricare il bestiario.</li>'; });
  });
  cq.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) q('.pn-results .pn-result')?.click(); });
  const enter = (inp, act) => inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) q(`[data-act="${act}"]`).click(); });
  enter(q('.pn-pname'), 'padd'); enter(q('.pn-iname'), 'iadd'); enter(q('.pn-inote'), 'iadd');
  q('.pn-plib').addEventListener('change', (e) => {
    const charId = e.target.value, name = _lib?.get(charId);
    e.target.value = '';
    if (name) _write({ [`people/${uid()}`]: { name, note: '', charId } });
  });
  // Chiusura della pagina o app messa da parte: su iPhone 'beforeunload' non arriva
  const saveNow = () => { if (_notesDirty) _saveNotes(); };
  window.addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });
}

document.addEventListener('dnd:plot-node-select', _onSelect);
