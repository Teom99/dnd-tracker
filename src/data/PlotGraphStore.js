import {
  ref, get, update, push, onValue, runTransaction, serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import { sanitizeGraph, sanitizeIndex, advancePath, retreatPath, removeNodeUpdates, removeFromPath, canAddEdge, LIMITS } from '../logic/plotGraph.js';

// Regola Firebase mancante: la Console risponde PERMISSION_DENIED
export const RULE_MSG = 'Manca la regola di Firebase per le Trame (vedi CLAUDE.md)';
export function isPermissionError(err) {
  return /permission[_ ]denied/i.test(`${err?.code ?? ''} ${err?.message ?? ''}`);
}

// Le trame del master stanno in plotGraphs/{uid}, fuori da sessions/: sono sue e private.
export class PlotGraphStore {
  constructor(db, uid) {
    this._db  = db;
    this._uid = uid;
  }

  _ref(path = '') {
    const base = `plotGraphs/${this._uid}`;
    return ref(this._db, path ? `${base}/${path}` : base);
  }

  // Una update() multi-path; ogni scrittura tocca anche index/{id}/updatedAt
  _write(graphId, fields, indexFields = {}) {
    const up = { [`index/${graphId}/updatedAt`]: serverTimestamp() };
    for (const [k, v] of Object.entries(fields)) up[`graphs/${graphId}/${k}`] = v;
    for (const [k, v] of Object.entries(indexFields)) up[`index/${graphId}/${k}`] = v;
    up[`graphs/${graphId}/updatedAt`] = serverTimestamp();
    return update(this._ref(), up);
  }

  async listIndex() {
    return sanitizeIndex((await get(this._ref('index'))).val());
  }

  // onError: lettura rifiutata (regola mancante → isPermissionError), mai una lista vuota in silenzio
  listenIndex(cb, onError) {
    return onValue(this._ref('index'), (snap) => cb(sanitizeIndex(snap.val())), onError);
  }

  // contents: nodi, rami e percorso di una trama importata (già passati da importGraph)
  async create(title, contents = {}) {
    const t = String(title ?? '').trim().slice(0, LIMITS.title);
    const index = (await get(this._ref('index'))).val() || {};
    if (Object.keys(index).length >= LIMITS.graphs) throw new Error(`Al massimo ${LIMITS.graphs} trame.`);
    const id = push(this._ref('graphs')).key;
    await update(this._ref(), {
      [`index/${id}`]: { title: t, updatedAt: serverTimestamp(), nodeCount: Object.keys(contents.nodes || {}).length },
      [`graphs/${id}`]: { ...contents, title: t, updatedAt: serverTimestamp() },
    });
    return id;
  }

  async read(graphId) {
    return sanitizeGraph((await get(this._ref(`graphs/${graphId}`))).val());
  }

  rename(graphId, title) {
    const t = String(title ?? '').trim().slice(0, LIMITS.title);
    return this._write(graphId, { title: t }, { title: t });
  }

  remove(graphId) {
    return update(this._ref(), { [`index/${graphId}`]: null, [`graphs/${graphId}`]: null });
  }

  // onError: lettura rifiutata (es. regola mancante, isPermissionError)
  listen(graphId, cb, onError) {
    return onValue(this._ref(`graphs/${graphId}`), (snap) =>
      cb(snap.exists() ? sanitizeGraph(snap.val()) : null), onError);
  }

  async addNode(graphId, node) {
    const count = Object.keys((await get(this._ref(`graphs/${graphId}/nodes`))).val() || {}).length;
    if (count >= LIMITS.nodes) throw new Error(`Al massimo ${LIMITS.nodes} nodi per trama.`);
    const id = push(this._ref(`graphs/${graphId}/nodes`)).key;
    await this._write(graphId, { [`nodes/${id}`]: node }, { nodeCount: count + 1 });
    return id;
  }

  // patch: percorsi relativi al nodo (es. { title, 'creatures/ID': {...}, 'items/ID': null })
  updateNode(graphId, nodeId, patch) {
    const f = {};
    for (const [k, v] of Object.entries(patch)) f[`nodes/${nodeId}/${k}`] = v;
    return this._write(graphId, f);
  }

  moveNode(graphId, nodeId, x, y) {
    return this._write(graphId, { [`nodes/${nodeId}/x`]: x, [`nodes/${nodeId}/y`]: y });
  }

  // graph = trama corrente (sanitizzata): serve a pulire i rami. Il percorso si corregge
  // con una transazione sul valore vero, così non annulla un advance/retreat concorrente.
  async deleteNode(graphId, graph, nodeId) {
    await this._write(graphId, removeNodeUpdates(graph, nodeId), { nodeCount: Math.max(0, Object.keys(graph.nodes).length - 1) });
    await this._path(graphId, (p) => removeFromPath(p, nodeId));
  }

  // graph = trama corrente: i controlli (doppioni, limite) stanno in canAddEdge
  async addEdge(graphId, edge, graph) {
    const check = canAddEdge(graph, edge.from, edge.to);
    if (!check.ok) throw new Error(check.reason);
    const id = push(this._ref(`graphs/${graphId}/edges`)).key;
    await this._write(graphId, { [`edges/${id}`]: edge });
    return id;
  }

  updateEdge(graphId, edgeId, patch) {
    const f = {};
    for (const [k, v] of Object.entries(patch)) f[`edges/${edgeId}/${k}`] = v;
    return this._write(graphId, f);
  }

  deleteEdge(graphId, edgeId) {
    return this._write(graphId, { [`edges/${edgeId}`]: null });
  }

  _path(graphId, fn) {
    return runTransaction(this._ref(`graphs/${graphId}/path`), (cur) => {
      return fn(cur || { visited: [], current: null }); // prima esecuzione: null
    }, { applyLocally: false });
  }

  advance(graphId, nodeId) { return this._path(graphId, (p) => advancePath(p, nodeId)); }
  retreat(graphId)         { return this._path(graphId, (p) => retreatPath(p)); }
}
