// Editor delle Trame (solo master): tela SVG a schermo intero sopra tutto, nel contenitore statico
// #plot-editor. Dati da PlotGraphStore (plotGraphs/{uid}), logica pura in plotGraph.js. Il pannello
// del nodo (Task 4) ascolta `dnd:plot-node-select` e si monta in #plot-node-panel.
// Nessuna scrittura nel listener: ridisegna e basta, la vista (pan/zoom) è solo locale.
import { state } from '../utils/state.js';
import { icon } from './icons.js';
import { openSheet } from './dialogs.js';
import { PlotGraphStore, isPermissionError, RULE_MSG } from '../data/PlotGraphStore.js';
import { pathStates, nodeSummary, KIND_LABELS, LIMITS, canAddEdge, newNodePosition } from '../logic/plotGraph.js';
import { touchIntent, TOUCH_HOLD_MS } from '../logic/touchGestures.js';
import * as NodePanel from './PlotNodePanel.js';
import * as CombatChrome from './CombatChrome.js';
import { holdInert } from '../utils/inertHold.js';

export const NODE_W = 220;
export const NODE_H = 76;
// La tela è illimitata: niente clampView (pensata per la mappa a bordi fissi), solo lo zoom ha un limite
const Z_MIN = 0.3, Z_MAX = 2.5;

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const clampZ = (z) => Math.min(Z_MAX, Math.max(Z_MIN, z));

// ── Markup puro (usato dall'editor e dal campionario) ─────────────────────────────────────────────

function edgePath(a, b) {
  const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2, x2 = b.x - 3, y2 = b.y + NODE_H / 2;
  const dx = Math.max(60, Math.abs(x2 - x1) / 2);   // all'indietro (ciclo) la curva fa un'ansa invece di tagliare i nodi
  const c1x = x1 + dx, c2x = x2 - dx;
  return { d: `M${x1},${y1} C${c1x},${y1} ${c2x},${y2} ${x2},${y2}`, mx: (x1 + 3 * c1x + 3 * c2x + x2) / 8, my: (y1 + y2) / 2 };
}

// opts: { showPath, showLocked, selectedId, drag: {id,x,y}, link: {from,x,y,to,ok}, handles }
export function renderNodes(svg, graph, states, opts = {}) {
  const { showPath = true, showLocked = true, selectedId = null, drag = null, link = null, handles = true } = opts;
  const pos = (id) => (drag && drag.id === id ? drag : graph.nodes[id]);
  const hidden = (id) => !showLocked && showPath && states.nodes[id] === 'locked';   // senza percorso non c'è nulla di "non scoperto"
  let s = '<defs><pattern id="pg-dots" width="28" height="28" patternUnits="userSpaceOnUse"><circle class="pg-dot-bg" cx="2" cy="2" r="1.4"/></pattern>';
  for (const k of ['', '-taken', '-next']) {
    s += `<marker id="pg-arrow${k}" viewBox="0 0 10 10" refX="8" refY="5" markerUnits="userSpaceOnUse" markerWidth="11" markerHeight="11" orient="auto"><path class="pg-arrow${k}" d="M0,1 L10,5 L0,9 z"/></marker>`;
  }
  s += '</defs><rect class="pg-bg" x="-1000000" y="-1000000" width="2000000" height="2000000" fill="url(#pg-dots)"/><g class="pg-edges">';
  const labels = [];
  for (const [id, e] of Object.entries(graph.edges)) {
    if (hidden(e.from) || hidden(e.to)) continue;
    const st = showPath ? states.edges[id] : '';
    const { d, mx, my } = edgePath(pos(e.from), pos(e.to));
    const mk = st === 'taken' ? '-taken' : st === 'next' ? '-next' : '';
    s += `<g class="pg-edge ${st}" data-edge="${esc(id)}"><path class="pg-edge-hit" d="${d}"/><path class="pg-edge-line" d="${d}" marker-end="url(#pg-arrow${mk})"/></g>`;
    if (e.label) labels.push(`<text class="pg-elabel ${st}" x="${mx}" y="${my - 7}" text-anchor="middle">${esc(clip(e.label, LIMITS.label))}</text>`);
  }
  if (link) {
    const a = pos(link.from);
    if (a) s += `<path class="pg-link-ghost" d="${edgePath(a, { x: link.x + 3, y: link.y - NODE_H / 2 }).d}"/>`;
  }
  s += '</g><g class="pg-labels">' + labels.join('') + '</g><g class="pg-nodes">';
  for (const [id, n] of Object.entries(graph.nodes)) {
    if (hidden(id)) continue;
    const st = showPath ? states.nodes[id] : '';
    const p = pos(id);
    const kind = KIND_LABELS[n.kind] || KIND_LABELS.other;
    const secret = st === 'locked';
    const title = secret ? '???' : n.title || 'Senza titolo';
    const sum = secret ? '' : nodeSummary(n);
    const cls = ['pg-node', st, id === selectedId ? 'sel' : '', n.title ? '' : 'untitled',
      link && link.to === id ? (link.ok ? 'link-ok' : 'link-no') : ''].filter(Boolean).join(' ');
    s += `<g class="${cls}" data-id="${esc(id)}" transform="translate(${p.x},${p.y})" tabindex="0" role="button" aria-label="${esc(kind + ': ' + title)}">`;
    if (st === 'current') s += `<rect class="pg-halo" x="-7" y="-7" width="${NODE_W + 14}" height="${NODE_H + 14}" rx="15"/>`;
    if (id === selectedId) s += `<rect class="pg-ring" x="-5" y="-5" width="${NODE_W + 10}" height="${NODE_H + 10}" rx="13"/>`;
    s += `<rect class="pg-box" width="${NODE_W}" height="${NODE_H}" rx="9"/><rect class="pg-inner" x="4" y="4" width="${NODE_W - 8}" height="${NODE_H - 8}" rx="6"/>`;
    s += `<text class="pg-kind" x="16" y="23">${esc(kind)}${st === 'current' ? ' · siete qui' : ''}</text>`;
    s += `<text class="pg-title" x="16" y="${sum ? 45 : 50}">${esc(clip(title, 24))}</text>`;
    if (sum) s += `<text class="pg-sum" x="16" y="63">${esc(clip(sum, 38))}</text>`;
    if (st === 'taken' || st === 'current') s += `<circle class="pg-pin" cx="${NODE_W - 16}" cy="18" r="${st === 'current' ? 6 : 4}"/>`;
    if (handles) s += `<circle class="pg-handle" data-handle="1" cx="${NODE_W}" cy="${NODE_H / 2}" r="8"><title>Trascina su un altro nodo per creare un ramo</title></circle>`;
    if (!secret && n.title.length > 24) s += `<title>${esc(n.title)}</title>`;
    s += '</g>';
  }
  svg.innerHTML = s + '</g>';
}

// Guscio dell'editor (costruito una volta, mai ricreato)
export function shellMarkup() {
  const ib = (cls, ico, label) => `<button type="button" class="btn btn--ghost btn--icon ${cls}" aria-label="${label}" title="${label}">${icon(ico, { size: 18 })}</button>`;
  return `
  <header class="pg-bar rule-double">
    <input class="pg-title-input" type="text" maxlength="${LIMITS.title}" aria-label="Titolo della trama" placeholder="Trama senza titolo" spellcheck="false">
    <button type="button" class="btn btn--sm pg-add">${icon('plus', { size: 16 })}<span>Nodo</span></button>
    <div class="pg-toggles">
      <label class="pg-check"><input type="checkbox" class="pg-show-path" checked> Percorso</label>
      <label class="pg-check"><input type="checkbox" class="pg-show-locked" checked> Rami non scoperti</label>
    </div>
    <div class="pg-zoom">${ib('pg-zoom-out', 'zoom-out', 'Riduci')}${ib('pg-zoom-in', 'zoom-in', 'Ingrandisci')}${ib('pg-fit', 'zoom-reset', 'Adatta alla vista')}</div>
    ${ib('pg-close', 'close', 'Chiudi la trama')}
  </header>
  <div class="pg-stage">
    <svg class="pg-svg" xmlns="http://www.w3.org/2000/svg"></svg>
    <p class="pg-empty" hidden>Trama vuota: doppio clic sulla tela o «Nodo» per cominciare.</p>
    <div class="pg-legend" aria-hidden="true"><span><i class="l-taken"></i>strada presa</span><span><i class="l-next"></i>scelte possibili ora</span><span><i class="l-locked"></i>non ancora scoperto</span></div>
    <p class="pg-msg" role="status" hidden></p>
    <aside class="pg-panel" id="plot-node-panel" hidden></aside>
  </div>`;
}

// ── Editor ────────────────────────────────────────────────────────────────────────────────────────

let _root = null, _svg = null;
let _store = null, _unsub = null;
let _graphId = null, _graph = null, _inSession = false;
let _selected = null, _showPath = true, _showLocked = true;
let _view = { x: 0, y: 0, z: 1 }, _fitted = false;
let _p = null, _drag = null, _link = null, _pinch = null;
let _pick = null;   // "Collega a…": nodo di partenza in attesa del tocco sul nodo di arrivo
const _touches = new Map();
let _raf = 0, _msgTimer = 0, _opener = null, _homeRelease = null;

export function isOpen() { return !!_graphId; }
// Per il pannello del nodo (Task 4): stato corrente in sola lettura
export function context() { return { graphId: _graphId, graph: _graph, store: _store, inSession: _inSession, selectedId: _selected }; }
export function selectNode(id) { _select(id); }

// "Collega a…" (per il touch, dove la maniglia non c'è): il prossimo tocco su un nodo crea il ramo
export function startLink(fromId) {
  if (!_graph?.nodes[fromId]) return;
  _pick = fromId;
  _root.dataset.pick = 'on';   // su telefono il foglio del pannello coprirebbe i nodi di arrivo
  _msg('Tocca il nodo di arrivo (Esc o un tocco sulla tela per annullare).', true);
}
function _endPick() { _pick = null; delete _root.dataset.pick; _msg(''); }

export function open(graphId, { inSession = false } = {}) {
  if (_graphId) close();
  _build();
  _graphId = graphId;
  _inSession = !!inSession;
  _graph = null; _selected = null; _fitted = false;
  _root.hidden = false;
  _root.setAttribute('aria-label', 'Trama');
  _opener = document.activeElement;
  const home = document.getElementById('view-home');
  if (!_inSession && home) _homeRelease = holdInert(home);
  _root.querySelector('.pg-close').focus();
  CombatChrome.set({ plotOpen: true, menuOpen: false });   // la mappa sotto diventa inert e non riceve scorciatoie
  _msg('');
  _sync();
  _store = new PlotGraphStore(state.db, state.session.currentUid);
  _unsub = _store.listen(graphId, _onGraph, (err) => _msg(isPermissionError(err) ? RULE_MSG : 'Impossibile leggere la trama.', true));
  document.addEventListener('keydown', _onKey);
  window.addEventListener('resize', _applyView);
  _applyView();
}

export function close() {
  if (!_graphId) return;
  const id = _graphId;
  _unsub?.(); _unsub = null;
  cancelAnimationFrame(_raf); _raf = 0;
  document.removeEventListener('keydown', _onKey);
  window.removeEventListener('resize', _applyView);
  _graphId = null; _graph = null; _store = null; _p = _drag = _link = _pinch = _pick = null; _touches.clear();
  _root.hidden = true;
  _homeRelease?.(); _homeRelease = null;
  if (_opener?.isConnected) _opener.focus();
  _opener = null;
  CombatChrome.set({ plotOpen: false });
  delete _root.dataset.pick;
  _svg.replaceChildren();
  _emitSelect(id, null);
}

function _build() {
  if (_root) return;
  _root = document.getElementById('plot-editor');
  _root.setAttribute('role', 'dialog'); _root.setAttribute('aria-modal', 'true');
  _root.innerHTML = shellMarkup();
  _svg = _root.querySelector('.pg-svg');
  const q = (c) => _root.querySelector(c);
  q('.pg-close').addEventListener('click', close);
  q('.pg-add').addEventListener('click', () => {
    const c = _toWorldCenter();
    _addNode(newNodePosition(_graph, _selected, { x: c.x - NODE_W / 2, y: c.y - NODE_H / 2 }));
  });
  q('.pg-show-path').addEventListener('change', (e) => { _showPath = e.target.checked; _root.dataset.path = _showPath ? 'on' : 'off'; _render(); });
  q('.pg-show-locked').addEventListener('change', (e) => { _showLocked = e.target.checked; _render(); });
  q('.pg-zoom-in').addEventListener('click', () => _zoomCenter(1.25));
  q('.pg-zoom-out').addEventListener('click', () => _zoomCenter(1 / 1.25));
  q('.pg-fit').addEventListener('click', _fit);
  const title = q('.pg-title-input');
  title.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) title.blur();
    if (e.key === 'Escape') { e.stopPropagation(); title.value = _graph?.title ?? ''; title.blur(); }
  });
  title.addEventListener('change', () => {
    const t = title.value.trim();
    if (!_graph || !t) { title.value = _graph?.title ?? ''; return; }
    if (t !== _graph.title) _store.rename(_graphId, t).catch(_fail);
  });
  _svg.addEventListener('pointerdown', _onDown);
  _svg.addEventListener('pointermove', _onMove);
  _svg.addEventListener('pointerup', (e) => _onUp(e, false));
  _svg.addEventListener('pointercancel', (e) => _onUp(e, true));
  _svg.addEventListener('dblclick', _onDblClick);
  _svg.addEventListener('wheel', _onWheel, { passive: false });
  _svg.addEventListener('keydown', (e) => {
    const g = e.target.closest?.('.pg-node');
    if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); _select(g.dataset.id); }
  });
}

function _onGraph(graph) {
  if (!_graphId) return;
  if (!graph) { _graph = null; _p = _drag = _link = _pick = null; _svg.replaceChildren(); _select(null); _msg('Questa trama non esiste più.', true); _sync(); return; }
  _graph = graph;
  if (_selected && !graph.nodes[_selected]) _select(null);
  if (_drag && !graph.nodes[_drag.id]) { _drag = null; _p = null; }
  if (_pick && !graph.nodes[_pick]) _endPick();
  if (!_fitted) { _fitted = true; _fit(); }
  _sync();
  _render();
  NodePanel.refresh();
}

// Controlli che dipendono dai dati (mai il titolo mentre lo si scrive)
function _sync() {
  const title = _root.querySelector('.pg-title-input');
  if (document.activeElement !== title) title.value = _graph?.title ?? '';
  if (_graph?.title) _root.setAttribute('aria-label', _graph.title);
  const full = _graph && Object.keys(_graph.nodes).length >= LIMITS.nodes;
  const add = _root.querySelector('.pg-add');
  add.disabled = !_graph || full;
  add.title = full ? `Al massimo ${LIMITS.nodes} nodi per trama.` : 'Nuovo nodo (anche: doppio clic sulla tela)';
  _root.querySelector('.pg-empty').hidden = !_graph || Object.keys(_graph.nodes).length > 0;
  _root.dataset.path = _showPath ? 'on' : 'off';
}

function _render() {
  cancelAnimationFrame(_raf); _raf = 0;
  if (!_graph) return;
  const focused = document.activeElement?.closest?.('.pg-node')?.dataset.id;   // il ridisegno non toglie il fuoco da tastiera
  renderNodes(_svg, _graph, pathStates(_graph), { showPath: _showPath, showLocked: _showLocked, selectedId: _selected, drag: _drag, link: _link });
  if (focused) _svg.querySelector(`.pg-node[data-id="${CSS.escape(focused)}"]`)?.focus();
}
function _schedule() { if (!_raf) _raf = requestAnimationFrame(_render); }

function _select(id) {
  if (_selected === id) return;
  _selected = id;
  _emitSelect(_graphId, id);   // il pannello si apre qui, in modo sincrono: la sua altezza è già nota
  if (id) _revealAbovePanel(id);
  _render();
}

// Telefono: il pannello è un foglio dal basso; il nodo scelto va nella striscia visibile sopra
function _revealAbovePanel(id) {
  const n = _graph?.nodes[id], panel = _root.querySelector('.pg-panel');
  if (!n || panel.hidden || _root.clientWidth > 760) return;
  const w = _svg.clientWidth, strip = _svg.clientHeight - panel.offsetHeight;
  if (strip <= 0) return;
  const z = Math.max(_view.z, 0.8);   // dopo "Adatta" su telefono il cartiglio sarebbe illeggibile
  const top = (n.y - _view.y) * z, left = (n.x - _view.x) * z;
  if (z === _view.z && top >= 8 && top + NODE_H * z <= strip - 8 && left >= 0 && left + NODE_W * z <= w) return;
  _view = { z, x: n.x + NODE_W / 2 - w / z / 2, y: n.y + NODE_H / 2 - strip / z / 2 };
  _applyView();
}
function _emitSelect(graphId, nodeId) {
  document.dispatchEvent(new CustomEvent('dnd:plot-node-select', { detail: { graphId, nodeId } }));
}

function _msg(text, sticky = false) {
  const el = _root.querySelector('.pg-msg');
  clearTimeout(_msgTimer);
  el.textContent = text;
  el.hidden = !text;
  if (text && !sticky) _msgTimer = setTimeout(() => { el.hidden = true; }, 4000);
}
function _fail(err) {
  console.error('[Trame]', err);
  _msg(isPermissionError(err) ? RULE_MSG : err?.message || 'Salvataggio non riuscito.', isPermissionError(err));
}

async function _addNode(at) {
  if (!_graph) return;
  if (Object.keys(_graph.nodes).length >= LIMITS.nodes) { _msg(`Al massimo ${LIMITS.nodes} nodi per trama.`); return; }
  const gid = _graphId;
  const kind = Object.keys(_graph.nodes).length ? 'place' : 'start';
  try {
    const id = await _store.addNode(gid, { x: Math.round(at.x), y: Math.round(at.y), kind, title: '' });
    if (_graphId === gid) _select(id);
  } catch (err) { _fail(err); }
}

async function _editEdge(edgeId) {
  const gid = _graphId, e = _graph?.edges[edgeId];
  if (!e) return;
  const name = (id) => _graph.nodes[id]?.title || 'Senza titolo';
  const r = await openSheet({
    title: 'Ramo',
    text: `${name(e.from)} → ${name(e.to)}`,
    field: { label: 'Etichetta', value: e.label, maxLength: LIMITS.label, placeholder: 'es. combattono' },
    buttons: [{ id: 'ok', label: 'Salva', kind: 'primary' }, { id: 'del', label: 'Elimina ramo', kind: 'danger', icon: 'trash' }, { id: 'no', label: 'Annulla', kind: 'plain' }],
  });
  if (!r || _graphId !== gid || !_graph?.edges[edgeId]) return;   // chiuso o ramo eliminato nel frattempo
  try {
    if (r.id === 'del') await _store.deleteEdge(gid, edgeId);
    else {
      const label = String(r.value ?? '').trim().slice(0, LIMITS.label);
      if (label !== e.label) await _store.updateEdge(gid, edgeId, { label });
    }
  } catch (err) { _fail(err); }
}

function _onKey(e) {
  if (e.defaultPrevented || state.ui?.bestiaryOpen || document.querySelector('.sheet-dialog')) return;
  const field = e.target?.closest?.('input, textarea, select, [contenteditable]');
  const onCanvas = e.target === document.body || e.target === document || _svg.contains(e.target);
  if ((e.key === 'Delete' || e.key === 'Backspace') && onCanvas && _selected) {
    e.preventDefault();
    NodePanel.confirmDelete(_graphId, _selected);
    return;
  }
  if (e.key !== 'Escape') return;
  // L'Esc è dell'editor: non deve arrivare alla mappa o ai menu che stanno sotto
  e.preventDefault(); e.stopPropagation();
  if (field && _root.contains(field)) { field.blur(); return; }   // esce dal campo (le note si salvano), il pannello resta
  if (_pick) { _endPick(); return; }
  if (_link || _drag) { _p = _drag = _link = null; _render(); return; }
  if (_selected) _select(null);   // chiude il pannello del nodo
  else close();
}

// ── Vista: viewBox = finestra sul mondo; pan e zoom non ridisegnano ──────────────────────────────

function _applyView() {
  if (!_svg) return;
  const w = _svg.clientWidth || 1, h = _svg.clientHeight || 1;
  _svg.setAttribute('viewBox', `${_view.x} ${_view.y} ${w / _view.z} ${h / _view.z}`);
}
function _toWorld(cx, cy) {
  const r = _svg.getBoundingClientRect();
  return { x: _view.x + (cx - r.left) / _view.z, y: _view.y + (cy - r.top) / _view.z };
}
function _toWorldCenter() {
  const r = _svg.getBoundingClientRect();
  return _toWorld(r.left + r.width / 2, r.top + r.height / 2);
}
// Il punto del mondo (wx, wy) resta sotto il punto dello schermo (cx, cy)
function _zoomAt(z, wx, wy, cx, cy) {
  const r = _svg.getBoundingClientRect();
  _view = { z, x: wx - (cx - r.left) / z, y: wy - (cy - r.top) / z };
  _applyView();
}
function _zoomCenter(f) {
  const r = _svg.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const w = _toWorld(cx, cy);
  _zoomAt(clampZ(_view.z * f), w.x, w.y, cx, cy);
}
function _fit() {
  const ns = _graph ? Object.values(_graph.nodes) : [];
  const w = _svg.clientWidth || 800, h = _svg.clientHeight || 600;
  if (!ns.length) { _view = { z: 1, x: -w / 2, y: -h / 2 }; _applyView(); return; }
  const x0 = Math.min(...ns.map((n) => n.x)), y0 = Math.min(...ns.map((n) => n.y));
  const x1 = Math.max(...ns.map((n) => n.x)) + NODE_W, y1 = Math.max(...ns.map((n) => n.y)) + NODE_H;
  const pad = 48;
  const z = clampZ(Math.min(1.2, w / (x1 - x0 + 2 * pad), h / (y1 - y0 + 2 * pad)));
  _view = { z, x: (x0 + x1) / 2 - w / z / 2, y: (y0 + y1) / 2 - h / z / 2 };
  _applyView();
}

function _onWheel(e) {
  e.preventDefault();
  const w = _toWorld(e.clientX, e.clientY);
  _zoomAt(clampZ(_view.z * Math.exp(-e.deltaY * 0.0015)), w.x, w.y, e.clientX, e.clientY);
}

function _onDblClick(e) {
  // Con la cattura del puntatore sull'<svg> il bersaglio del dblclick è l'svg: si guarda cosa c'è davvero sotto
  if (document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.pg-node, [data-edge]')) return;
  const w = _toWorld(e.clientX, e.clientY);
  _addNode({ x: w.x - NODE_W / 2, y: w.y - NODE_H / 2 });
}

// ── Puntatore: clic, trascinamenti, ramo dalla maniglia, due dita ────────────────────────────────

function _pinchStart() {
  const [a, b] = [..._touches.values()];
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  _pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: _view.z, anchor: _toWorld(mid.x, mid.y) };
}
function _pinchMove() {
  const [a, b] = [..._touches.values()];
  const z = clampZ(_pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / _pinch.dist);
  _zoomAt(z, _pinch.anchor.x, _pinch.anchor.y, (a.x + b.x) / 2, (a.y + b.y) / 2);
}

function _onDown(e) {
  if (!_graph || e.button > 0) return;
  if (e.pointerType === 'touch') {
    _touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    _svg.setPointerCapture(e.pointerId);
    if (_touches.size === 2) {   // secondo dito: il gesto vince, il primo non lascia segni
      const hadEdit = _drag || _link;
      _p = _drag = _link = null;
      if (hadEdit) _render();
      _pinchStart();
      return;
    }
    if (_touches.size > 2) return;
  }
  const t = e.target;
  const node = t.closest?.('.pg-node');
  const handle = e.pointerType !== 'touch' && t.closest?.('[data-handle]');
  const edge = t.closest?.('[data-edge]');
  _svg.setPointerCapture(e.pointerId);
  _p = {
    id: e.pointerId, touch: e.pointerType === 'touch', x0: e.clientX, y0: e.clientY, t0: performance.now(),
    kind: handle ? 'link' : node ? 'node' : edge ? 'edge' : 'bg',
    nodeId: node?.dataset.id ?? null, edgeId: edge?.dataset.edge ?? null, view0: { ..._view }, mode: null,
  };
}

function _onMove(e) {
  if (e.pointerType === 'touch' && _touches.has(e.pointerId)) {
    _touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (_pinch) { _pinchMove(); return; }
  }
  if (!_p || e.pointerId !== _p.id) return;
  const dx = e.clientX - _p.x0, dy = e.clientY - _p.y0;
  if (!_p.mode) {
    const moved = Math.hypot(dx, dy);
    if (_p.kind === 'link') _p.mode = 'link';
    else if (_p.touch) {
      // Su touch il nodo si sposta solo dopo una breve pressione; altrimenti il dito sposta la vista
      const elapsed = performance.now() - _p.t0;
      if (touchIntent({ pointers: 1, elapsedMs: elapsed, movedPx: moved }) === 'wait') return;
      _p.mode = _p.kind === 'node' && elapsed >= TOUCH_HOLD_MS ? 'move' : 'pan';
    } else {
      if (moved < 4) return;
      _p.mode = _p.kind === 'node' ? 'move' : 'pan';
    }
  }
  if (_p.mode === 'pan') {
    _view = { ..._p.view0, x: _p.view0.x - dx / _view.z, y: _p.view0.y - dy / _view.z };
    _applyView();
  } else if (_p.mode === 'move') {
    const n = _graph.nodes[_p.nodeId];
    if (!n) return;
    _drag = { id: _p.nodeId, x: n.x + dx / _view.z, y: n.y + dy / _view.z };
    _schedule();
  } else if (_p.mode === 'link') {
    const w = _toWorld(e.clientX, e.clientY);
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.pg-node')?.dataset.id ?? null;
    const to = over && over !== _p.nodeId ? over : null;
    _link = { from: _p.nodeId, x: w.x, y: w.y, to, ok: !!to && canAddEdge(_graph, _p.nodeId, to).ok };
    _schedule();
  }
}

function _onUp(e, cancelled) {
  if (e.pointerType === 'touch') {
    _touches.delete(e.pointerId);
    if (_pinch) { if (_touches.size < 2) _pinch = null; return; }
  }
  if (!_p || e.pointerId !== _p.id) return;
  const p = _p, drag = _drag, link = _link;
  _p = _drag = _link = null;
  if (cancelled) { if (drag || link) _render(); return; }
  if (!p.mode) {
    if (_pick) {
      const from = _pick, to = p.kind === 'node' || p.kind === 'link' ? p.nodeId : null;
      _endPick();
      if (!to || to === from) return;   // tocco sulla tela o sullo stesso nodo: annulla
      const check = canAddEdge(_graph, from, to);
      if (!check.ok) { _msg(check.reason); return; }
      _store.addEdge(_graphId, { from, to, label: '' }, _graph).catch(_fail);
      return;
    }
    if (p.kind === 'node' || p.kind === 'link') _select(p.nodeId);
    else if (p.kind === 'edge') _editEdge(p.edgeId);
    else _select(null);
    return;
  }
  if (p.mode === 'move' && drag) {
    // update() applica subito in locale e il listener ridisegna nella posizione nuova: nessun salto indietro
    _store.moveNode(_graphId, drag.id, Math.round(drag.x), Math.round(drag.y)).catch(_fail);
  } else if (p.mode === 'link' && link?.to) {
    _store.addEdge(_graphId, { from: link.from, to: link.to, label: '' }, _graph).catch(_fail);
  }
  _render();
}
