# Telefono: gesti sulla mappa e iniziativa da trascinare — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Due dita sulla mappa = zoom centrato tra le dita e spostamento, con qualunque strumento; su telefono l'iniziativa diventa un foglio con maniglia in fondo, trascinabile a tre altezze.

**Architecture:** La matematica (zoom ancorato, limiti, intento del primo dito, aggancio del foglio) va in un modulo puro testato in pagina, `src/logic/touchGestures.js`. `GridUI.js` riceve un coordinatore dei puntatori touch che aggiorna solo il `viewBox` durante il gesto. Il foglio è `#panel-init` con la `#turn-pill` spostata dentro come maniglia, stato `state.ui.initSheet` scritto da `CombatChrome` su `#view-combat[data-init-sheet]`, trascinamento in un nuovo `src/ui/InitSheet.js`.

**Tech Stack:** ES modules senza bundler, SVG, Pointer Events, CSS (variabili "Manuale"), test in pagina con `test/run.sh` (Chrome headless).

**Spec:** `docs/superpowers/specs/2026-12-02-telefono-mappa-iniziativa-design.md` (leggerla prima di ogni task).

## Global Constraints

- Nessuna libreria esterna; Pointer Events nativi.
- Solo variabili `--c-*`/`--f-*` di `styles/base.css` nei colori; icone solo da `src/ui/icons.js` (`data-icon` o `icon()`); niente emoji; testi in italiano.
- Nessuna scrittura su Firebase per zoom, pan, altezza del foglio: stato locale.
- Desktop/mouse: comportamento invariato (clic su cella, muri, pennello, forme, secchiello, pan a zoom > 1).
- Zoom limitato a 1–4 (come `_zoomTo`). Pan limitato a `[0, total − total/zoom]`.
- Attesa del primo dito: solo `pointerType === 'touch'`; soglie `TOUCH_HOLD_MS = 120`, `TOUCH_MOVE_PX = 6`.
- Foglio solo a ≤760px; altezze `'closed' | 'half' | 'full'`; maniglia ~56px; animazione ~200ms `ease`, nessuna con `prefers-reduced-motion`.
- Pattern del progetto (CLAUDE.md): nodi statici mai ricreati via `innerHTML`; "clic fuori" con `composedPath`/`inPath`; `CombatChrome.apply()` dopo ogni modifica di `state.ui` (usare `set(patch)`); `<meta viewport>` invariato.
- Test: `test/run.sh` (senza argomenti esegue tutte le pagine) deve restare tutto verde.

## Review Focus

1. **Snapshot di sessione durante il pizzico** (un altro giocatore muove un segnalino): `renderGrid` ricostruisce l'SVG a metà gesto; deve usare i valori di zoom/pan correnti del gesto, senza salti → `_zoom/_panX/_panY` si aggiornano a ogni frame del gesto, non solo alla fine (Task 2, verifica manuale passo 6).
2. **`pointercancel` di sistema su iOS** (gesto di sistema, notifica) o tre dita: nessuno stato bloccato; tolti tutti i puntatori si torna a riposo → test `touchIntent` con 3 puntatori + verifica Task 2.
3. **Rilascio di un pizzico con un segnalino selezionato in "Muovi"**: il click finale non sposta il segnalino → Task 2 passo 6.
4. **Toccare la stella dell'ispirazione o una riga dentro il foglio**: un tocco resta un tocco; il foglio si trascina solo oltre la soglia → test `isSheetDrag` (Task 1) + Task 3.
5. **Rotazione del telefono o tastiera aperta col foglio a metà**: le altezze si ricalcolano (percentuali CSS, nessun valore in px salvato) → Task 3 passo di verifica.

---

### Task 1: Logica pura dei gesti e del foglio

**Files:**
- Create: `src/logic/touchGestures.js`
- Create: `test/touchGestures.html` (stesso formato di `test/trajectory.html`: `check(label, got, want)`, `#summary` "✓ N/N" o "✗ …")
- Modify: `src/logic/combatChrome.js` (aggiungere `sheetAfterPatch`), `test/combatChrome.html` (test)

**Interfaces:**
- Produces (tutte pure, nessun DOM):
  - `ZOOM_MIN = 1`, `ZOOM_MAX = 4`, `TOUCH_HOLD_MS = 120`, `TOUCH_MOVE_PX = 6`, `SHEET_DRAG_PX = 8`, `SHEET_FLICK = 0.5` (px/ms)
  - `clampView(view, totalW, totalH) → {zoom, panX, panY}` — `view = {zoom, panX, panY}`
  - `zoomAround(view, newZoom, ax, ay, totalW, totalH) → view` — il punto SVG `(ax, ay)` resta nella stessa posizione relativa del viewBox: `fx = (ax − panX)/(totalW/zoom)`, `panX' = ax − fx·(totalW/newZoom)` (idem y), poi `clampView`
  - `pinchView(startView, anchor, distRatio, midDx, midDy, svgPerPx, totalW, totalH) → view` — `anchor = {x, y}` punto SVG sotto il centro delle dita all'inizio; `distRatio` = distanza attuale/iniziale delle dita; `midDx/midDy` = spostamento in px schermo del centro delle dita dall'inizio; `svgPerPx` = unità SVG per px a `startView.zoom`. Zoom = `startView.zoom · distRatio`, `zoomAround` sull'anchor, poi pan di `−mid · svgPerPx · startZoom/newZoom`, poi `clampView`
  - `touchIntent({ pointers, elapsedMs, movedPx }) → 'wait' | 'tool' | 'gesture'` — `pointers ≥ 2` → `'gesture'`; altrimenti `movedPx > TOUCH_MOVE_PX` o `elapsedMs ≥ TOUCH_HOLD_MS` → `'tool'`; altrimenti `'wait'`
  - `SHEET_STATES = ['closed', 'half', 'full']`
  - `snapSheet(from, visibleFrac, velocity) → state` — `visibleFrac` 0..1 = parte visibile del foglio rispetto all'altezza piena (closed ≈ 0, half = 0.5, full = 1); `velocity` px/ms, positiva = verso l'alto. Se `|velocity| > SHEET_FLICK`: lo stato successivo a `from` nel verso della spinta (limitato agli estremi); altrimenti lo stato con frazione più vicina (closed=0, half=0.5, full=1)
  - `sheetToggle(cur) → state` — `'closed' → 'half'`, `'half' | 'full' → 'closed'`
  - `isSheetDrag(dy) → boolean` — `Math.abs(dy) > SHEET_DRAG_PX`
  - in `combatChrome.js`: `sheetAfterPatch(current, patch) → state` — se `patch` porta a `true` uno di `spellsOpen`, `moreOpen`, `notesOpen`, `diceOpen` → `'closed'`; se `patch.initSheet` è definito → quello; altrimenti `current`

- [ ] **Step 1: Write the failing tests** in `test/touchGestures.html` (totalW = totalH = 800 salvo dove detto):
  - `clampView({zoom: 5, panX: -10, panY: 900}, 800, 800)` → `{zoom: 4, panX: 0, panY: 600}`
  - `clampView({zoom: 0.5, panX: 50, panY: 50}, 800, 800)` → `{zoom: 1, panX: 0, panY: 0}`
  - `zoomAround({zoom:1,panX:0,panY:0}, 2, 400, 400, 800, 800)` → `{zoom: 2, panX: 200, panY: 200}` (centro fermo)
  - `zoomAround({zoom:1,panX:0,panY:0}, 2, 0, 0, 800, 800)` → `{zoom: 2, panX: 0, panY: 0}` (angolo fermo)
  - `zoomAround({zoom:2,panX:200,panY:200}, 1, 400, 400, 800, 800)` → `{zoom: 1, panX: 0, panY: 0}`
  - `pinchView({zoom:1,panX:0,panY:0}, {x:400,y:400}, 2, 0, 0, 1, 800, 800)` → `{zoom: 2, panX: 200, panY: 200}`
  - `pinchView({zoom:2,panX:200,panY:200}, {x:400,y:400}, 1, 100, 0, 0.5, 800, 800)` → `{zoom: 2, panX: 150, panY: 200}` (dita a destra = mappa segue le dita)
  - `pinchView({zoom:4,panX:0,panY:0}, {x:0,y:0}, 3, 0, 0, 0.25, 800, 800).zoom` → `4`
  - `touchIntent({pointers:1, elapsedMs:50, movedPx:2})` → `'wait'`; `{1, 130, 0}` → `'tool'`; `{1, 30, 10}` → `'tool'`; `{2, 10, 0}` → `'gesture'`; `{3, 500, 50}` → `'gesture'`
  - `snapSheet('closed', 0.3, 0)` → `'half'`; `snapSheet('half', 0.2, 0)` → `'closed'`; `snapSheet('half', 0.8, 0)` → `'full'`; `snapSheet('closed', 0.1, 0.9)` → `'half'`; `snapSheet('full', 0.9, -0.9)` → `'half'`; `snapSheet('full', 1, 0.9)` → `'full'`; `snapSheet('closed', 0, -0.9)` → `'closed'`
  - `sheetToggle('closed')` → `'half'`; `sheetToggle('half')` → `'closed'`; `sheetToggle('full')` → `'closed'`
  - `isSheetDrag(5)` → `false`; `isSheetDrag(-9)` → `true`
  - In `test/combatChrome.html`: `sheetAfterPatch('half', {spellsOpen: true})` → `'closed'`; `sheetAfterPatch('full', {diceOpen: true})` → `'closed'`; `sheetAfterPatch('half', {diceOpen: false})` → `'half'`; `sheetAfterPatch('closed', {initSheet: 'full'})` → `'full'`; `sheetAfterPatch('half', {menuOpen: true})` → `'half'`

- [ ] **Step 2: Run** `test/run.sh touchGestures.html combatChrome.html` — Expected: `touchGestures.html: ✗ modulo non caricato` (o FAIL) e i nuovi test di combatChrome in FAIL.
- [ ] **Step 3: Implement** le funzioni sopra in `src/logic/touchGestures.js` e `sheetAfterPatch` in `src/logic/combatChrome.js`. Arrotondare il risultato di `clampView` non serve: i test usano valori esatti.
- [ ] **Step 4: Run** `test/run.sh` — Expected: tutte le pagine `✓`.
- [ ] **Step 5: Commit** — `git add src/logic/touchGestures.js test/touchGestures.html src/logic/combatChrome.js test/combatChrome.html && git commit -m "feat(telefono): logica pura di pizzico, intento del dito e foglio dell'iniziativa"`

---

### Task 2: Gesti a due dita sulla mappa

**Files:**
- Modify: `src/ui/GridUI.js` — stato zoom/pan (righe ~19–25), `_bindCellPaint` (~242–318), click dell'SVG (~1009), `initGridControls` pan (~1185–1219), rendering del `viewBox` (~795–798)
- Modify: `CLAUDE.md` (sezione "Griglia di battaglia": gesti touch; riga `touchGestures.js` nella tabella dei file)

**Interfaces:**
- Consumes: da Task 1 `clampView`, `pinchView`, `touchIntent`, `TOUCH_HOLD_MS`.
- Produces (interni a GridUI.js, nessun export nuovo richiesto): `_applyViewBox()` — scrive `viewBox` dell'SVG esistente da `_zoom/_panX/_panY` e chiama `_renderCursorOverlay()`, senza ricostruire; `_consumeGestureClick() → boolean`.

Comportamento da ottenere (dettaglio nella spec, sezione "Gesti sulla mappa"):
- Un solo coordinatore dei puntatori touch sul `#grid-container` tiene la mappa `pointerId → {x, y}`. Al secondo puntatore: si entra in gesto; si salva `startView`, la distanza iniziale, l'`anchor` (centro delle dita in coordinate SVG via `svg.getScreenCTM().inverse()`, come già fa il codice dei cursori) e `svgPerPx = 1 / ctm.a`; qualunque azione a un dito in attesa si annulla; una pennellata già partita si chiude come al rilascio (`stop()`: resta quello dipinto, un passo di annulla); un pan a un dito in corso si interrompe.
- Durante il gesto, a ogni `pointermove`, al più una volta per frame (`requestAnimationFrame`): `pinchView(...)` → si assegnano `_zoom/_panX/_panY` e si chiama `_applyViewBox()`. Così un `renderGrid` arrivato da uno snapshot a metà gesto usa già i valori correnti.
- Alzando un dito durante il gesto: niente salti, si resta fermi; il gesto finisce quando non resta alcun dito. A fine gesto un `_reRenderCallback()` completo e il prossimo `click` sull'SVG entro 500ms viene ignorato (`_consumeGestureClick`). `pointercancel` vale come `pointerup`.
- Primo dito con uno strumento che lascia segni (muri, pennello/gomma, forme, secchiello), solo `pointerType === 'touch'`: il `pointerdown` non agisce subito; si memorizza in attesa e si agisce (la logica attuale del `pointerdown`, estratta in una funzione che riceve la cella) quando `touchIntent` dice `'tool'` — al superamento di `TOUCH_MOVE_PX` in `pointermove` o con un timer di `TOUCH_HOLD_MS`. Se `'gesture'` arriva prima, l'attesa si scarta. Col mouse tutto come oggi.
- Pan a un dito esistente (zoom > 1, non muri/disegno): mentre si trascina usa `_applyViewBox()` invece di `_reRenderCallback()`; un `_reRenderCallback()` al rilascio se c'è stato movimento. Il suo `pointerdown` si ignora se è già in corso un gesto.

- [ ] **Step 1:** Estrarre l'azione del `pointerdown` di `_bindCellPaint` in una funzione `(cell, e)`; aggiungere l'attesa per il touch come sopra.
- [ ] **Step 2:** Aggiungere il coordinatore a due dita, `_applyViewBox`, `_consumeGestureClick`, e la guardia nel click dell'SVG (`if (_panStart?.moved || _consumeGestureClick()) return;`).
- [ ] **Step 3:** Passare il pan a un dito a `_applyViewBox()` durante il drag.
- [ ] **Step 4: Run** `test/run.sh` — Expected: tutte `✓`.
- [ ] **Step 5: Verifica col mouse** (server: `python3 -m http.server 8000`, sessione di prova): muri del master, pennello, gomma, forma rettangolo, secchiello, pan a zoom 2, clic su cella per muovere un segnalino, +/−/reset. Tutto invariato.
- [ ] **Step 6: Verifica touch simulata** in Chrome (console o `javascript_tool`) inviando `PointerEvent` con `pointerType: 'touch'` e due `pointerId` su `#grid-container`: (a) due dita che si allontanano → `_zoom` sale, il punto sotto il centro resta lì; (b) con un segnalino selezionato in Muovi, pizzico e rilascio → il segnalino non si sposta; (c) strumento Disegna: dito 1 giù, dito 2 giù entro 120ms → nessuna cella dipinta; (d) durante un pizzico simulare un rerender (`document.dispatchEvent(new CustomEvent('dnd:rerender-grid'))`) → nessun salto del viewBox; (e) `pointercancel` su entrambi → un nuovo tocco singolo funziona.
- [ ] **Step 7:** Aggiornare `CLAUDE.md` (Griglia di battaglia: due dita = zoom ancorato/pan con qualunque strumento, attesa di 120ms del primo dito solo touch, `viewBox` aggiornato senza rebuild durante gesto e pan; tabella file: `src/logic/touchGestures.js` + `test/touchGestures.html`).
- [ ] **Step 8: Commit** — `git commit -am "feat(mappa): pizzico e due dita per zoom e spostamento, il primo dito non lascia segni"` (aggiungere eventuali file nuovi).

---

### Task 3: Foglio dell'iniziativa trascinabile (telefono)

**Files:**
- Create: `src/ui/InitSheet.js`
- Modify: `index.html` (~283–300: spostare `#turn-pill` come primo figlio di `#panel-init`, prima di `.init-head`, aggiungendo una presa `<span class="sheet-grip" aria-hidden="true"></span>`; ids invariati), `src/ui/CombatChrome.js` (DEFAULT_UI, `apply`, gestore click ~124–125, Esc ~141, `set`), `src/utils/state.js:34`, `src/logic/grid.js:107`, `styles/combat.css` (blocco `@media (max-width: 760px)` ~1039–1083 e regole `.turn-pill` ~1023–1027), `app.js` (init di `InitSheet`), `CLAUDE.md`

**Interfaces:**
- Consumes: da Task 1 `snapSheet`, `sheetToggle`, `isSheetDrag`, `sheetAfterPatch`.
- Produces: `state.ui.initSheet: 'closed' | 'half' | 'full'` (sostituisce `initSheetOpen` ovunque, default `'closed'`); `#view-combat[data-init-sheet="closed|half|full"]`; `InitSheet.init()` (una volta, idempotente); CSS var `--dock-h` su `#view-combat`.

Comportamento (dettaglio nella spec, "Foglio dell'iniziativa" e "Risposte della revisione"):
- **Layout ≤760px**: `#panel-init` resta `position: fixed`, `bottom: var(--dock-h, 0px)` (più `safe-area` come oggi), altezza `calc(100dvh − 56px − var(--dock-h, 0px))` (56px = topbar), `transform`: closed `translateY(calc(100% − 56px))`, half `translateY(50%)`, full `none`; `transition: transform .2s ease` (nessuna con reduced motion). Sempre visibile (niente più `visibility: hidden`). Lo shell ha `padding-bottom: 56px` così la mappa (e i bottoni dello zoom) finisce sopra la maniglia. `.panel-scroll` con `overscroll-behavior: contain`. `#turn-pill` (la maniglia) con `touch-action: none`, presa centrata in alto con `--c-rule`. `.sheet-dim` solo con `data-init-sheet="full"`. Togliere la regola che nasconde `#panel-side` col foglio aperto: il dettaglio (z 58) sta sopra il foglio (56). Sopra 760px la `#turn-pill` resta nascosta come oggi.
- **`--dock-h`**: `ResizeObserver` su `#my-dock` → `#view-combat.style.setProperty('--dock-h', altezza + 'px')` (0 se nascosto).
- **Tocco sulla maniglia** (click senza trascinamento) → `set({ initSheet: sheetToggle(cur) })`; `aria-expanded` = `cur !== 'closed'`, `aria-label` "Apri l'iniziativa"/"Chiudi l'iniziativa" aggiornati in `apply()`.
- **Trascinamento** (InitSheet.js, pointer events sulla maniglia; e sull'elenco `.panel-scroll` solo se `scrollTop === 0` e il dito va verso il basso): parte oltre `isSheetDrag`; durante, `transform` inline che segue il dito e `transition: none`; al rilascio velocità sugli ultimi ~80ms, `snapSheet(from, visibleFrac, velocity)`, si toglie lo stile inline e `set({ initSheet })`. Un tocco sotto soglia resta un click normale (riga, stella).
- **X** (`#btn-init-close`) → `'closed'`; tocco su `#sheet-dim` → `'half'`; Esc con foglio aperto → `'closed'`.
- **`set(patch)`** applica `state.ui.initSheet = sheetAfterPatch(state.ui.initSheet, patch)`: aprire Incantesimi, Altro, Note o Dadi richiude il foglio.
- **Turno in vista**: quando `initSheet` passa da `'closed'` a un altro valore, dopo `apply()` scorrere `.panel-scroll` fino a `#grid-initiative-list .active-turn` (`scrollIntoView({ block: 'nearest' })` sul contenitore, senza spostare la pagina). Nessuno scorrimento automatico se era già aperto.
- **`grid.js:107`**: selezionare una riga apre il dettaglio senza toccare `initSheet` (togliere `initSheetOpen: false`).
- Nessuno snapshot apre o chiude il foglio: solo azioni dell'utente.

- [ ] **Step 1:** Rinominare `initSheetOpen` → `initSheet` (`'closed'` di default) in `state.js`, `CombatChrome.js` (DEFAULT_UI, `apply` scrive il valore così com'è su `data-init-sheet`, click, Esc), `grid.js:107`; integrare `sheetAfterPatch` in `set`. `grep -rn initSheetOpen` → nessun risultato.
- [ ] **Step 2:** Spostare la maniglia in `index.html` e riscrivere le regole CSS del telefono come sopra.
- [ ] **Step 3:** Scrivere `src/ui/InitSheet.js` (trascinamento, `--dock-h`, turno in vista) e chiamare `InitSheet.init()` dove `app.js` inizializza `CombatChrome`.
- [ ] **Step 4: Run** `test/run.sh` — Expected: tutte `✓`.
- [ ] **Step 5: Verifica in Chrome** a 390×844 (emulazione dispositivo, touch): maniglia in fondo col turno attuale e il prossimo, mappa e +/− sopra; tocco → metà, X → chiuso; trascinamento su/giù con aggancio; a metà la mappa sopra risponde ai tocchi; a pieno il velo, tocco sul velo → metà; aprendo il foglio la riga del turno attivo è visibile; tocco su una riga → dettaglio a tutto schermo, chiusura → foglio com'era; apertura Dadi/Note → foglio chiuso; giocatore con dock: la maniglia sta sopra il dock; rotazione 844×390 col foglio a metà → resta a metà schermo. A 1280×800: nessuna differenza dal layout di prima. Tema notte: maniglia e presa leggibili. Salvare uno screenshot a 390×844 col foglio a metà nella scratchpad della sessione.
- [ ] **Step 6:** Aggiornare `CLAUDE.md` ("Schermata di combattimento": `state.ui.initSheet` al posto di `initSheetOpen`, foglio a tre altezze, `--dock-h`; tabella file: `src/ui/InitSheet.js`; nota che la `#turn-pill` è ora la maniglia dentro `#panel-init`).
- [ ] **Step 7: Commit** — `git add -A src/ui/InitSheet.js && git commit -am "feat(telefono): iniziativa in un foglio con maniglia, da trascinare a meta o a tutto schermo"`
