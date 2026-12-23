# Mappa 3D, tappa 3 (nebbia di guerra) — piano

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Un passo alla volta, con revisione.

**Goal:** i giocatori vedono solo ciò che il gruppo vede o ha già esplorato, in 2D e in 3D; il master vede tutto.

**Architecture:** regole pure in `src/logic/fog.js`; ogni client calcola la vista, su Firebase si salva solo l'esplorato e le creature viste. Chi compie l'azione (muove, apre, costruisce) scrive la scoperta subito dopo; mai il listener. `state.snapshot` resta intero (turni e collisioni lavorano su tutti): si filtra solo ciò che si disegna o si nomina.

**Spec:** `docs/superpowers/specs/2026-12-23-mappa-3d-design.md`, "3. Nebbia di guerra" e "Tappa 3, decisioni" (approvate).

## Global Constraints

- Nebbia spenta (default) = comportamento identico a oggi: `test/grid-golden.json` invariato, nessuna scrittura nuova.
- Dati: `sessions/{code}/fog` `{on, radius}` (radius 2–30, default 8), `explored/{col_row}: true`, `seen/{combatantId}: true`. (`seen` è un nodo a sé, non dentro `combatants/`: scrivere lì ricreerebbe a pezzi un combattente rimosso. Scostamento dalla spec, da riportare nella spec.)
- Nessuna scrittura nei listener. Ogni lettura da Firebase sanificata.
- Vedono i combattenti `player` e `pet` sulla mappa con `hpCurrent > 0`; vista comune a tutti. Si nascondono solo i `creature` (alleati compresi).
- Distanza `Math.hypot` ≤ raggio; linea d'occhio bloccata da muri e porte chiuse; due muri che si toccano per lo spigolo chiudono (algoritmo di `spike/3d/index.html`, `lineOfSight`). Oggetti e terreni non bloccano.
- CLAUDE.md: solo variabili `--c-*`, niente emoji, `icon()`, niente `confirm`, testi in italiano. 3D: si disegna solo su richiesta, niente cicli.
- Il telefono scalda: la nebbia in 3D è una texture di un texel per casella, non una tela grande.

## Review Focus

1. Nome di una creatura mai vista che trapela (iniziativa, card, dock, bersagli, barra azioni, titolo del turno, annuncio, diario del turno, area "coinvolti", frecce, barra token).
2. Un giocatore che passa il turno: la creatura nascosta deve averlo lo stesso (i turni non saltano nessuno).
3. Muovere verso una casella occupata da una creatura nascosta: non deve sovrapporsi.
4. Sessioni vecchie e nebbia spenta: nessuna differenza.
5. Cambio misure, "Svuota mappa", "Resetta incontro", incontro caricato, uscita e rientro in un'altra sessione: niente esplorato o `seen` residui.

---

### Task 1: regole pure

**Files:** Create `src/logic/fog.js`, `test/fog.html` (stile di `test/mapBuild.html`).

**Produces:**
- `readFog(data) → {on: boolean, radius: number, explored: Set<key>, seen: Set<id>}`
- `lineOfSight(c0, r0, c1, r1, opaque(c,r) → bool) → bool`
- `visibleCells(data) → Set<key>`: da tutte le caselle del footprint di chi vede; un muro o porta chiusa adiacente (8 vicini) a una casella libera in vista è in vista. Memoizzata sull'ingresso.
- `fogView(data) → null | {visible: Set, explored: Set (include visible), hidden: Set<id>}`; `null` se spenta. `hidden` = `creature` non in `seen` e senza alcuna casella in vista, più le `creature` in `seen` ora fuori vista **solo sulla mappa**: restituire `hidden` (mai viste: via da elenchi e nomi) e `offMap` (non disegnare il segnalino: hidden + viste ma fuori vista).
- `revealUpdates(data) → {path: true}`: solo le novità (`explored/…`, `seen/…`); `{}` se spenta.

**Test:** muro tra due caselle → non in vista; spigolo con due muri → chiuso, con uno → aperto; porta aperta/chiusa; raggio (8 sì, 9 no in linea retta); eroe a 0 PV non vede; creatura 2×2 vista da una sola casella; `seen` resta dopo l'uscita dalla vista (in `offMap`, non in `hidden`); creatura non piazzata in `hidden`; seconda `revealUpdates` sullo stesso stato → `{}`; spenta → `null` e `{}`; dati sporchi (`explored` con chiavi strane, `radius: "x"`).

### Task 2: dati, comandi del master, chi scrive la scoperta

**Files:** `src/data/Session.js` (`setFog(patch)`, `hideAll()`, `reveal(updates)`; `resetGrid` azzera `explored` e `seen`; `setGridConfig` toglie l'esplorato fuori griglia tramite `outsideKeys`), `src/logic/mapBuild.js` (`outsideKeys` con `explored`), `src/logic/encounters.js` (mappa sostituita → `explored`, `seen` a null), "Resetta incontro" in `app.js` (`seen` a null), Create `src/views/fog.js` (`revealFog()` = `revealUpdates(state.snapshot)` → `Session.reveal`, errori solo in console; statico, piccolo), `index.html` + `app.js` + `CombatChrome` (in `#master-controls`: interruttore `#toggle-fog` "Nebbia di guerra", `#select-fog-radius` "Vista: N caselle", `#btn-fog-preview` "Guarda come i giocatori" (locale, `state.fogPreview`, azzerato in `exitToHome`), `#btn-fog-reset` "Nascondi di nuovo tutto" con `askConfirm`).

**Chiamate di `revealFog()`** (dopo il successo della scrittura): segnalino mosso/piazzato, porta, pennellata e annulla/ripeti di Costruisci, cambio misure, nebbia accesa/raggio/nascondi tutto, incontro caricato, combattente aggiunto o rimosso, cura che rialza un eroe da 0 PV.

**Test:** in `test/fog.html`/`test/encounters.html`/`test/mapBuild.html` le cancellazioni; con nebbia spenta nessuna scrittura.

### Task 3: disegno 2D

**Files:** `src/ui/GridUI.js` (fog passata come `tools.fog`, `tools.onDoor` invariato), `src/logic/grid.js`, `src/logic/mapScene.js`, `styles/grid.css`, `test/gridSurface.html`.

**Produces:** `getScene().fog = null | {visible, explored}`; `tokens`, `arrows`, lista "coinvolti" delle aree già filtrati con `offMap`.

- Strato `<g data-layer="fog">` sopra colore e tavolo, sotto i segnalini: mai visto = pieno (`--c-map`/copertina), esplorato = velo semitrasparente; `pointer-events: none`.
- `occCell` e `_canPlace` restano sui dati interi.
- Giocatore: porte apribili solo in caselle esplorate; cursori altrui solo su caselle esplorate; barra token senza `hidden`.
- Master: nessun velo, salvo anteprima.

**Test:** strato assente con nebbia spenta (golden verde); creatura fuori vista senza segnalino ma la sua casella rifiuta il movimento; freccia e coinvolti senza di lei; porta non esplorata non si apre.

### Task 4: nomi e diario

**Files:** `app.js` (elenchi ~1373 e ~1494, titolo del turno, `turnAnnouncement` ~1435, `_renderMyDock`, `_renderActionBar`), `src/views/actionBar.js` (`combatantList`), `src/views/sheet.js` (bersagli ~378), `src/views/core.js` (diario in `advanceTurn`/`previousTurn`/`takeMyTurn`), `src/logic/renderGate.js` (`fog`, `explored`, `seen` in `RENDER_DEPS` di grid, lists, dock, logs se serve; `fogPreview` in `LOCAL_DEPS`), `test/renderGate.html`.

**Produces:** in `fog.js`, `nameFor(data, id) → string` ("una creatura nascosta" se in `hidden` per i giocatori) e `listable(data, sorted, isMaster) → sorted senza hidden`.

- Il diario è condiviso: la voce del turno di una creatura mai vista si scrive "È il turno di una creatura nascosta!" (senza `actor`), anche per il master.
- L'ordine dei turni usa sempre l'elenco intero.

**Test:** per ogni sito pagina di prova o `test/fog.html`: nessun nome nascosto in `listable`/`nameFor`; `advanceTurn` su creatura nascosta avanza e scrive la voce mascherata.

### Task 5: 3D

**Files:** `src/ui/Map3D.js`, `src/ui/Map3DProps.js`, `test/map3d.html`.

- Muri, porte, oggetti e torce in caselle non esplorate: non creati. In caselle esplorate fuori vista: tinta scurita (`setColorAt`).
- Un piano sopra suolo, colore e raggio: `DataTexture` cols×rows, `NearestFilter` (mai visto opaco, esplorato velo). Creato solo con la nebbia; liberato in `dispose`.
- Segnalini e scritte: già filtrati dalla scena.
- Scritte di aree e cursori come in 2D.

**Test:** spenta → stesse draw call di oggi; muro non esplorato senza istanza; texel giusto per casella (orientamento); cambio di vista non ricrea il piano.

### Task 6: documentazione e controllo

CLAUDE.md (file, nodi Firebase, invarianti, "Stato implementazione"), spec (nodo `seen`), `test/run.sh` intero, smoke (nuovo riferimento solo per le voci di menu), schermate 2D/3D chiaro e notte e 390 px: **vista giocatore** e vista master affiancate. Poi revisione di tutto il ramo.

## Limiti noti

La nebbia nasconde solo a schermo (la sessione è leggibile da chi ha il codice). Voci di diario diverse dal turno che nominano una creatura restano in chiaro. Una casella bloccata da una creatura nascosta rifiuta il movimento, e questo può farla intuire.
