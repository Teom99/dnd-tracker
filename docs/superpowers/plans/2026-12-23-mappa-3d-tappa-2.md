# Mappa 3D, tappa 2 (strumenti del master) — piano

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development, un passo alla volta. I passi usano caselle `- [ ]`.

**Goal:** il master dal tab "Costruisci" dipinge terreni, sceglie il materiale dei muri, mette porte, oggetti e torce; tutto si vede e funziona in 2D e in 3D.

**Architecture:** dati nuovi per casella sotto `sessions/{code}/`, regole in un modulo puro (`src/logic/mapBuild.js`) usato da 2D, 3D, movimento e incontri. Il suolo è un'immagine sola dipinta da un modulo caricato al primo uso, usata come sfondo dell'SVG e come texture del pavimento 3D. Oggetti e muri 3D sono forme generate dal codice, un `InstancedMesh` per parte.

**Tech Stack:** ES modules senza bundler, three.js in `vendor/`, Firebase RTDB.

**Spec:** `docs/superpowers/specs/2026-12-23-mappa-3d-design.md` (sezione "Tappa 2, decisioni"). Riferimento visivo approvato dall'utente: `spike/3d/terrain.html`.

## Global Constraints

- Parità: tutto ciò che si vede e si fa in 2D si vede e si fa in 3D.
- Una mappa senza dati nuovi si disegna **identica a oggi**: `test/grid-golden.json` non cambia.
- Telefono: scena ferma = nessun disegno; niente animazioni d'acqua o di fiamma; niente ombre calcolate; `InstancedMesh` per parte; il cambio giorno/notte non ridipinge il suolo.
- Solo il master costruisce; i giocatori possono solo aprire e chiudere porte.
- Nessuna scrittura nei listener; ogni modifica di una casella è una sola `update()` multi-path.
- Ogni valore letto da Firebase passa dalla sanificazione (chiave `col_row`, tipo tra quelli noti).
- Colori di terreni, materiali e oggetti sono dati (eccezione ai letterali, come la palette del disegno); il resto usa `--c-*`.
- Il modulo del pittore non entra nel grafo statico di avvio (`src/utils/lazy.js`).
- Dopo ogni passo: `test/run.sh` e `.superpowers/sdd/2026-12-23-mappa-3d-tappa-1/smoke.sh`.

## Review Focus

1. Sessione o incontro salvato prima di questa tappa: si apre senza errori e identico a prima.
2. Segnalino già su una casella che il master trasforma in muro, porta chiusa o oggetto: resta visibile, selezionabile e può uscirne.
3. Mappa 60×60 tutta dipinta su telefono: dipingere una casella ridipinge solo la zona toccata.
4. Due client: uno dipinge mentre l'altro ha un trascinamento in corso: nessuna pennellata persa o ridipinta col vecchio.
5. Dati sporchi (`floors/a_b`, tipo sconosciuto, `props/…` senza `kind`): ignorati.

## Dati

```
sessions/{code}/floors/{col_row}: stone|wood|dirt|road|grass|forest|sand|snow|water|lava
sessions/{code}/wallMat/{col_row}: brick|wood|cave          (assente = pietra; walls/{key} resta true)
sessions/{code}/doors/{col_row}: closed|open
sessions/{code}/props/{col_row}: { kind, rot: 0..3 }        kind: barrel|crate|chest|table|pillar|torch|pine|oak|bush|rock|log
sessions/{code}/autoTorches: false                          (assente = accese)
```

Una casella ha un terreno e al massimo uno tra muro, porta e oggetto.

---

### Task 1: regole dei dati e persistenza

**Files:** Create `src/logic/mapBuild.js`, `test/mapBuild.html`. Modify `src/data/Session.js`, `src/logic/encounters.js`, `test/encounters.html`.

**Interfaces (Produces):**
- `TERRAINS`, `WALL_MATS`, `PROP_KINDS` (chiave → etichetta italiana); `PASSABLE_PROPS = {torch, bush}`
- `readBuild(data) → { floors, wallMat, doors, props, autoTorches }` (sanificato, sempre oggetti)
- `solidCells(wall, build) → {key:true}` = muri + porte chiuse + oggetti non attraversabili
- `cellUpdates(key, brush, current) → {path: value}` con `brush = {type: 'wall'|'door'|'floor'|'prop'|'erase', value}`; `erase` toglie il primo presente tra oggetto, porta, muro, terreno; lo stesso oggetto già presente ruota (`rot+1 % 4`)
- `outsideKeys(data, cols, rows) → {path: null}`
- `Session.buildCells(updates)`, `Session.setDoor(key, 'open'|'closed')`, `Session.setAutoTorches(bool)`

- [ ] Test: `readBuild` scarta `a_b`, `99999_0` oltre 60, tipo sconosciuto, prop senza kind; `cellUpdates` muro su oggetto → `props/k: null` e `walls/k: true`; `erase` in ordine; rotazione; `solidCells` con porta aperta/chiusa, torcia, barile.
- [ ] Test (encounters): cattura, sanificazione e caricamento includono i quattro nodi; incontro vecchio invariato; una creatura salvata su un barile resta fuori mappa; "sostituisci mappa" azzera i nodi che l'incontro non ha.
- [ ] Implementare. `setGridConfig` e la funzione di Session che oggi azzera `walls` puliscono anche i nodi nuovi. "Resetta incontro" non tocca la mappa (come oggi per i muri).
- [ ] `test/run.sh mapBuild encounters` verde; commit.

### Task 2: scena, movimento e 2D

**Files:** Modify `src/ui/GridUI.js`, `src/logic/grid.js`, `src/logic/mapScene.js`, `src/logic/renderGate.js`, `styles/grid.css`, `test/gridSurface.html`, `test/renderGate.html`.

**Interfaces:** `renderGrid(..., effects, build)`; `getScene().build`; per movimento, raggio e anteprima si passa `solidCells(...)` dove oggi si passa `wall` (muri disegnati e secchiello restano sui loro dati; il secchiello si ferma anche sulle porte chiuse).

- [ ] Test: porta chiusa e barile fuori dal raggio e non raggiungibili; porta aperta e torcia sì; segnalino sopra una casella solida si può muovere via; `floors`/`doors`/`props`/`wallMat` riaprono il cancello `grid`.
- [ ] Disegno 2D, visto dall'alto: porta (stipiti + anta, aperta = anta di lato), un simbolo per `kind` ruotato, muro con tinta del materiale. `pointer-events="none"`.
- [ ] Golden invariato; commit.

### Task 3: il tab Costruisci e le porte

**Files:** Modify `index.html` (`.opt-walls`), `app.js`, `src/logic/grid.js`, `src/ui/GridUI.js`, `src/logic/combatChrome.js`, `styles/grid.css`, `test/gridSurface.html`.

**Interfaces:** `state.build = { type: 'wall', wallMat: 'stone', floor: 'grass', prop: 'barrel', size: 1 }`, locale, azzerato in `exitToHome`.

Riga delle opzioni: `[Muro][Porta][Terreno][Oggetto][Gomma]` · una sola tendina secondo il pennello (materiale | terreno | oggetto) · dimensione 1–4 (solo terreno e gomma) · "Torce automatiche" · misure e "Adatta allo spazio" come oggi · "Fine modifica".

- [ ] Trascinare dipinge (terreno, muro, gomma); porta e oggetto un tocco per casella. Il primo dito su touch attende come oggi per i muri.
- [ ] Con lo strumento Muovi: tocco su porta chiusa la apre; su porta aperta senza segnalino selezionato la chiude; occupata non si chiude; con segnalino selezionato il tocco su porta aperta muove.
- [ ] Test sui quattro casi sopra e su "giocatore non può costruire"; baseline dello smoke aggiornata per i soli `id` nuovi; commit.

### Task 4: pittore del suolo (2D)

**Files:** Create `src/ui/terrainPainter.js`, `test/terrain.html`. Modify `src/utils/lazy.js`, `src/ui/GridUI.js`, `styles/grid.css`.

**Interfaces:**
- `createGround(cols, rows) → { canvas, px, update(floors) → boolean }` (`px = min(48, floor(2048 / max(cols, rows)))`; caselle senza terreno trasparenti; ridipinge solo le caselle cambiate più un margine di una casella; rumore da tabella, indipendente dalla zona ridipinta)
- `lavaGlow(canvas) → canvas` nero con la sola lava

Porting da `spike/3d/terrain.html`: bordi irregolari, riva d'acqua e lava, segni a penna per terreno, lastricato. Aggiungere il legno (assi) e la pietra.

- [ ] Test: dipingere tutto insieme e a pezzi dà gli stessi pixel; casella senza terreno alfa 0; ridipintura di una casella su 60×60 sotto 100 ms; `test/lazy.html` verde.
- [ ] In 2D: `<image>` nel primo strato, da `canvas.toBlob` (URL revocato al successivo); risultato in ritardo ignorato se sono cambiati sessione o dati. Con terreni le caselle hanno fondo trasparente e restano le righe. Notte: filtro CSS sull'immagine.
- [ ] Commit.

### Task 5: suolo in 3D

**Files:** Modify `src/ui/Map3D.js`, `test/map3d.html`.

- [ ] La tela del pittore è texture di un piano sopra la piastrella (stessa istanza della 2D, non una seconda pittura); sotto il disegno colorato, le aree e il raggio.
- [ ] Notte: tinta del materiale e lava emissiva; nessuna ridipintura al cambio tema (test: il contatore di dipinture non sale).
- [ ] Test: draw call +1 al massimo con terreni; scena ferma zero fotogrammi; commit.

### Task 6: muri, porte e oggetti in 3D

**Files:** Create `src/ui/Map3DProps.js`. Modify `src/ui/Map3D.js`, `test/map3d.html`.

**Interfaces:** `createProps(scene, materials) → { update(build, cols, rows), meshes(), dispose() }`

- [ ] Un materiale canvas per `wallMat` (pietra come oggi, mattoni, assi, roccia), un `InstancedMesh` per materiale usato.
- [ ] Porte: due stipiti e anta, orientata secondo i muri vicini; aperta = anta girata. Oggetti: forme dello spike (pino, quercia, cespuglio, roccia, tronco) più barile, cassa, baule, tavolo, colonna, torcia; contorno a inchiostro.
- [ ] Il tocco su porta o oggetto restituisce la loro casella (`cellFromPoint`). La transizione li fa salire con i muri.
- [ ] Test: draw call dipende dai tipi presenti, non dal numero di caselle; commit.

### Task 7: torce e luci

**Files:** Modify `src/logic/mapBuild.js`, `src/ui/GridUI.js`, `src/ui/Map3D.js`, `test/mapBuild.html`.

**Interfaces:** `autoTorches(cols, rows, wall, doors) → [{col, row, side}]`

- [ ] Stanza = zona chiusa da muri e porte che non tocca il bordo; circa una torcia ogni 18 caselle, sui muri, distanziate. All'aperto nessuna.
- [ ] 2D: simbolo sul lato del muro. 3D: fiamma ferma; di notte luci vere, al massimo 4 (puntatore grossolano) o 8, comprese le torce messe a mano.
- [ ] Test: radura senza torce, stanza 6×6 con due, interruttore spento nessuna automatica; commit.

### Task 8: documentazione e prova

- [ ] `CLAUDE.md`: file, nodi Firebase, invarianti di Costruisci, colori dei terreni tra le eccezioni.
- [ ] `test/run.sh`, smoke, prova a occhio con screenshot (chiaro, notte, telefono 390px) di una mappa con tutti gli elementi.
- [ ] Revisione finale dell'intero ramo; poi prova dell'utente sul telefono (20×20, tutto dipinto, 10 segnalini).
- [ ] Solo dopo la prova: cancellare `spike/`.
