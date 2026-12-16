# Incontri preparati Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** il master salva lo scontro attuale (creature + mappa) come incontro preparato e lo ricarica in qualunque sessione.

**Architecture:** logica pura in `src/logic/encounters.js` (cattura, sanificazione, aggiornamenti di caricamento) testata in pagina; store Firebase sotto `plotGraphs/{uid}/encounters` (regola già attiva); vista caricata al primo uso (`encountersView` in `lazy.js`) chiamata da due voci del menu del master.

**Tech Stack:** ES modules senza build, Firebase RTDB modulare (SDK da gstatic, come gli altri store), test in pagina (`test/*.html`, `bash test/run.sh`), prova a fumo `node scripts/smoke.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-16-incontri-preparati-design.md`

## Global Constraints

- Percorso Firebase: `plotGraphs/{uid}/encounters/{id}`; uid = `state.session.currentUid`, mai `state.myUid`.
- Limiti `ENCOUNTER_LIMITS = { encounters: 50, creatures: 40, title: 80, name: 60, gridMax: 60 }`.
- Regola mancante: `isPermissionError(err)` → `RULE_MSG` importati da `src/data/PlotGraphStore.js`.
- Un caricamento = una sola `update()` su `sessions/{code}` (combattenti, `grid/`, e con "Sostituisci la mappa" `gridConfig`, `walls`, `paint`).
- Caricare non tocca mai `combatants/` esistenti; può solo togliere dalla mappa (`grid/{id}: null`) segnalini che escono dalle nuove dimensioni.
- Colori: `/^#[0-9a-fA-F]{6}$/`, salvati minuscoli; `avatarThumb` solo se stringa che inizia con `data:image/`.
- Niente `confirm()/prompt()/alert()`: `askText`, `askChoice`, `askConfirm`, `openSheet` da `src/ui/dialogs.js`; testi sempre via `textContent`/escape.
- Il nuovo modulo vista non entra nel grafo statico di avvio (70 moduli, `test/lazy.html`); nessuna modifica al listener di sessione né a `renderGate`.
- Icone con `data-icon` (nomi esistenti in `src/ui/icons.js`), nessuna emoji. Commenti e testi in italiano.
- Dopo ogni modifica: `bash test/run.sh` e `node scripts/smoke.mjs` (se cambia la firma per le nuove voci di menu, `--record` dopo aver controllato che la differenza sia solo quella). Alzare `CACHE` in `sw.js` (v19 → v20).

## Review Focus

1. Creatura salvata su una casella che nella sessione di arrivo è un muro o già occupata → resta fuori mappa, nessuna sovrapposizione (test in Task 1).
2. "Sostituisci la mappa" con griglia più piccola → segnalini esistenti fuori dai nuovi bordi tolti dalla mappa, non dalla sessione (test in Task 1).
3. Dati scritti a mano/rotti (`creatures` non oggetto, `hpMax` stringa, colore `red`, chiave muro `x_y`, `avatarThumb` `javascript:`) → ignorati o corretti, mai un'eccezione (test in Task 1).
4. Due creature salvate sulla stessa casella (o footprint sovrapposti) → la seconda resta fuori mappa (test in Task 1).
5. Bestiario non caricabile → iniziativa salvata tenuta, caricamento non bloccato (Task 2: `loadMonsterData` in try/catch, `monsterByKey` passato come funzione che può dare null; test in Task 1 con `monsterByKey: () => null`).

---

### Task 1: Logica pura degli incontri

**Files:**
- Create: `src/logic/encounters.js`
- Create: `test/encounters.html` (stesso schema di `test/whispers.html`: `check(label, got, want)` con JSON, `#summary` "✓ N/N" o "✗")

**Interfaces:**
- Consumes: `footprintOf(size)` da `src/logic/gridMath.js`; `rollInitiative(bonus, rnd)` da `src/logic/bestiary.js`.
- Produces:
  - `ENCOUNTER_LIMITS` (sopra).
  - `captureEncounter(data, title, now) → { encounter, truncated } | null` — `data` = snapshot di sessione. `encounter = { title, createdAt: now, updatedAt: now, creatures: [...], map: { cols, rows, walls: {k:true}, paint: {k:'#rrggbb'} } }`. Creature = combattenti `type === 'creature'`, ordinati per `initiative` decrescente, al più 40 (`truncated` true se ne ha tolte); ogni voce `{ name, hpMax, armorClass?, size, speed?, initiative, faction, monsterKey?, charId?, avatarThumb?, col?, row? }` (posizione da `data.grid[id]`). `gridConfig` assente = 20×20. Ritorna `null` se zero creature e nessun muro né colore.
  - `sanitizeEncounter(raw) → encounter | null` — null se non oggetto o senza titolo valido; `creatures` da oggetto o array (`Object.values`), voci senza nome scartate, numeri interi (`hpMax` ≥ 1, default 1; `initiative` default 0), `size` tra `tiny|small|medium|large|huge|gargantuan` (default `medium`), `faction` `good` o `evil` (default `evil`), testi accorciati ai limiti, `col/row` interi ≥ 0 o assenti; `map` opzionale con `cols/rows` interi 1..60, chiavi `^\d+_\d+$` dentro i bordi.
  - `sanitizeEncounterList(raw) → [{ id, ...encounter }]` ordinata per `updatedAt` decrescente, voci rotte scartate.
  - `encounterSummary(enc) → string` — es. `"3 creature · con mappa"`, `"1 creatura"`.
  - `loadUpdates(enc, data, { replaceMap, newKey, ownerUid, monsterByKey, rnd }) → { updates, placed, total }` — `updates` con path relativi a `sessions/{code}`: `combatants/{k}` = `{ name, initiative, hpMax, hpCurrent: hpMax, type: 'creature', conditions: {}, ownerUid, faction, charId: charId ?? null, size, armorClass?, speed?, monsterKey?, avatarThumb? }`; `grid/{k}` = `{col,row}` solo per chi è piazzato; con `replaceMap` anche `gridConfig`, `walls` (oggetto o null), `paint` (oggetto o null) e `grid/{id}: null` per i segnalini esistenti che escono dai nuovi bordi. Iniziativa: `rollInitiative(m.initBonus || 0, rnd)` se `monsterKey` e `monsterByKey(key)` non null, altrimenti quella salvata. Piazzamento: footprint intero dentro la griglia finale, nessuna cella su muri finali, segnalini esistenti (restanti) o creature già piazzate in questo caricamento.

- [ ] **Step 1: Write the failing tests** in `test/encounters.html`, gruppi e attese:
  - cattura: snapshot con 2 creature (una con `grid`), 1 giocatore, 1 `pet`, 2 muri, 1 colore, senza `gridConfig` → 2 creature, ordine per iniziativa, `map.cols === 20`, giocatore e pet assenti, `hpCurrent` non salvato; snapshot vuoto → `null`; 45 creature → 40 e `truncated: true`.
  - sanificazione: i casi del Review Focus 3 (es. `sanitizeEncounter({ title: 'X', creatures: { a: { name: 'Orco', hpMax: '15', avatarThumb: 'javascript:1' } }, map: { cols: 5, rows: 5, walls: { '9_9': true, 'x_y': true, '1_1': true }, paint: { '0_0': 'red', '2_2': '#AABBCC' } } })` → creatura con `hpMax: 15`, senza `avatarThumb`; muri `{ '1_1': true }`; paint `{ '2_2': '#aabbcc' }`); `sanitizeEncounter('x') === null`; titolo di 200 caratteri → 80.
  - elenco: oggetto con 3 incontri (uno rotto) → 2, ordinati per `updatedAt` decrescente, con `id`.
  - riepilogo: `"1 creatura"`, `"3 creature · con mappa"`.
  - caricamento: chiavi da `newKey` deterministico (`k1`, `k2`…), `rnd: () => 0`; creatura del bestiario (`monsterByKey` che ritorna `{ initBonus: 2 }`) → iniziativa 3; senza bestiario (`() => null`) → iniziativa salvata; `hpCurrent === hpMax`; casella su muro → non piazzata (`placed < total`); casella occupata da un segnalino esistente → non piazzata; due creature sulla stessa casella → solo la prima; creatura `large` sul bordo (col = cols−1) → non piazzata; `replaceMap` con griglia 10×10 su sessione 20×20 con un segnalino a (15,15) → `updates['grid/<id>'] === null` e `updates.gridConfig` `{cols:10, rows:10}`; senza `replaceMap` nessuna chiave `gridConfig/walls/paint` e nessun `combatants/<id esistente>`.

- [ ] **Step 2: Run to verify they fail**
Run: `bash test/run.sh encounters.html` — Expected: FAIL (modulo non caricato).

- [ ] **Step 3: Implement `src/logic/encounters.js`** con le firme sopra (pura: niente DOM, niente Firebase, niente `state`).

- [ ] **Step 4: Run to verify they pass**
Run: `bash test/run.sh encounters.html` — Expected: tutto PASS.

- [ ] **Step 5: Commit**
```bash
git add src/logic/encounters.js test/encounters.html
git commit -m "feat(incontri): logica pura di cattura, sanificazione e caricamento"
```

### Task 2: Store, vista, menu e documentazione

**Files:**
- Create: `src/data/EncounterStore.js`, `src/views/encounters.js`
- Modify: `src/utils/lazy.js` (voce `encountersView`, commento in testa), `test/lazy.html` (`encountersView: ['saveCurrentEncounter', 'openEncounterPicker']` nella tabella delle esportazioni, `'views/encounters.js'` e `'data/EncounterStore.js'` in `LAZY_FILES`), `index.html` (due voci in `#master-controls` dopo `#btn-open-plots`), `app.js` (due gestori accanto a quello di `btn-open-plots`, riga 632), `sw.js` (`CACHE` v20), `CLAUDE.md`, `docs/perf/smoke-baseline.json` (solo se la firma cambia per le nuove voci).

**Interfaces:**
- Consumes: tutto il Task 1; `RULE_MSG`, `isPermissionError` da `PlotGraphStore.js`; `askText`, `askChoice`, `askConfirm`, `openSheet` da `dialogs.js`; `loadMonsterData`, `monsterByKey` da `monsterData.js`; `state.session.addLogEvent(message, 'info')`; `UI.showError` / `UI.showNotification`.
- Produces:
  - `new EncounterStore(db, uid)`: `list() → Promise<[...]>` (via `sanitizeEncounterList`), `save(encounter) → Promise<id>` (push; rifiuta con `Error` se già 50), `rename(id, title)` (scrive `title` e `updatedAt`), `remove(id)`.
  - `src/views/encounters.js`: `saveCurrentEncounter()`, `openEncounterPicker()`.
  - Voci di menu: `#btn-save-encounter` ("Salva incontro"), `#btn-open-encounters` ("Incontri preparati"), stessa forma delle voci vicine (`btn btn--ghost menu-item`, `data-icon`, `<span class="lbl">`).

- [ ] **Step 1: `EncounterStore.js`** — import dall'SDK come `PlotGraphStore.js`; base `plotGraphs/${uid}/encounters`.

- [ ] **Step 2: `src/views/encounters.js`**
  - `saveCurrentEncounter()`: solo master con `state.snapshot`; `captureEncounter(state.snapshot, …)`; null → messaggio "Niente da salvare: aggiungi creature o disegna la mappa"; `askText` titolo (proposto `Incontro N`, N = numero salvati + 1, `maxLength` 80); `truncated` → messaggio che dice che sono state salvate le prime 40; conferma con notifica.
  - `openEncounterPicker()`: `openSheet` con l'elenco (titolo, `encounterSummary`, data), per voce Carica / Rinomina / Elimina; elenco vuoto → testo che spiega "Salva incontro". Carica: se `map` → `askChoice` ("Sostituisci la mappa" / "Tieni la mappa attuale" / Annulla); `try { await loadMonsterData() } catch {}`; `loadUpdates(enc, state.snapshot, { replaceMap, newKey: () => push(ref(db, \`sessions/${code}/combatants\`)).key, ownerUid: state.myUid, monsterByKey })`; una `update(ref(db, \`sessions/${code}\`), updates)`; poi `addLogEvent('Il master ha caricato l\'incontro «Titolo» (N creature)', 'info')` in try/catch separato; notifica con quanti sono fuori mappa se `placed < total`.
  - Errori: `isPermissionError` → `RULE_MSG`; altri → `UI.showError` con testo breve. Ogni contenuto dell'utente via `textContent` (o le opzioni testuali di `openSheet`).

- [ ] **Step 3: menu, `lazy.js`, `app.js`, `sw.js`** — gestori: `if (state.session?.isMaster) encountersView().then(whenStill((m) => m.saveCurrentEncounter()))` (idem per il picker).

- [ ] **Step 4: verify**
Run: `bash test/run.sh` — Expected: tutte PASS (anche `lazy.html`: 70 moduli statici, nessun ciclo).
Run: `node scripts/smoke.mjs` — Expected: nessun errore nuovo; se la firma cambia solo per le due voci nuove, `node scripts/smoke.mjs --record` e rilancio pulito.

- [ ] **Step 5: CLAUDE.md** — righe in tabella per `src/logic/encounters.js`, `src/data/EncounterStore.js`, `src/views/encounters.js`, `test/encounters.html` nell'elenco dei test; `encounters/{id}` sotto `plotGraphs/{uid}/` nel modello dati; `encountersView` nell'elenco dei moduli al primo uso; voce in "Completato"; sezione "Incontri preparati" (cosa fa, file, path, invarianti: una sola `update`, nessun combattente esistente toccato, regola delle Trame).

- [ ] **Step 6: Commit**
```bash
git add -A src index.html app.js sw.js test CLAUDE.md docs/perf/smoke-baseline.json
git commit -m "feat(incontri): salva e carica incontri preparati dal menu del master"
```
