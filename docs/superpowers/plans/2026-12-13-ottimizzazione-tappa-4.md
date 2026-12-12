# Ottimizzazione, tappa 4 (ridisegno mirato) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Il listener di sessione ridisegna solo ciò che è cambiato e la mappa aggiorna solo lo strato cambiato, portando il ridisegno su telefono sotto 25 ms (desktop sotto 8 ms).

**Architecture:** come da design approvato dall'utente (2026-12-13): `src/logic/renderGate.js` puro (confronto per sottoalbero con `JSON.stringify` + chiavi di stato locale) usato solo in `_onSessionData`; mappa SVG persistente a 4 strati (caselle, colore, segnalini, celle cliccabili) con confronto del markup per strato e gestori legati una volta a un contesto di modulo.

**Tech Stack:** ES modules senza build; test in pagina; `node scripts/perf.mjs --cache`.

**Spec:** `docs/superpowers/specs/2026-12-13-tappa4-ridisegno-mirato-design.md` (inventario §1, tempi §2, design §3 a–f: è il requisito di dettaglio) e `docs/superpowers/specs/2026-12-12-ottimizzazione-design.md` (Tappa 4).

## Global Constraints

- Regole di CLAUDE.md invariate: nessuna scrittura nel listener; `_onSessionData` resta il corpo del listener; `captureFocusState`/`_rendering`; `composedPath`; listener staccati; `inert` solo via `holdInert`; stato locale azzerato in `exitToHome`.
- I ridisegni chiesti da clic, eventi `dnd:*`, `CombatChrome.set`, cambi di strumento/selezione restano **incondizionati**.
- Nessun cambio visivo o di comportamento.
- Soglie (`docs/perf/baseline.md`): telefono mediana ≤ 25 ms, desktop ≤ 8 ms sullo scenario di `perf.mjs`; caricamento senza regressioni (confronto sulla stessa macchina).
- `sw.js` `CACHE` alzato quando cambiano file serviti (ora v12).

## Review Focus

1. Dato vecchio a schermo per una dipendenza dimenticata (es. effetti sui segnalini, morte/KO, cambio di `selectedDockId` dal turno, mostri caricati dopo, densità dell'iniziativa) → test della tabella di dipendenze e scenari di misura con verifica del DOM (Task 2, Task 3).
2. Gestori della mappa che leggono contesto vecchio dopo il passaggio a SVG persistente (clic, trascinamento, gesti touch, disegno, aree, traiettorie, ghost) → test DOM/eventi sintetici dove possibile e prova manuale guidata nel report (Task 3).
3. Cambio di dimensioni della griglia, zoom/pan, uscita e rientro in sessione (SVG da ricreare, gate da azzerare) (Task 2, Task 3).
4. Forzature di layout residue (`_renderCursorOverlay`, `_updateScrollbars` subito dopo il ridisegno) (Task 3).
5. Vista giocatore non misurata finora (Task 1).

---

### Task 1: Banco di misura completo
**Files:** `scripts/perf.mjs`, `test/perf-snapshot.js`, `app.js` (solo il ramo `?perf`), `docs/perf/baseline.md`.
- [ ] `?perf=player` (giocatore con scheda collegata finta sufficiente a mostrare la barra azioni) oltre al master; correggere la cella dipinta fuori griglia (`0_30` → `0_29`).
- [ ] Scenari misurati separatamente (master e giocatore, desktop e telefono): una vita cambiata, un segnalino spostato, una voce di diario, nessun cambiamento (snapshot identico), lo scenario misto attuale. Mediana e p90.
- [ ] Rimisurare lo stato attuale (prima della tappa 4) e scriverlo in `docs/perf/baseline.md` ("Prima della tappa 4", con il commit). Test verdi; commit.

### Task 2: Cancelli nel listener (renderGate)
**Files:** create `src/logic/renderGate.js`, `test/renderGate.html`; modify `app.js` (`_onSessionData`, `_startListening`), `src/views/core.js` (`exitToHome`).
- [ ] Test: funzione pura che, dati snapshot precedente/nuovo e chiavi di stato locale, dice quali renderer eseguire (design §3a–b); snapshot identico → nessuno dei gated; ogni sottoalbero/chiave della tabella fa scattare il renderer giusto; reset → tutto.
- [ ] Applicare ai soli renderer del design (diario, card, mappa; dock/nave solo se la misura del Task 1 lo giustifica, motivandolo); tutto il resto sempre attivo; reset in `_startListening` e `exitToHome`.
- [ ] Misura con `perf.mjs` (scenari del Task 1); test verdi; commit.

### Task 3: Mappa a strati
**Files:** `src/ui/GridUI.js`, `src/logic/grid.js`, eventuale `test/gridLayers.html`, `styles/grid.css` se serve.
- [ ] SVG persistente con 4 strati; confronto del markup generato per strato, sostituzione solo dello strato diverso; ricreazione completa quando cambiano dimensioni della griglia o il contenitore.
- [ ] Gestori legati una volta, leggono un contesto di modulo aggiornato a ogni disegno (come `_ctx` del disegno): clic sulle celle, segnalini, trascinamenti, gesti touch (`_touch`, `_consumeGestureClick`), ghost, forme, aree, traiettorie, cursori.
- [ ] Evitare la forzatura di layout subito dopo il ridisegno (`_renderCursorOverlay`, `_updateScrollbars`: rimandare al frame successivo o leggere prima di scrivere).
- [ ] Test: strato non cambiato = stesso nodo (identità); cambio di un segnalino tocca solo lo strato segnalini; cambio di dimensioni ricrea; eventi sintetici sulle celle chiamano i callback con i dati correnti.
- [ ] Misura (soglie raggiunte su master e giocatore) e prova manuale guidata in locale con `?perf` (selezione, movimento, muri, disegno, area, traiettoria, zoom/pan) descritta nel report; `bash test/run.sh` verde; commit.

### Task 4: Documentazione e misura finale della tappa
**Files:** `CLAUDE.md` (renderGate e regola: aggiungendo un renderer al listener, aggiungi la sua riga nella tabella delle dipendenze; mappa a strati), `docs/perf/baseline.md` ("Dopo la tappa 4"), `sw.js`.
- [ ] Aggiornare la documentazione; rimisurare; commit.
