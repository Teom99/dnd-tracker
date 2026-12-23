// Scritte della vista 3D: uno strato HTML sopra il canvas con nome, distanza ed effetti di ogni segnalino.
// `project(x, y, z)` dà i pixel nel contenitore. Non prende i clic (map3d.css).
import { effectBadges } from './GridUI.js';
import { headY, headR } from './Map3DTokens.js';

const _nodes = new WeakMap();   // strato → Map(id → nodi)

function make(layer) {
  const name = document.createElement('div'), dist = document.createElement('div');
  name.className = 'm3-name';
  dist.className = 'm3-dist';
  const fx = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  fx.setAttribute('class', 'm3-fx');
  layer.append(fx, name, dist);
  return { fx, name, dist, html: '' };
}

const at = (el, { x, y }, shift) => { el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) ${shift}`; };

export function syncLabels(layer, scene, project) {
  const nodes = _nodes.get(layer) || _nodes.set(layer, new Map()).get(layer);
  const gone = new Set(nodes.keys());
  for (const t of scene.tokens || []) {
    gone.delete(t.id);
    const node = nodes.get(t.id) || nodes.set(t.id, make(layer)).get(t.id);
    const cx = t.col + t.n / 2, cz = t.row + t.n / 2, y = headY(t.n, t.dead), r = headR(t.n) * t.n;
    const head = project(cx, y, cz), south = project(cx, 0, cz + t.n * 0.46);
    const px = Math.abs(project(cx + r, y, cz).x - head.x);   // raggio del disco a schermo

    const font = `${Math.min(14, Math.max(9, px / t.n * 0.55)).toFixed(1)}px`;
    node.name.style.setProperty('--m3-font', font);
    node.dist.style.setProperty('--m3-font', font);
    node.name.textContent = t.label;
    at(node.name, south, 'translateX(-50%)');
    node.dist.hidden = t.distance == null;
    node.dist.textContent = t.distance ?? '';
    // i cerchietti della 2D, nelle sue unità (40 a casella), scalati sul disco
    const R = t.n * 20 - 3;
    const html = effectBadges(0, 0, R, t.n, t.effects, t.concentration);
    if (html !== node.html) node.fx.innerHTML = node.html = html;
    at(node.fx, head, `scale(${(px / R).toFixed(3)})`);
    // la distanza sta sopra il disco, più in alto se lì ci sono i cerchietti
    const lift = html ? (6 + (t.n - 1) * 1.5) * px / R : 0;
    at(node.dist, project(cx, y, cz - r), `translate(-50%, calc(-100% - ${lift.toFixed(1)}px))`);
  }
  for (const id of gone) {
    const { fx, name, dist } = nodes.get(id);
    fx.remove(); name.remove(); dist.remove();
    nodes.delete(id);
  }
}

const _ground = new WeakMap();   // strato → nodi delle scritte a terra

// Le scritte di aree, traiettorie e anteprime (groundLabels di Map3DGround).
export function syncGroundLabels(layer, labels, project) {
  const nodes = _ground.get(layer) || _ground.set(layer, []).get(layer);
  labels.forEach(({ x, z, text, cls, lift }, i) => {
    const el = nodes[i] ??= layer.appendChild(document.createElement('div'));
    el.className = cls;
    el.textContent = text;
    at(el, project(x, 0, z), `translate(-50%, ${lift ? `${-50 - 110 * lift}%` : '-50%'})`);
  });
  for (const el of nodes.splice(labels.length)) el.remove();
}
