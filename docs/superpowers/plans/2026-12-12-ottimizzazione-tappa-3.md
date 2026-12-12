# Ottimizzazione, tappa 3 (correzioni dalle guide) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Applicare le 12 correzioni consigliate (K1–K12) e le facoltative O1–O2 dell'audit, approvate dall'utente il 2026-12-12.

**Architecture:** Correzioni piccole e indipendenti su markup, CSS e pochi moduli UI; un aiutante condiviso per il focus delle finestre ricavato da `src/ui/dialogs.js`.

**Tech Stack:** HTML/CSS/ES modules senza build; test in pagina (`bash test/run.sh`); misura `node scripts/perf.mjs --cache`.

**Spec:** `docs/superpowers/specs/2026-12-12-ottimizzazione-design.md` (Tappa 3) e l'audit `docs/superpowers/specs/2026-12-12-tappa3-audit.md` (ogni voce K/O ha guida, evidenza file:riga, cambio, sforzo: è il requisito di dettaglio).

## Global Constraints

- Regole di CLAUDE.md invariate: fogli `dialogs.js` (niente `<dialog>` nativo), solo variabili `--c-*`, nessuna emoji, `icon()`, `aria-label`+`title` sui bottoni a icona, `captureFocusState`, `composedPath`, nessuna scrittura nei listener.
- Nessun cambio visivo per chi usa mouse/dita **tranne** K6 (bersagli più grandi su `pointer: coarse`), di cui va mostrato prima/dopo con screenshot a 390 px.
- Testi visibili e annunciati in italiano.
- Nessuna regressione: tutti i test verdi; caricamento non peggiore delle soglie (`docs/perf/baseline.md`: telefono locale ≤ 9,6 s).
- `sw.js` `CACHE` alzato se cambiano file serviti (ora v7).

## Review Focus

1. Focus intrappolato che non si libera (finestra chiusa da uno snapshot o da `exitToHome` con il focus dentro) → il focus torna a un elemento esistente o al body, mai bloccato (Task 1).
2. `inert` lasciato addosso alla pagina dopo la chiusura di un foglio, anche con più fogli in coda (Task 1).
3. Annunci ripetuti a ogni snapshot (il turno annunciato solo quando cambia davvero, mai al primo snapshot) (Task 2).
4. Etichette collegate che rompono `data-path`/`populateSheet` o duplicano `id` (Task 2).
5. Bersagli ingranditi su telefono che si sovrappongono o spostano il layout della barra/iniziativa (Task 3).

---

### Task 1: Focus e finestre (K1, K7, K8)
**Files:** `src/ui/dialogs.js` (estrarre l'aiutante, es. `holdFocus(frame, {onEscape}) → release()`), `index.html` (finestre `index.html:804-948`), i punti che le aprono/chiudono (`app.js`, `src/views/core.js`, `src/ui/UI.js`, lazy modules dove serve), `src/ui/CombatChrome.js` (Esc → focus al bottone), test in `test/dialogs.html`.
- [ ] Test: aiutante — focus dentro all'apertura, Tab ciclico (escludendo bottoni disattivati), Esc chiama `onEscape`, `release()` rimette il focus sull'elemento precedente se ancora nel DOM; `inert` sugli altri figli di `<body>` e tolto alla chiusura (ricordando quelli già inert); `aria-describedby` sul testo del foglio.
- [ ] Usarlo in `dialogs.js` (comportamento identico) e nelle finestre vecchie (K1); Esc chiude ciascuna come il suo bottone Annulla/X.
- [ ] K7: Esc su menu/dadi/incantesimi/note/Altro rimette il focus sul bottone che li apre.
- [ ] `bash test/run.sh` verde; commit.

### Task 2: Nomi, etichette, annunci, contorno (K2, K3, K4, K5)
**Files:** `index.html`, `src/ui/UI.js` (stack notifiche con `role="region" aria-label="Notifiche"`, annunciatore `aria-live="polite"` unico, `role="alert"` su `#error-message`), annuncio "Tocca a X" al cambio di `currentTurnId` (non al primo snapshot, nessuna scrittura), `src/ui/SheetUI.js` (`aria-pressed`/`aria-checked` su pip abilità, TS, TS morte; nomi), palette del disegno, `styles/character.css` (`:focus-within` per il contorno, K5).
- [ ] Test in pagina dove la logica è pura (es. testo dell'annuncio di turno, nomi dei pip); controllo che nessun `id` sia duplicato in `index.html`.
- [ ] Implementare; `bash test/run.sh` verde; commit.

### Task 3: Telefono, movimento, notifica Annulla (K6, K10, K12)
**Files:** `styles/*.css` (`@media (pointer: coarse)` per chip bersaglio, pip, piccoli bottoni elencati nell'audit; animazioni dentro `prefers-reduced-motion: no-preference`), `src/ui/UI.js` (pausa del timer su `pointerenter`/`focusin`, ripresa breve all'uscita; focus restituito se la notifica si chiude con il focus dentro).
- [ ] Screenshot prima/dopo a 390 px (es. `test/componenti.html?bar=390` e una vista con l'iniziativa) salvati nello scratchpad e citati nel report.
- [ ] Implementare; `bash test/run.sh` verde; commit.

### Task 4: Ritratti, manifest, libro/bestiario, cursori (K9, K11, O1, O2)
**Files:** `src/ui/SheetUI.js` e gli altri 3 punti citati (usare `safeImageUrl` di `src/utils/sanitize.js`), `manifest.webmanifest` (`"id": "./"`), `styles/spellbook.css`/`styles/bestiary.css` (`content-visibility: auto` sui gruppi tranne il primo, controllo di `scrollIntoView` e ordine della tastiera), `src/ui/GridUI.js` (cursori: leggere CTM/rect una volta, posizionare con `translate`).
- [ ] Test: `safeImageUrl` rifiuta `data:image/svg+xml` con script e URL non immagine (se non già coperto); `bash test/run.sh` verde; `node scripts/perf.mjs --cache` senza regressioni; commit.
