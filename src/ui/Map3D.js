// La mappa in 3D (three.js): per ora telecamera e pavimento. Si disegna solo quando qualcosa cambia.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getView } from './GridUI.js';
import { frameFromView, cameraPose } from '../logic/map3dCamera.js';

const PITCH = 55 * Math.PI / 180;   // inclinazione a vista aperta
const RESTORE_MS = 3000;            // oltre, il contesto WebGL perso si considera non recuperabile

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

// Il pavimento prende i colori della mappa del tema; la texture ne fa solo le ombreggiature.
function _floorMaterial(map, tint) {
  const m = new THREE.MeshLambertMaterial({ map });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uMap = tint;
    shader.fragmentShader = 'uniform vec3 uMap;\n' + shader.fragmentShader.replace('#include <color_fragment>',
      '#include <color_fragment>\ndiffuseColor.rgb = uMap * (.55 + 1.5 * dot(diffuseColor.rgb, vec3(.2126, .7152, .0722)));');
  };
  return m;
}

function _readTheme() {
  const css = getComputedStyle(document.documentElement);
  const map = css.getPropertyValue('--c-map').trim(), edge = css.getPropertyValue('--c-map-edge').trim();
  // un po' del colore del bordo: col solo fondo mappa il pavimento si confonde col riquadro
  if (map && edge) _s.tint.value.set(map).lerp(new THREE.Color(edge), 0.4);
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
  container.append(canvas);

  const scene = new THREE.Scene();
  // luce di taglio: senza, le fughe tra le lastre non si vedono (intensità in multipli di π: cima ≈ colore pieno)
  const sun = new THREE.DirectionalLight(0xffffff, 0.5 * Math.PI);
  sun.position.set(-4, 6, 3);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x777777, 0.65 * Math.PI), sun);
  const tint = { value: new THREE.Color() };
  _s = { container, renderer, canvas, scene, tint, camera: new THREE.PerspectiveCamera(8, 1, 1, 100),
    geometry: tile.geometry, material: _floorMaterial(tile.map, tint), floor: null, cols: 0, rows: 0, k: 0, raf: 0, lost: 0 };
  _readTheme();

  // dispose() perde il contesto apposta e l'evento arriva dopo: una vista già smontata si ignora
  const view = _s;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (_s === view) view.lost = setTimeout(onLost, RESTORE_MS); });
  canvas.addEventListener('webglcontextrestored', () => { clearTimeout(view.lost); invalidate(); });
  _s.resize = new ResizeObserver(invalidate);
  _s.resize.observe(container);
  _s.theme = new MutationObserver(() => { _readTheme(); invalidate(); });
  _s.theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return true;
}

export function update(data) {
  if (!_s || !data) return;
  const { cols, rows } = data;
  if (cols !== _s.cols || rows !== _s.rows) {
    if (_s.floor) { _s.scene.remove(_s.floor); _s.floor.dispose(); }
    const floor = new THREE.InstancedMesh(_s.geometry, _s.material, cols * rows);
    const m = new THREE.Matrix4();
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) floor.setMatrixAt(row * cols + col, m.makeTranslation(col + 0.5, 0, row + 0.5));
    }
    _s.scene.add(floor);
    Object.assign(_s, { floor, cols, rows });
  }
  invalidate();   // anche zoom e pan passano da qui: ogni ridisegno della 2D avvisa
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
  _s.floor?.dispose();
  _s.material.dispose();
  _s.renderer.dispose();
  _s.renderer.forceContextLoss();   // il browser concede pochi contesti: non si aspetta il garbage collector
  _s.canvas.remove();
  _s = null;
}

export const debug = () => _s && { renderer: _s.renderer, floor: _s.floor, render: _render };   // per i test

// Cosa serve a GridUI: casella sotto il puntatore e posizione dei cursori arrivano più avanti,
// per ora nessuna casella e i cursori fuori schermo.
export const surface = {
  cellFromPoint: () => null,
  gridFromPoint: () => null,
  pointFromGrid: () => ({ x: -9999, y: -9999 }),
};
