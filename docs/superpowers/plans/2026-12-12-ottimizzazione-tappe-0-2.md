# Ottimizzazione, tappe 0–2 (misura, caricamento, dati su richiesta) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Misurare il sito (caricamento a freddo e costo di un ridisegno della partita), poi accorciare l'avvio e rimandare i dati pesanti, misurando di nuovo.

**Architecture:** Misura con uno script Node senza dipendenze che pilota Chrome headless via Chrome DevTools Protocol (WebSocket nativo di Node ≥ 22) su `python3 -m http.server`; il ridisegno della partita si misura dentro `index.html?perf` attraverso un aggancio in `app.js` attivo solo con `?perf`. Le tappe 1–2 cambiano solo `<head>` di `index.html`, `sw.js` e i punti di precaricamento dei dati.

**Tech Stack:** HTML + ES modules senza build, Firebase 10.12.0 da gstatic, Node 26 (solo per lo script di misura, mai a runtime), Chrome headless.

**Spec:** `docs/superpowers/specs/2026-12-12-ottimizzazione-design.md`

## Global Constraints

- Niente build, niente dipendenze npm (lo script di misura usa solo moduli integrati di Node), file pubblicati = file scritti.
- Nessun cambio di comportamento o visivo; tutti i test in pagina restano verdi (`bash test/run.sh`).
- L'aggancio `?perf` non deve fare nulla senza il parametro e non deve toccare Firebase (nessuna lettura/scrittura reale durante la misura).
- Dopo ogni cambio di file serviti dal service worker: alzare `CACHE` in `sw.js` (`combat-tracker-vN`).
- Regole di CLAUDE.md invariate (nessuna scrittura nei listener, listener staccati, `captureFocusState`, ecc.).

## Review Focus

1. L'aggancio `?perf` attivo per errore in produzione o che lascia stato sporco (`state.session`, listener) — deve essere inerte senza `?perf` (Task 1, test che controlla che senza parametro `window.__perf` non esista).
2. Un modulo importato all'avvio ma non annunciato, o annunciato ma non più importato (Task 2, test sul grafo statico).
3. `modulepreload` con percorsi relativi sbagliati nella sotto-cartella di GitHub Pages (`./src/...`, mai `/src/...`) (Task 2).
4. Dati rimandati che non arrivano più quando servono: icone degli effetti sulla mappa senza barra, libro aperto dal dock, bestiario dal master (Task 3, controllo dei punti che oggi chiamano `preload*`).
5. Misure rumorose: mediana su più ripetizioni, stesso throttling, cache e service worker disattivati (Task 1).

---

### Task 1: Tappa 0 — misura di partenza

**Files:**
- Create: `scripts/perf.mjs`, `test/perf-snapshot.js` (snapshot sintetico), `docs/perf/baseline.md`
- Modify: `app.js` (aggancio `?perf`), `.gitignore` solo se servono file temporanei

**Interfaces:**
- Produces: `node scripts/perf.mjs [--runs N] [--out file.json]` → stampa e salva JSON `{ cold: {home: {desktop, phone}}, render: {desktop, phone} }` con, per il caricamento: `loadMs`, `domContentLoadedMs`, `requests`, `transferKB`, `lcpMs` (se disponibile); per il ridisegno: `medianMs`, `p90Ms`, `runs`.
- Produces (solo con `?perf`): `window.__perf = { renderSnapshot(data) → ms }` che imposta lo stato minimo (`state.session` finto con `isMaster`, `code`, `currentUid`; `state.myUid`) ed esegue **la stessa funzione** che il listener di sessione chiama sullo snapshot, senza Firebase. Per ottenerla, il corpo del callback di `state.session.listen` in `_startListening` diventa una funzione nominata `_onSessionData(data)` chiamata dal listener (nessun cambio di comportamento).

- [ ] **Step 1:** Estrarre il corpo del listener di sessione in `function _onSessionData(data)` (stesso codice, il listener chiama `_onSessionData(snap.val())` dopo il controllo `!data`). Test: `bash test/run.sh` verde.
- [ ] **Step 2:** Aggancio `?perf` in fondo ad `app.js`: se `new URLSearchParams(location.search).has('perf')`, mostra la vista combattimento (`_enterCombatView` o equivalente senza Firebase) ed espone `window.__perf.renderSnapshot(data)` che misura con `performance.now()` una chiamata a `_onSessionData(data)`. Senza `?perf` nessun simbolo globale. Nessuna chiamata a `state.session.listen`/`create`/`join`.
- [ ] **Step 3:** `test/perf-snapshot.js` esporta `makeSnapshot()`: 6 giocatori (con `ownerUid`, `charId` nullo), 10 creature con `monsterKey` reali (es. goblin), `gridConfig` 30×30, 60 muri, 200 celle dipinte, 4 aree, 3 traiettorie, 6 effetti, 150 voci di diario, `diceColors` per 3 giocatori, `round`, `currentTurnId`, `masterUid`.
- [ ] **Step 4:** `scripts/perf.mjs`: avvia (o riusa) il server su `:8000`, lancia Chrome headless con `--remote-debugging-port` e profilo temporaneo, via CDP: `Network.setCacheDisabled`, service worker bloccato (`Network.setBypassServiceWorker`), profilo "phone" = `Emulation.setCPUThrottlingRate {rate: 4}` + `Network.emulateNetworkConditions` (Fast 3G: latenza 562 ms, 180 KB/s giù, 84 KB/s su) + viewport 390×844; "desktop" = nessun throttling, 1280×800. Misura cold load della home (`index.html`, attesa `load` + `#view-home` visibile) N volte (default 5) e il ridisegno: apre `index.html?perf`, chiama `__perf.renderSnapshot(makeSnapshot())` 1 volta di riscaldamento + N=20 volte con piccole variazioni (es. HP di un combattente, una cella dipinta) e ne prende mediana e p90.
- [ ] **Step 5:** Lanciare `node scripts/perf.mjs --out docs/perf/baseline.json` e scrivere `docs/perf/baseline.md` (tabella desktop/telefono, data, versione di Chrome, commit). Committare entrambi.
- [ ] **Step 6:** Commit `perf: misura di partenza (tappa 0)`.

### Task 2: Tappa 1 — caricamento iniziale

**Files:**
- Modify: `index.html` (`<head>`), `sw.js` (`CACHE`), `CLAUDE.md` (nota su `modulepreload` e politica browser)
- Create: `test/preload.html` (test del grafo statico)

**Interfaces:**
- Consumes: `scripts/perf.mjs` (Task 1).

- [ ] **Step 1: Test che fallisce** `test/preload.html`: scarica `app.js`, segue ricorsivamente gli `import ... from './…'` statici (regex sulle righe `import`/`export … from`, solo percorsi relativi, niente `import(`), confronta l'insieme con gli `href` dei `<link rel="modulepreload">` di `index.html` (letto con `fetch('../index.html')`). Check: "nessun modulo dell'avvio non annunciato" e "nessun annuncio orfano". Run `bash test/run.sh preload.html` → FAIL (nessun annuncio).
- [ ] **Step 2:** Aggiungere in `<head>` i `<link rel="modulepreload" href="./…">` per tutti i moduli del grafo statico (relativi), più `<link rel="preconnect" href="https://www.gstatic.com" crossorigin>` e `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>`; i moduli Firebase da gstatic vanno annunciati anch'essi con `modulepreload` (URL assoluti, già cache-first nel service worker).
- [ ] **Step 3:** Run `bash test/run.sh preload.html` → PASS; `bash test/run.sh` → nessuna pagina fallita.
- [ ] **Step 4:** Alzare `CACHE` in `sw.js`. CLAUDE.md: riga per `test/preload.html`; nota operativa "aggiungendo un import statico a un modulo dell'avvio, aggiungi il suo `modulepreload` (lo controlla `test/preload.html`)"; politica browser: "Baseline widely available; per il resto le alternative delle guide".
- [ ] **Step 5:** `node scripts/perf.mjs --out docs/perf/tappa1.json`; aggiungere a `docs/perf/baseline.md` una sezione "Dopo la tappa 1" con il confronto. Se i 12 CSS risultano un costo reale (es. > 10% del tempo di caricamento su telefono), annotarlo per una decisione; non unirli in questo task.
- [ ] **Step 6:** Commit `perf: modulepreload e preconnect (tappa 1)`.

### Task 3: Tappa 2 — dati pesanti su richiesta

**Files:**
- Modify: i punti che chiamano `preloadActionIcons`, `loadSpellData`/precaricamenti del libro, `preloadMonsterData` (trovarli con `grep -rn "preload\|loadSpellData\|loadMonsterData" app.js src`), `CLAUDE.md` se cambiano le regole documentate.

**Interfaces:**
- Consumes: `scripts/perf.mjs`.

- [ ] **Step 1:** Inventario in report: per ciascun JSON (icone 600 KB, incantesimi 790 KB, mostri 450 KB) chi lo carica e quando; misurare con `perf.mjs` se uno parte durante l'avvio della home o all'ingresso in partita senza che la vista che lo usa sia visibile.
- [ ] **Step 2:** Spostare ogni caricamento anticipato al momento in cui la vista che lo usa compare (es. icone: prima volta che `#action-bar` o un effetto sulla mappa devono essere disegnati), mantenendo gli eventi `dnd:*-loaded` e il comportamento attuale; nessun cambio se l'inventario mostra che è già così (in quel caso il task si chiude con il solo report).
- [ ] **Step 3:** `bash test/run.sh` verde; `node scripts/perf.mjs --out docs/perf/tappa2.json`; sezione "Dopo la tappa 2" in `docs/perf/baseline.md`.
- [ ] **Step 4:** Commit `perf: dati pesanti su richiesta (tappa 2)`.
