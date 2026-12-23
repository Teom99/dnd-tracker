// Porte, oggetti e materiali dei muri della vista 3D (le forme sono quelle approvate in spike/3d/terrain.html).
// Ogni tipo presente è un InstancedMesh più il suo contorno: le draw call non dipendono dal numero di caselle.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PROP_COLORS, WALL_TINTS } from '../logic/mapBuild.js';
import { doorVertical } from '../logic/mapScene.js';

const EDGE = 0.025;   // spessore del contorno
const NATURAL = new Set(['pine', 'oak', 'bush', 'rock', 'log']);   // verso e misura un po' diversi a ogni casella

const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const shade = (hex, k) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`;

// ─── Forme (unità = casella, piede a y = 0, verso di rot 0) ────────────────────
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cyl = (rTop, rBottom, h, y, sides = 10) => new THREE.CylinderGeometry(rTop, rBottom, h, sides).translate(0, y, 0);
const cone = (r, h, y) => new THREE.ConeGeometry(r, h, 7).translate(0, y, 0);
const blob = (r, x, y, z) => new THREE.IcosahedronGeometry(r, 0).translate(x, y, z);
const stone = (r, x, y, z) => new THREE.DodecahedronGeometry(r, 0).scale(1.1, 0.75, 0.95).translate(x, y, z);

// [geometria, colore] per parte
const SHAPES = {
  barrel: (c) => [[cyl(0.24, 0.24, 0.56, 0.28), c], [cyl(0.29, 0.29, 0.24, 0.28), c], [cyl(0.3, 0.3, 0.05, 0.15), shade(c, 0.4)], [cyl(0.3, 0.3, 0.05, 0.41), shade(c, 0.4)]],
  crate: (c) => [[box(0.6, 0.56, 0.6, 0, 0.28, 0), c], [box(0.66, 0.08, 0.66, 0, 0.53, 0), shade(c, 0.6)], [box(0.66, 0.08, 0.66, 0, 0.06, 0), shade(c, 0.6)]],
  chest: (c) => [[box(0.66, 0.3, 0.44, 0, 0.15, 0), c], [new THREE.CylinderGeometry(0.22, 0.22, 0.66, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).translate(0, 0.3, 0), shade(c, 1.3)], [box(0.12, 0.16, 0.06, 0, 0.3, 0.23), '#d9a93a']],
  table: (c) => [[box(0.78, 0.09, 0.56, 0, 0.42, 0), c], ...[-1, 1].flatMap((x) => [-1, 1].map((z) => [box(0.09, 0.4, 0.09, x * 0.31, 0.2, z * 0.2), shade(c, 0.6)]))],
  pillar: (c) => [[box(0.66, 0.14, 0.66, 0, 0.07, 0), c], [cyl(0.21, 0.24, 0.84, 0.54), c], [box(0.6, 0.12, 0.6, 0, 1.02, 0), c]],
  // verso il bordo, come appesa a una parete: al centro sparirebbe dentro la pedina di chi ci sta
  torch: () => [[box(0.09, 0.66, 0.09, 0, 0.33, -0.38), PROP_COLORS.log], [box(0.22, 0.08, 0.22, 0, 0.68, -0.34), '#4a4038']],
  pine: (c) => [[cyl(0.08, 0.12, 0.4, 0.2, 6), PROP_COLORS.log], [cone(0.42, 0.6, 0.55), c], [cone(0.32, 0.56, 0.86), shade(c, 1.25)], [cone(0.21, 0.46, 1.09), shade(c, 1.5)]],
  oak: (c) => [[cyl(0.09, 0.13, 0.55, 0.27, 6), PROP_COLORS.log], [blob(0.42, 0, 0.82, 0), c], [blob(0.29, 0.26, 0.68, 0.08), shade(c, 0.8)], [blob(0.27, -0.23, 0.9, -0.08), shade(c, 1.25)]],
  bush: (c) => [[blob(0.27, -0.12, 0.2, -0.05), c], [blob(0.2, 0.26, 0.15, 0.14), shade(c, 0.8)], [blob(0.19, -0.2, 0.14, 0.26), shade(c, 1.25)]],
  rock: (c) => [[stone(0.36, 0, 0.22, 0), c], [stone(0.18, 0.28, 0.1, 0.2), shade(c, 0.8)]],
  log: (c) => [[new THREE.CylinderGeometry(0.17, 0.19, 0.86, 8).rotateZ(Math.PI / 2).translate(0, 0.18, 0), c], [new THREE.CylinderGeometry(0.1, 0.1, 0.9, 8).rotateZ(Math.PI / 2).translate(0, 0.18, 0), shade(c, 1.6)]],
};
const FLAME = () => [[cone(0.12, 0.28, 0.86).translate(0, 0, -0.34), PROP_COLORS.torch], [cone(0.06, 0.16, 0.84).translate(0, 0, -0.24), '#ffd66b']];

// Porta in un muro orizzontale: stipiti ai lati e anta; aperta, l'anta gira sul cardine di sinistra (come nella 2D)
const jambs = () => [-0.42, 0.42].map((x) => [box(0.16, 0.85, 0.34, x, 0.425, 0), PROP_COLORS.pillar]);
const leaf = (w, d, x, z) => [
  [box(w, 0.74, d, x, 0.37, z), WALL_TINTS.wood],
  ...[0.18, 0.56].map((y) => [box(w + 0.02, 0.07, d + 0.02, x, y, z), shade(WALL_TINTS.wood, 0.45)]),
];
SHAPES['door-closed'] = () => [...jambs(), ...leaf(0.66, 0.12, 0, 0)];
SHAPES['door-open'] = () => [...jambs(), ...leaf(0.12, 0.58, -0.28, 0.17)];

// Le parti di una forma fuse in una geometria sola, col colore nei vertici
function merge(parts) {
  return mergeGeometries(parts.map(([g, hex]) => {
    const out = g.index ? g.toNonIndexed() : g;
    const { r, g: green, b } = new THREE.Color(hex);
    const colors = new Float32Array(out.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) colors.set([r, green, b], i);
    out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return out;
  }));
}

// Guscio del contorno: ogni parte ingrandita di EDGE attorno al proprio centro
function hullOf(parts) {
  return mergeGeometries(parts.map(([g]) => {
    g.computeBoundingBox();
    const c = g.boundingBox.getCenter(new THREE.Vector3()), s = g.boundingBox.getSize(new THREE.Vector3());
    const out = g.index ? g.toNonIndexed() : g.clone();
    return out.translate(-c.x, -c.y, -c.z).scale(1 + 2 * EDGE / s.x, 1 + 2 * EDGE / s.y, 1 + 2 * EDGE / s.z).translate(c.x, c.y, c.z);
  }));
}

// materials: { body (colori nei vertici), ink (guscio rovesciato), flame (non illuminata) }
export function createProps(scene, materials) {
  const geometries = new Map();   // nome → [[geometria, materiale], …]
  let meshes = [];
  const geometriesOf = (name) => {
    if (!geometries.has(name)) {
      const parts = SHAPES[name](PROP_COLORS[name]);
      const hull = hullOf(parts);   // prima di merge, che aggiunge i colori alle stesse geometrie
      const list = [[merge(parts), materials.body], [hull, materials.ink]];
      if (name === 'torch') list.push([merge(FLAME()), materials.flame]);
      geometries.set(name, list);
    }
    return geometries.get(name);
  };
  const clear = () => {
    for (const mesh of meshes) { scene.remove(mesh); mesh.dispose(); }
    meshes = [];
  };
  return {
    // `shown(casella)`: con la nebbia il non esplorato non si crea (il verso delle porte guarda comunque tutti i muri)
    update(build, cols, rows, wall = {}, torches = [], shown = () => true) {
      clear();
      const found = new Map();   // nome → [[casella, matrice], …]
      const up = new THREE.Vector3(0, 1, 0);
      const add = (name, key, angleOf, scaleOf = () => 1) => {
        const [col, row] = key.split('_').map(Number);
        if (col >= cols || row >= rows || !shown(key)) return;
        const k = scaleOf(col, row);
        const m = new THREE.Matrix4().compose(new THREE.Vector3(col + 0.5, 0, row + 0.5),
          new THREE.Quaternion().setFromAxisAngle(up, angleOf(col, row)), new THREE.Vector3(k, k, k));
        if (!found.has(name)) found.set(name, []);
        found.get(name).push([key, m]);
      };
      for (const [key, state] of Object.entries(build.doors)) {
        add(`door-${state}`, key, (col, row) => (doorVertical(col, row, wall, build.doors) ? -Math.PI / 2 : 0));
      }
      for (const [key, { kind, rot }] of Object.entries(build.props)) {
        const natural = NATURAL.has(kind);
        add(kind, key, (col, row) => -rot * Math.PI / 2 + (natural ? (hash(row, col) - 0.5) * 0.6 : 0),
          natural ? (col, row) => 0.85 + hash(col, row) * 0.2 : undefined);
      }
      for (const { col, row, side } of torches) add('torch', `${col}_${row}`, () => -side * Math.PI / 2);
      for (const [name, items] of found) {
        for (const [geometry, material] of geometriesOf(name)) {
          const mesh = new THREE.InstancedMesh(geometry, material, items.length);
          items.forEach(([, m], i) => mesh.setMatrixAt(i, m));
          mesh.userData.cells = items.map(([key]) => key);
          mesh.name = name;
          mesh.frustumCulled = false;
          scene.add(mesh);
          meshes.push(mesh);
        }
      }
    },
    meshes: () => meshes,
    dispose() {
      clear();
      for (const list of geometries.values()) for (const [geometry] of list) geometry.dispose();
      geometries.clear();
    },
  };
}

// ─── Materiali dei muri ───────────────────────────────────────────────────────
// Tela 512×256: la metà sinistra veste i fianchi, la destra la cima (vedi _wallGeometry in Map3D.js).
export function masonry(canvas, mortar, side, top, [rows, cols] = [4, 2]) {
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
  half(0, side, rows, cols);
  half(256, top, rows / 2, cols);
}

const PAINTERS = {
  brick: (canvas, c) => masonry(canvas, shade(c, 0.45), [c, shade(c, 1.2), shade(c, 0.85)], [shade(c, 1.45), shade(c, 1.7)], [6, 3]),
  // assi: in piedi sui fianchi, coricate sulla cima
  wood(canvas, c) {
    const g = canvas.getContext('2d');
    for (const [x0, k, flat] of [[0, 1, false], [256, 1.35, true]]) {
      for (let i = 0; i < 4; i++) {
        const at = (x, y, w, h) => (flat ? g.fillRect(x0 + y, x, h, w) : g.fillRect(x0 + x, y, w, h));
        g.fillStyle = shade(c, k * [1, 1.15, 0.9, 1.08][i]);
        at(i * 64, 0, 64, 256);
        g.fillStyle = shade(c, 0.45);
        at(i * 64, 0, 5, 256);
        for (const [x, y, len] of [[22, 20, 90], [44, 130, 70], [30, 200, 40]]) at(i * 64 + x, (y + i * 37) % 180, 3, len);
      }
    }
  },
  // roccia: sassi irregolari
  cave(canvas, c) {
    const g = canvas.getContext('2d');
    g.fillStyle = shade(c, 0.5);
    g.fillRect(0, 0, 512, 256);
    for (const [x0, k] of [[0, 1], [256, 1.4]]) {
      g.save();
      g.beginPath(); g.rect(x0, 0, 256, 256); g.clip();
      for (let j = 0; j < 4; j++) {
        for (let i = 0; i < 4; i++) {
          const x = x0 + i * 72 + (j % 2) * 36 + hash(i, j) * 24 - 10, y = j * 68 + 26 + hash(j, i) * 20;
          g.fillStyle = shade(c, k * (0.8 + hash(i + 7, j) * 0.45));
          g.beginPath();
          for (let p = 0; p < 7; p++) {
            const a = p / 7 * 2 * Math.PI, r = 30 + hash(i * 9 + p, j) * 18;
            g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.85);
          }
          g.fill();
        }
      }
      g.restore();
    }
  },
};
export const paintWall = (canvas, mat) => PAINTERS[mat](canvas, WALL_TINTS[mat]);
