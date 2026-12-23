# Mappa 3D, tappa 1 (vista 3D alla pari con la 2D) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** la mappa della sessione si guarda e si usa in 3D, con transizione dalla griglia e tutte le funzioni della 2D.

**Architecture:** `GridUI.js` resta l'unico proprietario dello stato della mappa e dei gestori; i calcoli che oggi vivono dentro il markup SVG escono in `logic/mapScene.js` e li consumano entrambe le viste. La 3D è una "superficie" alternativa dentro `#grid-container`: sa solo disegnare la scena e tradurre punto dello schermo ↔ casella.

**Tech Stack:** ES modules senza bundler, three.js 0.188.0 copiato in `vendor/three/`, pagine di test HTML (`test/run.sh`), `scripts/smoke.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-23-mappa-3d-design.md`. Riferimento visivo: `spike/3d/index.html` (copiare le idee, non il codice così com'è).

## Global Constraints

- Nessun dato nuovo su Firebase in questa tappa; la scelta 2D/3D sta in `localStorage['dnd-map-view']` (`'2d'` predefinito | `'3d'`).
- Parità: tutto ciò che si vede e si fa in 2D si vede e si fa in 3D.
- Disegno solo su cambiamento; 30 fps con puntatore grossolano; `pixelRatio ≤ 2`; ombre ricalcolate solo se si muove la geometria.
- Colori solo dalle variabili `--c-*` (temi chiaro e notte). Nessuna emoji; icone da `icon()`.
- three.js si carica solo al primo uso tramite `src/utils/lazy.js`: nessun import statico dal grafo di avvio (`test/lazy.html` deve restare verde).
- Muri: blocco pieno per casella, pietra disegnata su canvas; muri che coprono il pavimento abbassati a 0,3.
- Transizione circa 1,4 s; con `prefers-reduced-motion` cambio secco.
- Dopo ogni task: `test/run.sh` tutto verde e `node scripts/smoke.mjs` uguale alla baseline.
- Fino al Task 9 il bottone compare solo con `localStorage['dnd-3d-dev']`.
- Unità 3D: 1 casella = 1 unità; x = colonna, z = riga, y = altezza.

## Review Focus

1. Si passa 2D↔3D (o si lascia la sessione) a metà pennellata o a metà piazzamento di un'area: la pennellata si chiude una volta sola, nessuna scrittura in più. (Task 3, 7)
2. Mappa 60×60 (il massimo ammesso) su telefono: il numero di disegni non cresce con le caselle. (Task 5)
3. Il telefono va in background e WebGL perde il contesto: la scena torna, o si ricade sulla griglia con avviso. (Task 4)
4. Si esce dalla sessione mentre three.js sta ancora caricando: nella home non compare nessuna vista 3D. (Task 4)
5. Tocco su una pedina 4×4 o parzialmente coperta da un muro: la casella scelta è quella giusta. (Task 7)

---

### Task 1: Rete di sicurezza sul disegno 2D

**Files:** Create `test/gridGolden.html`, `test/grid-golden.json`.

**Interfaces:** Produces: la pagina confronta `innerHTML` degli strati `board`, `paint`, `tok`, `hit` con il file registrato; `?record` scrive il JSON in `#out`.

- [ ] **Step 1:** branch `mappa-3d`; commit di spec e piano.
- [ ] **Step 2:** scrivere la pagina sul modello di `test/gridLayers.html`, con tre scene fisse: (a) 8×8 con muri, colore, selezionato con raggio, un 2×2, un morto, un avatar `data:`, effetti e concentrazione; (b) due aree sulla stessa origine e due traiettorie opposte; (c) modalità traiettoria con attaccante scelto, turno attivo, giocatore non master.
- [ ] **Step 3:** registrare con il codice attuale (`?record`), salvare il JSON.
- [ ] **Step 4:** `test/run.sh gridGolden.html` → `✓`. Cambiare a mano un colore in `GridUI.js` → `✗`; ripristinare.
- [ ] **Step 5:** commit `test: fotografia del disegno della mappa`.

### Task 2: La scena come dati

**Files:** Create `src/logic/mapScene.js`, `test/mapScene.html`; Modify `src/ui/GridUI.js` (`renderGrid`, `effectBadges`, `templateContainsCell`).

**Interfaces** (tutto in unità-casella, puro, nessun DOM):
- `areaCells(area, cols, rows): Set<string>`; `areaOutline(area): {kind:'circle', cx, cy, r} | {kind:'polygon', points:[[x,y]…]}`
- `reachCells({selPos, selSide, speed, cols, rows, wall, occCell, selectedId}): Set<string>`
- `tokenViews({pos, comb, isMaster, myCombatantId, selectedId, currentTurnId, hitIds, trajectoryFrom, effects}): [{id, col, row, n, tone:'pc'|'ally'|'foe'|'dead', hpPct, dead, letter, label, thumb, selected, active, inArea, trajSource, distance:string|null, effects, concentration}]`
- `trajectoryArrows(trajectories, pos, comb): [{x1,y1,x2,y2,lx,ly,label}]`

- [ ] **Step 1:** test che falliscono, in `test/mapScene.html`:
  - `areaOutline({shape:'circle',originCol:2,originRow:3,size:3})` → `{kind:'circle',cx:2.5,cy:3.5,r:3}`
  - `areaCells` di una linea `size:4, angleDeg:0` da (0,0) su 8×8 → `0_0…4_0`
  - `tokenViews`: creatura con `hpCurrent:3,hpMax:10` vista da un giocatore → `hpPct:1`; dal master → `0.3`; `hpCurrent:0` → `tone:'dead'`, `hpPct:1`
  - `trajectoryArrows`: A→B e B→A → due frecce con `y1` diversi
- [ ] **Step 2:** `test/run.sh mapScene.html` → FAIL (modulo mancante).
- [ ] **Step 3:** spostare i calcoli esistenti nel modulo (spostare, non riscrivere) e far costruire a `renderGrid` l'SVG da quei risultati.
- [ ] **Step 4:** `test/run.sh mapScene.html gridGolden.html gridLayers.html areas.html` → `✓` tutti, golden invariato.
- [ ] **Step 5:** commit `refactor(mappa): scena calcolata in logic/mapScene.js`.

### Task 3: Superficie intercambiabile

**Files:** Modify `src/ui/GridUI.js`; Test `test/gridSurface.html`.

**Interfaces** (export di `GridUI.js`):
- `setSurface(s | null)`; `s = { cellFromPoint(x,y): {col,row,tokenId?}|null, gridFromPoint(x,y): {col,row}, pointFromGrid(col,row): {x,y} }`. `null` = SVG (comportamento di oggi).
- `getScene(): { cols, rows, wall, paint, reach:Set, areaCells:Set, areas, tokens, arrows, hover }`; `hover = {cell, move:{col,row,n,ok,tone}|null, template:{outline,label}|null, draw:{cells,color}|null, shape:{cells,color,label}|null}`
- `onSceneChange(fn): () => void` (dopo ogni `renderGrid` e ogni cambio di `hover`)
- `getView(): {zoom,panX,panY}`; `setView(v)` (passa da `clampView`)
- `endStroke()` (chiude pennellata/forma e azzera le anteprime)

- [ ] **Step 1:** test che falliscono con una superficie finta (`cellFromPoint` restituisce la casella dettata dal test): click sul contenitore seleziona e muove come sull'SVG; con `drawMode` pointerdown→move→up chiama `onPaintCells`/`onSetPaint` e un solo `onStrokeEnd`; `endStroke()` a metà pennellata produce un solo `onStrokeEnd` e il `pointerup` successivo nessuna chiamata; `getScene().hover.template` si popola col mouse dopo l'origine.
- [ ] **Step 2:** `test/run.sh gridSurface.html` → FAIL.
- [ ] **Step 3:** i gestori di `_bindSvg` (mousemove, mouseleave, click) si legano al contenitore; `_cellFromEvent`, `_screenToGrid`, `_gridToScreen` passano dalla superficie attiva; le anteprime diventano `hover` e l'SVG le disegna da lì.
- [ ] **Step 4:** `test/run.sh` tutto `✓`; `node scripts/smoke.mjs` uguale.
- [ ] **Step 5:** commit `refactor(mappa): superficie intercambiabile`.

### Task 4: three.js, bottone, telecamera, pavimento

**Files:** Create `vendor/three/**`, `assets/3d/floor_tile_small.glb` e `LICENSE.txt` (da KayKit), `src/logic/map3dCamera.js`, `test/map3dCamera.html`, `src/ui/Map3D.js`, `src/views/map3d.js`, `styles/map3d.css`; Modify `index.html` (import map `three` / `three/addons/`, bottone `#btn-map-view` in `.grid-zoom`), `src/utils/lazy.js` (`map3dUI`), `app.js`, `src/views/core.js` (`exitToHome`), `CREDITS.md`, `sw.js` (`CACHE` → `v22`).

**Interfaces:**
- `frameFromView(view, cols, rows, width, height): {cx, cz, cells}` (centro inquadrato e altezza visibile in caselle)
- `cameraPose(frame, yaw, pitch, k, aspect): {position:[x,y,z], target:[x,y,z], fov}`; `k` 0…1; `k=0`: verticale, fov 8; `k=1`: fov 32
- `Map3D.mount(container)`, `.update(scene)`, `.setProgress(k)`, `.invalidate()`, `.dispose()`, proprietà `surface`

- [ ] **Step 1:** test che falliscono: `frameFromView({zoom:1,panX:0,panY:0},20,20,828,828)` → `{cx:10,cz:10,cells:20.7}`; con `zoom:2` `cells` = 10.35; contenitore largo il doppio → `cells` invariato; `cameraPose(..., k=0)` ha `position.x === target.x` e `fov 8`.
- [ ] **Step 2:** FAIL, poi implementare `map3dCamera.js`, PASS.
- [ ] **Step 3:** copiare three (`three.module.min.js`, `three.core.min.js`, `GLTFLoader.js` e i file che importa); `Map3D` disegna il pavimento con un `InstancedMesh`, solo quando `invalidate()` o la scena cambiano.
- [ ] **Step 4:** `views/map3d.js`: apertura con `whenStill`; senza WebGL o con caricamento fallito `showError` e resta la griglia; `webglcontextlost` → ripristino, se fallisce torna in 2D; `exitToHome` chiama `dispose()`; prima di cambiare vista `GridUI.endStroke()`.
- [ ] **Step 5:** test in `test/map3dCamera.html`: aprire e subito simulare l'uscita (`state.snapshot = null`) prima che il modulo arrivi → nessun `canvas` nel contenitore; `WEBGL_lose_context` → il canvas torna a disegnare.
- [ ] **Step 6:** `test/run.sh` `✓`, smoke uguale; commit `feat(3d): telecamera e pavimento`.

### Task 5: Muri e colori

**Files:** Modify `src/ui/Map3D.js`, `src/logic/map3dCamera.js`; Test `test/map3dCamera.html`.

**Interfaces:** `lowWalls(wall: Set<string>, cols, rows, yaw): Set<string>`.

- [ ] **Step 1:** test: `yaw=0` (telecamera a sud), muro `1_1` con pavimento in `1_0` → basso; muro `1_0` sul bordo → alto; `yaw=Math.PI` inverte.
- [ ] **Step 2:** FAIL, poi implementare (regola dello spike: vicino "dietro", anche in diagonale), PASS.
- [ ] **Step 3:** muri in un solo `InstancedMesh` (più uno per il contorno: guscio rovesciato color inchiostro, niente `OutlineEffect`); due geometrie alto/basso per non schiacciare i mattoni; `paint` come colore per istanza del pavimento.
- [ ] **Step 4:** test: mappa 60×60 tutta muri e colori → `renderer.info.render.calls <= 20` (esporre `Map3D.stats()`).
- [ ] **Step 5:** `test/run.sh` `✓`; commit `feat(3d): muri e colori`.

### Task 6: Segnalini e scritte

**Files:** Create `src/ui/Map3DTokens.js`, `src/ui/Map3DLabels.js`; Modify `Map3D.js`, `styles/map3d.css`; Test `test/map3d.html`.

**Interfaces:** Consumes `getScene().tokens`. `syncTokens(group, tokens)` (riusa gli oggetti per `id`); `syncLabels(layer, scene, project)`.

- [ ] **Step 1:** test: due token → due gruppi; aggiornare l'HP non ricrea il gruppo; token rimosso → gruppo tolto; etichette con nome in maiuscolo e distanza via `textContent` (un nome `<img onerror>` resta testo).
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** pedina su basetta (scala `n`), anello HP ad arco (`hpPct`), `tone`, morto steso in grigio, selezionato/turno in oro, ritratto `thumb` su un disco in cima; scritte, misure e `effectBadges` (dentro un `<svg>`) nello strato HTML.
- [ ] **Step 4:** `test/run.sh map3d.html` `✓`; commit `feat(3d): segnalini`.

### Task 7: Strumenti e gesti in 3D

**Files:** Create `src/ui/Map3DGround.js` (tela sul pavimento), `src/logic/map3dGestures.js`, `test/map3dGestures.html`; Modify `Map3D.js`; Test `test/map3d.html`.

**Interfaces:** `drawGround(ctx, scene, pxPerCell, colors)`; `gestureIntent({pointerType, button, pointers, drawing}): 'tool'|'rotate'|'zoomPan'|'rotateZoom'|'pan'`.

- [ ] **Step 1:** test: mouse sinistro con strumento che disegna → `'tool'`, senza → `'rotate'`; destro → `'rotate'`; centrale → `'pan'`; due dita → `'zoomPan'`, con disegno → `'rotateZoom'`.
- [ ] **Step 2:** FAIL, poi implementare, PASS.
- [ ] **Step 3:** `surface.cellFromPoint` = raggio contro pedine (dà `tokenId` e la sua casella), poi contro il piano del pavimento (i muri abbassati non intercettano); `drawGround` disegna raggio, aree (riempimento e righe), traiettorie, anteprime e forme da `getScene()`; etichette nello strato HTML.
- [ ] **Step 4:** test in `test/map3d.html`: `cellFromPoint` del punto proiettato del centro di (3,4) → `{col:3,row:4}` a `yaw` 0 e 2; sul corpo di una pedina 4×4 → il suo id; punto fuori mappa → `null`; `drawGround` colora il pixel al centro di una casella raggiungibile.
- [ ] **Step 5:** `test/run.sh` `✓`; commit `feat(3d): tutti gli strumenti della mappa`.

### Task 8: Cursori, zoom, spostamento

**Files:** Modify `src/ui/GridUI.js` (`_renderCursorOverlay`, `_updateScrollbars`, `initGridControls`), `Map3D.js`.

- [ ] **Step 1:** test in `test/map3d.html`: cursore remoto a (2.5, 2.5) → elemento entro 2 px da `surface.pointFromGrid`; `#btn-zoom-in` in 3D cambia `getView().zoom`; ruotando il cursore segue.
- [ ] **Step 2:** FAIL, poi implementare: zoom e spostamento scrivono solo `setView`; le barre di scorrimento restano nascoste in 3D.
- [ ] **Step 3:** `test/run.sh` `✓`; commit `feat(3d): cursori e zoom`.

### Task 9: Transizione, preferenza, bottone per tutti

**Files:** Modify `src/views/map3d.js`, `Map3D.js`, `styles/map3d.css`, `index.html`.

- [ ] **Step 1:** test: con `prefers-reduced-motion` il progresso salta a 1; la preferenza `'3d'` si riapre al rientro; uscendo dalla 3D l'SVG ha lo stesso `viewBox` di `getView()`.
- [ ] **Step 2:** FAIL, poi: 1,4 s; 0–0,3 l'SVG sfuma, 0,15–0,75 i muri crescono, 0,45–0,95 le pedine si alzano; ritorno all'inverso, riportando `yaw` a 0.
- [ ] **Step 3:** togliere il blocco `dnd-3d-dev`; spuntare a mano l'elenco di parità della spec in una sessione di prova, in entrambi i temi.
- [ ] **Step 4:** `test/run.sh` `✓`, smoke uguale; commit `feat(3d): transizione e bottone 2D|3D`.

### Task 10: Telefono, documentazione, pulizia

**Files:** Modify `Map3D.js`, `CLAUDE.md`, `sw.js`; Delete `spike/`.

- [ ] **Step 1:** test: scena ferma per 2 s → nessun nuovo fotogramma (`Map3D.stats().frames` invariato).
- [ ] **Step 2:** 30 fps su `pointer: coarse`, `pixelRatio ≤ 2`, ombre solo se la geometria cambia.
- [ ] **Step 3:** prova dell'utente sul telefono con mappa 20×20 e 10 segnalini: ruota fluida, non scalda da ferma. Se non passa, fermarsi qui.
- [ ] **Step 4:** CLAUDE.md (tabella dei file, sezione "Mappa 3D", invarianti della superficie); `rm -rf spike`; `test/run.sh` e smoke; commit `docs(3d): mappa 3D, tappa 1`.
