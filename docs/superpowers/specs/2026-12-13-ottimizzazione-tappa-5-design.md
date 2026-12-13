# Tappa 5 — Codice scritto bene (variante B, scelta dall'utente il 2026-12-13)

## Decisione

L'utente ha scelto **B**: pulizia + copie + estrazione **solo** di ciò che si può caricare al primo uso.
**Nessun modulo in più nel grafo statico di avvio** (oggi 70, misurato da `test/lazy.html`): i moduli nuovi passano
tutti da `src/utils/lazy.js`. La divisione completa di `app.js` in 11 moduli statici (variante A, §3 del progetto
originale qui sotto) **non si fa**: aggiungerebbe richieste all'avvio, e le tappe 0–2 hanno mostrato che su telefono
contano.

Correzioni di comportamento incluse (proposte all'utente, nessuna obiezione):
1. `_rejoinSession`: con `uid` vuoto non si cancella più `userSessions/null/…` (niente secondo errore).
2. Logo Google: dopo un clic il bottone torna **come al caricamento** (logo in tinta unita da `index.html`), una
   sola fonte del markup.

## Cosa si fa (sostituisce §3 e §4 del progetto originale)

| Passo | Contenuto |
|---|---|
| 0 | Rete di sicurezza: `scripts/cdp.mjs` (estratto da `perf.mjs`), `scripts/smoke.mjs` (§5 originale), controllo "nessun ciclo" in `test/lazy.html`; riferimento registrato prima di cambiare codice |
| 1 | Codice morto §2 #1–#11 + `TOOLS` (togliere, correggere CLAUDE.md) |
| 2 | Copie D1, D2, D3, D8, D9 (§2); D7 logo Google (correzione 2) |
| 3 | D4 escape → `attr`; `InitSheet.js:83` → `holdInert`; correzione 1 (`_rejoinSession`) |
| 4 | `src/views/join.js` lazy: `_joinSessionAsCharacter`/`_doJoinSessionAsCharacter` (E3) |
| 5 | `src/views/creatures.js` lazy: aggiungi creatura (F1), compagno (F2), ricerca bestiario (F4) |
| 6 | `src/views/sceneUpload.js` lazy: finestra di caricamento, file/trascina/incolla, Discord, elimina scena |
| 7 | `src/views/xpAward.js` lazy: finestra "Assegna XP" (L, tranne il `change` della modalità) |
| 8 | `src/views/ship.js` lazy: `_renderShipPanel`, `_bindShipEvents` (O1); `_setShipPanelOpen` resta statica e apre il modulo |
| 9 | CLAUDE.md, `sw.js` CACHE, misura `perf.mjs --cache` (avvio invariato o migliore) |

### Regole per i moduli lazy di questa tappa
- Il **bottone che apre** resta legato in `app.js` all'avvio (stesso `id`, stesso evento) e fa
  `x().then(whenStill((m) => m.open…()))` (`whenStill` solo se la finestra appartiene alla sessione).
- Il modulo lega i gestori **della propria finestra** una volta, al primo caricamento (come `levelUpUI` in `lazy.js`
  o con un flag `_bound`): la finestra non è raggiungibile prima che il modulo sia arrivato.
- Ciò che il browser concede solo durante l'evento si legge **prima** di aspettare il modulo: `e.clipboardData`,
  `e.dataTransfer.files`, `input.files` (regola di `pickFile`). `preventDefault` di `dragover`/`drop`/`paste` resta
  sincrono nel gestore statico.
- Il listener di sessione chiama i moduli lazy solo con `x.loaded()?.…` (mai un caricamento dal listener).
- Un modulo lazy non importa `app.js`; ciò che gli serve di `app.js` (es. `_enterCombatView`) gli arriva come
  argomento della chiamata.
- Doppio clic: le guardie (`_joinInProgress`) stanno nel modulo e si impostano prima del primo `await`.
- `test/lazy.html`: i moduli nuovi entrano nell'elenco dei lazy (mai nel grafo statico); il conteggio di avvio resta 70.

### Cosa resta in `app.js`
Accesso, crea sessione, dock e barra, strumenti della mappa e disegno (servono al listener di sessione), menu,
scena in finestra (apri/chiudi/rivedi), cronache, dadi, `_enterCombatView`, `_startListening`, **`_onSessionData`**,
rientro, avvio, `?perf`. Obiettivo: ~1990 → ~1450 righe, più leggibili (pulizie e copie tolte).

---

# Progetto originale (analisi completa; §3–§4 sostituiti dalla tabella sopra)

# Tappa 5 — Codice scritto bene: progetto del riordino

## In breve

`app.js` (1990 righe) diventa un file di avvio di ~130 righe più 11 moduli in `src/views/`, uno per argomento
(accesso, ingresso, sessione, dock e barra, creature, mappa, disegno, menu, scena, cronache, nave, aiuti D&D API).
Il codice si **sposta**, non si riscrive: stessi `id`, stessi gestori, stesso ordine in cui i gestori vengono legati.
Prima di spostare si toglie il codice morto (11 voci sicure) e le copie doppie più evidenti (la "ridisegna la mappa
dallo snapshot" è scritta 12 volte). `UI.js` e `GridUI.js` restano come sono, tranne pulizie piccole.

Il rischio vero è che **nessun test in pagina esegue `app.js`**: oggi lo toccano solo `?perf` (misura) e
`test/lazy.html` (grafo). Per questo il primo passo è una prova automatica nuova (`scripts/smoke.mjs`) che apre home,
partita del master e del giocatore, clicca menu/strumenti/finestre e confronta il risultato con quello registrato
prima di cominciare. Ogni passo = un commit, con test in pagina + prova automatica verdi.

Passi: 1 rete di sicurezza + 3 pulizie + 12 estrazioni + 1 documentazione = **17 commit**.

---

## 1. Mappa di `app.js`

Righe dell'attuale `main` (7257599). "Stato" = variabili di modulo; tutti usano `state`.

| # | Righe | Sezione | Cosa fa | Stato proprio / dipendenze notevoli | Usato da fuori |
|---|---|---|---|---|---|
| A | 1–50 | import | 50 import | — | — |
| B | 52–76 | Tema + init UI | `_syncThemeButtons`, 3 bottoni tema, `initTheme`, `CombatChrome.init`, `initKbdModality`, `initVeilFocus`, `InitSheet.init`, MutationObserver | — | — |
| C | 78–86 | Firebase | `initializeApp`, `db`, `auth`, `state.db/auth/session` | `db`, `auth` (const di modulo, usati in D, E, P) | — |
| D | 88–180 | Accesso | `_renderAuthUI` (dedup su `_authUiKey`), `onAuthStateChanged`, `_googleAuthMessage`, `_googleSignIn`, `GOOGLE_BTN_HTML`, 4 bottoni | `_authUiKey`, `auth` | `_renderAuthUI` usata anche da `_restoreOnStartup` (P) |
| E1 | 182–206 | Home: libreria | crea PG (LevelUp + `levelUpUI` lazy), import Excel (`pickFile` prima del modulo), crea creatura | — | — |
| E2 | 208–221 | Crea sessione | `btn-create-session` → `_enterCombatView` | — | — |
| E3 | 223–362 | Entra in sessione | `_joinInProgress`, `_joinSessionAsCharacter`, `_doJoinSessionAsCharacter` (130 righe, scelta Rientra/Sostituisci), `form-join`, `dnd:join-with-character` | `_joinInProgress`, `auth`, `db` | evento da `home.js` |
| F1 | 364–408 | Aggiungi creatura | modale, submit, velocità dal bestiario | — | — |
| F2 | 410–434 | Aggiungi compagno | modale + submit | `_addPetModal` | — |
| G1 | 436–513 | Dock: clic | `_onDockClick` (dock, barra, "Altro"), popover incantesimi (`spells-pop`) | — | — |
| G2 | 515–538 | Soggetto del dock | `_refreshMasterDock`, `_setDockSubject`, `dnd:dock-select`, `dnd:toggle-inspiration`, `dnd:rerender-grid`, `dnd:grid-mode-changed` | — | eventi da UI/GridUI |
| F3 | 540–562 | Scheda mostro | `_openMonsterPane`, clic `creature-list`, `btn-monster-open-book`, `dnd:monsters-loaded` | — | `_openMonsterPane` usata da G1 |
| F4 | 564–618 | Ricerca bestiario | blocco `{}` con `pick`, suggerimenti | — | — |
| H1 | 620–695 | Autocompletamento incantesimi | box flottante, delega `input`/`focusout`/`click` su document; **listener `click` duplicato (686–694)** | `_spellList`, `_activeSpellInput` | — |
| H2 | 697–727 | Descrizioni condizioni | `setTimeout` 3 s → `getConditionDescriptions`, hover su `#condition-list` | `_conditionDescriptions` | — |
| I | 729–799 | Menu partita | turni, reset, annulla HP, riposi (due gestori quasi uguali), copia codice, sussurro, esci, svuota diario, `_setShipPanelOpen`, nave on/off | — | `_setShipPanelOpen` usata da P |
| J | 801–912 | Scena | `_uploadToDiscord`, modale caricamento, file/trascina/incolla, elimina/chiudi/rivedi, Esc; **in mezzo** aperture libro/bestiario/Trame e `dnd:open-spell`, `dnd:spells-loaded` (897–904) | `_inputSceneImage`… | — |
| K | 814–826 + 914–1001 | Cronache | `_expandedNoteIds`, `_noteDebounceTimers`, `_noteLocks`, `_renderSessionNotes`, 4 gestori lista, archivio | `_noteLocks` scritto da P (`listenNoteLocks`) | `_renderSessionNotes` da P |
| L | 1003–1061 | XP | modalità, `_renderXpAwardNote`, `_openXpAwardModal`, assegna | — | — |
| M | 1063–1089 | Indietro scheda, modale condizioni | + 2 commenti vuoti ("MODAL Level Up") | — | — |
| N | 1091–1101 | Eventi home | `dnd:home-refresh`, `dnd:rejoin` | — | da `core.js`, `home.js` |
| O1 | 1105–1175 | Nave | `_renderShipPanel`, `_bindShipEvents` | `shipUI` lazy | P |
| P1 | 1177–1201 | `_enterCombatView` | prepara la partita, chiama `_startListening`, `_bindShipEvents`, `GridUI.initGridControls`, `_initGridMasterControls` | — | E2, E3, P |
| Q1 | 1203–1336 | Strumenti mappa | `_initGridMasterControls`, `_applyGridDims`, `_applyGridEditUI`, `_rerenderGridFromSnapshot`, `_syncGridModeUI`, `_applyTrajControlsUI`, `_selectTool`, adatta, muri | `_gridMasterBound` | `_syncGridModeUI` da P |
| Q2 | 1338–1415 | Aree | `_applyTemplateControlsUI`, `_renderAreaList`, annulla, forme, chip | — | Q1 |
| Q3 | 1417–1550 | Disegno | `_customColorPicking`, `_lastBrushColor`, `_applyDrawControlsUI`, tavolozza, colore libero, dimensione | idem | Q1 |
| R | 1552–1583 | Dadi | `_diceActorName`, `_rollDice`, `_pickDiceColor`, `DiceUI.initTray`, **`NotesPop.init()`** (fuori posto); commento del dock orfano a 1552 | — | — |
| G3 | 1585–1705 | Barra e dock | `_renderActionBar`, `_renderMasterBar`, `dnd:action-icons-loaded`, **secondo** `dnd:spells-loaded`, interruttore barra, `_renderMyDock`, `dnd:sheet-changed`, `_renderCombatLists` | — | P (cancelli) |
| P2 | 1707–1737 | `_PERF`, `_startListening` | `_lastTurnId`, `_lastCustomSpellsJson`; listener note-lock, cursori, sessione | | |
| P3 | 1739–1858 | **`_onSessionData`** | corpo del listener (cancelli `logs/lists/dock/grid`) | `_lastTurnId`, `_lastCustomSpellsJson` | `window.__perf` |
| P4 | 1860–1905 | Rientro | `_resolveCharId`, `_rejoinSession` | `db`, `auth` | N |
| S | 1907–1990 | Avvio | `_endRestoring` + rete 12 s, **`_perfMode`** (`import('./test/perf-snapshot.js')`), scelta `?perf` / **`_restoreOnStartup`** | | |

Nulla è esportato da `app.js`: i collegamenti in entrata sono solo eventi `dnd:*` (`dnd:join-with-character`,
`dnd:rejoin`, `dnd:home-refresh`, `dnd:dock-select`, `dnd:toggle-inspiration`, `dnd:rerender-grid`,
`dnd:grid-mode-changed`, `dnd:monsters-loaded`, `dnd:open-spell`, `dnd:spells-loaded` ×2, `dnd:action-icons-loaded`,
`dnd:sheet-changed`) e il callback `GridUI.setReRenderCallback`. In uscita: `dnd:open-spell`, `dnd:session-update`.

### `src/ui/UI.js` (1449) — passata rapida

| Righe | Blocco | Proposta |
|---|---|---|
| 39–146 | `showView`, `showError`, pila notifiche, `announce`, `showNotification` | Separabile (`src/ui/notify.js`), ma 8 moduli e `test/toast.html` lo chiamano come `UI.*`: servirebbe un re-export. **Lasciare** (guadagno basso). |
| 148–195 | scena (`renderScene`, apri/chiudi) | lasciare (piccolo, legato a `_prevSceneUrl`) |
| 197–340 | `renderSessionNotes` | lasciare (testato indirettamente, patch incrementale delicata) |
| 342–402 | diario | lasciare |
| 437–551 | azione collegata | lasciare |
| 553–1090 | lista combattenti + editor in linea | **lasciare** (cuore, `_rendering`, test `inlineEdit`) |
| 1091–1111 | modale condizioni | lasciare (22 righe) |
| 1113–1117 | `hpBarColor` | **morto, togliere** |
| 1119–1126 | `escapeHtml` | sostituire con `attr` (vedi §2) |
| 1269–1405 | finestra Attacca/Cura | lasciare (`logic/grid.js` importa `isDockActionOpen/toggleDockTarget`) |
| 1406–1449 | popover incantesimi | lasciare |

### `src/ui/GridUI.js` (1681) — passata rapida
Stato condiviso fitto (`_zoom/_panX/_panY`, `_reRenderCallback`, ghost, `_view`) usato da cursori, gesti, barre di
scorrimento e `renderGrid`: ogni taglio richiederebbe di esportare stato interno. **Lasciare tutto**, tranne `esc`
(riga 698) → `attr` di `sanitize.js`. La geometria pura dei template (635–700) potrebbe andare in `gridMath.js`, ma
non ha test propri ed è usata solo qui: non vale il rischio in questa tappa.

---

## 2. Codice morto e copie

### Morto (alta confidenza: 11)
| # | Dove | Cosa | Verifica |
|---|---|---|---|
| 1 | `app.js:691–694` | secondo listener `click` identico a 686–689 (nasconde il box incantesimi due volte) | lettura |
| 2 | `app.js:1080–1082` | intestazione "MODAL Level Up" senza codice | lettura |
| 3 | `app.js:1595` | `!state.session?.isMaster` dopo il `return` del master a 1590: sempre vero | lettura |
| 4 | `src/ui/UI.js:1113` | `hpBarColor` mai chiamata | grep: 1 sola occorrenza |
| 5 | `src/logic/dice.js:12` | `emptyPool` mai usata (neanche in `test/dice.html`) | grep |
| 6 | `src/utils/domPreserve.js:40` | `withPreservedFocus` mai usata | grep |
| 7 | `src/views/home.js` | import `UI` inutilizzato | analisi import |
| 8 | `src/views/sheet.js` | import `whenStill` inutilizzato | analisi import |
| 9 | `src/data/CharacterSheet.js` | import `get` inutilizzato | analisi import |
| 10 | `styles/character.css` | `.save-name`, `.save-value`, `.skill-name`, `.skill-ability`, `.skill-total`, `.spell-level-header`, `.hint-text` (vecchia scheda) | nessun uso in html/js, nemmeno costruito |
| 11 | `styles/combat.css:483–484, 686` | `.master-only`, `.note-entry .nd` | idem |

### Morto (media: decidere)
- `src/logic/combatChrome.js:5` `TOOLS`: mai letto dal codice, ma CLAUDE.md dice di aggiungervi gli strumenti. Togliere e correggere CLAUDE.md, oppure tenerlo come elenco documentale (consiglio: togliere).
- `styles/base.css` `.chip--ash/.chip--gold/.chip--hex`, `.t-gold`, `.rule-double--top`, `.btn-secondary`: usati solo in `test/componenti.html` (campionario). Lasciare: sono il vocabolario del tema.
- Export usati solo nel proprio file (`CONDITIONS`, `selectedSlotLevel`, `renderTray`, `TABS`, `hideTip`, `hydrateIcons`, `refreshUndoHpButton`, `deleteLibraryChar`, `openComposer`, `syncXpWithSession`, `openCharacterSheet`, `applySheetTab`, `bindSheetEvents`, costanti di `touchGestures.js`…): togliere `export` non cambia nulla e non pulisce molto; CLAUDE.md ne cita diversi. **Lasciare.**
- Classi CSS che il grep segnala ma sono costruite a runtime (`ab-cost--${…}`, `hint-${…}`, `notification-${type}`, `is-${ck}`, `grid-scroll--${axis}`, `pg-arrow${k}`): **non morte**, non toccare.

### Copie (stessa logica in più punti)
| # | Dove | Cosa | Proposta | Confidenza |
|---|---|---|---|---|
| D1 | `app.js:1259–1264`, `1825`, `src/logic/grid.js:70–71, 84–85, 229–230, 245–246, 260–261, 268–269, 286, 295, 305, 315` | "ridisegna la mappa dallo snapshot" (12 copie della stessa chiamata a `renderGrid` con 6 argomenti) | `export function rerenderGridFromSnapshot()` in `logic/grid.js`; `app.js`/dock la importano. In `_onSessionData` resta la chiamata dentro il cancello (usa `sorted` già calcolato: identica) | alta |
| D2 | `app.js:1616, 1672–1676, 1698–1702`, `src/views/sheet.js:372` | `progressionData` `{mode, xp, levelUpGranted}` dallo snapshot | `progressionOf(data)` pura in `src/logic/combatChrome.js` (o `sheetView.js`), una riga di test | alta |
| D3 | `app.js:750–762` | riposo breve/lungo: due gestori identici tranne testi | un `_rest(kind, {title, text, log})` | alta |
| D4 | 9 funzioni di escape: `views/core.js:108 esc`, `UI.js:1119 escapeHtml`, `SheetUI.js:572`, `GridUI.js:698`, `ShipUI.js:47`, `LevelUpUI.js:4`, `SpellBookUI.js:83`, `SpellFormUI.js:40`, `PlotGraphUI.js:20`, `logic/spellBook.js:209` | tutte sottoinsiemi di `attr` (`src/utils/sanitize.js`) | importare `attr` (alias locale `esc`). **Attenzione**: `UI.escapeHtml` e `spellBook.escapeHtml` fanno `String(str)` senza `?? ''` (null → "null"), `GridUI.esc` non escapa le virgolette. Con `attr` un `null` diventa stringa vuota: unica differenza visibile, solo su dati rotti. `views/core.js esc` resta come re-export (`export { attr as esc }`) perché importata da altri | alta (comportamento uguale salvo null) |
| D5 | `app.js:1862–1905` vs `1947–1990` | `_rejoinSession` e `_restoreOnStartup`: stessa coda (verifica combattente, `state.myUid/myCombatantId`, `initCombatManagers`, `initSheet(_resolveCharId…)`, `_enterCombatView`) con gestione diversa di `localStorage` ed errori | estrarre solo la coda comune `_adoptSession(code, uid, combatantId, charId, isMaster)`; le verifiche e i messaggi restano separati | media |
| D6 | `app.js:376, 419, 841, 998, 1050, 1087` | "clic sul velo chiude": 6 copie | `closeOnBackdrop(el, fn)` in `src/ui/veilFocus.js` o in loco nel modulo che le ospita | media (6 righe risparmiate: facoltativo) |
| D7 | `app.js:150` `GOOGLE_BTN_HTML` vs `index.html:128` | il bottone in pagina ha il logo `currentColor`; dopo un clic `app.js` lo riscrive col logo **a colori**: due versioni dello stesso markup | salvare `btn.innerHTML` prima di cambiarlo e rimetterlo. **Cambia l'aspetto dopo il clic** (torna come al caricamento): chiedere all'utente quale logo vuole, poi una sola fonte | alta sulla copia, comportamento da decidere |
| D8 | `app.js:904` e `1658` | due listener `dnd:spells-loaded` nello stesso file | uno solo, nello stesso ordine (prima `refreshSpellLinks`, poi `reset` + dock). Nessun altro listener di quel tipo si registra tra i due | alta |
| D9 | `app.js:1582–1583` | `NotesPop.init()` nella sezione Dadi | spostarla tra gli `init` di avvio, **stessa posizione relativa** | — |

### Voce nota
- `src/ui/InitSheet.js:83` imposta `el.inert` direttamente (regola: solo `holdInert`). Correzione: tenere le
  funzioni di rilascio. Comportamento identico finché nessun altro trattiene `inert` sugli stessi figli; con
  `holdInert` diventa corretto anche nel caso concorrente.
  ```js
  let _inertRelease = null;   // figli di #panel-init (tranne la maniglia) resi inert dal foglio chiuso
  function _syncInert() {
    const panel = $('panel-init');
    const off = matchMedia(PHONE).matches && state.ui.initSheet === 'closed';
    if (off && !_inertRelease) _inertRelease = [...panel.children].filter(el => el.id !== 'turn-pill').map(holdInert);
    else if (!off && _inertRelease) { _inertRelease.forEach(r => r()); _inertRelease = null; }
  }
  ```
  Nota: oggi i figli di `#panel-init` non cambiano mai (markup statico); se un giorno cambiassero, i nuovi non
  sarebbero coperti fino al prossimo passaggio aperto→chiuso. Test: aggiungere un caso in `test/dialogs.html`
  (che già importa `inertHold`) oppure niente test (cambio di una riga coperto dalla prova automatica su telefono).

### Bug trovato (fuori tappa: NON correggere qui, è un cambio di comportamento)
- `app.js:1873–1876` `_rejoinSession`: se `restore()` ritorna `uid` vuoto si fa
  `remove(ref(db, \`userSessions/${uid}/${code}\`))` cioè `userSessions/null/…`: la scrittura viene rifiutata,
  l'eccezione finisce nel `catch` e l'utente vede un secondo errore ("Errore nel rientro: permission denied").
  Correzione proposta in un commit a parte, con l'ok dell'utente: usare `state.myUid || state.auth.currentUser?.uid`.

---

## 3. Moduli di destinazione

Regola comune: **nessun effetto all'import**. Ogni modulo esporta `init()` (lega i gestori una volta) e le funzioni
che altri moduli chiamano. `app.js` chiama gli `init()` **nello stesso ordine in cui oggi i blocchi compaiono nel
file**: l'ordine di registrazione dei listener su `document` (Esc, `click` fuori, `dnd:*`) decide chi agisce prima
e deve restare lo stesso. Le costanti DOM a livello di modulo (`getElementById`) sono ammesse: gli script modulo
partono dopo il parsing di `index.html`, come oggi.

`db` e `auth` (const di `app.js`) diventano `state.db` e `state.auth` (stessi oggetti, già impostati alla riga 84).

| Modulo | Contenuto (sezioni §1) | Esporta | ~righe |
|---|---|---|---|
| `app.js` (resta) | A ridotto, B, C, chiamate `init()`, `_PERF`, `_perfMode`, `_endRestoring`, avvio | — | 130 |
| `src/views/auth.js` | D | `initAuth()`, `renderAuthUI(user)` | 100 |
| `src/views/home.js` (esiste) | + E1 (3 bottoni libreria) | `initLibraryButtons()` | +30 |
| `src/views/join.js` | E2, E3 | `initJoin()` | 160 |
| `src/views/session.js` | P1, P2, P3 (**`onSessionData`**), P4, N (`dnd:rejoin`, `dnd:home-refresh`), `restoreOnStartup` | `enterCombatView`, `startListening`, `onSessionData`, `rejoinSession`, `restoreOnStartup`, `initSessionEvents()` | 290 |
| `src/views/dock.js` | G1, G2, G3 (dock, popover incantesimi, soggetto, barra azioni giocatore/master, `renderMyDock`, `renderCombatLists`, listener `dnd:dock-select/toggle-inspiration/sheet-changed/action-icons-loaded/spells-loaded`, interruttore barra), `dnd:monsters-loaded` | `renderMyDock`, `renderCombatLists`, `renderActionBar`, `setDockSubject`, `initDock()` | 260 |
| `src/views/creatures.js` | F1, F2, F3 (senza `dnd:monsters-loaded`), F4 | `openMonsterPane`, `initCreatures()` | 170 |
| `src/views/gridTools.js` | Q1, Q2, `dnd:rerender-grid`, `dnd:grid-mode-changed` | `initGridMasterControls`, `syncGridModeUI`, `applyGridDims`, `initGridTools()` | 230 |
| `src/views/drawTools.js` | Q3 | `applyDrawControlsUI`, `initDrawTools()` | 140 |
| `src/views/menu.js` | I (senza nave), L (XP), M (indietro, condizioni), R (dadi), aperture libro/bestiario/Trame, `dnd:open-spell`, `dnd:spells-loaded`→`refreshSpellLinks` | `initMenu()` | 200 |
| `src/views/scene.js` | J (solo scena) | `initScene()` | 110 |
| `src/views/chronicles.js` | K | `renderSessionNotes()`, `setNoteLocks(locks)`, `initChronicles()` | 110 |
| `src/views/ship.js` | O1 + `_setShipPanelOpen` + 2 bottoni nave | `setShipPanelOpen`, `renderShipPanel`, `bindShipEvents`, `initShip()` | 100 |
| `src/views/dndApi.js` | H1, H2 | `initDndApiHelpers()` | 110 |

11 moduli nuovi: grafo statico all'avvio da 70 (conteggio attuale con lo script del grafo; CLAUDE.md dice 66) a 81.
Tutti importati da `app.js` allo stesso livello: si scaricano in parallelo, nessuna catena più profonda. Va misurato
(`node scripts/perf.mjs --cache`, telefono): se il caricamento a freddo peggiora in modo visibile (> ~50 ms di LCP
sul profilo telefono) si accorpano i più piccoli (`drawTools` in `gridTools`, `dndApi` in `menu`).

### Direzione delle dipendenze (nessun ciclo)
```
app.js ─▶ tutti
join ─▶ session ─▶ dock, gridTools, ship, chronicles, auth, home, core
dock ─▶ creatures (openMonsterPane), logic/grid (rerenderGridFromSnapshot), core, UI…
gridTools ─▶ drawTools, logic/grid
menu ─▶ ship (setShipPanelOpen), core
foglie: auth, creatures, drawTools, scene, chronicles, ship, dndApi
```
Nessun modulo foglia importa `session`, `join` o `app.js`. I collegamenti verso l'alto restano eventi `dnd:*` già
esistenti (`dnd:rejoin`, `dnd:home-refresh`, `dnd:dock-select`…): **nessun evento nuovo serve**.
Oggi il grafo statico non ha cicli (verificato con una visita del grafo): si aggiunge a `test/lazy.html` un controllo
"nessun ciclo nel grafo statico" (~10 righe nella visita che già fa) così un import circolare futuro diventa un test rosso.

### Vincoli rispettati
- **`onSessionData`** resta il corpo del listener: `startListening` lo chiama, `_perfMode` (che resta in `app.js`,
  così `import('./test/perf-snapshot.js')` non cambia percorso) lo importa da `session.js` e lo mette in
  `window.__perf.renderSnapshot`. `_PERF` resta in `app.js` e passa a `startListening` come parametro
  (`startListening({ skipFirebase: _PERF })`) oppure `session.js` lo calcola da sé con la stessa espressione: scelta
  consigliata = esportarlo da un punto solo (`src/utils/perfFlag.js`, una riga) perché due moduli lo leggono.
- **Moduli lazy**: nessun modulo nuovo importa `SpellBookUI`, `BestiaryUI`, `PlotGraphUI`, `ShipUI`, `LevelUpUI`,
  `IconPicker`, `sheetImport` in modo statico: si continua a passare da `src/utils/lazy.js`. `test/lazy.html` lo verifica.
- **Niente `modulepreload`** (regola di tappa 1).
- **`sw.js`**: ogni commit che cambia file serviti alza `CACHE` (v17 → v18, …). In alternativa un solo aumento
  nell'ultimo commit di tappa prima del merge (i commit intermedi non vengono pubblicati): consigliato, meno rumore.
- **Cancelli**: `sessionGate.forget('dock')` resta dentro `renderActionBar`; `sessionGate.reset()` resta in
  `startListening` e nei listener `*-loaded`. Le tabelle di `renderGate.js` non cambiano (citano `_onSessionData` e
  `_startListening` nei commenti: aggiornare il nome).
- **CLAUDE.md**: aggiornare a ogni passo le righe che citano la funzione spostata (28 righe citano `app.js`;
  `_startListening` ×7, `_enterCombatView` ×3, `_rejoinSession` ×3, `_renderActionBar` ×3, `_onSessionData` ×2,
  `_customColorPicking` ×2, `_rollDice` ×2, altri ×1). Aggiungere le righe dei moduli nuovi alla tabella
  "Architettura file". Togliere "`app.js` è solo coordinatore … (non estrarre ulteriormente senza motivo)" e
  sostituirla con "`app.js` = avvio: Firebase, ordine degli `init()`, `?perf`". Commenti nel codice che citano
  `app.js`: `veilFocus.js`, `CombatChrome.js`, `Session.js`, `SpellBookStore.js`, `views/actionBar.js`,
  `views/core.js`, `logic/renderGate.js`.

---

## 4. Ordine dei passi (un commit ciascuno, test verdi dopo ognuno)

Ogni passo: `test/run.sh` (tutte le pagine) + `node scripts/smoke.mjs` (confronto col riferimento) + per i passi
che toccano P/G3 anche `node scripts/perf.mjs --runs 3` (i numeri del ridisegno non devono peggiorare).

| # | Passo | Rischio |
|---|---|---|
| 0 | **Rete di sicurezza**: `scripts/cdp.mjs` (server + Chrome + `evalJs` estratti da `perf.mjs`, che li importa), `scripts/smoke.mjs`, controllo cicli in `test/lazy.html`. Registrare il riferimento su `main` | nullo (non servito) |
| 1 | Codice morto §2 #1–#11 (+ `TOOLS` se deciso) | basso |
| 2 | Copie D1 (`rerenderGridFromSnapshot`), D2 (`progressionOf` + test), D3, D8, D9 | basso |
| 3 | D4 escape → `attr`; `InitSheet` → `holdInert` | basso |
| 4 | `dndApi.js` (H1, H2) — foglia, nessuno la chiama | basso |
| 5 | `scene.js` (J) | basso |
| 6 | `chronicles.js` (K) — `startListening` usa `setNoteLocks` | basso |
| 7 | `ship.js` (O1 + nave) | basso |
| 8 | `auth.js` (D) + bottoni libreria in `home.js` (E1) | medio (accesso Google: solo prova manuale) |
| 9 | `drawTools.js` (Q3) | medio (`_customColorPicking`) |
| 10 | `gridTools.js` (Q1, Q2) | medio |
| 11 | `creatures.js` (F1–F4) | basso |
| 12 | `dock.js` (G1–G3) | **alto** (cancelli, barra, ordine dei listener `*-loaded`) |
| 13 | `menu.js` (I, L, M, R, aperture) | medio (ordine Esc) |
| 14 | `session.js` (P1–P4, N, restore) + D5 se approvata | **alto** |
| 15 | `join.js` (E2, E3) | medio (scelta Rientra/Sostituisci: solo prova manuale con Firebase) |
| 16 | CLAUDE.md finale, `sw.js` CACHE, misura `perf.mjs --cache` | basso |

Ogni passo di estrazione è "taglia e incolla + `init()`": nessuna riga riscritta nello stesso commit dello spostamento
(così `git diff --color-moved` mostra solo spostamenti). Le pulizie stanno nei passi 1–3, prima.

---

## 5. Rete di sicurezza

### Cosa copre cosa (test esistenti)
| Sezione | Test in pagina | Altro |
|---|---|---|
| P3 cancelli | `renderGate.html` (tabelle e attese) | `perf.mjs` (5 scenari × 2 ruoli) |
| Q1 `_selectTool` | `combatChrome.html` (`toolTransition`, `toolFromState`) | smoke |
| Q2 aree | `areas.html` | smoke |
| Q3 disegno | `shapes.html` (`shapeCellKeys`, `unblendPaint`) | smoke |
| R dadi | `dice.html` | — |
| G3 barra | `actionBar.html`, `monsterBar.html`, `turnUse.html` | smoke `?perf=player`, `componenti.html?bar` |
| dock/card | `inlineEdit.html`, `visibility.html`, `effects.html` | smoke |
| grafo/lazy | `lazy.html` (+ cicli dal passo 0) | — |
| markup | `a11y.html` (id unici e nomi su `index.html`) | — |
| D (accesso), E3 (ingresso), P4/S (rientro, restore), J upload Discord, K note con lock, O1 nave | **nessuno** | solo prove manuali |

### Nuova prova automatica `scripts/smoke.mjs`
- Riusa `scripts/cdp.mjs` (estratto da `perf.mjs`: server statico con gzip, Chrome headless su profilo temporaneo,
  `send`, `on`, `evalJs`). Solo moduli di Node, come `perf.mjs`.
- Raccoglie `Runtime.exceptionThrown`, `Runtime.consoleAPICalled` di tipo `error`/`warning` e
  `Log.entryAdded` di livello `error`. Le richieste a Firebase/Google senza accesso (profilo pulito) possono dare
  errori di rete: si escludono per **dominio** (`firebaseio.com`, `googleapis.com`, `gstatic.com`), non per testo.
- **Confronto col riferimento**, non solo "zero errori": dopo ogni azione registra una firma della pagina
  (`#view-combat` `data-*`, elenco degli elementi visibili con `id` dentro `#view-combat`/`body > .veil`,
  lunghezza del testo di `#creature-list`, `#player-list`, `#my-dock`, `#action-bar`, `#grid-initiative-list`,
  numero di nodi dell'SVG della mappa). `node scripts/smoke.mjs --record` scrive `docs/perf/smoke-baseline.json`
  su `main` al passo 0; senza argomenti confronta e stampa le differenze (codice di uscita 1 se diverse o se ci sono
  errori nuovi). Gli errori già presenti su `main` finiscono nel riferimento: si confronta, non si pretende lo zero.
- **Scenari** (viewport 1280×800 e 390×844 mobile):
  1. Home senza `?perf`: caricamento, attesa di `#view-home` o schermata di accesso, clic tema (×2), nessun `window.__perf`.
  2. `?perf` master: menu `#btn-menu` apri/chiudi; ogni `[data-tool]` (move, area, traj, draw) e ritorno a move;
     in area le tre forme e `#btn-area-cancel`; in draw pennello/gomma/secchiello/forme/riempimento/dimensione (solo
     controlli, **niente clic sulla mappa**: scriverebbe); `#btn-dice` apri/chiudi (non tirare); `#btn-open-log`;
     `#btn-open-add-creature` + annulla; `#btn-open-bestiary` + Esc; `#btn-open-spellbook` + Esc;
     `#btn-view-scene` + Esc; `#xp-award-section` + clic sul velo; clic su una riga dell'iniziativa (seleziona,
     barra del mostro se il Goblin del campione ha `monsterKey`); zoom +/−/reset; su telefono maniglia
     `#turn-pill` (metà/pieno/chiuso → copre `InitSheet` e `holdInert`).
  3. `?perf=player`: barra azioni presente; linguette; passaggio su un riquadro (`#ab-tip` compare); `dock-more`;
     popover incantesimi apri/chiudi; `#btn-open-add-pet` + annulla. Niente "Fine turno", riposi, reset, Trame,
     Note (leggono/scrivono Firebase).
  4. `test/componenti.html` e `?bar`, `?bar=390`: caricamento senza eccezioni.
  5. `window.__perf.renderSnapshot(makeSnapshot())` due volte per ruolo: ritorna un numero, nessuna eccezione.
- Durata attesa < 1 minuto. Da lanciare dopo ogni passo insieme a `test/run.sh`.

### Prove manuali per l'utente (due dispositivi, Firebase vero, dopo il passo 16)
Telefono + computer, una sessione nuova.
1. Accesso: Google dal computer (anche annullando il popup una volta: messaggio, bottone di nuovo cliccabile); ospite dal telefono; esci e rientra.
2. Home: crea personaggio, importa Excel, crea creatura; "Entra" dalla carta con un codice sbagliato (campo resta scritto).
3. Master crea la sessione, copia codice; giocatore entra dal form; ricarica la pagina su entrambi (velo "Rientro…", nessun lampo della home); giocatore rientra dalla lista "Riprendi".
4. Giocatore entra di nuovo con un altro personaggio: scelta Rientra / Sostituisci / annulla.
5. Master: aggiungi creatura dalla ricerca del bestiario e dal bestiario; scheda mostro accanto alla mappa; barra del mostro al suo turno.
6. Giocatore: barra azioni (attacco, incantesimo con area, Annulla); dock con barra spenta; popover incantesimi (rombi degli slot).
7. Mappa: muri e dimensioni (master), Adatta, aree (fino alla quinta), traiettoria, disegno con colore libero (il selettore non deve saltare mentre l'altro muove un segnalino), undo/redo, Pulisci.
8. Dadi: tiro visto dall'altro dispositivo, colore esclusivo.
9. Scena: carica, l'altro la vede aprirsi da sola; chiudi solo per sé; elimina.
10. Cronache: due persone sulla stessa nota (lucchetto col nome), testo che non si perde.
11. XP: assegna, cornice d'oro e level-up sulla scheda.
12. Nave: accendi/spegni, il pannello si chiude all'altro.
13. Turni: Fine turno, Turno precedente, Il mio turno, riposi, Resetta incontro, Esci.
14. Telefono: foglio dell'iniziativa (maniglia a metà/pieno/chiuso), "Altro" del dock, zoom a due dita sulla mappa.

---

## 6. Rischi e cosa non toccare

**Rischi principali**
1. **Ordine di valutazione/registrazione**: oggi i gestori si legano mentre `app.js` scorre; spostandoli negli
   import partirebbero *prima* del resto di `app.js` (Firebase, `CombatChrome.init`). Mitigazione: niente effetti
   all'import, `init()` chiamati nell'ordine attuale. Il caso più delicato: i listener `Esc`/`click` su `document`
   (scena, ricerca mostri, box incantesimi) e i doppi `dnd:spells-loaded` / `dnd:monsters-loaded` /
   `dnd:action-icons-loaded`.
2. **Percorsi senza test** (accesso Google, ingresso con scelta, rientro/restore, upload Discord, lucchetti delle
   note): coperti solo dalle prove manuali. Per questo si spostano senza riscriverli (D5 facoltativa) e vanno per ultimi.
3. **Banco `?perf` e cancelli**: `onSessionData` deve restare raggiungibile e identico; un `sessionGate.forget`
   o un `reset` perso altera i numeri o lascia lo schermo vecchio. Mitigazione: `perf.mjs` dopo i passi 2, 12, 14;
   `renderGate.html`.
4. Più moduli all'avvio (70 → 81): misurare (passo 16) e accorpare se serve.
5. `state.db`/`state.auth` al posto delle const: stessi oggetti, ma solo dopo la riga 84 — nessun modulo deve
   leggerli all'import.

**Non toccare**
- `UI.renderCombatantList`, `_rendering`, `domPreserve` e i ridisegni con `captureFocusState`; `GridUI` (strati,
  gesti, cursori); le transazioni in `Session.js`/`Combatant.js`; `renderGate.js` (tabelle).
- `presence/` fuori da `sessions/`; `detachSessionListeners()` in testa a `startListening`; `_PERF` che salta ogni
  listener Firebase.
- `lazy.js` e `whenStill`; `pickFile` prima dell'attesa del modulo.
- `id` e `data-action` del markup (tutto il CSS e i gestori ci contano); nessuna modifica a `index.html` in questa
  tappa (`a11y.html` lo controlla).
- Il bug di `_rejoinSession` (§2) e il logo Google (D7): approvati, vedi "Decisione" in testa.
