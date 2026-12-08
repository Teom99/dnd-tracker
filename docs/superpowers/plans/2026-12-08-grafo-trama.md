# Grafo delle possibilità del master (Trame) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Editor privato del master per grafi di trama (nodi, rami, contenuti, percorso illuminato), stile "Pergamena" che segue il tema, apribile dalla home e in partita.

**Architecture:** Logica pura in `src/logic/plotGraph.js` (stati del percorso, sanificazione, operazioni), dati in `src/data/PlotGraphStore.js` su `plotGraphs/{uid}/index|graphs/…` (fuori da `sessions/`), interfaccia SVG fatta in casa in `src/ui/PlotGraphUI.js` (tela) e `src/ui/PlotNodePanel.js` (pannello del nodo), entrate in `src/views/home.js` e nel menu del master.

**Tech Stack:** ES modules senza bundler, Firebase Realtime Database, SVG, test in pagina (`test/run.sh`).

**Spec:** `docs/superpowers/specs/2026-12-07-grafo-trama-design.md`. Prototipo dell'aspetto (variante B): `/private/tmp/claude-501/s/390471664446/scratchpad/grafo/grafo-prova.html` (se non c'è più, la spec descrive l'aspetto).

## Global Constraints

- Percorsi Firebase: `plotGraphs/{uid}/index/{graphId}` = `{title, updatedAt, nodeCount}`; `plotGraphs/{uid}/graphs/{graphId}` = `{title, updatedAt, nodes, edges, path}`. Mai sotto `sessions/`.
- Nodo: `x, y, kind` (`start|place|encounter|choice|end|other`), `title`, `notes`, `creatures/{id}: {monsterKey, name, count}`, `people/{id}: {name, note, charId?}`, `items/{id}: {name, note}`. Ramo: `from, to, label`. Percorso: `path: {visited: [nodeId…], current: nodeId|null}`.
- Etichette dei tipi: Inizio, Luogo, Incontro, Scelta, Finale, Altro.
- Limiti: 50 grafi per master, 200 nodi e 400 rami per grafo; titolo 80, note 4000, nomi 60, etichetta ramo 40 caratteri; `count` 1–20.
- Rami orientati; niente ramo da un nodo a sé stesso né due rami uguali `from→to`; cicli ammessi; `visited` può ripetere nodi.
- Stati: `current`; `taken` (in `visited`); `next` (destinazione di un ramo in uscita da `current`, non `taken`); `unseen` (destinazione di un ramo in uscita da un nodo `taken`, non visitata); `locked` (resto; titolo mostrato "???" quando il percorso è acceso). Ramo `taken` = coppia consecutiva di `visited` (con `current` in coda). Percorso vuoto → tutti normali.
- Ogni nodo/ramo si salva per conto suo (`update` sul figlio); spostamento → solo `x, y` al rilascio; percorso solo con transazione (`applyLocally: false`) e updater puri.
- Stile "Pergamena" che segue il tema: solo variabili `--c-*`, nessun colore letterale, nessuna emoji; bottoni solo-icona con `aria-label` e `title`; testi sempre escape/`textContent`; conferme con `askConfirm` (mai `confirm()`); clic fuori con `composedPath`.
- Nessuna scrittura nei listener; ogni `onValue` conservato e staccato; `exitToHome` chiude l'editor e stacca il listener.
- `PERMISSION_DENIED` su `plotGraphs` → messaggio "Manca la regola di Firebase per le Trame (vedi CLAUDE.md)".
- Ogni task aggiorna `CLAUDE.md` per ciò che tocca e lascia `bash test/run.sh` verde.

## Review Focus

1. Eliminare un nodo che sta a metà del percorso o è `current` → percorso coerente, `current` sull'ultimo nodo rimasto, nessun ramo `taken` verso il vuoto (Task 1).
2. Dati sporchi o vecchi (nodo senza `x`, `kind` sconosciuto, ramo verso un nodo che non esiste, `visited` con id inesistenti) → il grafo si disegna e le voci rotte si ignorano (Task 1).
3. Due rami uguali, ramo su sé stesso, ramo oltre il limite → rifiutati con un motivo, nessuna scrittura (Task 1 `canAddEdge`).
4. Il master scrive nelle note di un nodo mentre arriva un aggiornamento dall'altro dispositivo → il testo che sta scrivendo resta (Task 4).
5. Regola di Firebase mancante → messaggio chiaro, non una lista vuota silenziosa (Task 2 e Task 5).

---

### Task 1: Logica pura del grafo

**Files:**
- Create: `src/logic/plotGraph.js`, `test/plotGraph.html`

**Interfaces:**
- Produces (pure, da `src/logic/plotGraph.js`):
  - `NODE_KINDS = ['start','place','encounter','choice','end','other']`, `KIND_LABELS` (Inizio, Luogo, Incontro, Scelta, Finale, Altro), `LIMITS = {graphs:50, nodes:200, edges:400, title:80, notes:4000, name:60, label:40, count:20}`
  - `sanitizeGraph(raw, monsterKeys?: Set) -> {title, updatedAt, nodes: {id: Node}, edges: {id: Edge}, path: {visited: string[], current: string|null}}` — scarta nodi senza coordinate finite (o le limita a ±100000), `kind` sconosciuto → `other`, ramo con `from`/`to` inesistenti o uguali → scartato, `visited`/`current` filtrati sui nodi esistenti, creature con `monsterKey` non in `monsterKeys` (se dato) → senza `monsterKey`, testi accorciati ai `LIMITS`
  - `sanitizeIndex(raw) -> Array<{id, title, updatedAt, nodeCount}>` ordinato per `updatedAt` decrescente
  - `pathStates(graph) -> {nodes: {id: 'current'|'taken'|'next'|'unseen'|'locked'|''}, edges: {id: 'taken'|'next'|'locked'|''}}`
  - `advancePath(path, nodeId) -> path` (aggiunge `current` precedente in coda a `visited` e imposta `current = nodeId`; stesso nodo di `current` → `undefined`)
  - `retreatPath(path) -> path|undefined` (`current` ← ultimo di `visited`, che si accorcia; vuoto → `undefined`)
  - `removeNodeUpdates(graph, nodeId) -> object` (aggiornamenti multi-path relativi al grafo: `nodes/{id}: null`, `edges/{e}: null` per i suoi rami, `path` ricalcolato)
  - `canAddEdge(graph, from, to) -> {ok: true} | {ok: false, reason: string}`
  - `nodeSummary(node) -> string` ("5 creature · 1 PNG · 1 oggetto", vuoto se nulla)
  - `newNodePosition(graph, fromId|null, view?) -> {x, y}` (a destra del nodo di partenza, scalando in basso se occupato; senza partenza: centro della vista o 0,0)

- [ ] **Step 1: Failing tests** in `test/plotGraph.html` (stile di `test/effects.html`): grafo di esempio A→B, A→C, B→D, C→D, D→A (ciclo); `pathStates` con `visited [A,B]`, `current D`: A,B `taken` (A resta `taken` anche se raggiungibile da D), D `current`, C `unseen`, rami A→B e B→D `taken`, D→A `next`, A→C e C→D `''`; percorso vuoto → tutti `''`; `advancePath` / `retreatPath` (anche `visited` con nodo ripetuto); `removeNodeUpdates` su B a metà percorso → `visited [A]`, `current D`, rami di B a null; su D (`current`) → `current B`; `canAddEdge` rifiuta A→A, A→B doppio, nodo inesistente, oltre 400 rami; `sanitizeGraph` su dati sporchi (Review Focus 2) non lancia e scarta le voci rotte; `nodeSummary` singolare/plurale; `sanitizeIndex` ordina e accorcia
- [ ] **Step 2:** `bash test/run.sh plotGraph.html` → FAIL
- [ ] **Step 3:** Implementa
- [ ] **Step 4:** `bash test/run.sh plotGraph.html` → PASS
- [ ] **Step 5:** Commit `feat(trame): logica pura del grafo`

### Task 2: Dati su Firebase

**Files:**
- Create: `src/data/PlotGraphStore.js`
- Modify: `CLAUDE.md` (modello dati `plotGraphs/`, regola nel blocco Security Rules, file)

**Interfaces:**
- Consumes: `sanitizeGraph`, `sanitizeIndex`, `advancePath`, `retreatPath`, `removeNodeUpdates`, `LIMITS` (Task 1).
- Produces `class PlotGraphStore { constructor(db, uid) }` con:
  - `listIndex() -> Promise<Array>` (una `get` di `index/`); `listenIndex(cb) -> unsubscribe`
  - `create(title) -> Promise<graphId>` (rifiuta oltre `LIMITS.graphs`; scrive `index` e `graphs` in una `update()`)
  - `rename(graphId, title)`, `remove(graphId)` (index + grafo in una `update()`)
  - `listen(graphId, cb(graph|null)) -> unsubscribe` (passa sempre da `sanitizeGraph`)
  - `addNode(graphId, node) -> nodeId`, `updateNode(graphId, nodeId, patch)`, `moveNode(graphId, nodeId, x, y)`, `deleteNode(graphId, graph, nodeId)` (usa `removeNodeUpdates`)
  - `addEdge(graphId, edge) -> edgeId`, `updateEdge(graphId, edgeId, patch)`, `deleteEdge(graphId, edgeId)`
  - `advance(graphId, nodeId)`, `retreat(graphId)` (transazioni su `path`)
  - ogni scrittura aggiorna anche `index/{graphId}/updatedAt` (e `nodeCount` quando cambia il numero di nodi) nella stessa `update()`
  - `isPermissionError(err) -> boolean` (esportata) per il messaggio della Global Constraint
- Regola da documentare: `"plotGraphs": { "$uid": { ".read": "$uid === auth.uid", ".write": "$uid === auth.uid" } }`

- [ ] **Step 1:** Implementa seguendo lo stile di `src/data/CharacterLibrary.js` / `Session.js` (transazioni `{ applyLocally: false }`)
- [ ] **Step 2:** `node --check` e `bash test/run.sh` → PASS (nessuna regressione)
- [ ] **Step 3:** `CLAUDE.md`: nodo `plotGraphs/` nel modello dati e nella regola consigliata, con la nota "da aggiungere a mano in Console"
- [ ] **Step 4:** Commit `feat(trame): dati delle trame su Firebase`

### Task 3: Tela del grafo

**Files:**
- Create: `src/ui/PlotGraphUI.js`, `styles/plotgraph.css`
- Modify: `index.html` (contenitore statico `#plot-editor` figlio di `<body>`, nascosto; link al CSS), `test/componenti.html` (campione)

**Interfaces:**
- Consumes: `pathStates`, `nodeSummary`, `KIND_LABELS`, `canAddEdge`, `newNodePosition` (Task 1); `PlotGraphStore` (Task 2); `clampView`, `zoomAround`, `pinchView`, `touchIntent`, `TOUCH_HOLD_MS`, `TOUCH_MOVE_PX` (`src/logic/touchGestures.js`).
- Produces: `PlotGraphUI.open(graphId, { inSession: bool }) -> void`, `PlotGraphUI.close() -> void`, `PlotGraphUI.isOpen() -> bool`; evento `dnd:plot-node-select` (detail `{graphId, nodeId|null}`) per il pannello del Task 4; `PlotGraphUI.renderNodes(svg, graph, states, opts)` pura sul markup, esportata per il campione.
- Comportamento: barra in alto (titolo modificabile, "+ Nodo", interruttori Percorso / Rami non scoperti, zoom +/−, chiudi), tela SVG a schermo intero con griglia a punti, cartigli dei nodi (tipo, titolo o "???", riassunto, pallino su `taken`/`current`), rami a curva con etichetta; pan con trascinamento dello sfondo e rotella; due dita su touch; trascinare un nodo lo sposta (su touch dopo `TOUCH_HOLD_MS`); maniglia sul bordo destro del nodo per creare un ramo (mouse); doppio clic sullo sfondo crea un nodo; clic su un ramo apre un piccolo foglio (etichetta, Elimina); Esc chiude. Il listener del grafo ridisegna senza toccare la vista; nessuna scrittura nel listener.

- [ ] **Step 1:** Implementa; stile della variante B del prototipo con `--c-paper*`, `--c-text`, `--c-mute`, `--c-rule`, `--c-accent`, `--f-display`, `--f-body`
- [ ] **Step 2:** Campione statico in `test/componenti.html` (grafo d'esempio della spec con percorso), screenshot headless chiaro e notte (1400×860) e telefono (`?…=390` come per la barra), guardarli e correggere
- [ ] **Step 3:** `bash test/run.sh` → PASS; `node --check`
- [ ] **Step 4:** Commit `feat(trame): tela del grafo`

### Task 4: Pannello del nodo

**Files:**
- Create: `src/ui/PlotNodePanel.js`
- Modify: `styles/plotgraph.css`, `src/ui/PlotGraphUI.js` (aggancio a `dnd:plot-node-select`)

**Interfaces:**
- Consumes: Task 1–3; `monsterByKey`, `allMonsters`, `loadMonsterData` (`src/utils/monsterData.js`); `buildCreatureEntries`, `nextNumberedNames` (`src/logic/bestiary.js`); `state.combatantManager.addMany`; libreria del master via `CharacterLibrary`; `askConfirm`, `openSheet` (`src/ui/dialogs.js`); `captureFocusState`/`restoreFocusState`.
- Pannello laterale (telefono: foglio dal basso): titolo, tipo (select), note (salvataggio 0,7 s dopo l'ultimo tasto e all'uscita, come `NotesPop`; un aggiornamento remoto non tocca il campo mentre ha il focus o ha modifiche non salvate), Creature (ricerca nel bestiario, prime 8, quantità 1–20, "Scheda" apre il bestiario sul mostro con `dnd:bestiary-detail` se in partita), "Aggiungi allo scontro" solo se `inSession` e master (foglio con quantità modificabili → `buildCreatureEntries` + `addMany` + voce di diario), Personaggi (testo libero o scelta dalla libreria: nome copiato, `charId` per "Apri scheda" se esiste ancora), Oggetti (nome + nota), "I giocatori sono qui" / "Togli dal percorso" (`advance`/`retreat`), "Collega a…" (poi tocco sul nodo di arrivo, per touch), "Elimina nodo" con `askConfirm`.

- [ ] **Step 1:** Implementa
- [ ] **Step 2:** Test in `test/plotGraph.html` per eventuali funzioni pure nuove (es. filtro della ricerca creature, testo del diario); `bash test/run.sh` → PASS
- [ ] **Step 3:** Screenshot del pannello aperto (chiaro e notte) e verifica a occhio
- [ ] **Step 4:** Commit `feat(trame): pannello del nodo`

### Task 5: Entrate (home e partita) e documentazione

**Files:**
- Modify: `index.html` (sezione "Trame" nella home, voce di menu solo master "Trame" in `#master-controls`), `src/views/home.js`, `app.js`, `src/views/core.js` (`exitToHome`), `src/ui/CombatChrome.js` / `src/logic/combatChrome.js` (`state.ui.plotOpen` → `#view-combat[data-plot]`), `styles/home.css`, `CLAUDE.md`

**Interfaces:**
- Consumes: `PlotGraphStore`, `PlotGraphUI.open/close/isOpen` (Task 2–3).
- Home: sezione "Trame" accanto alla libreria (solo utenti autenticati, anche anonimi con l'avviso "Accedi con Google per non perderle" e il bottone di collegamento esistente): carte con titolo, numero di nodi, ultima modifica (`lastSeenLabel` di `homeView.js` se adatto), "Nuova trama" (`askText`), apri, rinomina, elimina con `askConfirm`; `PERMISSION_DENIED` → messaggio della Global Constraint.
- Partita: voce di menu "Trame" (solo master) → foglio con l'elenco → `PlotGraphUI.open(id, {inSession: true})`; mentre è aperto `state.ui.plotOpen = true` (mappa sotto non riceve puntatore né scorciatoie); `exitToHome` chiama `PlotGraphUI.close()`.
- `CLAUDE.md`: righe della tabella file, sezione "Trame (grafo delle possibilità)" con file, percorsi, regola, invarianti; voce in "Completato".

- [ ] **Step 1:** Implementa
- [ ] **Step 2:** `bash test/run.sh` → PASS; `node --check`; screenshot della sezione Trame in home (chiaro e notte)
- [ ] **Step 3:** Commit `feat(trame): trame dalla home e dal menu del master`
