// Grafo delle trame del master: logica pura (nessun Firebase, nessun DOM).
export const NODE_KINDS = ['start', 'place', 'encounter', 'choice', 'end', 'other'];
export const KIND_LABELS = { start: 'Inizio', place: 'Luogo', encounter: 'Incontro', choice: 'Scelta', end: 'Finale', other: 'Altro' };
export const LIMITS = { graphs: 50, nodes: 200, edges: 400, title: 80, notes: 4000, name: 60, label: 40, count: 20, visited: 1000 };

const COORD_MAX = 100000;
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = (v) => v && typeof v === 'object';
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
// Firebase salva gli array come oggetti con chiavi numeriche.
const listOf = (v) => (Array.isArray(v) ? v : isObj(v) ? Object.keys(v).sort((a, b) => a - b).map((k) => v[k]) : []);
// Chiavi che Firebase accetta (un file importato può averne altre: update() fallirebbe)
const okKey = (k) => k && k !== '__proto__' && k.length <= 100 && !/[.#$[\]/\x00-\x1f\x7f]/.test(k);
const entries = (v) => (isObj(v) ? Object.keys(v).filter((k) => okKey(k) && isObj(v[k])).map((k) => [k, v[k]]) : []);

function sanitizeNode(r, monsterKeys) {
  const x = num(r.x), y = num(r.y);
  if (x === null || y === null) return null;
  const n = {
    x: clamp(x, -COORD_MAX, COORD_MAX), y: clamp(y, -COORD_MAX, COORD_MAX),
    kind: NODE_KINDS.includes(r.kind) ? r.kind : 'other',
    title: str(r.title, LIMITS.title), notes: str(r.notes, LIMITS.notes),
    creatures: {}, people: {}, items: {},
  };
  for (const [id, c] of entries(r.creatures)) {
    const out = { name: str(c.name, LIMITS.name), count: clamp(Math.round(num(c.count) ?? 1), 1, LIMITS.count) };
    if (typeof c.monsterKey === 'string' && c.monsterKey && (!monsterKeys || monsterKeys.has(c.monsterKey))) out.monsterKey = c.monsterKey.slice(0, 80);
    n.creatures[id] = out;
  }
  for (const [id, p] of entries(r.people)) {
    const out = { name: str(p.name, LIMITS.name), note: str(p.note, LIMITS.notes) };
    if (typeof p.charId === 'string' && p.charId) out.charId = p.charId.slice(0, 80);
    n.people[id] = out;
  }
  for (const [id, i] of entries(r.items)) n.items[id] = { name: str(i.name, LIMITS.name), note: str(i.note, LIMITS.notes) };
  return n;
}

export function sanitizeGraph(raw, monsterKeys) {
  const g = isObj(raw) ? raw : {};
  const nodes = {}, edges = {};
  for (const [id, r] of entries(g.nodes)) {
    if (Object.keys(nodes).length >= LIMITS.nodes) break;
    const n = sanitizeNode(r, monsterKeys);
    if (n) nodes[id] = n;
  }
  const seen = new Set();
  for (const [id, r] of entries(g.edges)) {
    if (Object.keys(edges).length >= LIMITS.edges) break;
    const { from, to } = r;
    if (typeof from !== 'string' || typeof to !== 'string' || from === to || !own(nodes, from) || !own(nodes, to)) continue;
    if (seen.has(from + '\n' + to)) continue;
    seen.add(from + '\n' + to);
    edges[id] = { from, to, label: str(r.label, LIMITS.label) };
  }
  const p = isObj(g.path) ? g.path : {};
  return {
    title: str(g.title, LIMITS.title), updatedAt: num(g.updatedAt) ?? 0, nodes, edges,
    path: {
      visited: listOf(p.visited).filter((id) => typeof id === 'string' && own(nodes, id)).slice(-LIMITS.visited),
      current: typeof p.current === 'string' && own(nodes, p.current) ? p.current : null,
    },
  };
}

// File .json di una trama (Esporta/Importa nella home)
export const PLOT_FILE_FORMAT = 'dnd-tracker-trama';

export function exportGraph(graph) {
  const { title, nodes, edges, path } = sanitizeGraph(graph);
  return { format: PLOT_FILE_FORMAT, version: 1, title, nodes, edges, path };
}

// Contenuto di una trama nuova da un file già letto con JSON.parse; lancia un Error con il motivo
export function importGraph(raw) {
  if (!isObj(raw) || Array.isArray(raw) || !isObj(raw.nodes)) throw new Error('Il file non è una trama: manca l\'elenco dei nodi.');
  if (raw.format !== undefined && raw.format !== PLOT_FILE_FORMAT) throw new Error('Il file non è una trama di questo sito.');
  const { title, nodes, edges, path } = sanitizeGraph(raw);
  if (!Object.keys(nodes).length) throw new Error('Il file non ha nodi validi (ogni nodo vuole almeno x e y numerici).');
  return { title, nodes, edges, path };
}

export const plotFileName = (title) => `${String(title ?? '').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 60) || 'trama'}.json`;

export function sanitizeIndex(raw) {
  return entries(raw)
    .map(([id, r]) => ({ id, title: str(r.title, LIMITS.title), updatedAt: num(r.updatedAt) ?? 0, nodeCount: Math.max(0, Math.round(num(r.nodeCount) ?? 0)) }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function pathStates(graph) {
  const { visited, current } = graph.path || { visited: [], current: null };
  const nodes = {}, edges = {};
  const ids = Object.keys(graph.nodes), eids = Object.keys(graph.edges);
  const on = visited.length > 0 || current;
  if (!on) {
    ids.forEach((id) => { nodes[id] = ''; });
    eids.forEach((id) => { edges[id] = ''; });
    return { nodes, edges };
  }
  const taken = new Set(visited);
  const trail = current ? [...visited, current] : visited;
  const pairs = new Set(trail.slice(1).map((id, i) => trail[i] + '\n' + id));
  const next = new Set(), unseen = new Set();
  for (const e of Object.values(graph.edges)) {
    if (e.from === current && !taken.has(e.to)) next.add(e.to);
    if ((taken.has(e.from) || e.from === current) && !taken.has(e.to)) unseen.add(e.to);
  }
  for (const id of ids) {
    nodes[id] = id === current ? 'current' : taken.has(id) ? 'taken' : next.has(id) ? 'next' : unseen.has(id) ? 'unseen' : 'locked';
  }
  for (const id of eids) {
    const e = graph.edges[id];
    edges[id] = pairs.has(e.from + '\n' + e.to) ? 'taken' : e.from === current ? 'next' : nodes[e.to] === 'locked' ? 'locked' : '';
  }
  return { nodes, edges };
}

export function advancePath(path, nodeId) {
  const { visited = [], current = null } = path || {};
  if (current === nodeId) return undefined;
  return { visited: current ? [...visited, current] : [...visited], current: nodeId };
}

export function retreatPath(path) {
  const visited = (path && path.visited) || [];
  if (!visited.length) return undefined;
  return { visited: visited.slice(0, -1), current: visited[visited.length - 1] };
}

// Percorso senza il nodo tolto (undefined = niente da cambiare); toglie le occorrenze e unisce i doppioni consecutivi che ne nascono
export function removeFromPath(path, nodeId) {
  const old = (path && path.visited) || [];
  const oldCur = (path && path.current) ?? null;
  const visited = old.filter((id) => id !== nodeId).filter((id, i, a) => id !== a[i - 1]);
  let current = oldCur;
  if (current === nodeId) current = visited.length ? visited.pop() : null;
  if (current === oldCur && visited.length === old.length) return undefined;
  return { visited, current };
}

// Il percorso non c'è: lo aggiorna chi scrive con una transazione (removeFromPath)
export function removeNodeUpdates(graph, nodeId) {
  const up = { ['nodes/' + nodeId]: null };
  for (const [id, e] of Object.entries(graph.edges)) if (e.from === nodeId || e.to === nodeId) up['edges/' + id] = null;
  return up;
}

export function canAddEdge(graph, from, to) {
  if (!own(graph.nodes, from) || !own(graph.nodes, to)) return { ok: false, reason: 'Il nodo non esiste.' };
  if (from === to) return { ok: false, reason: 'Un nodo non si collega a sé stesso.' };
  const es = Object.values(graph.edges);
  if (es.some((e) => e.from === from && e.to === to)) return { ok: false, reason: 'Questo ramo c\'è già.' };
  if (es.length >= LIMITS.edges) return { ok: false, reason: `Al massimo ${LIMITS.edges} rami per trama.` };
  return { ok: true };
}

export function nodeSummary(node) {
  const count = (o) => Object.keys(o || {}).length;
  const creatures = Object.values(node.creatures || {}).reduce((s, c) => s + (c.count || 1), 0);
  const parts = [];
  if (creatures) parts.push(`${creatures} ${creatures === 1 ? 'creatura' : 'creature'}`);
  const p = count(node.people), i = count(node.items);
  if (p) parts.push(`${p} PNG`);
  if (i) parts.push(`${i} ${i === 1 ? 'oggetto' : 'oggetti'}`);
  return parts.join(' · ');
}

// Coordinate = angolo in alto a sinistra di un cartiglio 220×76 (PlotGraphUI): a destra resta spazio per il ramo
export function newNodePosition(graph, fromId, view) {
  const f = fromId && graph.nodes[fromId];
  const at = f ? { x: f.x + 300, y: f.y } : { x: view?.x ?? 0, y: view?.y ?? 0 };
  const taken = (p) => Object.values(graph.nodes).some((n) => Math.abs(n.x - p.x) < 240 && Math.abs(n.y - p.y) < 100);
  while (taken(at)) at.y += 120;
  return at;
}

// Voce del diario per "Aggiungi allo scontro" da un nodo: groups = [{ base, names }] (nomi già numerati)
export function encounterLogText(groups) {
  const parts = (groups || []).filter((g) => g.names.length).map((g) => (g.names.length > 1 ? `${g.names.length} ${g.base}` : g.names[0]));
  if (!parts.length) return '';
  return 'Il master ha aggiunto ' + (parts.length > 1 ? parts.slice(0, -1).join(', ') + ' e ' + parts[parts.length - 1] : parts[0]);
}
