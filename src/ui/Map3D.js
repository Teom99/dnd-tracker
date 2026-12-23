// La mappa in 3D (three.js): telecamera, pavimento, muri, segnalini e gesti. Poche draw call: un InstancedMesh per tipo. Si disegna solo quando qualcosa cambia.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getView, setView, refreshCursors } from './GridUI.js';
import { frameFromView, cameraPose, transitionParts } from '../logic/map3dCamera.js';
import { syncTokens, disposeTokens, liftToken } from './Map3DTokens.js';
import { syncLabels, syncGroundLabels } from './Map3DLabels.js';
import { drawGround, groundLabels } from './Map3DGround.js';
import { lavaGlow } from './terrainPainter.js';
import { gestureIntent } from '../logic/map3dGestures.js';
import { zoomAround, wheelZoomFactor, tapSlop, ZOOM_MIN, ZOOM_MAX } from '../logic/touchGestures.js';
import { CELL, PAD } from '../logic/gridMath.js';

const PITCH = 55 * Math.PI / 180;   // inclinazione a vista aperta
const PHONE_GAP = 30;              // ms tra due disegni col dito (30 fps, con margine sul battito dello schermo): il telefono non scalda
const RESTORE_MS = 3000;            // oltre, il contesto WebGL perso si considera non recuperabile
const MIN_PITCH = 35 * Math.PI / 180, MAX_PITCH = 80 * Math.PI / 180;
const GROUND_PX = 48, GROUND_MAX = 2048;   // lato di una casella sulla tela a terra, e della tela
const WALL_H = 0.85;                // altezza del muro in caselle
const EDGE = 0.035;                 // spessore del contorno
const PAINT_ALPHA = 0.45;           // come sulla mappa 2D
const FLOOR_TOP = 0.025;            // spessore della lastra: i segnalini ci poggiano sopra
const MOON = [0.46, 0.56, 0.8], GLOW = 0x8a8a8a;   // suolo di notte: tinta (sRGB) e forza della lava

let _s = null;       // vista montata
let _gen = 0;        // dispose() la alza: un mount ancora in attesa si ritira
let _tile = null;    // Promise di { geometry, map }

function _loadTile() {
  return (_tile ??= new GLTFLoader()
    .loadAsync(new URL('../../assets/3d/floor_tile_small.glb', import.meta.url).href)
    .then((gltf) => {
      let mesh = null;
      gltf.scene.traverse((o) => { if (o.isMesh) mesh ??= o; });
      mesh.geometry.scale(0.5, 0.5, 0.5);   // i pezzi KayKit sono larghi 2 unità
      return { geometry: mesh.geometry, map: mesh.material.map };
    })
    .catch((err) => { _tile = null; throw err; }));
}

// Il colore di ogni casella è quello dell'istanza; la texture ne fa solo le ombreggiature.
// Le fughe si disegnano qui: le caselle si devono poter contare in entrambi i temi.
function _floorMaterial(map, line) {
  const m = new THREE.MeshLambertMaterial({ map });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uLine = line;
    shader.vertexShader = 'varying vec2 vCell;\n' + shader.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\nvCell = (instanceMatrix * vec4(transformed, 1.)).xz;');
    shader.fragmentShader = 'uniform vec3 uLine;\nvarying vec2 vCell;\n' + shader.fragmentShader.replace('#include <color_fragment>',
      `diffuseColor.rgb = vec3(.55 + 1.5 * dot(diffuseColor.rgb, vec3(.2126, .7152, .0722)));
      #include <color_fragment>
      vec2 f = abs(fract(vCell) - .5);
      float e = .5 - max(f.x, f.y);
      float px = fwidth(e);   // da lontano la fuga resta larga almeno un pixel
      float w = max(.018, .7 * px);
      diffuseColor.rgb = mix(diffuseColor.rgb, uLine, .6 * (1. - smoothstep(w - .5 * px, w + .5 * px, e)));`);
  };
  return m;
}

// Un blocco per casella con un solo materiale: i fianchi leggono la metà sinistra della texture, la cima la destra.
// Il muro basso ne usa solo la parte bassa, così i mattoni non si schiacciano.
function _wallGeometry(h, v) {
  const g = new THREE.BoxGeometry(1, h, 1).translate(0, h / 2, 0);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const top = i >= 8 && i < 12;   // BoxGeometry: 4 vertici per faccia, la terza è +y
    uv.setXY(i, (uv.getX(i) + (top ? 1 : 0)) / 2, uv.getY(i) * (top ? 1 : v));
  }
  g.clearGroups();
  return g;
}

function _masonry(canvas, mortar, side, top) {
  const g = canvas.getContext('2d');
  g.fillStyle = mortar;
  g.fillRect(0, 0, 512, 256);
  const half = (x0, shades, rows, cols) => {
    const w = 256 / cols, h = 256 / rows;
    g.save();
    g.beginPath(); g.rect(x0, 0, 256, 256); g.clip();
    for (let row = 0; row < rows; row++) {
      for (let i = -1; i < cols; i++) {
        g.fillStyle = shades[(row * 2 + i + 3) % shades.length];
        g.beginPath(); g.roundRect(x0 + i * w + (row % 2) * w / 2 + 4, row * h + 4, w - 8, h - 8, 8); g.fill();
      }
    }
    g.restore();
  };
  half(0, side, 4, 2);
  half(256, top, 2, 2);
}

function _readTheme() {
  const css = getComputedStyle(document.documentElement);
  const color = (name) => new THREE.Color(css.getPropertyValue(name).trim() || '#808080');
  const map = color('--c-map'), wall = color('--c-wall');
  const lum = (c) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
  const darker = (a, b) => (lum(a) < lum(b) ? a : b);
  // un po' del colore del bordo: col solo fondo mappa il pavimento si confonde col riquadro
  _s.base.copy(map).lerp(color('--c-map-edge'), 0.4);
  _s.line.value.copy(wall);
  const stone = (t) => wall.clone().lerp(map, t).getStyle();
  _masonry(_s.stones.image, darker(wall, map).getStyle(), [stone(0.3), stone(0.4), stone(0.22)], [stone(0.08), stone(0.18)]);
  _s.stones.needsUpdate = true;
  _s.ink.color.copy(darker(color('--c-text'), color('--c-paper')));   // l'inchiostro è il più scuro dei due, in ogni tema
  const raw = (name) => css.getPropertyValue(name).trim();
  _s.colors = { heading: raw('--c-heading'), text: raw('--c-text'), paperHi: raw('--c-paper-hi'),
    pc: raw('--c-pc'), ally: raw('--c-ally'), foe: raw('--c-foe'), dead: raw('--c-dead') };
  _s.groundKey = '';
}

// Colori delle caselle dipinte, mescolati al pavimento in sRGB come nell'SVG.
function _paintFloor() {
  const { floor, base, cols, rows, paint } = _s;
  if (!floor) return;
  const under = base.clone().convertLinearToSRGB(), c = new THREE.Color(), over = new THREE.Color();
  for (let i = 0; i < cols * rows; i++) {
    const hex = paint[`${i % cols}_${Math.floor(i / cols)}`];
    if (hex) c.copy(under).lerp(over.set(hex).convertLinearToSRGB(), PAINT_ALPHA).convertSRGBToLinear();
    floor.setColorAt(i, hex ? c : base);
  }
  floor.instanceColor.needsUpdate = true;
}

function _placeWalls(wall) {
  const { cols, rows, walls } = _s;
  const inside = new Set();
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) if (wall[`${col}_${row}`]) inside.add(`${col}_${row}`);
  }
  const m = new THREE.Matrix4();
  for (const w of walls) { w.body.count = w.hull.count = 0; }
  for (const key of inside) {
    const [col, row] = key.split('_').map(Number);
    const { body, hull } = walls[0];
    m.makeTranslation(col + 0.5, 0, row + 0.5);
    hull.setMatrixAt(hull.count++, m);
    body.setMatrixAt(body.count++, m);
  }
  for (const { body, hull } of walls) {
    body.instanceMatrix.needsUpdate = hull.instanceMatrix.needsUpdate = true;
    body.boundingSphere = null;   // il raggio del puntatore la ricalcola
  }
}

// I muri, tutti alti, col loro contorno (guscio rovesciato, appena più grande).
function _makeWalls(n) {
  const geometry = _wallGeometry(WALL_H, 1);
  const edge = new THREE.BoxGeometry(1 + 2 * EDGE, WALL_H + EDGE, 1 + 2 * EDGE).translate(0, (WALL_H + EDGE) / 2, 0);
  edge.clearGroups();
  const body = new THREE.InstancedMesh(geometry, _s.stone, n), hull = new THREE.InstancedMesh(edge, _s.ink, n);
  body.frustumCulled = hull.frustumCulled = false;   // le istanze cambiano: la sfera di ingombro resterebbe vecchia
  _s.scene.add(body, hull);
  return [{ body, hull }];
}

// La tela a terra: una sola draw call, qualunque sia la mappa.
function _makeGround(cols, rows) {
  const px = Math.min(GROUND_PX, Math.floor(GROUND_MAX / Math.max(cols, rows)));
  const texture = new THREE.CanvasTexture(Object.assign(document.createElement('canvas'), { width: cols * px, height: rows * px }));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(cols, rows).rotateX(-Math.PI / 2).translate(cols / 2, FLOOR_TOP + 0.003, rows / 2),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }));
  mesh.userData.px = px;
  _s.scene.add(mesh);
  return mesh;
}

// Si ridipinge solo se è cambiato qualcosa di ciò che mostra
function _paintGround() {
  const d = _s.data;
  if (!_s.ground || !d) return;
  // il colore dipinto sopra un terreno: il piano del suolo copre quello del pavimento
  const paint = Object.entries(d.paint || {}).filter(([k]) => d.build?.floors[k] && !d.wall?.[k]);
  const key = JSON.stringify([[...(d.reach || [])], [...(d.areaCells || [])], d.areas, d.arrows, d.hover, paint]);
  if (key === _s.groundKey) return;
  _s.groundKey = key;
  const { map } = _s.ground.material;
  drawGround(map.image.getContext('2d'), d, _s.ground.userData.px, _s.colors, paint);
  map.needsUpdate = true;
  _s.groundLabels = groundLabels(d);
}

// Il suolo dipinto: la tela del pittore della 2D, stesa sul pavimento. Si ricarica solo quando viene ridipinta;
// di notte si tinge il materiale e la lava fa luce, la tela non si tocca.
function _syncTerrain() {
  const d = _s.data, ground = d?.ground;
  let mesh = _s.terrain;
  if (mesh && (!ground || mesh.material.map.image !== ground.canvas)) _dropTerrain();
  // col suolo sopra, le lastre scendono: a filo traspaiono a tratti (precisione di profondità)
  if (_s.floor) _s.floor.position.y = ground ? -0.03 : 0;
  if (!ground) return;
  if (!_s.terrain) {
    const map = new THREE.CanvasTexture(ground.canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    mesh = new THREE.Mesh(new THREE.PlaneGeometry(d.cols, d.rows).rotateX(-Math.PI / 2).translate(d.cols / 2, FLOOR_TOP + 0.001, d.rows / 2),
      new THREE.MeshLambertMaterial({ map, transparent: true, depthWrite: false }));
    mesh.renderOrder = -1;   // sempre prima di raggio e aree
    mesh.userData = { version: ground.version, glow: 0 };
    _s.scene.add(_s.terrain = mesh);
  }
  mesh = _s.terrain;
  const { material, userData } = mesh;
  if (userData.version !== ground.version) {
    userData.version = ground.version;
    material.map.needsUpdate = true;
  }
  const night = document.documentElement.dataset.theme === 'night';
  if (night) material.color.setRGB(...MOON, THREE.SRGBColorSpace);
  else material.color.set(0xffffff);
  const lit = night && Object.values(d.build.floors).includes('lava');
  material.emissive.set(lit ? GLOW : 0);
  // shortcut: di notte con la lava ogni pennellata rilegge tutta la tela; se pesa sul telefono, aggiornare solo le caselle cambiate
  if (lit && userData.glow !== ground.version) {
    userData.glow = ground.version;
    if (!material.emissiveMap) material.needsUpdate = true;   // lo shader va ricompilato una volta
    material.emissiveMap?.dispose();
    material.emissiveMap = new THREE.CanvasTexture(lavaGlow(ground.canvas));
    material.emissiveMap.colorSpace = THREE.SRGBColorSpace;
  }
}

function _dropTerrain() {
  const mesh = _s.terrain;
  if (!mesh) return;
  _s.scene.remove(mesh);
  for (const x of [mesh.geometry, mesh.material.map, mesh.material.emissiveMap, mesh.material]) x?.dispose();
  _s.terrain = null;
}

// La mappa (pavimento e muri) dipende dalle misure: si rifà solo quando cambiano.
function _dropMap() {
  if (!_s.floor) return;
  const meshes = [_s.floor, ..._s.walls.flatMap((w) => [w.body, w.hull])];
  for (const mesh of meshes) {
    _s.scene.remove(mesh);
    mesh.dispose();
    if (mesh !== _s.floor) mesh.geometry.dispose();   // quella del pavimento resta in cache
  }
  _s.scene.remove(_s.ground);
  for (const x of [_s.ground.geometry, _s.ground.material.map, _s.ground.material]) x.dispose();
  _s.floor = _s.ground = null;
  _s.walls = [];
}

// false se nel frattempo è arrivato dispose(); lancia se mancano WebGL o il modello.
export async function mount(container, onLost) {
  dispose();
  const gen = _gen;
  const tile = await _loadTile();
  if (gen !== _gen) return false;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  const canvas = renderer.domElement;
  canvas.className = 'map3d';
  canvas.setAttribute('aria-hidden', 'true');
  const labels = document.createElement('div');
  labels.className = 'map3d-labels';
  labels.setAttribute('aria-hidden', 'true');
  container.append(canvas, labels);

  const scene = new THREE.Scene();
  // luce di taglio: senza, le fughe tra le lastre non si vedono (intensità in multipli di π: cima ≈ colore pieno)
  const sun = new THREE.DirectionalLight(0xffffff, 0.5 * Math.PI);
  sun.position.set(-4, 6, 3);
  const tokens = new THREE.Group();
  tokens.position.y = FLOOR_TOP;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x777777, 0.65 * Math.PI), sun, tokens);
  const line = { value: new THREE.Color() };
  const stones = new THREE.CanvasTexture(Object.assign(document.createElement('canvas'), { width: 512, height: 256 }));
  stones.colorSpace = THREE.SRGBColorSpace;
  stones.anisotropy = renderer.capabilities.getMaxAnisotropy();
  _s = { container, renderer, canvas, labels, tokens, data: null, scene, camera: new THREE.PerspectiveCamera(8, 1, 1, 100),
    geometry: tile.geometry, material: _floorMaterial(tile.map, line), line, base: new THREE.Color(), stones,
    stone: new THREE.MeshLambertMaterial({ map: stones }), ink: new THREE.MeshBasicMaterial({ side: THREE.BackSide }),
    floor: null, walls: [], ground: null, terrain: null, groundKey: '', groundLabels: [], colors: null, paint: {}, key: '', cols: 0, rows: 0, t: 0, raf: 0, lost: 0,
    yaw: 0, pitch: PITCH, wallYaw: 0, frames: 0, last: 0, minGap: matchMedia('(pointer: coarse)').matches ? PHONE_GAP : 0, listeners: new AbortController() };
  _readTheme();

  // dispose() perde il contesto apposta e l'evento arriva dopo: una vista già smontata si ignora
  const view = _s;
  // L'attesa corre solo in primo piano: il telefono toglie il contesto in secondo piano e lo ridà al ritorno
  let gone = false;
  const wait = () => {
    clearTimeout(view.lost);
    if (gone && _s === view && document.visibilityState === 'visible') view.lost = setTimeout(onLost, RESTORE_MS);
  };
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); gone = true; wait(); });
  canvas.addEventListener('webglcontextrestored', () => { gone = false; wait(); invalidate(); });
  document.addEventListener('visibilitychange', wait, { signal: _s.listeners.signal });
  _s.resize = new ResizeObserver(invalidate);
  _s.resize.observe(container);
  _s.theme = new MutationObserver(() => { _readTheme(); _paintFloor(); _paintGround(); _syncTerrain(); _syncTokens(); invalidate(); });
  _s.theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  _bindGestures(canvas, _s.listeners.signal);
  // zoom e spostamento li azzera GridUI: qui torna l'angolo di partenza
  document.getElementById('btn-zoom-reset')?.addEventListener('click', () => {
    Object.assign(_s, { yaw: 0, pitch: PITCH });
    invalidate();
  }, { signal: _s.listeners.signal });
  return true;
}

export function update(data) {
  if (!_s || !data) return;
  const { cols, rows } = data;
  const resized = cols !== _s.cols || rows !== _s.rows;
  if (resized) {
    _dropMap();
    const floor = new THREE.InstancedMesh(_s.geometry, _s.material, cols * rows);
    const m = new THREE.Matrix4();
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) floor.setMatrixAt(row * cols + col, m.makeTranslation(col + 0.5, 0, row + 0.5));
    }
    _s.scene.add(floor);
    Object.assign(_s, { floor, cols, rows, walls: _makeWalls(cols * rows), ground: _makeGround(cols, rows), groundKey: '' });
  }
  // la scena cambia anche solo muovendo il puntatore: muri e colori si ricalcolano solo se sono diversi
  const key = JSON.stringify([data.wall || {}, data.paint || {}]);
  if (resized || key !== _s.key) {
    _s.key = key;
    _s.paint = data.paint || {};
    _paintFloor();
    _placeWalls(data.wall || {});
  }
  _s.data = data;
  _paintGround();
  _syncTerrain();
  _syncTokens();
  invalidate();   // anche zoom e pan passano da qui: ogni ridisegno della 2D avvisa
}

function _syncTokens() {
  syncTokens(_s.tokens, _s.data?.tokens || [], invalidate);
}

// t della transizione (vedi transitionParts). Disegna subito (chi anima è già dentro un fotogramma), salvo il limite del telefono.
export function setProgress(t) {
  if (!_s) return;
  _s.t = t;
  if (performance.now() - _s.last < _s.minGap) invalidate();
  else _render();
}

// Mette la telecamera dove dicono zoom, pan e rotazione. false se non c'è ancora niente da inquadrare.
function _pose() {
  const { camera, container, cols, rows } = _s;
  const w = container.clientWidth, h = container.clientHeight;
  if (!w || !h || !cols) return false;
  const frame = frameFromView(getView(), cols, rows, w, h);
  const pose = cameraPose(frame, _s.yaw, _s.pitch, transitionParts(_s.t).camera, w / h);
  camera.fov = pose.fov;
  camera.aspect = w / h;
  camera.position.set(...pose.position);
  const dist = camera.position.distanceTo(new THREE.Vector3(...pose.target));
  camera.near = dist / 10;
  camera.far = dist + 4 * Math.max(cols, rows, frame.cells);
  camera.lookAt(...pose.target);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return true;
}

function _render() {
  if (!_s) return;
  cancelAnimationFrame(_s.raf);
  _s.raf = 0;
  if (!_pose()) return;
  _s.last = performance.now();
  _s.frames++;
  const { renderer, scene, camera, container } = _s;
  const w = container.clientWidth, h = container.clientHeight;
  const size = renderer.getSize(new THREE.Vector2());
  if (size.x !== w || size.y !== h) renderer.setSize(w, h, false);
  // a ogni disegno: un ridisegno dal database a metà transizione rifà muri e segnalini interi
  const part = transitionParts(_s.t);
  for (const { body, hull } of _s.walls) body.scale.y = hull.scale.y = Math.max(0.001, part.walls);
  for (const token of _s.tokens.children) liftToken(token, part.tokens);
  _s.labels.style.opacity = part.tokens;
  renderer.render(scene, camera);
  const v = new THREE.Vector3();
  const project = (x, y, z) => {
    v.set(x, y + FLOOR_TOP, z).project(camera);
    return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h };
  };
  syncLabels(_s.labels, _s.data, project);
  syncGroundLabels(_s.labels, _s.groundLabels, project);
  refreshCursors();
}

// ─── Raggio del puntatore ─────────────────────────────────────────────────────
const _caster = new THREE.Raycaster();
const _floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -FLOOR_TOP);

// Punta il raggio sul punto (coordinate client); false senza vista
function _aim(x, y) {
  if (!_s || !_pose()) return false;
  const r = _s.canvas.getBoundingClientRect();
  _caster.setFromCamera({ x: (x - r.left) / r.width * 2 - 1, y: 1 - (y - r.top) / r.height * 2 }, _s.camera);
  return true;
}

// Punto del piano del pavimento sotto il puntatore, in caselle (anche fuori mappa)
function _ground(x, y) {
  const p = _aim(x, y) && _caster.ray.intersectPlane(_floorPlane, new THREE.Vector3());
  return p ? { col: p.x, row: p.z } : null;
}

// Il primo tra pedine e muri colpiti, altrimenti il pavimento. Disegnando si punta solo il suolo: le pedine
// non devono nascondere le caselle.
function _cellAt(x, y) {
  const r = _s?.canvas.getBoundingClientRect();
  if (!r || x < r.left || x >= r.right || y < r.top || y >= r.bottom) return null;
  const floor = _ground(x, y);
  if (!_s.floor) return null;
  const { cols, rows, data } = _s;
  const inside = (c) => c && c.col >= 0 && c.col < cols && c.row >= 0 && c.row < rows ? c : null;
  const cell = floor && { col: Math.floor(floor.col), row: Math.floor(floor.row) };
  _s.scene.updateMatrixWorld();
  const targets = _s.walls.map((w) => w.body);
  if (!data?.drawing) for (const t of _s.tokens.children) targets.push(...[t.userData.pawn, t.userData.disc].filter((m) => m.visible));
  const hit = _caster.intersectObjects(targets, false)[0];
  if (!hit) return inside(cell);
  if (hit.instanceId != null) {
    const m = new THREE.Matrix4();
    hit.object.getMatrixAt(hit.instanceId, m);
    return { col: Math.floor(m.elements[12]), row: Math.floor(m.elements[14]) };
  }
  const id = hit.object.parent.name;
  const { col, row, n } = hit.object.parent.userData.token;
  const clamp = (v, lo) => Math.max(lo, Math.min(lo + n - 1, v));   // la casella puntata, riportata sotto la pedina
  return { col: clamp(cell?.col ?? col, col), row: clamp(cell?.row ?? row, row), tokenId: id };
}

// ─── Telecamera ───────────────────────────────────────────────────────────────
export function orbit(dYaw, dPitch = 0) {
  if (!_s) return;
  _s.yaw += dYaw;
  _s.pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, _s.pitch + dPitch));
  invalidate();
}

// Zoom e pan sono quelli della 2D (unità dell'SVG): si scrivono solo con setView, che li limita.
const _svgSize = () => [_s.cols * CELL + 2 * PAD, _s.rows * CELL + 2 * PAD];

// Il punto del pavimento preso in `from` finisce in `to`
function _pan(from, to) {
  const a = _ground(from.x, from.y), b = _ground(to.x, to.y);
  if (!a || !b) return;
  const v = getView();
  setView({ zoom: v.zoom, panX: v.panX + (a.col - b.col) * CELL, panY: v.panY + (a.row - b.row) * CELL });
  invalidate();
}

function _zoomAt(zoom, x, y) {
  const g = _ground(x, y);
  if (!g) return;
  zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zoom));   // oltre i limiti la mappa scivolerebbe
  setView(zoomAround(getView(), zoom, PAD + g.col * CELL, PAD + g.row * CELL, ..._svgSize()));
  invalidate();
}

// ─── Gesti ────────────────────────────────────────────────────────────────────
// Qui si muove solo la telecamera: clic, pennellate e anteprime restano a GridUI (che ignora il clic
// in coda a un trascinamento oltre tapSlop, la stessa soglia usata qui per cominciare a ruotare).
function _bindGestures(canvas, signal) {
  const pointers = new Map();   // pointerId → {x, y}
  let drag = null;              // { intent, start, moved }
  let safariZoom = null;
  const on = (target, type, fn, opts) => target.addEventListener(type, fn, { signal, ...opts });
  const pair = () => {
    const [a, b] = [...pointers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  };
  const turn = (from, to) => orbit((from.x - to.x) * 0.01, (to.y - from.y) * 0.006);

  on(canvas, 'pointerdown', (e) => {
    if (e.isPrimary) pointers.clear();
    if (e.pointerType === 'mouse' && e.button > 0) e.preventDefault();   // niente scorrimento col tasto centrale
    const p = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, p);
    const intent = gestureIntent({ pointerType: e.pointerType, button: e.button, pointers: pointers.size, drawing: !!_s.data?.drawing });
    drag = { intent, start: p, moved: false };
  });

  on(canvas, 'pointermove', (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    if (e.pointerType === 'mouse' && !e.buttons) { end(e); return; }   // rilascio mai arrivato
    const p = { x: e.clientX, y: e.clientY };
    const was = pointers.size >= 2 && pair();
    pointers.set(e.pointerId, p);
    if (!drag || drag.intent === 'tool') return;
    if (was) {
      if (drag.intent !== 'zoomPan' && drag.intent !== 'rotateZoom') return;   // un dito alzato: si resta fermi
      const now = pair();
      if (drag.intent === 'zoomPan') _pan(was, now); else turn(was, now);
      _zoomAt(getView().zoom * now.dist / was.dist, now.x, now.y);
      return;
    }
    if (drag.intent !== 'rotate' && drag.intent !== 'pan') return;
    if (!drag.moved) {
      if (Math.abs(p.x - drag.start.x) + Math.abs(p.y - drag.start.y) <= tapSlop(e.pointerType)) return;
      drag.moved = true;
      try { canvas.setPointerCapture(e.pointerId); } catch { /* puntatore già chiuso */ }
    }
    if (drag.intent === 'pan') _pan(prev, p); else turn(prev, p);
  });

  const end = (e) => { pointers.delete(e.pointerId); if (!pointers.size) drag = null; };
  on(window, 'pointerup', end);
  on(window, 'pointercancel', end);
  on(canvas, 'contextmenu', (e) => e.preventDefault());

  // Come sulla 2D: pizzico sul trackpad o Ctrl+rotella = zoom; due dita o rotella scorrono solo se ingranditi
  on(canvas, 'wheel', (e) => {
    const { zoom } = getView();
    if (!e.ctrlKey && zoom <= 1) return;
    e.preventDefault();
    if (e.ctrlKey) { _zoomAt(zoom * wheelZoomFactor(e.deltaY, e.deltaMode), e.clientX, e.clientY); return; }
    const k = e.deltaMode === 1 ? 16 : 1;
    const dx = (e.shiftKey ? e.deltaY : e.deltaX) * k, dy = (e.shiftKey ? 0 : e.deltaY) * k;
    _pan({ x: e.clientX, y: e.clientY }, { x: e.clientX - dx, y: e.clientY - dy });
  }, { passive: false });
  // Safari: il pizzico del trackpad arriva così (su iOS arrivano anche i puntatori: contano quelli)
  on(canvas, 'gesturestart', (e) => { e.preventDefault(); safariZoom = pointers.size ? null : getView().zoom; });
  on(canvas, 'gesturechange', (e) => { e.preventDefault(); if (safariZoom != null) _zoomAt(safariZoom * e.scale, e.clientX, e.clientY); });
}

// Si disegna solo su richiesta: ferma, la vista non consuma niente
export function invalidate() {
  if (_s && !_s.raf) _s.raf = requestAnimationFrame(_tick);
}

function _tick() {
  if (performance.now() - _s.last < _s.minGap) _s.raf = requestAnimationFrame(_tick);
  else _render();
}

export function dispose() {
  _gen++;
  if (!_s) return;
  cancelAnimationFrame(_s.raf);
  clearTimeout(_s.lost);
  _s.resize.disconnect();
  _s.theme.disconnect();
  _s.listeners.abort();
  _dropMap();
  _dropTerrain();
  disposeTokens(_s.tokens);
  _s.labels.remove();
  // geometria e texture della piastrella restano in cache (i dati in CPU valgono ancora): si libera solo la GPU
  for (const x of [_s.geometry, _s.material.map, _s.material, _s.stone, _s.ink, _s.stones]) x.dispose();
  _s.renderer.dispose();
  _s.renderer.forceContextLoss();   // il browser concede pochi contesti: non si aspetta il garbage collector
  _s.canvas.remove();
  _s = null;
}

// Draw call dell'ultimo disegno, muri [alti, bassi] e disegni fatti. Disegna solo se ce n'è uno in sospeso.
export function stats() {
  if (!_s) return null;
  if (_s.raf || !_s.frames) _render();
  return { calls: _s.renderer.info.render.calls, walls: _s.walls.map((w) => w.body.count), frames: _s.frames };
}

export const debug = () => _s && { renderer: _s.renderer, floor: _s.floor, camera: _s.camera, ground: _s.ground, terrain: _s.terrain, walls: _s.walls, tokens: _s.tokens, t: _s.t, render: _render };   // per i test

// Punto del pavimento (in caselle) → coordinate client; fuori schermo finché non c'è niente da inquadrare
function _screenPoint(col, row) {
  if (!_s || !_pose()) return { x: -9999, y: -9999 };
  const v = new THREE.Vector3(col, FLOOR_TOP, row).project(_s.camera);
  const r = _s.canvas.getBoundingClientRect();
  return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
}

// Cosa serve a GridUI
export const surface = {
  cellFromPoint: _cellAt,
  gridFromPoint: _ground,
  pointFromGrid: _screenPoint,
};
