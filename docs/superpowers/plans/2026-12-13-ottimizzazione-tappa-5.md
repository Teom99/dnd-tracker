# Ottimizzazione, tappa 5 (codice scritto bene, variante B) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** `app.js` più corto e leggibile (codice morto e copie tolti, parti usate solo da un clic in moduli caricati al primo uso) senza nessun modulo in più all'avvio e senza cambi di comportamento, tranne le due correzioni approvate.

**Architecture:** prima una prova automatica (`scripts/smoke.mjs`) che confronta la pagina con un riferimento registrato; poi pulizie in place; poi cinque estrazioni lazy via `src/utils/lazy.js` con il bottone d'apertura che resta in `app.js`.

**Tech Stack:** ES modules senza build; test in pagina (`bash test/run.sh`); Node solo per `scripts/*.mjs` (CDP, nessuna dipendenza).

**Spec:** `docs/superpowers/specs/2026-12-13-ottimizzazione-tappa-5-design.md` — la sezione "Decisione"/"Cosa si fa"/"Regole per i moduli lazy" in testa è vincolante; sotto c'è l'analisi completa (§1 mappa di `app.js` con le righe, §2 codice morto e copie, §5 rete di sicurezza). Dove le due parti divergono vince la testa.

## Global Constraints

- **Nessun modulo nuovo nel grafo statico di avvio**: `test/lazy.html` deve continuare a contare 70 moduli (o meno).
- Moduli nuovi solo via `src/utils/lazy.js`; mai importati staticamente da un modulo del grafo di avvio; un modulo lazy non importa `app.js`.
- Bottone/evento d'apertura resta legato in `app.js` all'avvio, stesso `id`; il modulo lega i gestori della propria finestra una volta al primo caricamento.
- `e.clipboardData`, `e.dataTransfer.files`, `input.files` e `preventDefault` letti/chiamati in modo sincrono nel gestore statico, prima di aspettare il modulo.
- Listener di sessione: solo `x.loaded()?.…` verso i moduli lazy, mai `x()`.
- Regole di CLAUDE.md invariate: `_onSessionData` resta il corpo del listener; `?perf`/`_PERF`; nessuna scrittura nei listener; `inert` solo via `holdInert`; `VEILS`; nessuna modifica di `id`/`data-action` né di `index.html` (salvo D7 se serve, ma la scelta è riusare il markup di `index.html`).
- Nessun cambio visivo o di comportamento oltre: (1) `_rejoinSession` senza `userSessions/null`, (2) logo Google come al caricamento.
- Spostamenti senza riscrittura nello stesso commit (le pulizie stanno nei task 1–3).
- `sw.js` `CACHE`: un solo aumento a fine tappa (task 9), ora `combat-tracker-v18`.
- Dopo ogni task: `bash test/run.sh` verde e `node scripts/smoke.mjs` senza differenze dal riferimento.

## Review Focus

1. Doppio clic o clic ripetuto sul bottone d'apertura mentre il modulo arriva (finestra aperta due volte, gestori legati due volte, due ingressi in sessione) → guardia `_bound`/`_joinInProgress` nel modulo, verificata nel test o nella smoke (task 4–8).
2. Incolla/trascina un'immagine della scena come **primo** uso (modulo non ancora caricato): i dati dell'evento devono arrivare (task 6).
3. Listener di sessione che parte prima che il modulo della nave o della finestra XP sia arrivato (nessun errore, nessun caricamento dal listener) (task 7–8).
4. Ordine dei listener su `document` (Esc, `dnd:spells-loaded`) cambiato da una fusione di copie (task 2).
5. Uscita dalla sessione con una finestra lazy aperta o un modulo in arrivo (`whenStill`) (task 4–8).

---

### Task 0: rete di sicurezza

**Files:**
- Create: `scripts/cdp.mjs`, `scripts/smoke.mjs`, `docs/perf/smoke-baseline.json`
- Modify: `scripts/perf.mjs` (importa da `cdp.mjs` server/Chrome/`send`/`evalJs` invece di averli dentro), `test/lazy.html` (controllo "nessun ciclo nel grafo statico")

- [ ] Estrai da `perf.mjs` in `cdp.mjs` il server statico con gzip, l'avvio di Chrome headless su profilo temporaneo e gli helper CDP; `perf.mjs` li importa. `node scripts/perf.mjs --cache --runs 1 --out /tmp/x.json` deve girare come prima.
- [ ] `smoke.mjs` come da §5 della spec ("Nuova prova automatica"): scenari 1–5, viewport 1280×800 e 390×844, firma della pagina dopo ogni azione, errori di console/eccezioni (rete verso firebaseio.com/googleapis.com/gstatic.com esclusa per dominio), `--record` scrive `docs/perf/smoke-baseline.json`, senza argomenti confronta e esce 1 su differenze o errori nuovi. Niente clic che scrivono su Firebase.
- [ ] Rendi la firma deterministica: lancia `--record` e poi il confronto due volte di fila sullo stesso codice → 0 differenze entrambe le volte (se qualcosa varia, toglilo dalla firma e dillo nel report).
- [ ] In `test/lazy.html` aggiungi il controllo "nessun ciclo nel grafo statico" nella visita esistente; verde su `main`.
- [ ] `bash test/run.sh` verde; commit `test: prova automatica smoke e controllo cicli (tappa 5)`.

### Task 1: codice morto

**Files:** `app.js`, `src/ui/UI.js`, `src/logic/dice.js`, `src/utils/domPreserve.js`, `src/views/home.js`, `src/views/sheet.js`, `src/data/CharacterSheet.js`, `styles/character.css`, `styles/combat.css`, `src/logic/combatChrome.js`, `test/combatChrome.html` se importa `TOOLS`, `CLAUDE.md`

- [ ] Togli le voci §2 "Morto (alta confidenza)" #1–#11 e `TOOLS` (§2 "media"): prima di ognuna rifai il `grep` sull'intero repo (anche `test/`, `index.html`, `scripts/`) e salta quella che risultasse usata, dicendolo nel report.
- [ ] CLAUDE.md: "Aggiungere uno strumento alla mappa" non cita più `TOOLS`; la riga di `combatChrome.js` nella tabella idem.
- [ ] `bash test/run.sh` + `node scripts/smoke.mjs` senza differenze; commit `chore: via il codice morto (tappa 5)`.

### Task 2: copie e logo Google

**Files:** `app.js`, `src/logic/grid.js`, `src/views/sheet.js`, `src/logic/combatChrome.js`, `test/combatChrome.html`

**Interfaces — Produces:** `rerenderGridFromSnapshot(): void` esportata da `src/logic/grid.js`; `progressionOf(data): {mode, xp, levelUpGranted}` pura esportata da `src/logic/combatChrome.js`.

- [ ] Test in `test/combatChrome.html`: `progressionOf` su uno snapshot completo, su `{}` e su `null` restituisce gli stessi valori dei punti che oggi li calcolano a mano (leggi `app.js` e `sheet.js` per i default esatti). Rosso, poi implementa, verde.
- [ ] D1: le 12 copie di "ridisegna la mappa dallo snapshot" (spec §2) chiamano `rerenderGridFromSnapshot()`; in `_onSessionData` resta la chiamata dentro il cancello.
- [ ] D2: i 4 punti usano `progressionOf`. D3: riposo breve/lungo con un solo `_rest(kind, testi)`. D8: un solo listener `dnd:spells-loaded`, con lo stesso ordine di effetti (prima `refreshSpellLinks`, poi reset del cancello e dock) e registrato nel punto del primo dei due. D9: `NotesPop.init()` tra gli init di avvio senza cambiare l'ordine relativo rispetto agli altri `init`.
- [ ] D7 (correzione approvata): `_googleSignIn` salva il markup del bottone prima di cambiarlo e rimette **quello**; `GOOGLE_BTN_HTML` sparisce.
- [ ] `bash test/run.sh` + smoke senza differenze + `node scripts/perf.mjs --runs 3` (ridisegno non peggiore della misura di tappa 4 in `docs/perf/`); commit `refactor: copie unificate, logo Google da una sola fonte (tappa 5)`.

### Task 3: escape unico, InitSheet, rientro

**Files:** `src/views/core.js`, `src/ui/UI.js`, `src/ui/SheetUI.js`, `src/ui/GridUI.js`, `src/ui/ShipUI.js`, `src/ui/LevelUpUI.js`, `src/ui/SpellBookUI.js`, `src/ui/SpellFormUI.js`, `src/ui/PlotGraphUI.js`, `src/logic/spellBook.js`, `src/ui/InitSheet.js`, `app.js`, `test/dialogs.html` o `test/a11y.html`

- [ ] D4 come da spec §2: le escape locali diventano `attr` di `src/utils/sanitize.js` (alias locale se serve), `esc` di `core.js` resta come re-export. Se un modulo lazy importa `sanitize.js` va bene (è già nel grafo statico).
- [ ] `InitSheet.js`: `inert` via `holdInert` con le funzioni di rilascio (spec §2 "Voce nota", codice proposto lì).
- [ ] Correzione 1: in `_rejoinSession` il ramo con `uid` vuoto non scrive su `userSessions/null/…`: usa `state.myUid || state.auth.currentUser?.uid` e, se manca ancora, salta la rimozione. Un solo messaggio d'errore all'utente.
- [ ] `bash test/run.sh` + smoke (lo scenario telefono copre la maniglia di `InitSheet`); commit `refactor: escape unico, InitSheet con holdInert, rientro senza uid vuoto (tappa 5)`.

### Task 4: ingresso in sessione lazy

**Files:** Create `src/views/join.js`; Modify `src/utils/lazy.js` (`joinView`), `app.js`, `test/lazy.html`

**Interfaces — Produces:** `joinAsCharacter(code, name, charId, initiative, { enterCombatView }): Promise<void>` in `src/views/join.js`; `joinView` in `lazy.js`.

- [ ] Sposta `_joinInProgress`, `_joinSessionAsCharacter`, `_doJoinSessionAsCharacter` (spec §1 E3) in `join.js`; la guardia si imposta prima del primo `await`. `form-join` submit e `dnd:join-with-character` restano in `app.js` e chiamano `joinView().then((m) => m.joinAsCharacter(…, { enterCombatView: _enterCombatView }))`. Se `setJoinBusy` va acceso subito al clic, accendilo nel gestore statico.
- [ ] `test/lazy.html`: `src/views/join.js` fra i lazy, fuori dal grafo statico; conteggio di avvio invariato.
- [ ] Test + smoke; commit `refactor: ingresso in sessione caricato al primo uso (tappa 5)`.

### Task 5: creature lazy

**Files:** Create `src/views/creatures.js`; Modify `lazy.js` (`creaturesView`), `app.js`, `test/lazy.html`

**Interfaces — Produces:** `openAddCreature(): void`, `openAddPet(): void` in `src/views/creatures.js`.

- [ ] Sposta F1 (finestra aggiungi creatura e submit), F2 (compagno) e F4 (ricerca nel bestiario dentro la finestra) nel modulo; i gestori delle due finestre e della ricerca si legano al primo caricamento. `btn-open-add-creature` e `btn-open-add-pet` restano in `app.js`. F3 (`_openMonsterPane`, scheda mostro) resta in `app.js`: la chiama il dock.
- [ ] Se `populateCreaturePicker` o il picker della libreria leggono/legano qualcosa dentro la finestra all'avvio, resta com'è (non spostare `home.js`).
- [ ] Test + smoke (lo scenario apre e annulla entrambe le finestre); commit `refactor: finestre creatura e compagno caricate al primo uso (tappa 5)`.

### Task 6: caricamento della scena lazy

**Files:** Create `src/views/sceneUpload.js`; Modify `lazy.js` (`sceneUploadView`), `app.js`, `test/lazy.html`

**Interfaces — Produces:** `openSceneUpload(): void`, `handleSceneFile(file, name?): Promise<void>`, `deleteScene(): Promise<void>` (se l'elimina è un'azione con conferma) in `src/views/sceneUpload.js`.

- [ ] Sposta `_uploadToDiscord`, `_handleSceneFile`, apertura/chiusura della finestra di caricamento ed elimina scena. Restano in `app.js`: apri/chiudi/rivedi della scena in finestra, Esc, e le aperture di libro/bestiario/Trame che oggi stanno in mezzo (spec §1 J); le cronache (K) restano dove sono.
- [ ] Trascina/incolla/scelta file: il gestore statico fa `preventDefault` e legge il `File` subito, poi `sceneUploadView().then((m) => m.handleSceneFile(file, nome))`. `DISCORD_WEBHOOK_URL` lo importa il modulo da `config.js`.
- [ ] Test + smoke; commit `refactor: caricamento della scena al primo uso (tappa 5)`.

### Task 7: finestra "Assegna XP" lazy

**Files:** Create `src/views/xpAward.js`; Modify `lazy.js` (`xpAwardView`), `app.js`, `test/lazy.html`

**Interfaces — Produces:** `openXpAward(): void` in `src/views/xpAward.js`.

- [ ] Sposta `_renderXpAwardNote`, `_openXpAwardModal` e i gestori della finestra (spec §1 L). Resta in `app.js` il `change` di `select-progression-mode-live`. Se il listener di sessione tocca la finestra XP, solo `xpAwardView.loaded()?.…`.
- [ ] Test + smoke (lo scenario apre la finestra e chiude col velo); commit `refactor: finestra XP al primo uso (tappa 5)`.

### Task 8: nave lazy

**Files:** Create `src/views/ship.js`; Modify `lazy.js` (`shipView`, che può importare `ShipUI.js` staticamente: entrambi lazy), `app.js`, `test/lazy.html`

**Interfaces — Produces:** `renderShipPanel(): void`, `bindShipEvents(): void` in `src/views/ship.js`.

- [ ] Sposta `_renderShipPanel` e `_bindShipEvents` (spec §1 O1). `_setShipPanelOpen` resta in `app.js`: aprendo fa `shipView().then(whenStill((m) => { m.bindShipEvents(); state.shipPanelOpen && m.renderShipPanel(); }))`. `_enterCombatView` non chiama più `_bindShipEvents` all'ingresso (lo fa il primo apri). Il listener di sessione e gli altri ridisegni: `shipView.loaded()?.renderShipPanel()`.
- [ ] `shipUI` in `lazy.js` resta se qualcun altro lo usa, altrimenti via.
- [ ] Test + smoke; commit `refactor: pannello nave al primo uso (tappa 5)`.

### Task 9: documentazione e misura

**Files:** `CLAUDE.md`, `sw.js`, `docs/perf/baseline.md`, `docs/perf/tappa5-*.json`

- [ ] CLAUDE.md: righe nuove nella tabella "Architettura file" per `join.js`, `creatures.js`, `sceneUpload.js`, `xpAward.js`, `ship.js`, `scripts/smoke.mjs`, `scripts/cdp.mjs`; elenco dei lazy nelle "Note operative"; riferimenti a funzioni spostate o tolte (`_bindShipEvents`, `_rejoinSession` se rinominata, `TOOLS`, `GOOGLE_BTN_HTML`); "Dopo ogni modifica: `node scripts/smoke.mjs`" nella nota sui test.
- [ ] `sw.js`: `CACHE = 'combat-tracker-v19'`.
- [ ] `node scripts/perf.mjs --cache --out docs/perf/tappa5.json`: confronto con la misura di tappa 4 in `baseline.md` (caricamento a freddo e ridisegno, desktop e telefono); una sezione "Tappa 5" in `baseline.md` con la tabella e le righe di `app.js` prima/dopo.
- [ ] Test + smoke; commit `docs: tappa 5 (moduli al primo uso, smoke, misura)`.
