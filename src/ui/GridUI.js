import { icon, iconPath } from './icons.js';
import { footprintOf, squareDistance, fmtM, validTemplate, CELL, PAD } from '../logic/gridMath.js';
import { areaLabel, areaAuthor } from '../logic/areas.js';
import { num, attr, safeImageUrl } from '../utils/sanitize.js';
import { readBuild, solidCells, hardCells, cellUpdates, PASSABLE_PROPS, WALL_TINTS, PROP_COLORS, autoTorches } from '../logic/mapBuild.js';
import { areaCells, areaOutline, areaGeometryTo, idsInCells, reachCells, spacePass, tokenViews, tokenMark, labelRoom, trajectoryArrows, doorVertical } from '../logic/mapScene.js';
import { combatantView, healthHintText, hpBarSegments } from '../logic/visibility.js';
import { captureFocusState, restoreFocusState, keepInView } from '../utils/domPreserve.js';
import { inkFor } from '../logic/dice.js';
import { pinchView, clampView, touchIntent, TOUCH_HOLD_MS, scrollThumb, panFromThumb, zoomAround, wheelZoomFactor, tapSlop } from '../logic/touchGestures.js';
import { effectColor } from '../logic/effects.js';
import { activeConditions, moveOf } from '../logic/conditions.js';
import { isDead } from '../logic/combatantRules.js';
import { actionIconSvg } from '../utils/actionIcons.js';
import { terrainPainter } from '../utils/lazy.js';
// Griglia quadrata. 1 cella = 1 m. Dimensioni guidate da gridConfig.
// Zoom via viewBox: _zoom scala il viewBox, _panX/_panY traslano l'origine.
// Distanza a diagonali alternate (variante DMG 5-10-5: la 1ª diagonale costa 1,
// la 2ª costa 2, ...), misurata bordo-a-bordo tra footprint.

export { footprintOf, squareDistance } from '../logic/gridMath.js';

// ─── Stato zoom e pan ─────────────────────────────────────────────────────────
let _zoom     = 1;
let _panX     = 0;
let _panY     = 0;
let _panStart = null;   // { x, y, px, py, moved } durante un drag
let _totalW   = 0;      // dimensioni totali viewBox in coordinate SVG
let _totalH   = 0;

// Gesti a più dita (solo touch). _zoom/_panX/_panY restano l'unica fonte di verità: il viewBox
// dell'SVG si scrive sempre da lì (renderGrid e _applyViewBox), mai il contrario.
const _touch = new Map();      // pointerId → { x, y } (client px) dei soli puntatori touch su #grid-container
let _gesture = null;           // { startView, dist0, anchor, mid0, svgPerPx, raf } durante un pizzico/due dita
let _gestureClickUntil = 0;    // il click che segue un gesto, entro questo istante, va ignorato
let _pendingTool = null;       // { id, cell, x, y, t0, timer } primo dito in attesa (strumenti che lasciano segni)

// ─── Superficie e scena ───────────────────────────────────────────────────────
// La superficie è chi disegna la mappa sotto il puntatore: null = l'SVG. La 3D dà la sua:
// { cellFromPoint(x,y): {col,row,tokenId?}|null, gridFromPoint(x,y): {col,row}|null, pointFromGrid(col,row): {x,y} }
// con x,y in coordinate client. Zoom, spostamento e gesti della sua vista sono affar suo (vedi getView/setView).
let _surface = null;
let _scene = null;                  // dati dell'ultimo renderGrid
const NO_HOVER = { cell: null, name: null, move: null, template: null, draw: null };
let _hover = { ...NO_HOVER, shape: null };
let _hoverKey = JSON.stringify(_hover);
let _rendering = false;             // dentro renderGrid: un solo avviso, alla fine
const _sceneListeners = new Set();

export function setSurface(s) {
  _surface = s || null;
  if (!s) refreshGround();
  _renderCursorOverlay();
  _updateScrollbars();
}
export function getScene() { return _scene && { ..._scene, hover: _hover, ground: _ground && { canvas: _ground.canvas, version: _groundVersion } }; }
export function onSceneChange(fn) { _sceneListeners.add(fn); return () => _sceneListeners.delete(fn); }
export function getView() { return { zoom: _zoom, panX: _panX, panY: _panY }; }
export function setView(v) {
  ({ zoom: _zoom, panX: _panX, panY: _panY } = clampView(v, _totalW, _totalH));
  _applyViewBox();
}
// Chiude pennellata/forma in corso e toglie le anteprime (es. prima di cambiare vista)
export function endStroke() {
  _clearPendingTool();
  _stopPaint();
  _hoverCell = null;
  _markCell(null);
  _clearHover();
}

const _emitScene = () => _sceneListeners.forEach(fn => fn());

function _setHover(patch) {
  _hover = { ..._hover, ...patch };
  _drawHover();
  const key = JSON.stringify(_hover);
  if (key === _hoverKey) return;
  _hoverKey = key;
  if (!_rendering) _emitScene();
}
const _clearHover = () => _setHover(NO_HOVER);

// ─── Testi leggibili ─────────────────────────────────────────────────────────
// I testi della mappa si misurano in caselle: con tutta la mappa in vista diventerebbero di 4–8px. --px dice a grid.css
// quante unità fanno un pixel dello schermo, così non scendono sotto gli 11px veri; segue lo zoom e la finestra.
let _area = null;   // { w, h } del contenitore, dal ResizeObserver
const _unit = () => (_area?.w && _area?.h ? Math.max(_totalW / _area.w, _totalH / _area.h) / _zoom : 1);
function _setUnit() { _svg?.style.setProperty('--px', _unit().toFixed(3)); }
// Larghezza massima di una scritta in caselle → grandezza massima del carattere (.66em = una lettera media)
const _fit = (cells, text) => `style="--fit:${(cells * CELL / (text.length * 0.66)).toFixed(1)}px"`;

function _viewBoxAttr() {
  return `${_panX.toFixed(2)} ${_panY.toFixed(2)} ${(_totalW / _zoom).toFixed(2)} ${(_totalH / _zoom).toFixed(2)}`;
}

// Aggiorna il viewBox dell'SVG esistente da _zoom/_panX/_panY senza ricostruirlo.
function _applyViewBox() {
  const svg = document.getElementById('grid-container')?.querySelector('svg');
  if (!svg) return;
  svg.setAttribute('viewBox', _viewBoxAttr());
  _setUnit();
  _renderCursorOverlay();
  _updateScrollbars();
}

// ─── Barre di scorrimento (solo con zoom > 1) ────────────────────────────────
// Come il layer dei cursori sono fratelli di #grid-container (il disegno non le tocca) e si
// allineano ai suoi bordi a ogni aggiornamento. Leggono e scrivono solo _panX/_panY: nessun altro stato.
const SCROLL_BAR = 12;   // spessore in px
let _scrollBars = null;  // { h, v } — ciascuno { track, thumb }
let _scrollDrag = null;  // { axis, id, start, frac, len }
let _wheelTimer = 0;

function _ensureScrollbars(container) {
  if (_scrollBars && _scrollBars.h.track.isConnected) return _scrollBars;
  const make = (axis) => {
    const track = document.createElement('div');
    track.className = `grid-scroll grid-scroll--${axis}`;
    track.hidden = true;
    const thumb = document.createElement('div');
    thumb.className = 'grid-scroll-thumb';
    track.append(thumb);
    container.insertAdjacentElement('afterend', track);
    _bindScrollbar(axis, track, thumb);
    return { track, thumb };
  };
  _scrollBars = { h: make('h'), v: make('v') };
  if (typeof ResizeObserver === 'function') new ResizeObserver(([e]) => { _area = { w: e.contentRect.width, h: e.contentRect.height }; _setUnit(); _updateScrollbars(); _renderCursorOverlay(); }).observe(container);   // l'SVG resta: il ridisegno non riallinea più i cursori
  return _scrollBars;
}

function _setPan(axis, frac) {
  if (axis === 'h') _panX = panFromThumb(frac, _totalW, _zoom);
  else              _panY = panFromThumb(frac, _totalH, _zoom);
}

function _bindScrollbar(axis, track, thumb) {
  const pos = (e) => (axis === 'h' ? e.clientX : e.clientY);
  thumb.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const len = axis === 'h' ? track.clientWidth : track.clientHeight;
    const cur = scrollThumb(axis === 'h' ? _panX : _panY, axis === 'h' ? _totalW : _totalH, _zoom);
    _scrollDrag = { axis, id: e.pointerId, start: pos(e), frac: cur.start, len: len || 1 };
    thumb.setPointerCapture(e.pointerId);
    thumb.classList.add('dragging');
  });
  thumb.addEventListener('pointermove', (e) => {
    if (!_scrollDrag || _scrollDrag.id !== e.pointerId) return;
    _setPan(axis, _scrollDrag.frac + (pos(e) - _scrollDrag.start) / _scrollDrag.len);
    _applyViewBox();
  });
  const end = (e) => {
    if (!_scrollDrag || _scrollDrag.id !== e.pointerId) return;
    _scrollDrag = null;
    thumb.classList.remove('dragging');
    _reRenderCallback?.();   // un ridisegno completo al rilascio, come il trascinamento della mappa
  };
  thumb.addEventListener('pointerup', end);
  thumb.addEventListener('pointercancel', end);
  // Clic sulla corsa (fuori dal cursore): si sposta di una schermata verso il clic
  track.addEventListener('pointerdown', (e) => {
    if (e.target !== track) return;
    e.preventDefault();
    const r = track.getBoundingClientRect();
    const at = axis === 'h' ? (e.clientX - r.left) / (r.width || 1) : (e.clientY - r.top) / (r.height || 1);
    const cur = scrollThumb(axis === 'h' ? _panX : _panY, axis === 'h' ? _totalW : _totalH, _zoom);
    _setPan(axis, at < cur.start ? cur.start - cur.size : cur.start + cur.size);
    _reRenderCallback?.();
  });
}

function _updateScrollbars() {
  const container = document.getElementById('grid-container');
  if (!container || !container.querySelector('svg')) return;
  const bars = _ensureScrollbars(container);
  const on = !_surface && _zoom > 1.001 && _totalW > 0 && _totalH > 0;
  container.parentElement?.classList.toggle('grid-zoomed', on);
  bars.h.track.hidden = !on;
  bars.v.track.hidden = !on;
  if (!on) return;
  const { offsetTop: t, offsetLeft: l, offsetWidth: w, offsetHeight: hgt } = container;
  Object.assign(bars.h.track.style, { left: `${l}px`, top: `${t + hgt - SCROLL_BAR}px`, width: `${Math.max(0, w - SCROLL_BAR)}px`, height: `${SCROLL_BAR}px` });
  Object.assign(bars.v.track.style, { left: `${l + w - SCROLL_BAR}px`, top: `${t}px`, width: `${SCROLL_BAR}px`, height: `${Math.max(0, hgt - SCROLL_BAR)}px` });
  const sh = scrollThumb(_panX, _totalW, _zoom);
  const sv = scrollThumb(_panY, _totalH, _zoom);
  Object.assign(bars.h.thumb.style, { left: `${sh.start * 100}%`, width: `${sh.size * 100}%`, top: '', height: '' });
  Object.assign(bars.v.thumb.style, { top: `${sv.start * 100}%`, height: `${sv.size * 100}%`, left: '', width: '' });
}

// true se il click appena arrivato è la coda di un gesto a due dita (si consuma: vale una volta)
function _consumeGestureClick() {
  if (Date.now() < _gestureClickUntil) { _gestureClickUntil = 0; return true; }
  return false;
}

// ─── Disegno muri / colore con drag (tieni premuto LMB) ──────────────────────
// Le listener stanno sul container (persiste tra i re-render); leggono _ctx,
// il contesto dell'ultimo render, aggiornato a ogni renderGrid. Muri (master-
// only) e colore (chiunque) sono mutuamente esclusivi, quindi condividono lo
// stesso tracking del drag — solo _paintMode cambia cosa viene scritto.
let _ctx               = null;
let _paintBound        = false;
let _painting          = false;
let _paintMode         = null;  // 'build' | 'color', deciso al pointerdown
let _paintColorValue   = null;  // usato da _paintMode === 'color' (hex o null = gomma)
let _paintedThisStroke = null;
let _strokeBrush      = null;  // usato da _paintMode === 'build': il pennello della passata in corso
let _buildStrokeChanges = null; // { [path]: { before, after } } — la pennellata di Costruisci, per l'annulla
let _colorStrokeChanges = null; // { [cellKey]: { before, after } } — solo modalità colore, per l'undo/redo
let _lastPointerType = 'mouse';   // touch/pen: niente evidenziazione sotto il dito (gli eventi mouse emulati non hanno mouseleave)
let _hoverCell = null;   // ultima cella sotto il mouse (null se fuori dalla mappa)
let _shapeDrag          = null; // { tool, sc, sr, ec, er } — forma (rect/square/circle) in corso di trascinamento
let _shapeGhost         = null; // <g> SVG dell'anteprima forma (sulla radice dell'SVG: il disegno a strati non lo tocca)

const SHAPE_TOOLS = new Set(['rect', 'square', 'circle']);
export function isShapeTool(tool) { return SHAPE_TOOLS.has(tool); }

function _cellFromEvent(e) {
  if (_surface) return _surface.cellFromPoint(e.clientX, e.clientY);
  // col touch il bersaglio resta il rettangolo del pointerdown (cattura implicita): conta il punto
  let hit = e.pointerType === 'touch' ? null : e.target?.closest?.('.sq-hit');
  if (!hit) hit = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.sq-hit');
  if (!hit) return null;
  return { col: parseInt(hit.dataset.c), row: parseInt(hit.dataset.r) };
}

// Maschera rotonda per il blocco N×N del pennello/gomma: esclude gli angoli il
// cui centro-cella supera il raggio inscritto (floor(size/2)) dal centro del
// blocco — unica formula valida sia per taglie pari che dispari (verificata:
// size 1→cella singola, 2→quadrato pieno 2×2, 3→rombo a 5 celle, 4→quadrato
// 4×4 con i 4 angoli tagliati).
function _isInRoundMask(dc, dr, size) {
  if (size <= 1) return true;
  const center = size / 2;
  const a = dc + 0.5 - center;
  const b = dr + 0.5 - center;
  const radius = Math.floor(size / 2);
  return (a * a + b * b) <= radius * radius + 1e-6;
}

function _paintAt(col, row) {
  if (!_ctx) return;
  if (_paintMode === 'build') {
    const brush = _strokeBrush;
    if (!brush) return;
    const updates = {};
    for (const key of _blockKeys(col, row, brush.size, false)) {
      if (_paintedThisStroke.has(key)) continue;
      _paintedThisStroke.add(key);
      Object.assign(updates, _buildCell(key, brush));
    }
    if (!Object.keys(updates).length) return;
    const now = { walls: _ctx.wall, ..._ctx.build };
    for (const [path, after] of Object.entries(updates)) {
      const [node, k] = path.split('/');
      const before = now[node][k] ?? null;
      if (before === after) continue;
      (_buildStrokeChanges[path] ??= { before }).after = after;
    }
    _ctx.tools.build(updates);   // una sola update() per tocco
    return;
  }
  if (_paintMode === 'color') {
    // Pennello/gomma a blocco N×N, con maschera rotonda opzionale (state.drawShape)
    const newKeys = [];
    for (const key of _blockKeys(col, row, _ctx.drawSize, _ctx.drawShape === 'round')) {
      if (_paintedThisStroke.has(key)) continue;
      _paintedThisStroke.add(key);
      const current = _ctx.paint?.[key] ?? null;
      if (current === _paintColorValue) continue; // già nello stato voluto
      newKeys.push(key);
      if (_colorStrokeChanges && !(key in _colorStrokeChanges)) {
        _colorStrokeChanges[key] = { before: current, after: _paintColorValue };
      }
    }
    if (newKeys.length === 1) _ctx.onSetPaint(newKeys[0], _paintColorValue);
    else if (newKeys.length > 1) _ctx.onPaintCells(newKeys, _paintColorValue);
  }
}

// Caselle (dentro la griglia) del blocco N×N centrato su col/row: stesso offset
// floor((n-1)/2) del centro del footprint dei token
function _blockKeys(col, row, drawSize, round) {
  const size   = Math.max(1, Math.min(4, drawSize || 1));
  const offset = Math.floor((size - 1) / 2);
  const keys   = [];
  for (let dc = 0; dc < size; dc++) {
    for (let dr = 0; dr < size; dr++) {
      if (round && !_isInRoundMask(dc, dr, size)) continue;
      const c = col - offset + dc;
      const r = row - offset + dr;
      if (c >= 0 && r >= 0 && c < _ctx.cols && r < _ctx.rows) keys.push(`${c}_${r}`);
    }
  }
  return keys;
}

// Scritture di una pennellata su una casella (vuoto = niente da cambiare)
function _buildCell(key, brush) {
  const { wall, build, occCell } = _ctx;
  if (brush.type === 'unwall') return wall[key] ? { [`walls/${key}`]: null, [`wallMat/${key}`]: null } : {};
  const solid = brush.type === 'wall' || brush.type === 'door' || (brush.type === 'prop' && !PASSABLE_PROPS.has(brush.value));
  if (solid && occCell[key]) return {};   // niente di solido sotto i token
  const updates = cellUpdates(key, brush, { ...build, walls: wall });
  const now = { walls: wall, ...build };
  return Object.entries(updates).some(([path, v]) => {
    const [node, k] = path.split('/');
    return (now[node][k] ?? null) !== v;   // un oggetto è sempre nuovo: ripassarlo lo ruota
  }) ? updates : {};
}

// Secchiello: BFS a 4 direzioni dalla cella cliccata, attraverso celle dello
// stesso colore di partenza (null incluso = nessun colore). Si ferma su muri,
// celle di colore diverso e bordo griglia — i token non bloccano (il colore è
// puramente cosmetico, stessa logica già usata dal pennello).
function _floodFillKeys(startCol, startRow) {
  const { cols, rows, wall, build: { doors }, paint } = _ctx;
  const stops = (k) => wall[k] || doors[k] === 'closed';
  const startKey = `${startCol}_${startRow}`;
  if (stops(startKey)) return [];
  const startColor = paint?.[startKey] ?? null;
  const targetColor = _ctx.drawColor ?? null;
  if (startColor === targetColor) return []; // già così, niente da fare

  const visited = new Set([startKey]);
  const queue   = [[startCol, startRow]];
  const result  = [];
  while (queue.length) {
    const [c, r] = queue.shift();
    result.push(`${c}_${r}`);
    for (const [nc, nr] of [[c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]]) {
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
      const nk = `${nc}_${nr}`;
      if (visited.has(nk)) continue;
      if (stops(nk)) continue;
      if ((paint?.[nk] ?? null) !== startColor) continue;
      visited.add(nk);
      queue.push([nc, nr]);
    }
  }
  return result;
}

// Forme del disegno (rettangolo/quadrato/cerchio): celle coperte, calcolate in
// coordinate non ritagliate (la forma può uscire dalla griglia) e ritagliate
// solo alla fine, così il contorno resta aperto sul bordo invece di chiudersi
// lungo il bordo della griglia.
// - rect:   angolo di partenza → angolo opposto
// - square: come rect, lato = il maggiore dei due spostamenti, nella direzione del drag
// - circle: centro nella cella di partenza, raggio = distanza (arrotondata, in
//           caselle) fino alla cella corrente; cella inclusa se il suo centro
//           sta entro raggio + 0.5
// Contorno = forma piena meno la sua erosione (4 vicini) ripetuta `thickness` volte.
export function shapeCellKeys(tool, sc, sr, ec, er, filled, thickness, cols, rows) {
  const inside = new Set();
  if (tool === 'circle') {
    const R = Math.round(Math.hypot(ec - sc, er - sr));
    for (let dc = -R; dc <= R; dc++) {
      for (let dr = -R; dr <= R; dr++) {
        if (Math.hypot(dc, dr) <= R + 0.5) inside.add(`${sc + dc}_${sr + dr}`);
      }
    }
  } else {
    let tc = ec, tr = er;
    if (tool === 'square') {
      const side = Math.max(Math.abs(ec - sc), Math.abs(er - sr));
      tc = sc + (ec >= sc ? side : -side);
      tr = sr + (er >= sr ? side : -side);
    }
    for (let c = Math.min(sc, tc); c <= Math.max(sc, tc); c++) {
      for (let r = Math.min(sr, tr); r <= Math.max(sr, tr); r++) inside.add(`${c}_${r}`);
    }
  }

  let cells = inside;
  if (!filled) {
    let core = inside;
    for (let i = 0; i < Math.max(1, thickness || 1); i++) {
      const next = new Set();
      for (const key of core) {
        const [c, r] = key.split('_').map(Number);
        if (core.has(`${c + 1}_${r}`) && core.has(`${c - 1}_${r}`) && core.has(`${c}_${r + 1}`) && core.has(`${c}_${r - 1}`)) next.add(key);
      }
      core = next;
    }
    cells = new Set([...inside].filter(k => !core.has(k)));
  }

  return [...cells].filter(key => {
    const [c, r] = key.split('_').map(Number);
    return c >= 0 && r >= 0 && c < cols && r < rows;
  });
}

// Misura mostrata accanto al cursore durante il drag di una forma
function _shapeLabel(d) {
  if (d.tool === 'circle') return `r ${Math.round(Math.hypot(d.ec - d.sc, d.er - d.sr))}m`;
  let w = Math.abs(d.ec - d.sc) + 1, h = Math.abs(d.er - d.sr) + 1;
  if (d.tool === 'square') w = h = Math.max(w, h);
  return `${w}×${h}m`;
}

// Anteprima locale (nessuna scrittura Firebase) della forma in corso. Chiamata
// a ogni pointermove e dopo ogni renderGrid.
function _updateShape() {
  const d = _shapeDrag;
  _setHover({ shape: d && _ctx ? {
    cells: shapeCellKeys(d.tool, d.sc, d.sr, d.ec, d.er, _ctx.drawFill === 'filled', _ctx.drawSize, _ctx.cols, _ctx.rows),
    color: _ctx.drawColor, label: _shapeLabel(d), at: { col: d.ec, row: d.er },
  } : null });
}

// Caselle di un'anteprima del disegno; senza colore è la gomma (solo contorno)
function _previewRects(keys, color) {
  const isErase = !color;
  const col_    = isErase ? 'var(--c-text)' : color;
  let html = '';
  for (const key of keys) {
    const [c, r] = key.split('_').map(Number);
    const { x, y } = cellXY(c, r);
    html += `<rect x="${x + 1}" y="${y + 1}" width="${CELL - 2}" height="${CELL - 2}" rx="3"
      fill="${isErase ? 'none' : col_}" fill-opacity="${isErase ? 0 : 0.28}"
      stroke="${col_}" stroke-opacity=".8" stroke-width="1.5" ${isErase ? 'stroke-dasharray="4 3"' : ''}/>`;
  }
  return html;
}

function _commitShape() {
  const d = _shapeDrag;
  _shapeDrag = null;
  _updateShape();
  if (!_ctx || !d) return;
  const color = _ctx.drawColor ?? null;
  const keys = shapeCellKeys(d.tool, d.sc, d.sr, d.ec, d.er, _ctx.drawFill === 'filled', _ctx.drawSize, _ctx.cols, _ctx.rows)
    .filter(k => (_ctx.paint?.[k] ?? null) !== color);
  if (!keys.length) return;
  const changes = keys.map(k => ({ key: k, before: _ctx.paint?.[k] ?? null, after: color }));
  _ctx.onPaintCells(keys, color);
  _ctx.onStrokeEnd?.(changes);
}

// Azione dello strumento (muri, pennello/gomma, forme, secchiello) sulla cella toccata.
// Col mouse parte subito al pointerdown; col touch dopo l'attesa del primo dito.
function _startToolAt(cell, e) {
  if (!_ctx) return;
  const wallMode   = _ctx.isMaster && _ctx.editMode;   // strumento Costruisci
  const colorMode  = !wallMode && _ctx.drawMode;
  const bucketMode = colorMode && _ctx.drawTool === 'bucket';
  if (!wallMode && !colorMode) return;

  if (bucketMode) {
    const keys = _floodFillKeys(cell.col, cell.row);
    if (keys.length > 0) {
      const fillColor = _ctx.drawColor ?? null;
      const changes = keys.map(k => ({ key: k, before: _ctx.paint?.[k] ?? null, after: fillColor }));
      _ctx.onPaintCells(keys, fillColor);
      _ctx.onStrokeEnd?.(changes);
    }
    e?.preventDefault();
    return; // azione singola al click, nessun drag da tracciare
  }

  if (colorMode && isShapeTool(_ctx.drawTool)) {
    // Forma: il drag aggiorna solo l'anteprima, la scrittura avviene al rilascio
    _shapeDrag = { tool: _ctx.drawTool, sc: cell.col, sr: cell.row, ec: cell.col, er: cell.row };
    _updateShape();
    e?.preventDefault();
    return;
  }

  if (wallMode) {
    _paintMode   = 'build';
    _buildStrokeChanges = {};
    _strokeBrush = _ctx.tools?.brush;
    // Partendo da un muro del materiale scelto, tutta la passata cancella i muri (solo quelli)
    const key = `${cell.col}_${cell.row}`;
    if (_strokeBrush?.type === 'wall' && _ctx.wall[key] && (_ctx.build.wallMat[key] || 'stone') === _strokeBrush.value) {
      _strokeBrush = { type: 'unwall', size: 1 };
    }
  } else {
    _paintMode          = 'color';
    _paintColorValue    = _ctx.drawColor; // null = gomma
    _colorStrokeChanges = {};
  }
  // porta e oggetto: un tocco, una casella (il trascinamento non ripete)
  _painting          = !(wallMode && ['door', 'prop'].includes(_strokeBrush?.type));
  _paintedThisStroke = new Set();
  _paintAt(cell.col, cell.row);
  e?.preventDefault();
}

function _clearPendingTool() {
  if (_pendingTool?.timer) clearTimeout(_pendingTool.timer);
  _pendingTool = null;
}

function _firePendingTool() {
  const p = _pendingTool;
  _clearPendingTool();
  if (p) _startToolAt(p.cell, null);
}

// Chiude una pennellata/forma in corso (come al rilascio): resta quello dipinto, un passo di annulla.
function _stopPaint() {
  if (_shapeDrag) _commitShape(); // azzera _shapeDrag: un secondo stop non riscrive
  _painting = false;
  if (_paintMode === 'color' && _colorStrokeChanges) {
    const changes = Object.entries(_colorStrokeChanges).map(([key, v]) => ({ key, ...v }));
    if (changes.length) _ctx?.onStrokeEnd?.(changes);
  }
  _colorStrokeChanges = null;
  if (_buildStrokeChanges && Object.keys(_buildStrokeChanges).length) _ctx?.tools?.buildEnd?.(_buildStrokeChanges);
  _buildStrokeChanges = null;
  _paintMode          = null;
}

// ─── Gesto a due dita: zoom ancorato + spostamento, con qualunque strumento ───
function _touchGeometry() {
  const pts = [..._touch.values()];
  const a = pts[0], b = pts[1];
  return {
    mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),   // mai 0: rapporto sempre definito
  };
}

// (Ri)parte il gesto dalla vista corrente: al secondo dito, e se un dito si rialza e ne arriva un altro.
function _beginGesture(container) {
  if (_surface) {   // la vista la muove la superficie: qui il gesto blocca solo strumento e clic (niente cattura, è la sua)
    _clearPendingTool();
    _stopPaint();
    _panStart = null;
    _gesture = { raf: 0 };
    return;
  }
  const svg = container.querySelector('svg');
  const ctm = svg?.getScreenCTM();
  _clearPendingTool();
  if (!svg || !ctm) return;
  _stopPaint();
  _panStart = null;   // un pan a un dito in corso si interrompe
  if (_gesture?.raf) cancelAnimationFrame(_gesture.raf);
  const { mid, dist } = _touchGeometry();
  const pt = new DOMPoint(mid.x, mid.y).matrixTransform(ctm.inverse());
  _gesture = {
    startView: { zoom: _zoom, panX: _panX, panY: _panY },
    dist0: dist, mid0: mid, anchor: { x: pt.x, y: pt.y },
    svgPerPx: 1 / ctm.a, raf: 0,
  };
  for (const id of _touch.keys()) { try { container.setPointerCapture(id); } catch { /* puntatore già chiuso */ } }
}

function _gestureFrame() {
  if (!_gesture?.startView) return;   // gesto nato sopra una superficie, poi tolta a metà
  _gesture.raf = 0;
  if (_touch.size < 2) return;   // un dito alzato: si resta fermi
  const { mid, dist } = _touchGeometry();
  const v = pinchView(_gesture.startView, _gesture.anchor, dist / _gesture.dist0,
    mid.x - _gesture.mid0.x, mid.y - _gesture.mid0.y, _gesture.svgPerPx, _totalW, _totalH);
  _zoom = v.zoom; _panX = v.panX; _panY = v.panY;
  _applyViewBox();
}

function _scheduleGestureFrame() {
  if (_gesture && !_surface && !_gesture.raf) _gesture.raf = requestAnimationFrame(_gestureFrame);
}

function _endGesture() {
  if (_gesture?.raf) { cancelAnimationFrame(_gesture.raf); _gesture.raf = 0; }
  _gesture = null;
  _gestureClickUntil = Date.now() + 500;
  _reRenderCallback?.();
}

function _bindCellPaint(container) {
  if (_paintBound) return;
  _paintBound = true;

  // Primo coordinatore dei puntatori touch: tiene la mappa dei dita e avvia/aggiorna il gesto
  // a due dita. Registrato PRIMA del resto, così gli altri handler vedono già lo stato giusto.
  container.addEventListener('pointerdown', (e) => {
    _lastPointerType = e.pointerType;
    if (e.pointerType !== 'mouse') { _hoverCell = null; _clearHover(); _markCell(null); }
    _gestureClickUntil = 0;   // un tocco vero dopo un gesto non va scartato
    if (e.pointerType !== 'touch') return;
    if (e.isPrimary) {
      // primo dito di una nuova sequenza: niente residui di quella precedente
      _touch.clear();
      if (_gesture?.raf) cancelAnimationFrame(_gesture.raf);
      _gesture = null;
      _clearPendingTool();
    }
    _touch.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (_touch.size >= 2) _beginGesture(container);
  });

  container.addEventListener('pointermove', (e) => {
    if (!_touch.has(e.pointerId)) return;
    _touch.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (_gesture) { _scheduleGestureFrame(); return; }
    if (_pendingTool && _pendingTool.id === e.pointerId) {
      const movedPx = Math.hypot(e.clientX - _pendingTool.x, e.clientY - _pendingTool.y);
      const intent = touchIntent({ pointers: _touch.size, elapsedMs: performance.now() - _pendingTool.t0, movedPx });
      if (intent === 'tool') _firePendingTool();
    }
  });

  const touchEnd = (e) => {
    if (e.pointerType !== 'touch' || !_touch.has(e.pointerId)) return;
    if (_pendingTool && _pendingTool.id === e.pointerId) {
      // tocco breve senza spostamento: l'azione dello strumento avviene comunque, al rilascio;
      // un annullamento (pointercancel) invece scarta l'attesa
      if (!_gesture && e.type === 'pointerup') _firePendingTool(); else _clearPendingTool();
    }
    _touch.delete(e.pointerId);
    if (_gesture && _touch.size === 0) _endGesture();
  };
  container.addEventListener('pointerup', touchEnd);
  container.addEventListener('pointercancel', touchEnd);
  // la cattura implicita sul rettangolo della cella genera lostpointercapture che risale fino
  // qui: conta solo quella del contenitore stesso
  container.addEventListener('lostpointercapture', (e) => { if (e.target === container) touchEnd(e); });   // un pointerup perso non lascia voci vecchie
  window.addEventListener('pointerup', touchEnd);
  window.addEventListener('pointercancel', touchEnd);

  container.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (!_ctx) return;
    if (_gesture || _touch.size > 1) return;   // secondo dito: è un gesto, non un'azione dello strumento
    const cell = _cellFromEvent(e);
    if (!cell) return;

    const wallMode  = _ctx.isMaster && _ctx.editMode;
    const colorMode = !wallMode && _ctx.drawMode;
    if (!wallMode && !colorMode) return;

    if (e.pointerType === 'touch') {
      // Il primo dito aspetta: se arriva un secondo dito è un pizzico e non resta alcun segno
      _clearPendingTool();
      _pendingTool = { id: e.pointerId, cell, x: e.clientX, y: e.clientY, t0: performance.now(), timer: null };
      _pendingTool.timer = setTimeout(() => {
        if (!_pendingTool) return;
        const intent = touchIntent({ pointers: _touch.size, elapsedMs: TOUCH_HOLD_MS, movedPx: 0 });
        if (intent === 'tool') _firePendingTool();
      }, TOUCH_HOLD_MS);
      e.preventDefault();
      return;
    }
    _startToolAt(cell, e);
  });

  container.addEventListener('pointermove', (e) => {
    if (_shapeDrag) {
      const cell = _cellFromEvent(e);
      if (cell && (cell.col !== _shapeDrag.ec || cell.row !== _shapeDrag.er)) {
        _shapeDrag.ec = cell.col;
        _shapeDrag.er = cell.row;
        _updateShape();
      }
      return;
    }
    if (!_painting) return;
    const cell = _cellFromEvent(e);
    if (cell) _paintAt(cell.col, cell.row);
  });

  const stop = _stopPaint;
  container.addEventListener('pointerup', stop);
  container.addEventListener('pointercancel', stop);
  window.addEventListener('pointerup', stop);
  _bindPointerMap(container);
}

// ─── Coordinate / distanza ────────────────────────────────────────────────────

function cellXY(col, row) {
  return { x: PAD + col * CELL, y: PAD + row * CELL };
}

// Screen-px ↔ spazio SVG fisso (indipendente da zoom/pan) — stessa idiomatica
// già usata dal pan-drag in initGridControls (rect + rapporto viewBox/rect).
// Si usa la matrice schermo↔SVG del browser: tiene conto da sola di viewBox (zoom e pan) e
// dell'eventuale bordo vuoto che preserveAspectRatio="meet" lascia quando il contenitore ha un
// rapporto diverso da quello della mappa (prima i cursori degli altri slittavano in quel caso).
function _screenToGrid(clientX, clientY) {
  if (_surface) return _surface.gridFromPoint(clientX, clientY) ?? { col: NaN, row: NaN };
  const ctm = _svg.getScreenCTM();
  if (!ctm) return { col: NaN, row: NaN };
  const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
  return { col: (p.x - PAD) / CELL, row: (p.y - PAD) / CELL };
}

// ctm e rect si leggono una volta per giro (più cursori = un solo layout, non uno ciascuno)
function _gridToScreen(col, row, ctm, rect) {
  if (_surface) { const p = _surface.pointFromGrid(col, row); return { x: p.x - rect.left, y: p.y - rect.top }; }
  if (!ctm) return { x: -9999, y: -9999 };
  const p = new DOMPoint(PAD + col * CELL, PAD + row * CELL).matrixTransform(ctm);
  return { x: p.x - rect.left, y: p.y - rect.top };
}

// ─── Disegno a colori sulla mappa ─────────────────────────────────────────────
// Validato anche in lettura (non solo in scrittura, vedi Session.setPaintCell):
// le security rules permettono a qualsiasi utente autenticato di scrivere su
// sessions/{code}, quindi un valore malevolo potrebbe bypassare l'app e finire
// direttamente in Firebase — qui evitiamo di interpolarlo comunque nell'SVG.
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const PAINT_ALPHA = .45;   // opacità delle caselle dipinte

// Il contagocce legge i pixel, cioè il colore mescolato allo sfondo: se `picked` è la tinta che si vede
// di un colore già dipinto, restituisce quel colore; altrimenti `picked`.
// shortcut: non riconosce le caselle sotto raggio o area, velate da un altro colore; serve un contagocce interno se dà fastidio
export function unblendPaint(picked, paints, backgrounds) {
  const rgb = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const target = rgb(picked);
  let best = picked, bestDist = 5;   // tolleranza per canale: arrotondamenti e profilo colore dello schermo
  for (const paint of new Set(paints)) {
    if (!HEX_COLOR_RE.test(paint)) continue;
    for (const bg of backgrounds) {
      if (!HEX_COLOR_RE.test(bg)) continue;
      const b = rgb(bg);
      const dist = Math.max(...rgb(paint).map((c, i) => Math.abs(c * PAINT_ALPHA + b[i] * (1 - PAINT_ALPHA) - target[i])));
      if (dist < bestDist) { best = paint; bestDist = dist; }
    }
  }
  return best;
}

// ─── Template ad area (cerchio/cono/linea) ───────────────────────────────────
const TEMPLATE_LABEL     = { circle: 'Cerchio', cone: 'Cono', line: 'Linea' };
const TEMPLATE_COLOR     = 'var(--c-foe)'; // rosso inchiostro, come nel mockup delle aree
const TEMPLATE_MIN_M     = { circle: 3, cone: 9, line: 9 }; // default se origine e conferma coincidono

function cellCenterOf(col, row) {
  const { x, y } = cellXY(col, row);
  return { x: x + CELL / 2, y: y + CELL / 2 };
}

// Markup SVG del contorno di un'area (areaOutline), per quelle confermate e per l'anteprima
function outlineMarkup(outline, color, strokeOpacity, dashed) {
  const px = (u) => (PAD + u * CELL).toFixed(1);
  const dash = dashed ? ' stroke-dasharray="6 4"' : '';
  // Riempimento a righe diagonali (pattern #tpl-hatch) e bordo marcato: si legge subito come "area d'effetto"
  const common = `fill="url(#tpl-hatch)" stroke="${color}" stroke-opacity="${Math.max(strokeOpacity, 0.85)}" stroke-width="2.5" stroke-linejoin="round"${dash} pointer-events="none"`;

  if (outline?.kind === 'circle') {
    return `<circle cx="${px(outline.cx)}" cy="${px(outline.cy)}" r="${(outline.r * CELL).toFixed(1)}" ${common}/>`;
  }
  if (outline?.kind === 'polygon') {
    return `<polygon points="${outline.points.map(([x, y]) => `${px(x)},${px(y)}`).join(' ')}" ${common}/>`;
  }
  return '';
}

// ─── Re-render callback (resize) ─────────────────────────────────────────────

let _reRenderCallback = null;
export function setReRenderCallback(fn) { _reRenderCallback = fn; }

// ─── Cursori live multiplayer ─────────────────────────────────────────────────
// Layer HTML separato, sibling di #grid-container (mai toccato dal
// disegno della griglia, che sostituisce solo gli strati cambiati
// a ogni update Firebase). I dati arrivano da un canale Firebase dedicato (vedi
// Session.listenCursors), non dal render principale della griglia.
let _cursors      = {};
let _cursorsMyUid = null; // il proprio riflesso non viene mai mostrato (si ha già il puntatore reale)
let _cursorLayer  = null;
let _cursorColors = {};    // uid → colore dei dadi scelto (vince sul colore scritto nel cursore)
let _lastCursorSend = 0;
const CURSOR_THROTTLE_MS = 120;

function _ensureCursorLayer(container) {
  if (_cursorLayer && _cursorLayer.isConnected) return _cursorLayer;
  _cursorLayer = document.createElement('div');
  _cursorLayer.className = 'grid-cursor-layer';
  container.insertAdjacentElement('afterend', _cursorLayer);
  return _cursorLayer;
}

function _renderCursorOverlay() {
  const container = document.getElementById('grid-container');
  const svg = container?.querySelector('svg');
  if (!container || (!svg && !_surface)) return;
  const layer = _ensureCursorLayer(container);
  // Il layer è un fratello del contenitore: lo si allinea al suo rettangolo (sotto toolbar e riga
  // opzioni non sta più a 44px dal bordo del pannello)
  layer.style.top    = `${container.offsetTop}px`;
  layer.style.left   = `${container.offsetLeft}px`;
  layer.style.width  = `${container.offsetWidth}px`;
  layer.style.height = `${container.offsetHeight}px`;

  const ctm = _surface ? null : svg.getScreenCTM();
  const rect = container.getBoundingClientRect();
  const seen = new Set();
  for (const [uid, c] of Object.entries(_cursors)) {
    if (uid === _cursorsMyUid) continue;
    if (c == null || typeof c.col !== 'number' || typeof c.row !== 'number') continue;
    // nebbia: niente cursori sopra il mai visto
    const lit = _scene?.fog?.explored;
    if (lit && !lit.has(`${Math.floor(c.col)}_${Math.floor(c.row)}`)) continue;
    seen.add(uid);
    const { x, y } = _gridToScreen(c.col, c.row, ctm, rect);
    let el = [...layer.children].find(n => n.dataset.cursorUid === uid);   // niente selettore con l'uid: viene da Firebase
    if (!el) {
      el = document.createElement('div');
      el.className = 'grid-cursor';
      el.dataset.cursorUid = uid;
      el.innerHTML = '<span class="dot"></span><span class="label"></span>';
      layer.appendChild(el);
    }
    el.style.transform = `translate(${x - 2}px, ${y - 2}px)`;
    const sent  = typeof c.color === 'string' && HEX_COLOR_RE.test(c.color) ? c.color : null;
    const color = _cursorColors[uid] || sent;
    el.querySelector('.dot').style.background   = color || 'var(--c-mute)';
    const label = el.querySelector('.label');
    label.style.background = color || 'var(--c-mute)';
    // Inchiostro leggibile sul colore (i colori dei dadi possono essere scuri); senza colore resta quello del CSS
    label.style.color = color ? inkFor(color) : '';
    label.textContent = typeof c.name === 'string' ? c.name : 'Giocatore';
  }
  layer.querySelectorAll('[data-cursor-uid]').forEach(el => {
    if (!seen.has(el.dataset.cursorUid)) el.remove();
  });
}

// Rimuove del tutto il layer dei cursori. Non passa da _renderCursorOverlay
// perché quello esce subito se non trova l'SVG — ed è esattamente il caso
// all'uscita dalla sessione, dopo che #grid-container è stato svuotato. Il
// layer è un SIBLING del container (insertAdjacentElement 'afterend'), quindi
// svuotarne l'innerHTML non lo tocca: senza questo i cursori della sessione
// precedente restavano a schermo in quella nuova.
export function clearCursors() {
  _cursors      = {};
  _cursorColors = {};
  _cursorsMyUid = null;
  _cursorLayer?.remove();
  _cursorLayer  = null;
}

// Colori dei dadi della sessione (dal listener di sessione): ricolora i cursori anche a mouse fermo
export function setCursorColors(map) {
  const next = map || {};
  if (JSON.stringify(next) === JSON.stringify(_cursorColors)) return;
  _cursorColors = next;
  _renderCursorOverlay();
}

// La superficie ha mosso la vista: i cursori (in caselle) vanno riposizionati
export const refreshCursors = () => _renderCursorOverlay();

export function setCursors(cursorsObj, myUid) {
  _cursors = cursorsObj || {};
  _cursorsMyUid = myUid ?? null;
  _renderCursorOverlay();
}

// ─── Render ──────────────────────────────────────────────────────────────────

// Id dei combattenti dentro un'area (stesso calcolo di #area-hit); misure della griglia come renderGrid
export function combatantsInArea(area, gridPos, combatants, cols, rows) {
  if (!validTemplate(area)) return [];
  const c = Math.min(60, Math.max(1, Math.floor(num(cols, 20)) || 20));
  const r = Math.min(60, Math.max(1, Math.floor(num(rows, 20)) || 20));
  return idsInCells(areaCells(area, c, r), gridPos, combatants);
}

/**
 * Ridisegna la griglia quadrata, adattata al contenitore.
 * @param editMode boolean       — modalità modifica del master (disegno muri)
 * @param tools { brush: {type, value, size}, build(updates), setDoor(key, 'open'|'closed')|null, fog: fogView|null }
 *   fog: solo per chi guarda con la nebbia (giocatori, master in anteprima)
 * @param drawMode boolean       — modalità "disegna sulla mappa" (chiunque)
 * @param onSetPaint (cellKey, color) => void  — imposta/rimuove il colore di una cella
 * @param onCursorMove (col, row) => void      — broadcast della propria posizione mouse (null,null = uscito dalla griglia)
 * @param drawTool 'brush' | 'bucket' | 'rect' | 'square' | 'circle' — strumento di disegno attivo
 * @param onPaintCells (cellKeys, color) => void — scrittura batch multi-cella (secchiello e pennello/gomma a blocco N×N)
 * @param drawSize number (1-4)                — lato del blocco N×N del pennello/gomma, centrato sulla cella sotto il cursore
 * @param drawShape 'square' | 'round'         — forma del blocco pennello/gomma
 * @param onStrokeEnd (changes) => void        — fine di una modifica colore (pennellata, secchiello o forma); changes = [{key, before, after}], per l'undo/redo locale
 * @param drawFill 'outline' | 'filled'        — forme: solo contorno (spesso drawSize caselle) o piene
 * @param templatePreset { meters } | null     — misura fissa dell'area (incantesimo dalla barra azioni)
 * @param effects        state.effects (listEffects) — cerchietti degli effetti sul bordo dei segnalini
 * @param build          readBuild(snapshot) — porte, oggetti e materiali (i terreni non si disegnano ancora)
 */
// Effetti sul bordo del segnalino, in alto a destra: fino a 3 cerchietti con icona (colore della scuola), poi "+N";
// chi lancia una concentrazione ha il cerchietto "concentration" a sinistra della fila. Testi solo in escape.
export function effectBadges(cx, cy, rOuter, n, on, conc) {
  if (!on.length && !conc) return '';
  const r = 6 + (n - 1) * 1.5;   // 1×1: diametro 12 su 40, l'icona resta leggibile zoomando (è vettoriale)
  const step = 2 * Math.asin(Math.min(1, (r + 0.8) / rOuter));
  const at = (i) => { const a = -Math.PI * 75 / 180 + i * step; return [cx + rOuter * Math.cos(a), cy + rOuter * Math.sin(a)]; };
  const disc = (bx, by, color, body) => `<g pointer-events="none"><circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="${r}" fill="var(--c-paper-hi)" stroke="${color}" stroke-width="1.3"/>${body}</g>`;
  const s = +(r * 1.35).toFixed(1);   // lato dell'icona dentro il cerchietto
  const glyph = (bx, by, color, svg) => `<g transform="translate(${(bx - s / 2).toFixed(1)} ${(by - s / 2).toFixed(1)})" style="color:${color}">${svg}</g>`;
  let out = '';
  const shown = on.length > 3 ? on.slice(0, 3) : on;
  shown.forEach((e, i) => {
    const [bx, by] = at(i), color = effectColor(e);
    out += disc(bx, by, color, glyph(bx, by, color, actionIconSvg(e.icon, { size: s })));
  });
  if (on.length > 3) {
    const [bx, by] = at(3);
    out += disc(bx, by, 'var(--c-rule)', `<text x="${bx.toFixed(1)}" y="${(by + r * 0.4).toFixed(1)}" text-anchor="middle" font-size="${(r * 1.05).toFixed(1)}" font-weight="700" fill="var(--c-text)">+${on.length - 3}</text>`);
  }
  if (conc) {
    const [bx, by] = at(-1);
    out += disc(bx, by, 'var(--c-heading)', glyph(bx, by, 'var(--c-heading)', `<svg viewBox="0 0 512 512" width="${s}" height="${s}" fill="currentColor"><path d="${iconPath('concentration')}"/></svg>`));
  }
  return out;
}

export function renderGrid(container, gridPos, combatants, myCombatantId, myOwnedIds, isMaster, selectedId, currentTurnId, gridConfig, walls, editMode, onSelect, onMove, tools, areas, placingShape, templateOrigin, onSetTemplateOrigin, onCommitTemplate, paint, drawMode, drawColor, onSetPaint, onCursorMove, drawTool, onPaintCells, drawSize, drawShape, onStrokeEnd, drawFill, trajectories, trajectoryFrom, trajTool, onTrajectoryPick, templatePreset, effects, build = readBuild(null)) {
  const pos   = gridPos    || {};
  const comb  = combatants || {};
  const wall  = walls      || {};
  const cellPaint = paint  || {};
  // Nebbia: ciò che si disegna o si nomina salta le creature fuori vista; occCell e _canPlace restano sui dati interi
  const fog = tools?.fog ?? null;
  const without = (obj, gone) => (fog?.offMap.size ? Object.fromEntries(Object.entries(obj).filter(gone)) : obj);
  const shownPos = without(pos, ([id]) => !fog.offMap.has(id));
  if (fog?.offMap.has(selectedId)) selectedId = null;   // sparito nella nebbia: né nome né raggio
  const prevExplored = _scene?.fog?.explored;
  const solid = solidCells(wall, build);   // muri, porte chiuse, oggetti ingombranti: fermano il movimento
  // misure da Firebase (scrivibile da chiunque): fuori da 1–60 non si disegna, altrimenti i cicli sulle celle bloccano tutti
  const cols  = Math.min(60, Math.max(1, Math.floor(num(gridConfig?.cols, 20)) || 20));
  const rows  = Math.min(60, Math.max(1, Math.floor(num(gridConfig?.rows, 20)) || 20));
  // L'area viene da Firebase (scrivibile da chiunque): forma o misure sballate non si disegnano
  // `areas` viene da `listAreas` (già validate): si ricontrolla comunque, chiunque può scrivere su Firebase
  areas = (areas || []).filter(i => i && validTemplate(i.area));
  // Misura fissa (incantesimo dalla barra): cerchio = un clic sul centro; cono e linea mirano col secondo clic
  const presetM = placingShape && Number.isFinite(templatePreset?.meters) && templatePreset.meters > 0 ? templatePreset.meters : null;
  const presetCircle = presetM != null && placingShape === 'circle';

  // Celle coperte da tutte le aree (unione) + combattenti coinvolti da ciascuna (per evidenziazione ed elenco)
  const templateCells = new Set();
  const templateHitIds = new Set();
  const areaHits = [];   // una per area: nomi dei combattenti colpiti
  for (const { key, area } of areas) {
    const cells = areaCells(area, cols, rows);
    cells.forEach(k => templateCells.add(k));
    const ids = idsInCells(cells, shownPos, comb);
    ids.forEach(id => templateHitIds.add(id));
    areaHits.push({ key, area, names: ids.map(id => comb[id].name || '?') });
  }

  // Mappa cella → id del token che la occupa (considerando il footprint)
  const occCell = {};
  Object.entries(pos).forEach(([id, p]) => {
    if (p == null || p.col == null) return;
    // Stesso bail di `tokenViews` (logic/mapScene.js):
    // una voce orfana in grid/ (combattente rimosso, o "Resetta incontro" che
    // svuotava combatants senza toccare grid) non viene disegnata, quindi non
    // deve nemmeno occupare celle — altrimenti resta una casella occupata
    // INVISIBILE che blocca movimento e muri e fa sparire il ghost.
    if (!comb[id]) return;
    const n = footprintOf(comb[id]?.size);
    for (let dc = 0; dc < n; dc++) {
      for (let dr = 0; dr < n; dr++) {
        occCell[`${p.col + dc}_${p.row + dr}`] = id;
      }
    }
  });

  const shownOcc = without(occCell, ([, id]) => !fog.offMap.has(id));

  // Per l'anteprima di spostamento: un ghost grigio non deve svelare muri mai visti
  const shownSolid = fog ? Object.fromEntries(Object.entries(solid).filter(([k]) => fog.explored.has(k))) : solid;

  const selPos  = selectedId ? pos[selectedId] : null;
  const selSide = selectedId ? footprintOf(comb[selectedId]?.size) : 1;

  // Raggio di movimento del token selezionato
  const selComb    = selectedId ? comb[selectedId] : null;
  const canMove    = isMaster || myOwnedIds.has(selectedId);   // un giocatore sceglie chiunque dall'iniziativa, ma sposta solo i suoi
  const move       = moveOf(selComb);
  const showReach  = !!(selPos && selComb && selComb.hpCurrent > 0 && !editMode);
  const reach      = showReach ? reachCells({
    selPos, selSide, ...move, cols, rows, wall: shownSolid, hard: hardCells(build), occCell: shownOcc, selectedId, passes: (id) => spacePass(selComb, comb[id]),
  }) : new Set();

  // I token grandi si ancorano (circa) al centro: la cella cliccata non è il top-left ma il centro del footprint
  const selOff  = Math.floor((selSide - 1) / 2);
  const selTone = !selComb ? 'dead'
    : (selComb.type === 'player' || selectedId === myCombatantId) ? 'pc'
    : selComb.faction === 'good' ? 'ally'
    : 'foe';

  const vbW = (PAD * 2 + cols * CELL).toFixed(0);
  const vbH = (PAD * 2 + rows * CELL).toFixed(0);
  _totalW = PAD * 2 + cols * CELL;
  _totalH = PAD * 2 + rows * CELL;

  // Quattro strati: caselle, colore, segnalini (con aree e traiettorie), celle cliccabili. Il colore copre solo
  // la propria casella, quindi separarlo dalle caselle non cambia la resa.
  let board = '', paintHtml = '', buildHtml = '', tokDefs = '', inner = '', hitHtml = '';

  const scenePaint = {};   // solo colori validi

  // 1) Celle di sfondo + muri + raggio di movimento
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const { x, y } = cellXY(col, row);
      const key  = `${col}_${row}`;
      let cls = wall[key] ? 'sq sq-wall' : build.floors[key] ? 'sq sq-ground' : 'sq';
      if (reach.has(key)) cls += ' sq-reach';
      if (templateCells.has(key)) cls += ' sq-template';
      board += `<rect class="${cls}" x="${x}" y="${y}" width="${CELL}" height="${CELL}" data-c="${col}" data-r="${row}"/>`;
      buildHtml += _buildMarkup(col, row, key, wall, build);

      const paintColor = cellPaint[key];
      if (paintColor && HEX_COLOR_RE.test(paintColor)) {
        scenePaint[key] = paintColor;
        paintHtml += `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" fill="${paintColor}" fill-opacity="${PAINT_ALPHA}" pointer-events="none"/>`;
      }
    }
  }

  const torches = build.autoTorches ? autoTorches(cols, rows, wall, build.doors).filter(t => !build.props[`${t.col}_${t.row}`]) : [];
  buildHtml += torches.map(_torchMarkup).join('');

  // 1b) Contorno delle aree confermate (sopra le celle, sotto i token)
  const labelSlots = {};   // origine → quante etichette ci sono già: le sfalsa in verticale
  let areaLabels = '';     // etichette e punti d'origine disegnati DOPO forme e segnalini: né il tratteggio di un'altra area né un segnalino grande le coprono
  for (const hitArea of areaHits) {
    const { area } = hitArea;
    hitArea.outline = areaOutline(area);
    inner += outlineMarkup(hitArea.outline, TEMPLATE_COLOR, 0.7, false);
    // Punto d'origine ed etichetta "Forma misura · autore"
    const o = cellCenterOf(area.originCol, area.originRow);
    const author = areaAuthor(area.ownerUid, comb);
    const labelText = hitArea.label = `${areaLabel(area)}${author ? ' · ' + author : ''}`;
    const half = Math.max(32, labelText.length * 3.2 + 7);
    const slotKey = `${area.originCol}_${area.originRow}`;
    const slot = labelSlots[slotKey] || 0;
    labelSlots[slotKey] = slot + 1;
    // Sopra il punto d'origine, o sotto se in cima alla mappa non c'è posto; ai lati rientra (fuori dal disegno non si vede)
    const top = Math.max(1, _totalW / (half * 4)), k = Math.min(Math.max(1, _unit()), top), up = 54 + slot * 24;   // top: mai più larga di mezza mappa
    const lx = Math.max(half - o.x / k, Math.min(0, (_totalW - o.x) / k - half)), ly = o.y / k < up ? up - 19 : -up;
    areaLabels += `<circle cx="${o.x.toFixed(1)}" cy="${o.y.toFixed(1)}" r="4.5" fill="${TEMPLATE_COLOR}" pointer-events="none"/>`;
    areaLabels += `<g transform="translate(${o.x.toFixed(1)} ${o.y.toFixed(1)})" pointer-events="none"><g class="sq-tag" style="--top:${top.toFixed(2)}"><rect x="${(lx - half).toFixed(1)}" y="${ly}" width="${(half * 2).toFixed(1)}" height="19" rx="3" fill="var(--c-paper-hi)" stroke="${TEMPLATE_COLOR}"/>`
           + `<text x="${lx.toFixed(1)}" y="${ly + 13}" text-anchor="middle" fill="var(--c-text)">${attr(labelText)}</text></g></g>`;
  }

  // 2) Token (un rect per footprint)
  const tokens = tokenViews({ pos: shownPos, comb, isMaster, myCombatantId, selectedId, currentTurnId, hitIds: templateHitIds,
    trajectoryFrom: trajTool ? trajectoryFrom : null, effects });
  const rooms = labelRoom(tokens, cols, PAD / CELL);
  tokens.forEach((t, i) => {
    const { id, n, hpPct, dead, thumb } = t;
    const { x, y } = cellXY(t.col, t.row);
    const w    = n * CELL;
    const cx   = x + w / 2;
    const cy   = y + w / 2;

    // Colore del bordo per tipo di token (giocatori verde, alleati azzurro, nemici rosso); sfondo opaco color carta
    const ring = RING_VARS[t.tone];
    const fill = dead ? 'var(--c-track)' : 'var(--c-paper-hi)';

    const inset  = 3;
    const letter = attr(t.letter);
    const fsz    = Math.max(13, Math.min(24, 11 + n * 4));
    // Sigla: con più caratteri cresce meno, se no tocca il bordo
    const [sMin, sMax] = n > 1 ? [1, 1.35] : [[1, 1.35], [.95, 1.1], [.8, .85]][Math.min(t.letter.length, 3) - 1];

    // Token rotondo: alone attivo/selezionato + un unico bordo che è anche la barra HP
    const rOuter = w / 2 - inset;
    const ringW  = 3.5;
    const rRing  = rOuter - ringW / 2;
    const rBody  = rRing - ringW / 2;

    if (t.trajSource) {
      inner += `<circle cx="${cx}" cy="${cy}" r="${rOuter + 6}" fill="none" stroke="var(--c-ally)" stroke-width="2.5" stroke-dasharray="5 3" pointer-events="none"/>`;
    }
    if (t.inArea) {
      inner += `<circle cx="${cx}" cy="${cy}" r="${rOuter + 6}" fill="none" stroke="${TEMPLATE_COLOR}" stroke-width="2" stroke-dasharray="3 3" pointer-events="none"/>`;
    }
    if (t.active) {
      inner += `<circle cx="${cx}" cy="${cy}" r="${rOuter + 2}" fill="none" stroke="var(--c-heading)" stroke-width="1.5" pointer-events="none"/>`;
    } else if (t.selected) {
      inner += `<circle cx="${cx}" cy="${cy}" r="${rOuter + 2}" fill="none" stroke="var(--c-heading)" stroke-width="1.5" stroke-dasharray="4 4" pointer-events="none"/>`;
    }

    const circ      = 2 * Math.PI * rRing;

    inner += `<circle cx="${cx}" cy="${cy}" r="${rBody}" fill="${fill}" pointer-events="none"/>`;
    inner += `<circle cx="${cx}" cy="${cy}" r="${rRing}" fill="none" stroke="${ring}" stroke-opacity=".25" stroke-width="${ringW}" pointer-events="none"/>`;
    inner += `<circle cx="${cx}" cy="${cy}" r="${rRing}" fill="none" stroke="${ring}" stroke-width="${ringW}"${hpPct < 1 ? ' stroke-linecap="round"' : ''}
                      stroke-dasharray="${(circ * hpPct).toFixed(1)} ${circ.toFixed(1)}" transform="rotate(-90 ${cx} ${cy})" pointer-events="none"/>`;

    // Avatar: <image> SVG con clipPath circolare; fallback lettera/teschio se assente o morto
    if (thumb && !dead) {
      const clipId = `tc_${id.replace(/[^a-zA-Z0-9]/g, '_')}`;
      tokDefs += `<clipPath id="${clipId}"><circle cx="${cx}" cy="${cy}" r="${rBody.toFixed(1)}"/></clipPath>`;
      inner += `<image href="${attr(thumb)}" x="${(cx - rBody).toFixed(1)}" y="${(cy - rBody).toFixed(1)}" width="${(rBody * 2).toFixed(1)}" height="${(rBody * 2).toFixed(1)}" clip-path="url(#${clipId})" preserveAspectRatio="xMidYMid slice" pointer-events="none"/>`;
    } else {
      inner += `<text x="${cx}" y="${cy}" dy=".36em" text-anchor="middle" style="--fs:${+(fsz * sMin).toFixed(1)}px;--top:${+(fsz * sMax).toFixed(1)}px" class="sq-name" pointer-events="none">${dead ? '' : letter}</text>`;
      if (dead) {
        // teschio al posto della lettera: stesso tracciato dell'icona "skull"
        inner += `<g transform="translate(${(cx - fsz / 2).toFixed(1)} ${(cy - fsz / 2).toFixed(1)}) scale(${(fsz / 512).toFixed(4)})" fill="var(--c-dead)" pointer-events="none"><path d="${iconPath('skull')}"/></g>`;
      }
    }
    inner += effectBadges(cx, cy, rOuter, n, t.effects, t.concentration);
    // Nome sotto il segnalino, distanza dal selezionato sopra. All'ultima e alla prima riga rientrano: fuori dalla mappa non si disegna
    if (t.label) inner += `<text x="${cx}" ${t.row + n >= rows ? `y="${_totalH - 5}"` : `y="${(y + w + 2.2).toFixed(1)}" dy=".8em"`} text-anchor="middle" ${_fit(rooms[i].name, t.label)} class="sq-nm" pointer-events="none">${attr(t.label)}</text>`;
    if (t.distance != null) {
      inner += `<text x="${cx}" ${t.row > 0 ? `y="${(y - 3).toFixed(1)}"` : 'y="2.2" dy=".8em"'} text-anchor="middle" ${_fit(rooms[i].distance, t.distance)} class="sq-dist" pointer-events="none">${attr(t.distance)}</text>`;
    }
  });

  // Etichette delle aree sopra i segnalini (vedi areaLabels)
  inner += areaLabels;

  // 2b) Traiettorie: freccia tratteggiata da chi attacca al bersaglio, con la distanza in metri
  const px = (u) => Math.round((PAD + u * CELL) * 1e9) / 1e9;   // toglie il rumore in virgola mobile della conversione
  const arrows = trajectoryArrows(trajectories, shownPos, comb);
  for (const a of arrows) {
    const x1 = px(a.x1), y1 = px(a.y1), x2 = px(a.x2), y2 = px(a.y2), mx = px(a.lx), my = px(a.ly);
    const len = Math.hypot(x2 - x1, y2 - y1);
    const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
    const label = a.label, lw = label.length * 7 + 12;
    const tc = 'var(--c-ally)';   // un solo colore per tutte le traiettorie
    // punta piena disegnata a mano, in tinta con la linea
    const hl = 11, hw = 6.5;
    const hx = x2 - ux * hl, hy = y2 - uy * hl;   // base della punta; la linea si ferma lì
    const head = `${x2.toFixed(1)},${y2.toFixed(1)} ${(hx - uy * hw).toFixed(1)},${(hy + ux * hw).toFixed(1)} ${(hx + uy * hw).toFixed(1)},${(hy - ux * hw).toFixed(1)}`;
    const lx2 = (len > hl) ? hx : x2;
    inner += `<g pointer-events="none">`
           + `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${lx2.toFixed(1)}" y2="${(lx2 === hx ? hy : y2).toFixed(1)}" stroke="var(--c-paper-hi)" stroke-opacity=".6" stroke-width="5.5" stroke-linecap="round"/>`
           + `<polygon points="${head}" fill="var(--c-paper-hi)" fill-opacity=".6" stroke="var(--c-paper-hi)" stroke-opacity=".6" stroke-width="3" stroke-linejoin="round"/>`
           + `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${lx2.toFixed(1)}" y2="${(lx2 === hx ? hy : y2).toFixed(1)}" stroke="${tc}" stroke-width="2.5" stroke-dasharray="7 5"/>`
           + `<polygon points="${head}" fill="${tc}"/>`
           + `<g transform="translate(${mx.toFixed(1)} ${my.toFixed(1)})"><g class="sq-tag"><rect x="${-lw / 2}" y="-9" width="${lw}" height="18" rx="3" fill="var(--c-paper-hi)" stroke="${tc}" stroke-width="1.5"/>`
           + `<text y="4.5" text-anchor="middle" fill="var(--c-text)">${attr(label)}</text></g></g></g>`;
  }

  // 3) Hit layer trasparente (intercetta i click su ogni cella)
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const { x, y } = cellXY(col, row);
      hitHtml += `<rect class="sq-hit" x="${x}" y="${y}" width="${CELL}" height="${CELL}" data-c="${col}" data-r="${row}"/>`;
    }
  }

  const svgIsNew = _applyLayers(container, cols, rows, {
    board, paint: paintHtml + (buildHtml && `<g pointer-events="none">${buildHtml}</g>`) + (fog ? _fogMarkup(fog, cols, rows) : ''), tok: (tokDefs ? `<defs>${tokDefs}</defs>` : '') + inner, hit: hitHtml,
  });
  container.classList.toggle('grid-edit-active', !!editMode);
  container.classList.toggle('grid-draw-active', !!drawMode);

  // Elenco dei combattenti dentro l'area, sotto le opzioni dell'area
  const hitEl = document.getElementById('area-hit');
  if (hitEl) {
    // Una riga per area: "Cerchio 6m · Lyra: Orco, Goblin" (testo sempre via textContent)
    hitEl.textContent = '';
    for (const { area, names } of areaHits) {
      const author = areaAuthor(area.ownerUid, comb);
      const row = document.createElement('div');
      row.textContent = `${areaLabel(area)}${author ? ' · ' + author : ''}: ${names.length ? names.join(', ') : 'nessuno'}`;
      hitEl.appendChild(row);
    }
  }

  // Hint contestuale nella toolbar
  const hintEl = document.getElementById('grid-hint');
  if (hintEl) {
    hintEl.classList.remove('is-alert');
    if (drawMode && isShapeTool(drawTool)) {
      hintEl.textContent = drawTool === 'circle'
        ? 'Cerchio: premi sul centro e trascina per il raggio'
        : `${drawTool === 'square' ? 'Quadrato' : 'Rettangolo'}: trascina da un angolo all'angolo opposto`;
    } else if (drawMode) {
      hintEl.textContent = drawColor
        ? 'Trascina sulla mappa per colorare'
        : 'Trascina per cancellare il colore (gomma attiva)';
    } else if (presetCircle) {
      hintEl.textContent = `${TEMPLATE_LABEL[placingShape]} di ${fmtM(presetM)}: tocca il centro`;
    } else if (placingShape && !templateOrigin) {
      hintEl.textContent = `${TEMPLATE_LABEL[placingShape]}: tocca la cella di origine`;
    } else if (placingShape && templateOrigin) {
      hintEl.textContent = `${TEMPLATE_LABEL[placingShape]}: muovi per orientare, tocca per confermare`;
    } else if (trajTool) {
      hintEl.textContent = trajectoryFrom ? 'Tocca il bersaglio: un segnalino o una casella' : 'Tocca il segnalino di chi attacca';
    } else if (editMode && isMaster) {
      hintEl.textContent = 'Scegli il pennello e tocca le caselle';
    } else if (fog && !fog.visible.size && !selectedId) {
      hintEl.textContent = 'Nebbia attiva: nessun personaggio in vista';
      hintEl.classList.add('is-alert');
    } else if (showReach) {
      hintEl.textContent = move.speed > 0
        ? `${selComb.name} — raggio di movimento ${fmtM(move.speed)}${move.crawl ? ', strisciando' : ''}${canMove ? ' · tocca la destinazione' : ''}`
        : `${selComb.name} — velocità 0${move.stuck ? ` (${move.stuck.toLowerCase()})` : ''}`;
    } else if (selectedId && selComb) {
      hintEl.textContent = selPos
        ? `${selComb.name} selezionato`
        : `${selComb.name} — ${canMove ? 'tocca una casella per posizionarlo' : 'non è sulla mappa'}`;
    } else if (areaHits.length === 1) {
      const { area, names } = areaHits[0];
      const label = areaLabel(area);
      hintEl.textContent = names.length > 0
        ? `${label} — nel template: ${names.join(', ')}`
        : `${label} — nessun combattente nel template`;
    } else if (areaHits.length > 1) {
      hintEl.textContent = `${areaHits.length} aree sulla mappa`;
    } else {
      hintEl.textContent = '1 casella = 1 m · Tocca un segnalino, poi la destinazione';
    }
  }

  // Aggiorna il contesto usato dal disegno (muri/colore) con drag e assicura il binding.
  _ctx = { cols, rows, wall, occCell, isMaster, editMode: !!editMode, tools, build, paint: cellPaint, drawMode: !!drawMode, drawColor: drawColor ?? null, onSetPaint, drawTool: drawTool || 'brush', onPaintCells, drawSize: drawSize || 1, drawShape: drawShape || 'square', onStrokeEnd, drawFill: drawFill || 'outline', container };
  _bindCellPaint(container);
  _rendering = true;
  try {
    _scene = { cols, rows, wall, build, torches, fog: fog && { visible: fog.visible, explored: fog.explored }, paint: scenePaint, reach, areaCells: templateCells, areas: areaHits, tokens, arrows,
      wallEdit: !!(editMode && isMaster), drawing: !!(editMode && isMaster) || !!drawMode,   // il trascinamento disegna
      // pennellate (muri, terreno, colore): in 3D porte e oggetti non le intercettano; Porta, Oggetto e Gomma li toccano
      strokes: editMode && isMaster ? !['door', 'prop', 'erase'].includes(tools?.brush?.type) : !!drawMode };
    if (_shapeDrag && !(drawMode && !(editMode && isMaster) && isShapeTool(drawTool))) _shapeDrag = null; // strumento cambiato a metà drag
    _updateShape(); // ridisegna l'anteprima della forma in corso
    _syncGround();

    // Contesto letto dai gestori della mappa (legati una volta sola al contenitore): sempre i dati di questo disegno
    _view = {
      cols, rows, pos, comb, solid, shownSolid, occCell, shownOcc, explored: fog?.explored, isMaster, myCombatantId, myOwnedIds, selectedId, editMode, drawMode,
      drawTool, drawSize, drawShape, drawColor, placingShape, templateOrigin, presetM, presetCircle, trajTool,
      selSide, selOff, selTone, colorDrawMode: drawMode && !(editMode && isMaster),
      doors: build.doors, onDoor: tools?.setDoor, onBlocked: tools?.blocked, onSelect, onMove, onSetTemplateOrigin, onCommitTemplate, onTrajectoryPick, onCursorMove,
    };
    // Come faceva la ricostruzione: le anteprime sotto il mouse spariscono e le ridisegna il prossimo movimento
    _clearHover();
    // Se il puntatore è ancora su una cella, evidenziazione e anteprima restano coerenti col nuovo disegno
    if (_hoverCell && _lastPointerType === 'mouse' && _hoverCell.col < cols && _hoverCell.row < rows) {
      _markCell(_hoverCell);
      _applyHover(_hoverCell);
    }
  } finally {
    _rendering = false;
  }
  // I cursori seguono l'esplorato anche a mouse fermo (con un SVG nuovo ci pensa già il fotogramma dopo)
  if (!svgIsNew && fog?.explored !== prevExplored && Object.keys(_cursors).length) _renderCursorOverlay();
  _emitScene();
}

// ─── Suolo ────────────────────────────────────────────────────────────────────
// Un'istanza sola di pittura (terrainPainter, al primo terreno), usata da 2D e 3D. Nella 2D è un'<image> sotto
// il primo strato, fuori dagli strati: cambia solo quando cambiano i terreni.
let _ground = null;
let _groundVersion = 0;     // cresce a ogni ridipintura, anche tra tele diverse
let _shownVersion = 0;      // versione dell'ultima immagine messa nell'SVG
let _encoding = false;
let _painterAsked = false;  // un solo tentativo di caricare il pittore (e un solo avviso) per vista della mappa

// All'uscita dalla sessione e a ogni SVG nuovo: via tela, immagini e URL
export function resetGround() {
  _painterAsked = false;
  _dropGround();
}

function _dropGround() {
  _ground = null;
  _shownVersion = 0;
  _svg?.querySelectorAll(':scope > image[data-ground]').forEach(_removeImage);
}

function _removeImage(img) {
  URL.revokeObjectURL(img.getAttribute('href'));
  img.remove();
}

function _syncGround() {
  const { cols, rows, build } = _scene;
  if (!Object.keys(build.floors).length) { _dropGround(); return; }
  const painter = terrainPainter.loaded();
  if (!painter) {
    if (_painterAsked) return;
    _painterAsked = true;
    // arrivato il modulo si dipinge ciò che c'è allora (mai dati vecchi); SVG tolto = sessione lasciata
    terrainPainter().then(() => {
      if (!_svg?.isConnected) return;
      const before = _groundVersion;
      _syncGround();
      if (_groundVersion !== before) _emitScene();
    });
    return;
  }
  _ground ??= painter.createGround(cols, rows);
  if (_ground.update(build.floors)) _groundVersion++;
  refreshGround();
}

// Una codifica PNG alla volta: durante una pennellata le versioni intermedie si saltano. Con la sola 3D a schermo
// l'SVG è nascosto e non si codifica: map3d.js richiama refreshGround quando torna a vedersi.
export function refreshGround() {
  if (_encoding || !_ground || _shownVersion === _groundVersion || _svg?.closest('[data-view="3d"]')) return;
  const ground = _ground, version = _groundVersion;
  _encoding = true;
  ground.canvas.toBlob((blob) => {
    _encoding = false;
    // SVG tolto (uscita): si lascia tutto, senza ricodificare
    if (!_svg?.isConnected) { _dropGround(); return; }
    if (!blob) return;
    if (ground === _ground) {   // altrimenti: misure o terreni cambiati
      _shownVersion = version;
      _placeGround(blob);
    }
    refreshGround();
  });
}

// L'immagine nuova si mette sopra la vecchia, che si toglie solo a caricamento finito: niente lampi
function _placeGround(blob) {
  const img = document.createElementNS('http://www.w3.org/2000/svg', 'image');
  const { cols, rows } = _scene;
  for (const [k, v] of Object.entries({ 'data-ground': '', class: 'sq-ground-img', x: PAD, y: PAD, width: cols * CELL, height: rows * CELL, 'pointer-events': 'none' })) img.setAttribute(k, v);
  img.addEventListener('load', () => {
    for (let old = img.previousElementSibling; old?.hasAttribute('data-ground'); old = img.previousElementSibling) _removeImage(old);
  });
  img.setAttribute('href', URL.createObjectURL(blob));
  _svg.querySelector(':scope > g[data-layer="board"]').before(img);
}

// Simboli degli oggetti visti dall'alto, in una casella 40×40; `c` = colore dell'oggetto
const INK = 'stroke="var(--c-text)" stroke-width="1.5" stroke-linejoin="round"';
const _disc = (cx, cy, r, c) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${c}" ${INK}/>`;
const _box = (x, y, w, h, c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${c}" ${INK}/>`;
const _line = (d) => `<path d="${d}" fill="none" ${INK}/>`;
const _poly = (points, c) => `<polygon points="${points}" fill="${c}" ${INK}/>`;
const PROP_SYMBOLS = {
  barrel: (c) => _disc(20, 20, 13, c) + _disc(20, 20, 8, c) + _line('M12 20H28'),
  crate:  (c) => _box(8, 8, 24, 24, c) + _line('M8 8L32 32M32 8L8 32'),
  chest:  (c) => _box(7, 11, 26, 18, c) + _line('M7 18H33') + _box(17, 16, 6, 6, 'var(--c-gold)'),
  table:  (c) => _box(5, 9, 30, 22, c) + _line('M5 16H35M5 24H35'),
  pillar: (c) => _disc(20, 20, 13, c) + _disc(20, 20, 8, c),
  torch:  (c) => _line('M20 21V34') + _poly('20,6 26,17 20,23 14,17', c),
  pine:   (c) => _poly('20,3 24,13 35,9 30,20 37,29 25,28 20,37 15,28 3,29 10,20 5,9 16,13', c) + _disc(20, 20, 3, c),
  oak:    (c) => _disc(14, 15, 9, c) + _disc(27, 16, 9, c) + _disc(25, 27, 9, c) + _disc(13, 26, 9, c) + _disc(20, 20, 7, c),
  bush:   (c) => _disc(15, 23, 7, c) + _disc(26, 24, 7, c) + _disc(21, 15, 7, c),
  rock:   (c) => _poly('7,25 11,12 23,7 33,16 31,30 17,34', c) + _line('M11 12L21 18L33 16M21 18L17 34'),
  log:    (c) => _box(5, 14, 30, 12, c) + _disc(34, 20, 6, c) + _disc(34, 20, 2.5, c),
};

// Torcia automatica: il simbolo della torcia in piccolo, contro il suo muro
function _torchMarkup({ col, row, side }) {
  const { x, y } = cellXY(col, row);
  return `<g data-torch transform="translate(${x} ${y}) rotate(${side * 90} 20 20) translate(9 0) scale(.55)">${PROP_SYMBOLS.torch(PROP_COLORS.torch)}</g>`;
}

// Nebbia di guerra: mai visto coperto, esplorato fuori vista velato. Un rettangolo per tratto di riga.
function _fogMarkup({ visible, explored }, cols, rows) {
  let out = '';
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols;) {
      const state = (c) => (visible.has(`${c}_${row}`) ? '' : explored.has(`${c}_${row}`) ? 'fog-dim' : 'fog-unseen');
      const cls = state(col), start = col;
      while (++col < cols && state(col) === cls);
      const { x, y } = cellXY(start, row);
      if (cls) out += `<rect class="${cls}" x="${x}" y="${y}" width="${(col - start) * CELL}" height="${CELL}"/>`;
    }
  }
  return `<g data-layer="fog" pointer-events="none">${out}</g>`;
}

// Ciò che il master ha costruito sopra una casella: tinta del muro, porta (stipiti e anta), oggetto
function _buildMarkup(col, row, key, wall, build) {
  const mat = wall[key] && build.wallMat[key];
  const door = build.doors[key], prop = build.props[key];
  if (!mat && !door && !prop) return '';
  const { x, y } = cellXY(col, row);
  const at = (rot) => `transform="translate(${x} ${y})${rot ? ` rotate(${rot} 20 20)` : ''}"`;
  let out = '';
  if (mat) out += `<rect data-mat="${mat}" x="${x}" y="${y}" width="${CELL}" height="${CELL}" fill="${WALL_TINTS[mat]}" fill-opacity=".65"/>`;
  if (door) {
    const leaf = door === 'open' ? _box(4, 17, 6, 22, WALL_TINTS.wood) : _box(4, 17, 32, 6, WALL_TINTS.wood);
    out += `<g data-door="${door}" ${at(doorVertical(col, row, wall, build.doors) ? 90 : 0)}>`
      + `${_box(0, 14, 4, 12, 'var(--c-wall)')}${_box(36, 14, 4, 12, 'var(--c-wall)')}${leaf}</g>`;
  }
  if (prop) out += `<g data-prop="${prop.kind}" ${at(prop.rot * 90)}>${PROP_SYMBOLS[prop.kind](PROP_COLORS[prop.kind])}</g>`;
  return out;
}

// ─── SVG a strati ─────────────────────────────────────────────────────────────
// L'SVG resta tra un disegno e l'altro: si sostituisce l'innerHTML del solo strato il cui markup è cambiato.
// Si ricrea intero solo se manca (primo disegno, contenitore svuotato da exitToHome) o se cambiano le dimensioni.
const LAYERS = ['board', 'paint', 'tok', 'hit'];
let _svg = null;
let _svgSize = '';
let _layerHtml = {};
let _view = null;
let _overlayRaf = 0;

function _applyLayers(container, cols, rows, html) {
  const size = `${cols}x${rows}`;
  const vb = _viewBoxAttr();
  const isNew = !(_svg?.isConnected && container.contains(_svg)) || _svgSize !== size;
  if (isNew) {
    resetGround();   // prima di togliere il vecchio SVG: le sue immagini hanno URL da revocare
    // solo l'SVG: gli altri figli del contenitore (la vista 3D) restano
    container.querySelector(':scope > svg.sq-svg')?.remove();
    container.insertAdjacentHTML('afterbegin',
      `<svg class="sq-svg" viewBox="${vb}" preserveAspectRatio="xMidYMid meet" width="100%" height="100%"><defs>${HATCH_PATTERN}</defs>`
      + LAYERS.map(k => `<g data-layer="${k}">${html[k]}</g>`).join('') + '</svg>');
    _svg = container.querySelector(':scope > svg.sq-svg');
    _svgSize = size;
    _layerHtml = { ...html };
    _hoverCell = null;
    _ghost = _templateGhost = _drawGhost = _nameTooltip = _shapeGhost = null;   // erano nell'SVG vecchio
  } else {
    for (const k of LAYERS) {
      if (_layerHtml[k] === html[k]) continue;
      _svg.querySelector(`:scope > g[data-layer="${k}"]`).innerHTML = html[k];
      _layerHtml[k] = html[k];
    }
  }
  const vbChanged = isNew || _svg.getAttribute('viewBox') !== vb;
  if (!isNew && vbChanged) _svg.setAttribute('viewBox', vb);
  if (vbChanged) _setUnit();
  // Cursori e barre leggono il layout: con un SVG nuovo o un viewBox cambiato si allineano al fotogramma
  // successivo, non subito dopo la scrittura (layout forzato dell'SVG appena creato)
  if (vbChanged && !_overlayRaf) {
    _overlayRaf = requestAnimationFrame(() => { _overlayRaf = 0; _renderCursorOverlay(); _updateScrollbars(); });
  }
  return isNew;
}

const HATCH_PATTERN = '<pattern id="tpl-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="var(--c-foe)" fill-opacity=".10"/><line x1="0" y1="0" x2="0" y2="7" stroke="var(--c-foe)" stroke-opacity=".45" stroke-width="1.5"/></pattern>';

// Validazione piazzamento: footprint dentro i bordi, niente caselle solide, niente sovrapposizioni
function _canPlace(anchorCol, anchorRow, side, movingId, solid = _view.solid, occCell = _view.occCell) {
  const { cols, rows } = _view;
  if (anchorCol < 0 || anchorRow < 0 || anchorCol + side > cols || anchorRow + side > rows) return false;
  for (let dc = 0; dc < side; dc++) {
    for (let dr = 0; dr < side; dr++) {
      const key = `${anchorCol + dc}_${anchorRow + dr}`;
      if (solid[key]) return false;
      const occId = occCell[key];
      if (occId && occId !== movingId) return false;
    }
  }
  return true;
}

// Rifiuto dovuto solo a ciò che il giocatore non vede (l'anteprima lo dava valido): va detto
function _tryMove(id, col, row, side, movingId) {
  const v = _view;
  if (_canPlace(col, row, side, movingId)) v.onMove(id, col, row);
  else if (!v.isMaster && _canPlace(col, row, side, movingId, v.shownSolid, v.shownOcc)) v.onBlocked?.();
}

let _ghost = null, _templateGhost = null, _drawGhost = null, _nameTooltip = null;

function _newGhostGroup() {
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  g.setAttribute('pointer-events', 'none');
  _svg.appendChild(g);
  return g;
}
// Sincronizza le anteprime dell'SVG con _hover
function _drawHover() {
  if (!_svg?.isConnected || !_view) return;
  const { cell, move, template, draw, shape } = _hover;
  const group = (g, html) => {
    if (html == null) { g?.remove(); return null; }
    if (g?.ownerSVGElement !== _svg) { g?.remove(); g = _newGhostGroup(); }
    g.innerHTML = html;
    return g;
  };
  _ghost         = group(_ghost, move && _moveMarkup(move));
  _templateGhost = group(_templateGhost, template && _templateMarkup(template, cell));
  _drawGhost     = group(_drawGhost, draw && _previewRects(draw.cells, draw.color));
  _shapeGhost    = group(_shapeGhost, shape && _previewRects(shape.cells, shape.color) + _shapeText(shape));

  // Tooltip nome al passaggio del mouse
  const occId = cell && (cell.tokenId ?? _view.shownOcc[`${cell.col}_${cell.row}`]);
  const occ   = occId ? _view.comb[occId] : null;
  if (!occ) { _nameTooltip?.remove(); _nameTooltip = null; return; }
  const { x, y } = cellXY(cell.col, cell.row);
  if (_nameTooltip?.ownerSVGElement !== _svg) {
    _nameTooltip = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    _nameTooltip.setAttribute('class', 'sq-tooltip-name');
    _nameTooltip.setAttribute('text-anchor', 'middle');
    _svg.appendChild(_nameTooltip);
  }
  _nameTooltip.setAttribute('x', x + CELL / 2);
  _nameTooltip.setAttribute('y', y - 6);
  _nameTooltip.textContent = occ.name;
}

function _shapeText({ at, label }) {
  const { x, y } = cellXY(at.col, at.row);
  return `<text x="${x + CELL / 2}" y="${y - 6}" text-anchor="middle" class="sq-dist" pointer-events="none">${label}</text>`;
}

const RING_VARS = { pc: 'var(--c-pc)', ally: 'var(--c-ally)', foe: 'var(--c-foe)', dead: 'var(--c-dead)' };

function _moveMarkup({ col, row, n, ok, tone }) {
  const { x: gx, y: gy } = cellXY(col, row);
  const gw    = n * CELL;
  const color = RING_VARS[ok ? tone : 'dead'];
  return `<rect x="${gx + 1.5}" y="${gy + 1.5}" width="${gw - 3}" height="${gw - 3}" fill="${color}" fill-opacity=".1"
           stroke="${color}" stroke-opacity=".6" stroke-width="1.5" stroke-dasharray="5 4"/>` +
    `<circle cx="${gx + gw / 2}" cy="${gy + gw / 2}" r="${gw / 2 - 4.75}" fill="none"
             stroke="${color}" stroke-opacity=".55" stroke-width="3.5"/>`;
}

function _templateMarkup({ outline, label }, cell) {
  const { x: lx, y: ly } = cellCenterOf(cell.col, cell.row);
  return outlineMarkup(outline, TEMPLATE_COLOR, 0.9, true)
    + `<text x="${lx.toFixed(1)}" y="${(ly - 10).toFixed(1)}" text-anchor="middle" class="sq-dist" pointer-events="none">${attr(label)}</text>`;
}

// Preview di spostamento: footprint sotto il cursore, grigio se la destinazione non è valida
function _moveHover(c, r) {
  const v = _view;
  const canMoveSel = v.selectedId && !((v.editMode && v.isMaster)) && !v.drawMode && !v.trajTool && (v.isMaster || v.myOwnedIds.has(v.selectedId));
  if (!canMoveSel || v.shownOcc[`${c}_${r}`]) return null;   // sopra un token il click seleziona, niente preview
  const col = c - v.selOff;
  const row = r - v.selOff;
  return { col, row, n: v.selSide, ok: _canPlace(col, row, v.selSide, v.selectedId, v.shownSolid, v.shownOcc), tone: v.selTone };
}

// Anteprima del template in corso di piazzamento: segue il mouse una volta fissata l'origine
function _templateHover(c, r) {
  const { placingShape, templateOrigin, presetCircle, presetM } = _view;
  // Cerchio a misura fissa: l'anteprima segue il mouse già prima del clic (il clic lo piazza)
  const origin = templateOrigin || (presetCircle ? { col: c, row: r } : null);
  if (!origin) return null;
  const { distM, angleDeg } = areaGeometryTo(origin.col, origin.row, c, r);
  const size = presetM ?? (distM < 0.5 ? TEMPLATE_MIN_M[placingShape] : distM);
  return { outline: areaOutline({ shape: placingShape, originCol: origin.col, originRow: origin.row, size, angleDeg }), label: fmtM(size) };
}

// Anteprima area pennello/gomma: le celle del blocco N×N (quadrato o maschera
// rotonda, stessa logica di _paintAt/_isInRoundMask) che verrebbero toccate
// cliccando qui. Non per il secchiello (area dipendente dal flood fill, non
// da size/shape).
function _brushHover(c, r) {
  const { drawTool, drawSize, drawShape, drawColor, cols, rows } = _view;
  if (drawTool === 'bucket' || _shapeDrag) return null;
  // Con una forma, prima del drag si evidenzia solo la cella di partenza
  const shape  = isShapeTool(drawTool);
  const size   = shape ? 1 : Math.max(1, Math.min(4, drawSize || 1));
  const offset = Math.floor((size - 1) / 2);
  const round  = !shape && drawShape === 'round';
  const cells  = [];
  for (let dc = 0; dc < size; dc++) {
    for (let dr = 0; dr < size; dr++) {
      if (round && !_isInRoundMask(dc, dr, size)) continue;
      const cc = c - offset + dc;
      const rr = r - offset + dr;
      if (cc >= 0 && rr >= 0 && cc < cols && rr < rows) cells.push(`${cc}_${rr}`);
    }
  }
  return { cells, color: drawColor ?? null };
}

// Anteprime sotto il puntatore per la casella: le usa il mousemove e, dopo un disegno, la casella ancora sotto il puntatore
function _applyHover(cell) {
  const v = _view;
  const { col, row } = cell;
  const occId = cell.tokenId ?? v.shownOcc[`${col}_${row}`];
  _setHover({
    cell,
    name: v.comb[occId]?.name ?? null,   // per il nome intero sotto il puntatore nella vista 3D
    template: v.placingShape ? _templateHover(col, row) : null,
    draw: !v.placingShape && v.colorDrawMode ? _brushHover(col, row) : null,
    move: !v.placingShape && !v.colorDrawMode ? _moveHover(col, row) : null,
  });
}

// .sq-hover dell'SVG: l'unica cosa che si muta dentro gli strati
function _markCell(cell) {
  _svg?.querySelectorAll('.sq.sq-hover').forEach(h => h.classList.remove('sq-hover'));
  if (cell) _svg?.querySelector(`.sq[data-c="${cell.col}"][data-r="${cell.row}"]`)?.classList.add('sq-hover');
}

// Casella sotto il puntatore per l'hover: con l'SVG conta solo il bersaglio dell'evento (una cella cliccabile)
function _hoverTarget(e) {
  if (_surface) return _surface.cellFromPoint(e.clientX, e.clientY);
  const hit = e.target.closest('.sq-hit');
  return hit ? { col: parseInt(hit.dataset.c), row: parseInt(hit.dataset.r) } : null;
}

// Gestori di puntatore della mappa: legati una volta al contenitore (valgono per SVG e superficie),
// leggono _view (l'ultimo disegno) al momento dell'evento
function _bindPointerMap(container) {
  const live = () => _view && (_surface || _svg?.isConnected);   // contenitore svuotato (uscita): niente

  container.addEventListener('mousemove', (e) => {
    if (!live()) return;
    const v = _view;
    if (v.onCursorMove) {
      const now = Date.now();
      if (now - _lastCursorSend >= CURSOR_THROTTLE_MS) {
        _lastCursorSend = now;
        const { col, row } = _screenToGrid(e.clientX, e.clientY);
        if (Number.isFinite(col + row)) v.onCursorMove(Math.max(0, Math.min(v.cols, col)), Math.max(0, Math.min(v.rows, row)));
      }
    }
    if (_lastPointerType !== 'mouse') return;
    _hoverCell = _hoverTarget(e);
    if (_hoverCell) _applyHover(_hoverCell); else _clearHover();
  });

  // solo SVG (con la superficie non c'è .sq-hit): scatta anche a mouse fermo, se sotto cambia la cella
  container.addEventListener('mouseover', (e) => {
    if (_lastPointerType !== 'mouse' || _surface || !live()) return;
    const cell = _hoverTarget(e);
    if (!cell) return;
    _hoverCell = cell;
    _markCell(cell);
  });

  container.addEventListener('mouseleave', () => {
    if (!live()) return;
    _hoverCell = null;
    _markCell(null);
    _clearHover();
    _view.onCursorMove?.(null, null);
  });

  container.addEventListener('click', (e) => {
    if (_panStart?.moved || _consumeGestureClick() || !live()) return;
    let cell;
    if (_surface) cell = _surface.cellFromPoint(e.clientX, e.clientY);
    else {
      const el = e.target.closest('[data-c]');
      cell = el && { col: parseInt(el.dataset.c), row: parseInt(el.dataset.r) };
    }
    if (!cell) return;
    const v = _view;
    const { col, row } = cell;
    const occupantId = cell.tokenId ?? v.shownOcc[`${col}_${row}`];

    // Piazzamento template: primo tocco fissa l'origine, il secondo conferma
    if (v.placingShape) {
      if (v.presetCircle) {
        v.onCommitTemplate(v.placingShape, col, row, v.presetM, 0);
      } else if (!v.templateOrigin) {
        v.onSetTemplateOrigin(col, row);
      } else {
        const { distM, angleDeg } = areaGeometryTo(v.templateOrigin.col, v.templateOrigin.row, col, row);
        const size = v.presetM ?? (distM < 0.5 ? TEMPLATE_MIN_M[v.placingShape] : distM);
        v.onCommitTemplate(v.placingShape, v.templateOrigin.col, v.templateOrigin.row, size, angleDeg);
      }
      return;
    }

    // Traiettoria: il primo tocco sceglie chi attacca, il secondo il bersaglio (segnalino o casella)
    if (v.trajTool) {
      v.onTrajectoryPick?.({ col, row, tokenId: occupantId ?? null });
      return;
    }

    // Modalità modifica (master) o disegno: si dipinge con mousedown/drag (vedi _bindCellPaint)
    if ((v.editMode && v.isMaster) || v.drawMode) return;

    if (occupantId) {
      // Click su token → seleziona/deseleziona
      v.onSelect(occupantId === v.selectedId ? null : occupantId, occupantId);
      return;
    }

    // Porte (strumento Muovi): chiusa si apre; aperta si chiude, ma con un segnalino scelto ci si passa
    const door = v.doors[`${col}_${row}`];
    if (v.onDoor && (!v.explored || v.explored.has(`${col}_${row}`)) && (door === 'closed' || (door === 'open' && !v.selectedId))) {
      v.onDoor(`${col}_${row}`, door === 'closed' ? 'open' : 'closed');
      return;
    }

    if (v.selectedId) {
      // Sposta il token selezionato (la cella cliccata è circa il centro del footprint, come la preview)
      if (v.isMaster || v.myOwnedIds.has(v.selectedId)) {
        const ac = col - v.selOff;
        const ar = row - v.selOff;
        _tryMove(v.selectedId, ac, ar, v.selSide, v.selectedId);
      }
      v.onSelect(null);
      return;
    }

    // Player senza selezione → piazza il proprio token (se non ancora sulla griglia)
    if (!v.isMaster) {
      const placeId = (v.myCombatantId && v.pos[v.myCombatantId] == null)
        ? v.myCombatantId
        : [...v.myOwnedIds].find(id => id !== v.myCombatantId && v.pos[id] == null);
      if (placeId) {
        const side = footprintOf(v.comb[placeId]?.size);
        const off  = Math.floor((side - 1) / 2);
        _tryMove(placeId, col - off, row - off, side, placeId);
      }
    }
  });
}

const INIT_TYPE_CLASS = (c) => c.hpCurrent === 0 ? 'dead' : (c.type === 'creature' ? (c.faction === 'good' ? 'ally' : 'foe') : 'pc');

// opts = { density: 'compact'|'details', myUid, masterUid, acMap }
export function renderInitiativeList(container, sortedCombatants, gridPos, myCombatantId, selectedId, currentTurnId, isMaster, onSelect, combatants, opts = {}) {
  if (!container) return;

  const { density = 'compact', myUid = null, masterUid = null, acMap = {} } = opts;
  const pos = gridPos || {};
  const comb = combatants || {};
  const referenceId = selectedId || myCombatantId;
  const refPos  = referenceId ? pos[referenceId] : null;
  const refSide = referenceId ? footprintOf(comb[referenceId]?.size) : 1;

  const snap = captureFocusState(container);
  let html = '';
  for (const c of sortedCombatants) {
    const v = combatantView(c, myUid, masterUid, acMap);
    const isActive = c.id === currentTurnId;
    const cPos = pos[c.id];
    const ko = c.hpCurrent === 0;

    let distText = '';
    if (refPos && cPos && c.id !== referenceId) {
      const d = squareDistance(refPos.col, refPos.row, refSide, cPos.col, cPos.row, footprintOf(c.size));
      distText = `<span class="grid-initiative-dist">${fmtM(d)}</span>`;
    }

    let cls = 'grid-initiative-item';
    if (isActive)          cls += ' active-turn';
    if (c.id === selectedId) cls += ' selected';
    if (ko)                cls += ' ko';

    // Numero di iniziativa in sola lettura: si modifica dal dettaglio del combattente (card nel pannello
    // laterale). L'editor in riga era inaffidabile — la lista si ricostruisce a ogni snapshot di sessione.
    const cid  = attr(c.id);
    const initNum = `<span class="init-num">${num(c.initiative)}</span>`;

    const thumb = safeImageUrl(c.avatarThumb);
    const letter = attr(tokenMark(c.name));
    const avatar = `<span class="init-av ${INIT_TYPE_CLASS(c)}">${ko ? icon('skull', { size: 15 }) : (thumb ? `<img src="${attr(thumb)}" alt="">` : letter)}</span>`;

    // Vita: barra e valore solo se l'utente può vederli; altrimenti l'accenno del master, se c'è
    const hpPct = c.hpMax > 0 ? Math.min(100, Math.max(0, (c.hpCurrent / c.hpMax) * 100)) : 0;
    let bar = '', val = '';
    if (v.showFullHp) {
      const seg = hpBarSegments(c.hpCurrent, c.hpMax, c.tempHp);
      bar = `<span class="init-bar ${INIT_TYPE_CLASS(c)}"><i style="width:${(seg.hp * 100).toFixed(1)}%"></i>${seg.temp > 0 ? `<b class="t" style="width:${(seg.temp * 100).toFixed(1)}%"></b>` : ''}</span>`;
      const temp = num(c.tempHp) > 0 ? `<span class="init-temp" title="Punti ferita temporanei">+${num(c.tempHp)}</span>` : '';
      val = `<span class="init-val">${num(c.hpCurrent)}/${num(c.hpMax)}${temp}</span>`;
    } else if (v.showHint) {
      val = `<span class="init-val">${healthHintText(hpPct)}</span>`;
    }
    // Creatura con vita nascosta e nessun accenno del master: niente (stesse regole della card)

    // Condizioni: coi dettagli il nome per esteso, senza un pallino del loro colore accanto al nome
    const conds = activeConditions(c.conditions);
    const dots = density !== 'details' && conds.length
      ? `<span class="init-conds" role="img" aria-label="${attr(conds.map(x => x.label).join(', '))}" title="${attr(conds.map(x => x.label).join(', '))}">${conds.map(x => `<i style="--c:${x.color}"></i>`).join('')}</span>` : '';

    let extra = '';
    if (density === 'details') {
      const parts = [];
      if (isDead(c)) parts.push('<b>Morto</b>');
      parts.push(!v.acVisible ? '<span>CA nascosta</span>' : v.ac !== null ? `<span>CA <b>${num(v.ac)}</b></span>` : '');
      if (v.showFullHp && num(c.tempHp) > 0) parts.push(`<span>PF temp. <b class="init-temp">+${num(c.tempHp)}</b></span>`);
      for (const x of conds) parts.push(`<span class="chip" style="--c:${x.color};" title="${attr(x.text)}">${attr(x.label)}</span>`);
      const insp = (c.type === 'player' || c.type === 'pet')
        ? `<button type="button" class="init-insp${c.inspiration ? ' on' : ''}" data-id="${cid}" data-insp-toggle ${v.canEdit ? '' : 'disabled'} title="${c.inspiration ? 'Ispirazione' : 'Nessuna ispirazione'}" aria-label="Ispirazione" aria-pressed="${c.inspiration ? 'true' : 'false'}">${icon('star', { size: 16 })}</button>`
        : '';
      extra = `<div class="init-extra">${parts.filter(Boolean).join('')}${insp}</div>`;
    }

    const whisper = c.type === 'player' && c.ownerUid && c.ownerUid !== myUid
      ? `<button type="button" class="init-whisper" data-whisper-to="${attr(c.ownerUid)}" aria-label="Manda messaggio a ${attr(c.name)}" title="Manda messaggio a ${attr(c.name)}">${icon('quill', { size: 14 })}</button>`
      : '';

    html += `
      <li class="${cls}" data-id="${cid}">
        ${initNum}${avatar}
        <span class="init-who"><span class="grid-initiative-name">${attr(c.name)}</span>${bar}${dots}</span>
        <span class="grid-initiative-meta">${val}${distText}</span>
        ${whisper}
        ${extra}
      </li>`;
  }

  keepInView(container, () => { container.innerHTML = html; });
  restoreFocusState(container, snap);

  container.onclick = (e) => {
    const insp = e.target.closest('[data-insp-toggle]');
    if (insp) {
      if (!insp.disabled) document.dispatchEvent(new CustomEvent('dnd:toggle-inspiration', { detail: { id: insp.dataset.id, current: insp.classList.contains('on') } }));
      return;
    }
    const wh = e.target.closest('[data-whisper-to]');
    if (wh) { document.dispatchEvent(new CustomEvent('dnd:whisper', { detail: { toUid: wh.dataset.whisperTo } })); return; }
    const li = e.target.closest('li[data-id]');
    if (!li) return;
    onSelect(li.dataset.id);
  };
}

// ─── Controlli griglia: reset, zoom, pan ─────────────────────────────────────

let _gridControlsBound = false;
export function initGridControls(onGridReset) {
  if (_gridControlsBound) return;
  _gridControlsBound = true;
  document.getElementById('btn-grid-reset')?.addEventListener('click', () => onGridReset?.());

  function _zoomTo(z) {
    if (!_totalW || !_totalH) return;
    // Centro del viewport corrente in coordinate SVG
    const cx = _panX + (_totalW / _zoom) / 2;
    const cy = _panY + (_totalH / _zoom) / 2;
    _zoom = Math.min(4, Math.max(1, z));
    const maxPanX = _totalW - _totalW / _zoom;
    const maxPanY = _totalH - _totalH / _zoom;
    _panX = Math.min(maxPanX, Math.max(0, cx - (_totalW / _zoom) / 2));
    _panY = Math.min(maxPanY, Math.max(0, cy - (_totalH / _zoom) / 2));
    _reRenderCallback?.();
  }

  document.getElementById('btn-zoom-in')?.addEventListener('click',    () => _zoomTo(_zoom * 1.3));
  document.getElementById('btn-zoom-out')?.addEventListener('click',   () => _zoomTo(_zoom / 1.3));
  document.getElementById('btn-zoom-reset')?.addEventListener('click', () => { _zoom = 1; _panX = 0; _panY = 0; _reRenderCallback?.(); });

  // Pan con drag — pointer events, così funziona anche col touch (solo zoom > 1, non in modifica)
  const container = document.getElementById('grid-container');
  if (!container) return;

  container.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    // Con una superficie si segue solo lo spostamento (chi trascina per ruotare non ha cliccato): la vista è sua
    if (!_surface && (_zoom <= 1 || (_ctx?.editMode && _ctx?.isMaster) || _ctx?.drawMode)) return;
    if (_panStart) return;   // un solo puntatore alla volta
    if (_gesture || _touch.size > 1) return;   // c'è un gesto a due dita
    _panStart = { id: e.pointerId, x: e.clientX, y: e.clientY, px: _panX, py: _panY, moved: false };
  });

  container.addEventListener('pointermove', (e) => {
    if (!_panStart || e.pointerId !== _panStart.id) return;
    const dx = e.clientX - _panStart.x;
    const dy = e.clientY - _panStart.y;
    if (Math.abs(dx) + Math.abs(dy) > (_surface ? tapSlop(e.pointerType) : 3)) _panStart.moved = true;
    if (_panStart.moved && !_surface) {
      const svg  = container.querySelector('svg');
      const rect = container.getBoundingClientRect();
      const scaleX = parseFloat(svg?.viewBox.baseVal.width  ?? 1) / (rect.width  || 1);
      const scaleY = parseFloat(svg?.viewBox.baseVal.height ?? 1) / (rect.height || 1);
      const maxPanX = _totalW - _totalW / _zoom;
      const maxPanY = _totalH - _totalH / _zoom;
      _panX = Math.min(maxPanX, Math.max(0, _panStart.px - dx * scaleX));
      _panY = Math.min(maxPanY, Math.max(0, _panStart.py - dy * scaleY));
      _applyViewBox();
    }
  });

  const _stopPan = () => {
    // un solo ridisegno completo al rilascio, se c'è stato movimento (durante il drag il viewBox si aggiorna e basta)
    if (!_surface && _panStart?.moved && !_panStart.done) { _panStart.done = true; _reRenderCallback?.(); }
    setTimeout(() => { _panStart = null; }, 0);
  };
  container.addEventListener('pointerup',     _stopPan);
  container.addEventListener('pointercancel', _stopPan);
  window.addEventListener('pointerup',        _stopPan);

  // Trackpad e rotellina:
  // - due dita che scorrono (o rotellina) con zoom attivo: la mappa scorre come con le barre (Maiusc = orizzontale);
  // - pizzico sul trackpad (Chrome/Firefox/Edge: rotella con ctrlKey) o Ctrl+rotella: zoom attorno al puntatore,
  //   al posto dello zoom della pagina;
  // - Safari: il pizzico arriva come gesturestart/gesturechange (e.scale), stesso zoom attorno al puntatore.
  const svgPoint = (clientX, clientY) => {
    const ctm = container.querySelector('svg')?.getScreenCTM();
    if (!ctm) return null;
    return new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
  };
  const zoomAt = (newZoom, clientX, clientY) => {
    if (!_totalW || !_totalH) return;
    const p = svgPoint(clientX, clientY);
    if (!p) return;
    const v = zoomAround({ zoom: _zoom, panX: _panX, panY: _panY }, newZoom, p.x, p.y, _totalW, _totalH);
    _zoom = v.zoom; _panX = v.panX; _panY = v.panY;
    _applyViewBox();
  };
  const settle = () => {   // un ridisegno completo quando il gesto si ferma
    clearTimeout(_wheelTimer);
    _wheelTimer = setTimeout(() => _reRenderCallback?.(), 180);
  };

  container.addEventListener('wheel', (e) => {
    if (_gesture || _surface) return;   // c'è già un pizzico a due dita sul touch, o la vista è della superficie
    if (e.ctrlKey) {
      e.preventDefault();
      zoomAt(_zoom * wheelZoomFactor(e.deltaY, e.deltaMode), e.clientX, e.clientY);
      settle();
      return;
    }
    if (_zoom <= 1) return;   // niente da scorrere: la pagina fa il suo
    const svg = container.querySelector('svg');
    const rect = container.getBoundingClientRect();
    if (!svg || !rect.width) return;
    e.preventDefault();
    const k = Math.max(svg.viewBox.baseVal.width / rect.width, svg.viewBox.baseVal.height / (rect.height || 1));
    const lines = e.deltaMode === 1 ? 16 : 1;
    const dx = (e.shiftKey ? e.deltaY : e.deltaX) * lines;
    const dy = (e.shiftKey ? 0 : e.deltaY) * lines;
    _panX = Math.min(_totalW - _totalW / _zoom, Math.max(0, _panX + dx * k));
    _panY = Math.min(_totalH - _totalH / _zoom, Math.max(0, _panY + dy * k));
    _applyViewBox();
    settle();
  }, { passive: false });

  // Safari: eventi di gesto proprietari, e.scale è relativo all'inizio del pizzico. Su iPhone e iPad arrivano anche
  // per le due dita, che hanno già il loro gesto (pointer events): lì vanno solo fermati, o lo zoom si farebbe due volte.
  let safariStartZoom = null;
  container.addEventListener('gesturestart', (e) => { e.preventDefault(); safariStartZoom = _surface || _touch.size ? null : _zoom; });
  container.addEventListener('gesturechange', (e) => {
    if (safariStartZoom == null) return;
    e.preventDefault();
    zoomAt(safariStartZoom * e.scale, e.clientX, e.clientY);
  });
  container.addEventListener('gestureend', (e) => {
    e.preventDefault();
    if (safariStartZoom == null) return;
    safariStartZoom = null;
    settle();
  });
}
