// La mappa in 3D (three.js): telecamera, pavimento, muri e segnalini. Poche draw call: un InstancedMesh per tipo. Si disegna solo quando qualcosa cambia.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getView } from './GridUI.js';
import { frameFromView, cameraPose, lowWalls } from '../logic/map3dCamera.js';
import { syncTokens, disposeTokens } from './Map3DTokens.js';
import { syncLabels } from './Map3DLabels.js';

const PITCH = 55 * Math.PI / 180;   // inclinazione a vista aperta
const RESTORE_MS = 3000;            // oltre, il contesto WebGL perso si considera non recuperabile
const YAW = 0;                      // telecamera a sud
const WALL_H = 0.85, LOW = 0.3;     // altezza del muro in caselle; frazione che resta a quelli davanti a una stanza
const EDGE = 0.035;                 // spessore del contorno
const PAINT_ALPHA = 0.45;           // come sulla mappa 2D
const FLOOR_TOP = 0.025;            // spessore della lastra: i segnalini ci poggiano sopra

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
  const low = lowWalls(inside, cols, rows, YAW);
  const m = new THREE.Matrix4();
  for (const w of walls) { w.body.count = w.hull.count = 0; }
  for (const key of inside) {
    const [col, row] = key.split('_').map(Number);
    const { body, hull } = walls[low.has(key) ? 1 : 0];
    m.makeTranslation(col + 0.5, 0, row + 0.5);
    hull.setMatrixAt(hull.count++, m);
    body.setMatrixAt(body.count++, m);
  }
  for (const { body, hull } of walls) body.instanceMatrix.needsUpdate = hull.instanceMatrix.needsUpdate = true;
}

// Muri alti e bassi, ciascuno col suo contorno (guscio rovesciato, appena più grande).
function _makeWalls(n) {
  return [1, LOW].map((v) => {
    const geometry = _wallGeometry(WALL_H * v, v);
    const edge = new THREE.BoxGeometry(1 + 2 * EDGE, WALL_H * v + EDGE, 1 + 2 * EDGE).translate(0, (WALL_H * v + EDGE) / 2, 0);
    edge.clearGroups();
    const body = new THREE.InstancedMesh(geometry, _s.stone, n), hull = new THREE.InstancedMesh(edge, _s.ink, n);
    body.frustumCulled = hull.frustumCulled = false;   // le istanze cambiano: la sfera di ingombro resterebbe vecchia
    _s.scene.add(body, hull);
    return { body, hull };
  });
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
  _s.floor = null;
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
    floor: null, walls: [], paint: {}, key: '', cols: 0, rows: 0, k: 0, raf: 0, lost: 0 };
  _readTheme();

  // dispose() perde il contesto apposta e l'evento arriva dopo: una vista già smontata si ignora
  const view = _s;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (_s === view) view.lost = setTimeout(onLost, RESTORE_MS); });
  canvas.addEventListener('webglcontextrestored', () => { clearTimeout(view.lost); invalidate(); });
  _s.resize = new ResizeObserver(invalidate);
  _s.resize.observe(container);
  _s.theme = new MutationObserver(() => { _readTheme(); _paintFloor(); _syncTokens(); invalidate(); });
  _s.theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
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
    Object.assign(_s, { floor, cols, rows, walls: _makeWalls(cols * rows) });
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
  _syncTokens();
  invalidate();   // anche zoom e pan passano da qui: ogni ridisegno della 2D avvisa
}

function _syncTokens() {
  syncTokens(_s.tokens, _s.data?.tokens || [], invalidate);
}

export function setProgress(k) {
  if (!_s) return;
  _s.k = k;
  invalidate();
}

function _render() {
  if (!_s) return;
  cancelAnimationFrame(_s.raf);
  _s.raf = 0;
  const { renderer, scene, camera, container, cols, rows } = _s;
  const w = container.clientWidth, h = container.clientHeight;
  if (!w || !h || !cols) return;
  const size = renderer.getSize(new THREE.Vector2());
  if (size.x !== w || size.y !== h) renderer.setSize(w, h, false);
  const frame = frameFromView(getView(), cols, rows, w, h);
  const pose = cameraPose(frame, 0, PITCH, _s.k, w / h);
  camera.fov = pose.fov;
  camera.aspect = w / h;
  camera.position.set(...pose.position);
  const dist = camera.position.distanceTo(new THREE.Vector3(...pose.target));
  camera.near = dist / 10;
  camera.far = dist + 4 * Math.max(cols, rows, frame.cells);
  camera.lookAt(...pose.target);
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  const v = new THREE.Vector3();
  syncLabels(_s.labels, _s.data, (x, y, z) => {
    v.set(x, y + FLOOR_TOP, z).project(camera);   // la render ha già aggiornato le matrici
    return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h };
  });
}

export function invalidate() {
  if (_s && !_s.raf) _s.raf = requestAnimationFrame(_render);
}

export function dispose() {
  _gen++;
  if (!_s) return;
  cancelAnimationFrame(_s.raf);
  clearTimeout(_s.lost);
  _s.resize.disconnect();
  _s.theme.disconnect();
  _dropMap();
  disposeTokens(_s.tokens);
  _s.labels.remove();
  for (const x of [_s.material, _s.stone, _s.ink, _s.stones]) x.dispose();
  _s.renderer.dispose();
  _s.renderer.forceContextLoss();   // il browser concede pochi contesti: non si aspetta il garbage collector
  _s.canvas.remove();
  _s = null;
}

// Draw call dell'ultimo disegno e muri [alti, bassi]
export function stats() {
  if (!_s) return null;
  _render();
  return { calls: _s.renderer.info.render.calls, walls: _s.walls.map((w) => w.body.count) };
}

export const debug = () => _s && { renderer: _s.renderer, floor: _s.floor, render: _render };   // per i test

// Cosa serve a GridUI: casella sotto il puntatore e posizione dei cursori arrivano più avanti,
// per ora nessuna casella e i cursori fuori schermo.
export const surface = {
  cellFromPoint: () => null,
  gridFromPoint: () => null,
  pointFromGrid: () => ({ x: -9999, y: -9999 }),
};
