// La mappa in 3D (three.js): telecamera, pavimento, muri, segnalini e gesti (porte e oggetti in Map3DProps.js). Poche draw call: un InstancedMesh per tipo. Si disegna solo quando qualcosa cambia.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getView, setView, refreshCursors } from './GridUI.js';
import { frameFromView, cameraPose, transitionParts } from '../logic/map3dCamera.js';
import { syncTokens, disposeTokens, liftToken } from './Map3DTokens.js';
import { syncLabels, syncGroundLabels } from './Map3DLabels.js';
import { drawGround, groundLabels } from './Map3DGround.js';
import { createProps, masonry, paintWall } from './Map3DProps.js';
import { readBuild, spreadTorches } from '../logic/mapBuild.js';
import { lavaGlow, changes } from './terrainPainter.js';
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
const FOG_TOP = FLOOR_TOP + 0.006;  // sopra suolo, colore e raggio; sotto segnalini e anelli
const TORCH_COLOR = 0xff9a3d, TORCH_POWER = 3 * Math.PI, TORCH_REACH = 7;
const MOON = [0.7, 0.75, 0.86], GLOW = 0x8a8a8a;   // suolo di notte: tinta (sRGB, chiara: neve e sabbia devono restare tali) e forza della lava
// nebbia: come il velo della 2D (.fog-dim in grid.css). DIM scurisce muri e oggetti esplorati ma fuori vista
const FOG_DIM_ALPHA = 0.45, DIM = new THREE.Color().setRGB(0.55, 0.55, 0.55, THREE.SRGBColorSpace), LIT = new THREE.Color(1, 1, 1);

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
  masonry(_s.stones.image, darker(wall, map).getStyle(), [stone(0.3), stone(0.4), stone(0.22)], [stone(0.08), stone(0.18)]);
  _s.stones.needsUpdate = true;
  _s.ink.color.copy(darker(color('--c-text'), color('--c-paper')));   // l'inchiostro è il più scuro dei due, in ogni tema
  const raw = (name) => css.getPropertyValue(name).trim();
  _s.colors = { heading: raw('--c-heading'), text: raw('--c-text'), paperHi: raw('--c-paper-hi'),
    pc: raw('--c-pc'), ally: raw('--c-ally'), foe: raw('--c-foe'), dead: raw('--c-dead'),
    fog: raw('--c-fog'), fogDim: raw('--c-binding-edge') };
  _s.groundKey = '';
  _s.fogRef = null;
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

// Muri (un InstancedMesh per materiale usato, col suo contorno: guscio rovesciato appena più grande), porte e oggetti.
function _placeStructure() {
  const { cols, rows, data } = _s;
  const wall = data?.wall || {}, build = data?.build || readBuild(null);
  const fog = data?.fog, shown = (key) => !fog || fog.explored.has(key);
  const byMat = new Map();
  for (const key of Object.keys(wall)) {
    const [col, row] = key.split('_').map(Number);
    if (!wall[key] || !shown(key) || !(col >= 0 && col < cols && row >= 0 && row < rows)) continue;
    const mat = build.wallMat[key] || 'stone';
    if (!byMat.has(mat)) byMat.set(mat, []);
    byMat.get(mat).push([col, row]);
  }
  _dropWalls();
  const m = new THREE.Matrix4();
  _s.walls = [...byMat].map(([mat, cells]) => {
    const body = new THREE.InstancedMesh(_s.wallShape, _wallMaterial(mat), cells.length);
    const hull = new THREE.InstancedMesh(_s.edgeShape, _s.ink, cells.length);
    cells.forEach(([col, row], i) => {
      m.makeTranslation(col + 0.5, 0, row + 0.5);
      body.setMatrixAt(i, m);
      hull.setMatrixAt(i, m);
    });
    body.userData.cells = cells.map((c) => c.join('_'));
    body.frustumCulled = hull.frustumCulled = false;
    _s.scene.add(body, hull);
    return { body, hull };
  });
  _s.props.update(build, cols, rows, wall, data?.torches, shown);
  _tint();
}

// Esplorato fuori vista: si scurisce la singola istanza, senza ricreare niente
function _dimStructure() {
  const fog = _s.data.fog;
  if (!fog) return;
  for (const mesh of [..._s.walls.map((w) => w.body), ..._s.props.meshes().filter((m) => m.material !== _s.ink)]) {
    mesh.userData.cells.forEach((key, i) => mesh.setColorAt(i, fog.visible.has(key) ? LIT : DIM));
    mesh.instanceColor.needsUpdate = true;
  }
}

// Il velo sul pavimento: un piano solo con un texel per casella (mai visto opaco, esplorato velato)
function _syncFog() {
  const { cols, rows, data, colors } = _s, fog = data?.fog;
  if (!fog) { _dropFog(); return; }
  if (fog === _s.fogRef) return;   // muovendo il puntatore la nebbia è la stessa
  _s.fogRef = fog;
  const px = new Uint8Array(cols * rows * 4);
  const rgb = (css) => { const h = new THREE.Color(css).getHex(); return [h >> 16, (h >> 8) & 255, h & 255]; };
  const unseen = [...rgb(colors.fog), 255], dim = [...rgb(colors.fogDim), Math.round(FOG_DIM_ALPHA * 255)];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const key = `${col}_${row}`;
      // le righe della texture partono dal bordo sud del piano
      if (!fog.visible.has(key)) px.set(fog.explored.has(key) ? dim : unseen, ((rows - 1 - row) * cols + col) * 4);
    }
  }
  if (!_s.fog) {
    const map = new THREE.DataTexture(px, cols, rows);   // magFilter è già Nearest
    map.colorSpace = THREE.SRGBColorSpace;
    map.needsUpdate = true;
    _s.fog = new THREE.Mesh(new THREE.PlaneGeometry(cols, rows).rotateX(-Math.PI / 2).translate(cols / 2, 0, rows / 2),
      new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
    _s.fog.position.y = FOG_TOP;
    _s.fog.renderOrder = 1;   // dopo suolo e tela a terra
    _s.scene.add(_s.fog);
    return;
  }
  const { map } = _s.fog.material;
  if (map.image.data.every((v, i) => v === px[i])) return;
  map.image.data.set(px);
  map.needsUpdate = true;
}

function _dropFog() {
  const mesh = _s.fog;
  if (!mesh) return;
  _s.scene.remove(mesh);
  for (const x of [mesh.geometry, mesh.material.map, mesh.material]) x.dispose();
  _s.fog = _s.fogRef = null;
}

// La pietra segue il tema (vedi _readTheme); gli altri materiali hanno un colore fisso, dipinto una volta sola
function _wallMaterial(mat) {
  if (mat === 'stone') return _s.stone;
  if (!_s.mats.has(mat)) {
    const map = new THREE.CanvasTexture(Object.assign(document.createElement('canvas'), { width: 512, height: 256 }));
    paintWall(map.image, mat);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = _s.stones.anisotropy;
    _s.mats.set(mat, new THREE.MeshLambertMaterial({ map }));
  }
  return _s.mats.get(mat);
}

// Compila di giorno la variante con le luci, così la prima notte non si ferma. Solo se ci sono torce, una volta per vista.
function _warmLights() {
  if (_s.warm || document.documentElement.dataset.theme === 'night' || !_torchLists().some((l) => l.length)) return;
  _s.warm = true;
  const show = (v) => { for (const light of _s.lights) light.visible = v; };
  show(true);
  _s.renderer.compileAsync(_s.scene, _s.camera);   // gli shader partono subito, poi three aspetta per conto suo (anche dopo dispose)
  show(false);
}

// Di notte i colori fissi (materiali, porte, oggetti) si tingono di luna come il suolo
function _tint() {
  const night = document.documentElement.dataset.theme === 'night';
  for (const material of [_s.body, ..._s.mats.values()]) {
    if (night) material.color.setRGB(...MOON, THREE.SRGBColorSpace);
    else material.color.set(0xffffff);
  }
  _lightTorches(night);
}

// Torce a mano e automatiche, in ordine fisso
function _torchLists() {
  const { cols, rows, data } = _s;
  const known = (t) => !data?.fog || data.fog.explored.has(`${t.col}_${t.row}`);   // niente luce da torce mai viste
  const manual = Object.entries(data?.build?.props || {}).filter(([, p]) => p.kind === 'torch')
    .map(([key, p]) => { const [col, row] = key.split('_').map(Number); return { col, row, side: p.rot }; })
    .filter((t) => t.col < cols && t.row < rows && known(t)).sort((a, b) => a.row - b.row || a.col - b.col);
  return [manual, (data?.torches || []).filter(known)];
}

// Luci vere solo di notte. La riserva si vede tutta o per niente: three.js calcola ogni luce visibile anche a
// intensità 0, e con soli due numeri di luci i programmi sono due per materiale. Prima le torce a mano.
function _lightTorches(night) {
  const { lights } = _s;
  const [manual, auto] = night ? _torchLists() : [[], []];
  const on = spreadTorches(manual, lights.length);
  on.push(...spreadTorches(auto, lights.length - on.length));
  lights.forEach((light, i) => {
    const t = on[i];
    light.visible = on.length > 0;
    light.intensity = t ? TORCH_POWER : 0;
    if (!t) return;
    const turn = t.side * Math.PI / 2;   // 0 = nord, in senso orario
    light.position.set(t.col + 0.5 + 0.2 * Math.sin(turn), 1.1, t.row + 0.5 - 0.2 * Math.cos(turn));
  });
}

function _dropWalls() {
  for (const { body, hull } of _s.walls) for (const mesh of [body, hull]) { _s.scene.remove(mesh); mesh.dispose(); }
  _s.walls = [];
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
  mesh.renderOrder = 2;   // dopo il velo della nebbia
  _s.scene.add(mesh);
  _s.mark = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.12, depthWrite: false }));
  _s.mark.visible = false;
  _s.scene.add(_s.mark);
  return mesh;
}

// Si ridipinge solo se è cambiato qualcosa di ciò che mostra
function _paintGround() {
  const d = _s.data;
  if (!_s.ground || !d) return;
  // la casella sotto il dito è un quadratino a sé: cambia a ogni casella e ridipingere la tela la ricaricherebbe tutta
  const { cell, ...hover } = d.hover || {};
  _s.mark.visible = !!cell;
  if (cell) {
    _s.mark.position.set(cell.col + 0.5, FLOOR_TOP + 0.0035, cell.row + 0.5);
    _s.mark.material.color.setStyle(_s.colors.text);
  }
  _s.groundLabels = groundLabels(d);
  // la tela sta sopra il velo (frecce, contorni e anteprime come nella 2D): ciò che la 2D tiene sotto si toglie qui
  const known = (key) => !d.fog || d.fog.explored.has(key);
  const reach = [...(d.reach || [])].filter(known), areaCells = [...(d.areaCells || [])].filter(known);
  // il colore dipinto sopra un terreno: il piano del suolo copre quello del pavimento
  const paint = Object.entries(d.paint || {}).filter(([k]) => d.build?.floors[k] && !d.wall?.[k] && known(k));
  const key = JSON.stringify([reach, areaCells, d.areas, d.arrows, hover, paint]);
  if (key === _s.groundKey) return;
  _s.groundKey = key;
  const { map } = _s.ground.material;
  drawGround(map.image.getContext('2d'), { ...d, reach, areaCells }, _s.ground.userData.px, _s.colors, paint);
  map.needsUpdate = true;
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
    mesh.userData = { version: ground.version, glow: 0, at: changes(ground.canvas, Infinity)?.at, glowAt: 0 };
    _s.scene.add(_s.terrain = mesh);
  }
  mesh = _s.terrain;
  const { material, userData } = mesh;
  if (userData.version !== ground.version) {
    userData.version = ground.version;
    const rect = changes(ground.canvas, userData.at);
    userData.at = rect?.at;
    if (rect) _patch(material.map, ground.canvas, rect);
    else material.map.needsUpdate = true;
  }
  const night = document.documentElement.dataset.theme === 'night';
  if (night) material.color.setRGB(...MOON, THREE.SRGBColorSpace);
  else material.color.set(0xffffff);
  const lit = night && Object.values(d.build.floors).includes('lava');
  material.emissive.set(lit ? GLOW : 0);
  if (lit && userData.glow !== ground.version) {
    userData.glow = ground.version;
    const rect = changes(ground.canvas, userData.glowAt);
    userData.glowAt = rect?.at;
    if (!material.emissiveMap) {
      material.needsUpdate = true;   // lo shader va ricompilato una volta
      material.emissiveMap = new THREE.CanvasTexture(lavaGlow(ground.canvas));
      material.emissiveMap.colorSpace = THREE.SRGBColorSpace;
    } else if (!rect) {
      lavaGlow(ground.canvas, material.emissiveMap.image);
      material.emissiveMap.needsUpdate = true;
    } else if (rect.w) {
      lavaGlow(ground.canvas, material.emissiveMap.image, rect);
      _patch(material.emissiveMap, material.emissiveMap.image, rect);
    }
  }
}

// Ricarica sulla scheda grafica il solo riquadro cambiato di una tela: ricaricarla intera, a ogni pennellata,
// fa scattare il telefono. La texture è capovolta rispetto alla tela, da qui la y
function _patch(texture, canvas, { x, y, w, h }) {
  if (!w) return;
  const part = Object.assign(document.createElement('canvas'), { width: w, height: h });
  part.getContext('2d').drawImage(canvas, x, y, w, h, 0, 0, w, h);
  const source = new THREE.CanvasTexture(part);
  _s.renderer.copyTextureToTexture(source, texture, null, new THREE.Vector2(x, texture.image.height - y - h));
  source.dispose();
}

function _dropTerrain() {
  const mesh = _s.terrain;
  if (!mesh) return;
  _s.scene.remove(mesh);
  for (const x of [mesh.geometry, mesh.material.map, mesh.material.emissiveMap, mesh.material]) x?.dispose();
  _s.terrain = null;
}

// Pavimento e tela a terra dipendono dalle misure: si rifanno solo quando cambiano.
function _dropMap() {
  if (!_s.floor) return;
  _dropFog();
  _s.scene.remove(_s.floor);
  _s.floor.dispose();   // la geometria resta in cache
  _s.scene.remove(_s.ground, _s.mark);
  _s.mark.geometry.dispose();
  _s.mark.material.dispose();
  for (const x of [_s.ground.geometry, _s.ground.material.map, _s.ground.material]) x.dispose();
  _s.floor = _s.ground = null;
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
  const coarse = matchMedia('(pointer: coarse)').matches;
  const lights = Array.from({ length: coarse ? 4 : 8 }, () => Object.assign(new THREE.PointLight(TORCH_COLOR, 0, TORCH_REACH, 1.5), { visible: false }));
  scene.add(...lights);
  const line = { value: new THREE.Color() };
  const stones = new THREE.CanvasTexture(Object.assign(document.createElement('canvas'), { width: 512, height: 256 }));
  stones.colorSpace = THREE.SRGBColorSpace;
  stones.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const ramp = new THREE.DataTexture(new Uint8Array([150, 205, 255]), 3, 1, THREE.RedFormat);   // tre toni piatti
  ramp.needsUpdate = true;
  _s = { container, renderer, canvas, labels, tokens, data: null, scene, camera: new THREE.PerspectiveCamera(8, 1, 1, 100),
    geometry: tile.geometry, material: _floorMaterial(tile.map, line), line, base: new THREE.Color(), stones,
    stone: new THREE.MeshLambertMaterial({ map: stones }), ink: new THREE.MeshBasicMaterial({ side: THREE.BackSide }),
    floor: null, fog: null, fogRef: null, walls: [], mats: new Map(), wallShape: _wallGeometry(WALL_H, 1),
    edgeShape: new THREE.BoxGeometry(1 + 2 * EDGE, WALL_H + EDGE, 1 + 2 * EDGE).translate(0, (WALL_H + EDGE) / 2, 0),
    body: new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: ramp }), flame: new THREE.MeshBasicMaterial({ vertexColors: true }), ramp, ground: null, terrain: null, groundKey: '', groundLabels: [], colors: null, paint: {}, paintKey: '', key: '', cols: 0, rows: 0, t: 0, raf: 0, lost: 0,
    yaw: 0, pitch: PITCH, wallYaw: 0, frames: 0, last: 0, minGap: coarse ? PHONE_GAP : 0, lights, listeners: new AbortController() };
  _s.edgeShape.clearGroups();
  _s.props = createProps(scene, { body: _s.body, ink: _s.ink, flame: _s.flame });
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
  _s.theme = new MutationObserver(() => { _readTheme(); _tint(); _paintFloor(); _paintGround(); _syncTerrain(); _syncFog(); _syncTokens(); invalidate(); });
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
    Object.assign(_s, { floor, cols, rows, ground: _makeGround(cols, rows), groundKey: '' });
  }
  _s.data = data;
  // la scena cambia anche solo muovendo il puntatore: colori, muri e oggetti si rifanno solo se sono diversi
  const paintKey = JSON.stringify(data.paint || {});
  if (resized || paintKey !== _s.paintKey) {
    _s.paintKey = paintKey;
    _s.paint = data.paint || {};
    _paintFloor();
  }
  const fog = data.fog;
  // con la nebbia conta anche quali caselle costruite sono esplorate (il solo pavimento scoperto non ricostruisce)
  const known = fog && [...Object.keys({ ...data.wall, ...data.build?.doors, ...data.build?.props }),
    ...(data.torches || []).map((t) => `${t.col}_${t.row}`)].filter((k) => fog.explored.has(k));
  const key = JSON.stringify([data.wall || {}, data.build?.wallMat, data.build?.doors, data.build?.props, data.torches, known ?? null]);
  const rebuild = resized || key !== _s.key;
  if (rebuild) {
    _s.key = key;
    _placeStructure();
  }
  if (rebuild || fog?.visible !== _s.visible) {
    _s.visible = fog?.visible;
    _dimStructure();
  }
  _syncFog();
  _paintGround();
  _syncTerrain();
  _syncTokens();
  _warmLights();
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
  const rise = Math.max(0.001, part.walls);
  for (const { body, hull } of _s.walls) body.scale.y = hull.scale.y = rise;
  for (const mesh of _s.props.meshes()) { mesh.scale.y = rise; mesh.position.y = FLOOR_TOP; }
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

// Il primo tra pedine, muri, porte e oggetti colpiti, altrimenti il pavimento. Disegnando le pedine non contano; durante
// le pennellate nemmeno porte e oggetti: non devono nascondere le caselle.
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
  if (!data?.strokes) targets.push(..._s.props.meshes().filter((m) => m.material !== _s.ink));
  if (!data?.drawing) {
    for (const t of _s.tokens.children) targets.push(...[t.userData.pawn, t.userData.disc].filter((m) => m.visible));
  }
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
  _dropWalls();
  _s.props.dispose();
  for (const x of [_s.wallShape, _s.edgeShape, _s.body, _s.flame, _s.ramp, ...[..._s.mats.values()].flatMap((m) => [m.map, m])]) x.dispose();
  disposeTokens(_s.tokens);
  _s.labels.remove();
  // geometria e texture della piastrella restano in cache (i dati in CPU valgono ancora): si libera solo la GPU
  for (const x of [_s.geometry, _s.material.map, _s.material, _s.stone, _s.ink, _s.stones]) x.dispose();
  _s.renderer.dispose();
  _s.renderer.forceContextLoss();   // il browser concede pochi contesti: non si aspetta il garbage collector
  _s.canvas.remove();
  _s = null;
}

// Draw call dell'ultimo disegno, muri per materiale e disegni fatti. Disegna solo se ce n'è uno in sospeso.
export function stats() {
  if (!_s) return null;
  if (_s.raf || !_s.frames) _render();
  return { calls: _s.renderer.info.render.calls, walls: _s.walls.map((w) => w.body.count), frames: _s.frames };
}

export const debug = () => _s && { renderer: _s.renderer, floor: _s.floor, camera: _s.camera, ground: _s.ground, mark: _s.mark, fog: _s.fog, terrain: _s.terrain, walls: _s.walls, props: _s.props, lights: _s.lights, tokens: _s.tokens, t: _s.t, render: _render };   // per i test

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
