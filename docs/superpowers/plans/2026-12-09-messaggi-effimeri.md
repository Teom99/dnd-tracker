# Messaggi effimeri Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Messaggi privati tra chiunque sia in sessione, mostrati al destinatario come riquadri persistenti raggruppati per mittente, con Rispondi (catena infinita) e Chiudi (cancella).

**Architecture:** Casella privata `whispers/{code}/{uid}/{pushId}` fuori da `sessions/` (regola Firebase owner-read). Logica pura in `src/logic/whispers.js`, accesso dati in `src/data/WhisperStore.js`, riquadri in `src/ui/WhisperUI.js` (nodi per mittente, mai ricreati), collegamento in `src/views/whispers.js` (listener, foglio di scrittura, destinatari).

**Tech Stack:** ES modules senza bundler, Firebase RTDB 10.12.0 (`https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js`), test in pagina con `bash test/run.sh <pagina>.html`.

**Spec:** `docs/superpowers/specs/2026-12-09-messaggi-effimeri-design.md`

## Global Constraints

- Percorso dati: `whispers/{code}/{uid destinatario}/{pushId}` = `{fromUid, fromName, text, createdAt, replyTo?: {text}}`; mai sotto `sessions/`.
- Testo 1–500 caratteri; citazione (`replyTo.text`) al massimo 140; `fromName` al massimo 60.
- Regola Console (copiare in CLAUDE.md esattamente come nello spec, sezione "Dati").
- Regola mancante → testo esatto `Manca la regola di Firebase per i messaggi (vedi CLAUDE.md)`.
- Riquadri: uno per mittente, testi in ordine di arrivo; al massimo **3** visibili su computer, **1** con `(max-width: 760px)`; gli altri in una barra "+ altri N messaggi" che apre l'elenco completo scorrevole.
- Riquadri in colonna, mai sovrapposti; **lato sinistro** (a destra c'è `.notification-stack`); `z-index: 66` (sopra pannelli 50–58 ed editor Trame 65, sotto bestiario/libro 70 e fogli 90).
- Colore: dadi del mittente (`diceColorMap(snapshot.diceColors)[fromUid]`, inchiostro `inkFor`), altrimenti tema; letto a ogni ridisegno, non salvato nel messaggio.
- Nome del mittente: personaggio in sessione (`combatants[*].ownerUid === fromUid`, tipo `player`, il primo per iniziativa decrescente) → "Master" se `fromUid === masterUid` → `fromName` del messaggio → "Qualcuno".
- Rispondi: cita l'**ultimo** testo del riquadro; dopo l'invio riuscito cancella **tutti** i messaggi del riquadro. Chiudi (X): cancella tutti i messaggi del riquadro. Invio fallito → il riquadro resta.
- Regole di progetto: solo variabili `--c-*`, nessuna emoji, `icon()` da `src/ui/icons.js`, `aria-label`+`title` sui bottoni a icona, testo sempre via `textContent`, `openSheet` di `src/ui/dialogs.js` (mai `prompt`/`confirm`), nessuna scrittura nei listener, ogni `onValue` in `state._sessionUnsubs`, `exitToHome` pulisce, `prefers-reduced-motion` rispettato.

## Review Focus

1. Arriva un messaggio mentre il destinatario sta scrivendo la risposta a un altro riquadro: il foglio di scrittura e il testo scritto non si perdono, il riquadro esistente non viene ricreato (Task 2, test "nodo stabile").
2. Due messaggi dallo stesso mittente in rapida successione, uno con `createdAt` ancora non risolto: ordine stabile e un solo riquadro (Task 1, test "ordine con createdAt mancante").
3. Rispondi su un riquadro che, mentre si scrive, riceve un altro messaggio dello stesso mittente: si cancellano solo gli id presenti al clic su Rispondi, quelli arrivati dopo restano visibili (Task 3, Step 3).
4. Testo malevolo (`<img onerror>`) o campi sporchi scritti a mano nel DB: mostrato come testo, voci rotte ignorate (Task 1 e Task 2).
5. Uscita dalla sessione con riquadri aperti: riquadri tolti, listener staccato, nessun riquadro della sessione A nella B (Task 3).

---

### Task 1: Logica pura e store

**Files:**
- Create: `src/logic/whispers.js`, `src/data/WhisperStore.js`, `test/whispers.html`
- Modify: `test/run.sh` (solo se l'elenco delle pagine è scritto a mano: controllare), `CLAUDE.md` (righe della tabella file, modello dati + regola Console, elenco test)

**Interfaces:**
- Produces (`src/logic/whispers.js`):
  - `WHISPER_LIMITS = { text: 500, quote: 140, name: 60 }`
  - `sanitizeWhisper(raw) → {fromUid, fromName, text, createdAt, replyTo: string|null} | null` (null se manca `fromUid` stringa o `text` non vuoto; `createdAt` numero o `null`)
  - `listWhispers(raw) → Array<{id, ...sanitized}>` ordinata per `createdAt` (i `null` dopo i numerici), a parità per id
  - `groupBySender(list) → Array<{fromUid, items: list}>` ordinata per il primo item di ciascun gruppo
  - `splitVisible(groups, max) → {shown: groups, hidden: groups}`
  - `quoteOf(text) → string` (≤ 140, con `…` se tagliato, spazi compressi)
  - `senderName(fromUid, fromName, combatants, masterUid) → string` (regola nei Global Constraints)
  - `recipients(combatants, masterUid, myUid) → Array<{uid, name}>`: "Master" (se `masterUid` e diverso da `myUid`) per primo, poi un elemento per `ownerUid` dei combattenti `type === 'player'` diverso da `myUid`, nome del primo personaggio per iniziativa decrescente, in ordine alfabetico
  - `buildWhisper({fromUid, fromName, text, quote}) → record | null` (testo trim, vuoto → null; `createdAt` lo aggiunge lo store)
- Produces (`src/data/WhisperStore.js`):
  - `RULE_MSG_WHISPERS = 'Manca la regola di Firebase per i messaggi (vedi CLAUDE.md)'`
  - `class WhisperStore(db, code, myUid)`: `listen(cb(list), onError) → unsubscribe` (su `whispers/{code}/{myUid}`, passa `listWhispers(snap.val())`), `send(toUid, record) → Promise` (`push` + `set` con `createdAt: serverTimestamp()`), `remove(ids) → Promise` (una `update` sulla propria casella con `null` per ogni id; no-op se vuoto)
  - riusa `isPermissionError` da `src/data/PlotGraphStore.js`

- [ ] **Step 1: Write the failing tests in `test/whispers.html`** (stesso schema di `test/plotGraph.html`: `group`, `check`, riepilogo `✓ N test passati`)

```js
check('voce rotta', sanitizeWhisper({ text: 'x' }), null);
check('testo vuoto', sanitizeWhisper({ fromUid: 'a', text: '  ' }), null);
check('accorciato', sanitizeWhisper({ fromUid: 'a', text: 'x'.repeat(600) }).text.length, 500);
check('html resta testo', sanitizeWhisper({ fromUid: 'a', text: '<img onerror=1>' }).text, '<img onerror=1>');
check('ordine con createdAt mancante',
  listWhispers({ m3: { fromUid: 'a', text: 'c' }, m1: { fromUid: 'a', text: 'a', createdAt: 1 }, m2: { fromUid: 'b', text: 'b', createdAt: 2 } }).map(w => w.id),
  ['m1', 'm2', 'm3']);
check('gruppi per mittente', groupBySender(listWhispers({ m1: { fromUid: 'a', text: '1', createdAt: 1 }, m2: { fromUid: 'b', text: '2', createdAt: 2 }, m3: { fromUid: 'a', text: '3', createdAt: 3 } }))
  .map(g => [g.fromUid, g.items.map(i => i.id)]), [['a', ['m1', 'm3']], ['b', ['m2']]]);
check('visibili', splitVisible([1, 2, 3, 4, 5].map(n => ({ fromUid: String(n) })), 3).hidden.length, 2);
check('citazione', quoteOf('a  b\n' + 'x'.repeat(200)).length, 140);
const comb = { c1: { type: 'player', ownerUid: 'u1', name: 'Lyra', initiative: 12 }, c2: { type: 'player', ownerUid: 'u1', name: 'Gufo', initiative: 15 }, c3: { type: 'creature', ownerUid: 'm', name: 'Orco' }, c4: { type: 'player', ownerUid: 'u2', name: 'Bram', initiative: 3 } };
check('nome: personaggio', senderName('u1', 'x', comb, 'm'), 'Gufo');
check('nome: master', senderName('m', 'x', comb, 'm'), 'Master');
check('nome: fromName', senderName('u9', 'Zed', comb, 'm'), 'Zed');
check('destinatari (giocatore u2)', recipients(comb, 'm', 'u2'), [{ uid: 'm', name: 'Master' }, { uid: 'u1', name: 'Gufo' }]);
check('destinatari (master)', recipients(comb, 'm', 'm').map(r => r.uid), ['u2', 'u1']);
check('build vuoto', buildWhisper({ fromUid: 'a', fromName: 'A', text: ' ' }), null);
check('build con citazione', buildWhisper({ fromUid: 'a', fromName: 'A', text: 'ok', quote: 'x'.repeat(300) }).replyTo.text.length, 140);
```

Nota: `recipients` del master ordina per nome (`Bram` < `Gufo`), quindi `['u2', 'u1']`.

- [ ] **Step 2: Run** `bash test/run.sh whispers.html` — Expected: FAIL / modulo non caricato.
- [ ] **Step 3: Implement `src/logic/whispers.js`** (funzioni pure; `__proto__` ignorato come in `plotGraph.js`).
- [ ] **Step 4: Implement `src/data/WhisperStore.js`.**
- [ ] **Step 5: Run** `bash test/run.sh whispers.html` — Expected: tutti passati; `bash test/run.sh` — nessuna pagina fallita.
- [ ] **Step 6: CLAUDE.md**: righe dei tre file nella tabella, `whispers/…` nel modello dati (con nota "fuori da sessions/: privati"), regola nel blocco delle regole raccomandate e nota "da aggiungere a mano", `whispers` nell'elenco dei test.
- [ ] **Step 7: Commit** `feat(messaggi): logica pura e store dei messaggi effimeri`

### Task 2: Riquadri (WhisperUI)

**Files:**
- Create: `src/ui/WhisperUI.js`, `styles/whispers.css`
- Modify: `index.html` (`<link rel="stylesheet" href="styles/whispers.css">`), `test/componenti.html` (campione `?whispers`, e `?whispers=390` per il telefono), `test/whispers.html` (test DOM del render)

**Interfaces:**
- Consumes: `groupBySender`, `splitVisible`, `WHISPER_LIMITS` (Task 1); `icon` (`src/ui/icons.js`); `inkFor` (`src/logic/dice.js`).
- Produces (`src/ui/WhisperUI.js`):
  - `render(groups, { nameOf(fromUid, fromName) → string, colorOf(fromUid) → '#rrggbb'|null, onReply(group), onClose(group) })`: crea su richiesta `#whisper-stack` figlio di `<body>`; un nodo `.wh-box[data-from]` per gruppo, **riusato** tra un render e l'altro (si aggiungono/tolgono solo i `.wh-msg[data-id]`); nodi dei gruppi spariti rimossi; un item nuovo in un riquadro già esistente → classe `.wh-flash` per ~700 ms; barra `.wh-more` "+ altri N messaggi" (N = numero di messaggi nei gruppi nascosti) che alterna `data-expanded` sul contenitore; il massimo visibile è 3 o 1 secondo `matchMedia('(max-width: 760px)')`, ricalcolato al cambio.
  - `clear()`: toglie lo stack e azzera lo stato interno.
  - `closeGroupNow(fromUid)`: toglie subito il riquadro (prima che arrivi lo snapshot).
- Ogni riquadro: testata con nome (`textContent`) e bottone X (`aria-label="Chiudi i messaggi di <nome>"` + `title`), testi con citazione `In risposta a: …` se `replyTo`, bottone **Rispondi**. Colore: con `colorOf` → `--wh-color`/`--wh-ink` sul riquadro (filetto/testata), altrimenti variabili del tema. Ruolo `role="status"`/`aria-live="polite"` sullo stack.

- [ ] **Step 1: Write failing DOM tests in `test/whispers.html`**: render di 2 gruppi → 2 `.wh-box`; **nodo stabile**: render di nuovo con un item in più nel gruppo `a` → stesso nodo (`===`) e 2 `.wh-msg`, classe `.wh-flash` presente; render con 5 gruppi e larghezza computer → 3 visibili + `.wh-more` con il conteggio giusto; testo `<img onerror=1>` → `textContent` uguale e nessun `<img>` nel DOM; gruppo sparito → nodo rimosso; `clear()` → nessun `#whisper-stack`.
- [ ] **Step 2: Run** `bash test/run.sh whispers.html` — Expected: i nuovi FAIL.
- [ ] **Step 3: Implement `WhisperUI.js` e `styles/whispers.css`** (lato sinistro, sotto la topbar, `z-index: 66`; colonna con `gap`; larghezza max ~300px; su telefono larghezza piena meno i margini; lampeggio disattivato con `prefers-reduced-motion`).
- [ ] **Step 4: Campione in `test/componenti.html?whispers`** (tre mittenti, uno con colore dei dadi, uno con citazione, uno con 2 testi; più 2 mittenti nascosti) e controllo visivo in chiaro e `?theme=night`, larghezza 390.
- [ ] **Step 5: Run** `bash test/run.sh` — nessuna pagina fallita.
- [ ] **Step 6: Commit** `feat(messaggi): riquadri raggruppati per mittente`

### Task 3: Collegamento in partita

**Files:**
- Create: `src/views/whispers.js`
- Modify: `app.js` (`_startListening`: `startWhispers()` dopo `detachSessionListeners()`; listener di sessione: `refreshWhispers()` a ogni snapshot per nomi e colori), `src/views/core.js` (`exitToHome`: `WhisperUI.clear()`), `index.html` (voce di menu `#btn-whisper` con `data-icon` nel gruppo "Sessione", per tutti), `src/ui/GridUI.js` (`renderInitiativeList`: bottone a icona `[data-whisper-to]` sulle righe `type === 'player'` con `ownerUid` diverso da `myUid`, in entrambe le densità; nel `container.onclick` prima della selezione emette `dnd:whisper` `{toUid}`), `styles/combat.css` (bottone nella riga), `CLAUDE.md` (sezione "Messaggi effimeri": cosa fa, file, percorsi, invarianti)

**Interfaces:**
- Consumes: Task 1 (`WhisperStore`, `RULE_MSG_WHISPERS`, `recipients`, `senderName`, `buildWhisper`, `quoteOf`, `groupBySender`, `listWhispers`), Task 2 (`render`, `clear`, `closeGroupNow`), `diceColorMap`/`inkFor` (`src/logic/dice.js`), `openSheet` (`src/ui/dialogs.js`), `showNotification` (`src/ui/UI.js`), `isPermissionError`.
- Produces (`src/views/whispers.js`): `startWhispers()` (crea lo store con `state.db`, `state.session.code`, `state.session.currentUid`; `listen` → salva la lista e chiama `refreshWhispers()`; `onError` → `showNotification(RULE_MSG_WHISPERS o messaggio, 'error')`; unsub in `state._sessionUnsubs`), `refreshWhispers()` (gruppi → `WhisperUI.render` con `nameOf`/`colorOf` da `state.snapshot`), `openWhisperPicker()` (foglio con i `recipients`, poi composer), `openComposer({toUid, toName, quote})`.

- [ ] **Step 1: Composer** con `openSheet({ title: 'Messaggio a <nome>', content })`: `content` costruisce una `<textarea maxlength=500>` con contatore e, se c'è, la citazione sopra; bottoni Invia (disattivato con testo vuoto) / Annulla; ritorna il testo o null.
- [ ] **Step 2: Invio**: `buildWhisper({fromUid: currentUid, fromName: <nome del mio personaggio o 'Master'>, text, quote})` → `store.send(toUid, rec)`; errore → notifica (`RULE_MSG_WHISPERS` se permesso negato) e ritorna `false`.
- [ ] **Step 3: Rispondi** (`onReply(group)`): fotografa gli id del gruppo al clic, apre il composer verso `group.fromUid` con `quoteOf(ultimo testo)`; se l'invio riesce → `WhisperUI.closeGroupNow` solo se non sono arrivati altri messaggi, e `store.remove(idsFotografati)` (Review Focus 3).
- [ ] **Step 4: Chiudi** (`onClose(group)`): `closeGroupNow` + `store.remove(ids del gruppo)`; errore → notifica, il prossimo snapshot rimostra il riquadro.
- [ ] **Step 5: Entrate**: `#btn-whisper` → `openWhisperPicker()` (con zero destinatari: foglio con "Nessun altro in sessione"); `dnd:whisper` → composer diretto con il nome da `senderName`.
- [ ] **Step 6: Bottone nell'iniziativa** in `renderInitiativeList` (icona a scelta tra quelle esistenti in `icons.js`, `aria-label`/`title` "Manda messaggio a <nome>"); `GridUI` riceve già `myUid` in `opts`; il clic non seleziona la riga.
- [ ] **Step 7: Pulizia**: `exitToHome` → `WhisperUI.clear()` (il listener lo stacca già `detachSessionListeners`); `startWhispers` chiama `WhisperUI.clear()` all'inizio (nessun riquadro della sessione precedente).
- [ ] **Step 8: Verifica manuale con Chrome headless o due finestre locali** (`python3 -m http.server`): se la regola non è in Console il messaggio `RULE_MSG_WHISPERS` compare; `bash test/run.sh` — nessuna pagina fallita.
- [ ] **Step 9: CLAUDE.md** sezione "Messaggi effimeri" + riga "Completato".
- [ ] **Step 10: Commit** `feat(messaggi): messaggi effimeri in partita`
