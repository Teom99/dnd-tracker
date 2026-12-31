// Segnalini della vista 3D: una pedina su basetta col colore del tipo e, in cima, un disco disegnato come
// il segnalino della mappa 2D (bordo = barra HP, ritratto, iniziale o teschio). Due draw call a segnalino,
// più una per ogni anello a terra. Unità = casella.
import * as THREE from 'three';
import { iconPath } from './icons.js';

const TONES = { pc: '--c-pc', ally: '--c-ally', foe: '--c-foe', dead: '--c-dead' };
const TOP = 0.49;    // quota del disco sopra la pedina (1×1)
const DEAD_Y = 0.05; // un caduto è solo il disco, a terra
const PX = 256;      // lato della texture del disco

const height = (n) => 1 + (n - 1) * 0.4;   // le taglie grandi crescono meno in altezza, o coprirebbero la mappa
export const headY = (n, dead) => (dead ? DEAD_Y : TOP * height(n));
export const headR = (n) => (n * 20 - 3) / (n * 40);   // raggio del disco in frazione del lato, come nella 2D

// Anello piatto a terra; `dashed` tiene un tratto sì e uno no
function ring(inner, outer, dashed) {
  const g = new THREE.RingGeometry(inner, outer, 48).rotateX(-Math.PI / 2);
  if (dashed) g.setIndex([...g.index.array].filter((_, i) => Math.floor(i / 18) % 2 === 0));
  return g;
}

function makeKit() {
  // profilo tornito: basetta larga, collo, piattello che regge il disco
  const profile = [[0, 0], [0.39, 0], [0.39, 0.09], [0.28, 0.11], [0.2, 0.36], [0.36, 0.42], [0.36, 0.46], [0, 0.46]];
  return {
    pawn: new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 24),
    disc: new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2),
    // concentrici: turno o selezione dentro, chi attacca in mezzo, chi è nell'area fuori: si vedono insieme
    marks: { active: ring(0.45, 0.53), selected: ring(0.45, 0.53, true), traj: ring(0.55, 0.62, true), area: ring(0.64, 0.71, true) },
    bodies: Object.fromEntries(Object.keys(TONES).map((t) => [t, new THREE.MeshLambertMaterial({ flatShading: true })])),
    inks: Object.fromEntries(['--c-gold', '--c-ally', '--c-foe'].map((v) => [v, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })])),
  };
}

function makeToken(kit) {
  const texture = new THREE.CanvasTexture(Object.assign(document.createElement('canvas'), { width: PX, height: PX }));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const group = new THREE.Group();
  const pawn = new THREE.Mesh(kit.pawn, kit.bodies.pc);
  const disc = new THREE.Mesh(kit.disc, new THREE.MeshBasicMaterial({ map: texture }));
  const mark = new THREE.Mesh(kit.marks.active, kit.inks['--c-gold']);
  const traj = new THREE.Mesh(kit.marks.traj, kit.inks['--c-ally']);
  const area = new THREE.Mesh(kit.marks.area, kit.inks['--c-foe']);
  mark.position.y = traj.position.y = area.position.y = 0.01;
  group.add(pawn, disc, mark, traj, area);
  group.userData = { pawn, disc, mark, traj, area, key: '', src: '', img: null, token: null };
  return group;
}

function drawDisc(group) {
  const { disc, img, token: t } = group.userData;
  const css = getComputedStyle(document.documentElement);
  const color = (name) => css.getPropertyValue(name).trim();
  const canvas = disc.material.map.image, g = canvas.getContext('2d');
  // stesse misure dell'SVG: raggio n*20-3, bordo 3.5, iniziale tra 13 e 24
  const R = t.n * 20 - 3, ringW = 3.5, body = R - ringW;
  g.setTransform(PX / 2 / R, 0, 0, PX / 2 / R, PX / 2, PX / 2);
  g.fillStyle = color(t.dead ? '--c-track' : '--c-paper-hi');
  g.fillRect(-R, -R, 2 * R, 2 * R);
  if (img?.complete && img.naturalWidth && !t.dead) {
    const s = 2 * body / Math.min(img.naturalWidth, img.naturalHeight);
    g.save();
    g.beginPath(); g.arc(0, 0, body, 0, 2 * Math.PI); g.clip();
    g.drawImage(img, -img.naturalWidth * s / 2, -img.naturalHeight * s / 2, img.naturalWidth * s, img.naturalHeight * s);
    g.restore();
  } else {
    const size = Math.max(13, Math.min(24, 11 + t.n * 4)) * 1.25;   // un po' più grande: il disco è visto di sbieco
    g.fillStyle = color('--c-text');
    if (t.dead) {
      g.save();
      g.translate(-size / 2, -size / 2);
      g.scale(size / 512, size / 512);
      g.fill(new Path2D(iconPath('skull')));
      g.restore();
    } else {
      g.font = `700 ${size}px ${color('--f-display') || 'serif'}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(t.letter, 0, size * 0.05, body * 1.6);   // "G12" si stringe, non tocca il bordo
    }
  }
  g.lineWidth = ringW;
  const arc = (pct, alpha) => {
    g.globalAlpha = alpha;
    g.strokeStyle = color(TONES[t.tone]);
    g.beginPath(); g.arc(0, 0, R - ringW / 2, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * pct); g.stroke();
    g.globalAlpha = 1;
  };
  arc(1, t.dead ? 1 : 0.25);
  if (t.hpPct > 0) arc(t.hpPct, 1);
  disc.material.map.needsUpdate = true;
}

function place(group, t, kit, onImage) {
  const d = group.userData, { pawn, disc, mark, traj, area } = d;
  d.token = t;
  group.position.set(t.col + t.n / 2, 0, t.row + t.n / 2);
  const h = height(t.n);
  group.scale.set(t.n, h, t.n);
  pawn.material = kit.bodies[t.tone];
  const r = headR(t.n);
  pawn.visible = !t.dead;
  d.discY = headY(t.n, t.dead) / h;
  disc.position.set(0, d.discY, 0);
  disc.scale.set(r, 1, r);
  mark.visible = !!(t.active || t.selected);
  mark.geometry = kit.marks[t.active ? 'active' : 'selected'];
  traj.visible = !!t.trajSource;
  area.visible = !!t.inArea;
  if (d.src !== (t.thumb || '')) {
    d.src = t.thumb || '';
    d.img = null;
    if (t.thumb) {
      const img = d.img = new Image();
      img.onload = () => { if (d.img === img) { drawDisc(group); onImage?.(); } };
      img.src = t.thumb;
    }
  }
  const key = [document.documentElement.dataset.theme, t.n, t.tone, t.hpPct, t.dead, t.letter, d.src].join('|');
  if (key !== d.key) {
    d.key = key;
    drawDisc(group);
  }
}

// Transizione: k = 0 il disco è a terra, come il segnalino 2D; k = 1 la pedina è in piedi
export function liftToken(token, k) {
  const { pawn, disc, discY } = token.userData;
  pawn.scale.y = Math.max(0.001, k);
  disc.position.y = 0.015 + (discY - 0.015) * k;
}

function drop(group, token) {
  token.userData.img = null;
  token.userData.disc.material.map.dispose();
  token.userData.disc.material.dispose();
  group.remove(token);
}

// Aggiorna i figli di `group` dai segnalini di tokenViews, riusando quelli con lo stesso id.
// `onImage` è chiamata quando un ritratto finisce di caricarsi (serve ridisegnare).
export function syncTokens(group, tokens, onImage) {
  const kit = (group.userData.kit ??= makeKit());
  const css = getComputedStyle(document.documentElement);
  const paint = (material, name) => material.color.setStyle(css.getPropertyValue(name).trim() || 'gray');
  for (const [tone, name] of Object.entries(TONES)) paint(kit.bodies[tone], name);
  for (const [name, material] of Object.entries(kit.inks)) paint(material, name);

  const old = new Map(group.children.map((c) => [c.name, c]));
  for (const t of tokens) {
    let token = old.get(t.id);
    old.delete(t.id);
    if (!token) {
      token = makeToken(kit);
      token.name = t.id;
      group.add(token);
    }
    place(token, t, kit, onImage);
  }
  for (const token of old.values()) drop(group, token);
}

export function disposeTokens(group) {
  for (const token of [...group.children]) drop(group, token);
  const kit = group.userData.kit;
  if (!kit) return;
  for (const x of [kit.pawn, kit.disc, ...Object.values(kit.marks), ...Object.values(kit.bodies), ...Object.values(kit.inks)]) x.dispose();
  delete group.userData.kit;
}
