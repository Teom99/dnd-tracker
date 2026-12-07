# Barra azioni stile BG3, tappa 1 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Al posto del dock (o accanto, a scelta del giocatore) una barra a icone quadrate come la hotbar di BG3. Contiene azioni base, armi e classe, incantesimi e oggetti, tutti presi dalla scheda; ogni icona apre l'azione vera (Attacca/Cura, area sulla mappa, lancio). Le risorse del turno si spengono da sole.

**Architecture:** Dati e logica pura in tre moduli testati in pagina:
- `src/logic/actionCatalog.js`: catalogo di capacità, oggetti e armi;
- `src/logic/actionBar.js`: costruzione della barra dalla scheda, classificazione degli incantesimi, attacchi per Azione;
- `src/logic/turnUse.js`: segnalini del turno.

Le icone sono un JSON generato da uno script (`data/action-icons.json`) e caricato su richiesta, come il JSON degli incantesimi. L'interfaccia sta in `src/ui/ActionBarUI.js`, che disegna e mostra i riquadri; i clic portano nelle funzioni esistenti tramite `src/views/actionBar.js`. Una preferenza locale (`localStorage`) decide se si vede la barra o il dock di oggi.

**Tech Stack:** ES modules senza bundler, Firebase Realtime Database (transazioni), CSS "Manuale", Python 3 (solo libreria standard) per gli script, test in pagina con `test/run.sh`.

**Spec:** `docs/superpowers/specs/2026-12-07-barra-azioni-bg3-design.md` (leggerla prima di ogni task, in particolare "Scelte di Claude").

## Global Constraints

- Branch nuovo da `main`: `feat/barra-azioni-bg3`. Niente merge da `barra-azioni`; codice utile si copia a mano.
- Icone solo da game-icons.net (CC BY 3.0), tracciati senza sfondo `M0 0h512v512H0z`, crediti in `CREDITS.md`. Nessuna emoji, nessun testo dentro le icone (tranne livello romano, usi, iniziali della riserva).
- Colori: armi `--c-text`, classe `--c-gold`, oggetti `--c-pc`, incantesimi colore della scuola (`SCHOOLS` in `src/logic/spellBook.js`). Segnalini: nuove variabili `--c-cost-action`, `--c-cost-bonus`, `--c-cost-reaction` in `:root` **e** nel tema notte di `styles/base.css` (chiaro `#3f6b3a`/`#b0651c`/`#7a4a9a`, notte `#7fb26f`/`#e0a050`/`#b98be0`). Nessun altro letterale.
- Consumo (slot, quantità, usi, segnalini) **solo alla conferma**, mai al clic. Mai bloccare un'azione: icona spenta = avviso, il clic apre comunque.
- Nessuna scrittura né ridisegno costoso nel listener di sessione; ogni testo dei dati via `textContent`/escape; ogni bottone-icona con `aria-label` e `title`.
- Preferenza `localStorage['dnd-action-bar']` = `'on' | 'off'`, default `'on'`; spenta = dock di oggi identico.
- Desktop: barra unica a gruppi. ≤760px: linguette Tutto · Base · Armi e classe · Incantesimi · Oggetti.
- `test/run.sh` senza argomenti tutto verde a fine di ogni task.

## Review Focus

1. **Scheda sbagliata o assente** (master, famiglio, personaggio diverso da quello in sessione): la barra mostra solo le azioni base, nessuna icona della scheda → test `buildBar(null…)` (Task 5) + guardia `isLinkedAction` (Task 7).
2. **Nome che non si trova nel libro o nel catalogo** (incantesimo scritto con un refuso, capacità homebrew): l'icona compare comunque, con la riserva, e il clic apre la finestra senza slot → test "incantesimo sconosciuto" (Task 5).
3. **Due snapshot ravvicinati mentre il riquadro descrittivo è aperto o la finestra Attacca è aperta**: niente lampeggio, il riquadro non si chiude, le spunte dei bersagli restano → Task 7 (passo di verifica) e Task 8 (il ridisegno non tocca la finestra).
4. **Doppio clic su Conferma o due giocatori che avanzano il turno**: un solo slot e un solo segnalino consumati, azzeramento una volta sola → `applyTurnUse` transazione (Task 6) + la conferma chiude la finestra prima di scrivere (Task 8).
5. **"Annulla" dopo un'azione dalla barra**: tornano HP, slot, quantità dell'oggetto e segnalino; nessuno di questi va sotto zero o sopra il massimo → test `undoTurnUse` (Task 6) + Task 8.

---

## Fase A — Icone (con controllo dell'utente)

### Task 1: Generatore di icone e galleria di controllo

**Files:**
- Create: `scripts/action-icons-src.json` (sorgente: `{"spells": {"srd-2024_fireball": "lorc/burning-meteor", …}, "icons": {"rage": "lorc/enrage", …}}`)
- Create: `scripts/build-action-icons.py`
- Create: `data/action-icons.json` (generato: `{"<chiave incantesimo o nome icona>": ["<d>", …]}`)
- Create: `test/actionIcons.html` (test + galleria)
- Modify: `CREDITS.md`

**Interfaces:**
- Produces: `data/action-icons.json`: oggetto piatto, chiavi = chiavi del libro (`srd-2024_…`) e nomi icona del catalogo (`[a-z0-9-]+`), valori = array di tracciati SVG `d` (viewBox 512).

- [ ] **Step 1:** Scrivere `scripts/build-action-icons.py` (solo libreria standard, `python3 -I`). Legge la sorgente, scarica ogni icona da `https://raw.githubusercontent.com/game-icons/icons/master/<autore>/<nome>.svg` con una cache in `scripts/.icon-cache/` (in `.gitignore`), estrae i `d` scartando `M0 0h512v512H0z`, scrive `data/action-icons.json` (chiavi ordinate, `separators=(',',':')`). Rigenera in `CREDITS.md` la sezione `## Icone della barra azioni`: tabella con nome nel sito, nome originale e autore, ricavati dal percorso. Esce con codice ≠ 0 se un'icona non si scarica o se una chiave `srd-2024_…` non esiste in `data/spells-2024.json`.
- [ ] **Step 2:** Riempire la sorgente con i 63 incantesimi della prova (elenco in `/private/tmp/claude-501/s/390471664446/scratchpad/build-prova.py`, `ICON`; se manca, rifarlo dai nomi dello spec) **con le correzioni dello spec**:
  - Palla di fuoco = `lorc/burning-meteor`; Dardo di fuoco = un'icona nuova;
  - Dardo incantato = tre dardi;
  - nuove icone per Passo velato, Silenzio, Raggio di gelo, Guardiani spirituali, Passare senza tracce;
  - in `icons`, una nuova anche per Incanalare divinità.
- [ ] **Step 3:** `test/actionIcons.html` (stessa intestazione/`check` di `test/actionLink.html`). Carica `data/action-icons.json` e `data/spells-2024.json`. Verifica:
  - ogni valore è un array non vuoto di stringhe;
  - ogni chiave `srd-2024_…` esiste nel libro;
  - **nessuna icona ripetuta tra due incantesimi** (stessi tracciati = stessa icona).

  Sotto i test la galleria: una tessera per incantesimo (icona colorata con la scuola, nome IT, livello · scuola), raggruppata per classe, e poi le icone `icons`. Un clic su una tessera la segna in rosso. Un bottone "Copia segnate" mette i nomi negli appunti.
- [ ] **Step 4:** Eseguire `python3 -I scripts/build-action-icons.py`, poi `test/run.sh actionIcons.html`. Atteso: `✓`.
- [ ] **Step 5: Commit** `feat(icone): generatore delle icone della barra e galleria di controllo`

### Task 2: Tutte le icone (339 incantesimi + catalogo) — **controllo dell'utente**

**Files:**
- Modify: `scripts/action-icons-src.json`, `data/action-icons.json`, `CREDITS.md`

- [ ] **Step 1:** Associare un'icona a ciascuno dei 339 incantesimi. Primo giro per parole chiave del nome inglese sull'elenco del repository di game-icons (`https://api.github.com/repos/game-icons/icons/git/trees/master?recursive=1`), poi correzione a mano. Requisiti:
  - mai la stessa icona per due incantesimi;
  - preferire icone leggibili a 32px.
- [ ] **Step 2:** Aggiungere in `icons` le icone del catalogo (nomi decisi nel Task 4):
  - le circa 30 capacità di classe;
  - le armi comuni dell'SRD (spade, asce, archi, balestre, pugnali, mazze, martelli, bastoni, lance, giavellotti, fruste, randelli, falcetto, scimitarra, stocco, tridente, ascia bipenne, spadone, alabarda, picca, frombola, rete, colpo senz'armi);
  - gli oggetti usabili (pozione di guarigione e superiori, pergamena, acqua santa, fiasca d'olio, fuoco dell'alchimista, acido, frecce/quadrelli/munizioni, fiaccola, antitossina, kit del guaritore, triboli, sfere metalliche);
  - le 8 azioni base: `sprint`, `backup`, `dodge`, `shaking-hands`, `hidden`, `push`, `grapple`, `hourglass`, come nel mockup;
  - le riserve generiche `generic-weapon`, `generic-feature`, `generic-item`.
- [ ] **Step 3:** Rigenerare ed eseguire `test/run.sh actionIcons.html`. Atteso: `✓`.
- [ ] **Step 4: GATE UTENTE.** Mandare all'utente la galleria: screenshot con `SendUserFile` più link a `http://localhost:8000/test/actionIcons.html`. Chiedere quali icone non vanno. Correggere, rigenerare, ripetere finché l'utente non approva. **Non iniziare il Task 7 prima dell'approvazione.** I Task 3–6 possono procedere in parallelo.
- [ ] **Step 5: Commit** `feat(icone): icone per tutti gli incantesimi SRD, capacità, armi e oggetti`

---

## Fase B — Logica

### Task 3: Area degli incantesimi nel JSON del libro

**Files:**
- Create: `scripts/add-spell-areas.py`
- Modify: `data/spells-2024.json` (campo nuovo `area`), `scripts/build-spells.py` (stessa funzione, così una rigenerazione non lo perde)
- Test: `test/spellBook.html`

**Interfaces:**
- Produces: in ogni record del libro, `area: {shape: 'sphere'|'cube'|'cone'|'line'|'emanation'|'cylinder', feet: number} | null`.

- [ ] **Step 1: Test che fallisce** in `test/spellBook.html`, gruppo "area":
  - `srd-2024_fireball.area` vale `{shape:'sphere', feet:20}`;
  - `srd-2024_thunderwave.area` vale `{shape:'cube', feet:15}`;
  - `srd-2024_burning-hands.area` vale `{shape:'cone', feet:15}`;
  - `srd-2024_lightning-bolt.area` vale `{shape:'line', feet:100}`;
  - `srd-2024_spirit-guardians.area` vale `{shape:'emanation', feet:15}`;
  - `srd-2024_cure-wounds.area` vale `null`.
- [ ] **Step 2:** Eseguire `test/run.sh spellBook.html`. Atteso: FAIL.
- [ ] **Step 3:** `scripts/add-spell-areas.py` modifica sul posto il JSON. Funzione `spell_area(desc_en) -> dict|None`: prima corrispondenza di `(\d+)-foot(?:-radius|-long|-wide|-high)?,? ?(?:radius )?(Sphere|Cube|Cone|Line|Emanation|Cylinder)` nella descrizione inglese, ignorando maiuscole/minuscole. Per le linee si prende la lunghezza (il primo numero). La stessa funzione va copiata in `build-spells.py`, nel punto in cui costruisce il record. Tenere `ensure_ascii=False` e lo stesso formato di scrittura di `build-spells.py`.
- [ ] **Step 4:** Eseguire lo script, poi `test/run.sh spellBook.html`. Atteso: `✓`. Stampare i conteggi per forma (attesi circa: Sphere 28, Cube 24, Emanation 13, Cylinder 8, Cone 6, Line 3) e controllare a occhio 5 casi.
- [ ] **Step 5: Commit** `feat(libro): area degli incantesimi ricavata dal testo`

### Task 4: Catalogo di capacità, oggetti e armi

**Files:**
- Create: `src/logic/actionCatalog.js`
- Test: `test/actionCatalog.html`

**Interfaces:**
- Produces:
  - `BASE_ACTIONS: Array<{id, name, icon, cost:'action', text}>` (le 8 azioni base dello spec, testi del mockup);
  - `FEATURES: Array<{id, names: string[], cost: 'action'|'bonus'|'reaction'|null, icon, stat: string[], text, uses?: 'short'|'long', effect: 'heal-self'|'utility'|'attack'}>`;
  - `ITEMS: Array<{id, names, cost, icon, text, effect: 'heal'|'damage'|'utility'}>`;
  - `WEAPON_ICONS: Array<{names, icon}>`;
  - `findFeature(name) -> FEATURE|null`, `findItem(name) -> ITEM|null`, `weaponIcon(name) -> string` (`'generic-weapon'` se nessuna);
  - `attacksPerAction(sheetData) -> 1|2|3|4`.

- [ ] **Step 1: Test che fallisce** (`test/actionCatalog.html`):
  - riconoscimento per nome: `findFeature('Ira').id === 'rage'`, `findFeature('ira').id === 'rage'`, `findFeature('Rage').id === 'rage'`, `findFeature("L'Ira del barbaro") === null`;
  - le passive restano fuori: `findFeature('Difesa senza armatura') === null`;
  - costi e risorse: `findFeature('Raffica di colpi').cost === 'bonus'` e il suo `stat` contiene `'Ki'` e `'Punti focus'`; `findFeature('Azione impetuosa').cost === null`;
  - oggetti e armi: `findItem('Pozione di guarigione superiore').effect === 'heal'`; `findItem('Corda di canapa') === null`; `weaponIcon('Spada lunga +1') === weaponIcon('Spada lunga')`; `weaponIcon('Coltellaccio') === 'generic-weapon'`;
  - attacchi per Azione:
    - `attacksPerAction({classFeatures:{a:{name:'Attacco extra'}}})` vale 2;
    - `attacksPerAction({class:'Guerriero', level:11, classFeatures:{a:{name:'Attacco extra'}}})` vale 3;
    - `attacksPerAction({class:'Guerriero', level:20, classFeatures:{a:{name:'Extra Attack'}}})` vale 4;
    - `attacksPerAction({class:'Monaco / Guerriero', level:10, classFeatures:{a:{name:'Attacco extra'},b:{name:'Attacco extra'}}})` vale 2 (non si sommano);
    - `attacksPerAction({})` vale 1;
  - ogni `icon` del catalogo esiste in `data/action-icons.json`: va controllato con `fetch`, ed è un errore se manca.
- [ ] **Step 2:** Eseguire `test/run.sh actionCatalog.html`. Atteso: FAIL.
- [ ] **Step 3:** Implementare. Il riconoscimento usa `foldText` di `actionLink.js`: niente accenti né maiuscole, articolo iniziale tolto, confronto per uguaglianza o per prefisso seguito da spazio/cifra/`+`/parentesi. Il catalogo copre le capacità attive SRD 5.2.1 delle 12 classi, nomi IT ed EN, ognuna con un testo breve in italiano. Barbaro: Ira, Attacco irruento. Bardo: Ispirazione bardica. Chierico: Incanalare divinità, Scacciare non morti. Druido: Forma selvatica. Guerriero: Recuperare energie, Azione impetuosa, Indomabile. Monaco: Raffica di colpi, Difesa paziente, Passo del vento, Colpo stordente, Arti marziali. Paladino: Imposizione delle mani, Punizione divina, Senso divino, Incanalare divinità. Ranger: Marchio del cacciatore. Ladro: Azione scaltra, Schivata prodigiosa, Attacco furtivo. Stregone: Metamagia, Punti stregoneria. Warlock: Magia del patto. Mago: Recupero arcano. `attacksPerAction`: 2 se una capacità si chiama "Attacco extra"/"Extra Attack"; il Guerriero (se `class` lo nomina) va a 3 dall'11° e a 4 dal 20°; si prende il massimo, mai la somma.
- [ ] **Step 4:** Eseguire `test/run.sh actionCatalog.html`. Atteso: `✓`.
- [ ] **Step 5: Commit** `feat(barra): catalogo di capacità, oggetti e armi`

### Task 5: Costruzione della barra dalla scheda

**Files:**
- Create: `src/logic/actionBar.js`
- Test: `test/actionBar.html`

**Interfaces:**
- Consumes: `actionOptions`, `attackNumbers`, `slotChoices`, `normName` (`actionLink.js`); il catalogo (Task 4); i record del libro con `area` (Task 3).
- Produces:
  - `spellKind(record) -> 'attack' | 'heal' | 'area' | 'utility'`, con l'insieme `SPELL_KIND_EXCEPTIONS` e `MOVE_AFTER = new Set(['srd-2024_misty-step', 'srd-2024_dimension-door', 'srd-2024_thunder-step', 'srd-2024_far-step'])` (solo chiavi presenti nel libro);
  - `AREA_TO_TOOL = {sphere:'circle', emanation:'circle', cylinder:'circle', cube:'circle', cone:'cone', line:'line'}`;
  - `buildBar(sheetData, {spellKeyOf, spellsByKey, iconExists}) -> Array<Group>`, con:
    - `Group = {id: 'base'|'weapons'|'class'|'spells'|'items', label, items: Item[]}`;
    - `Item = {key, kind: 'base'|'weapon'|'feature'|'spell'|'item', name, icon, color: 'text'|'gold'|'pc'|'school:<scuola>', cost: 'action'|'bonus'|'reaction'|null, level: number|null, uses: number|null, off: boolean, offReason: string|null, tip: {title, type, big, row, text}, act: Act}`;
    - `Act = {type: 'target'|'heal'|'area'|'cast'|'base', name, slotLevel?, area?: {tool, meters}, moveAfter?, itemId?, featureId?, statLabel?, attack?: boolean}`.

- [ ] **Step 1: Test che fallisce** (`test/actionBar.html`, con i record veri del libro presi via `fetch`):
  - classificazione degli incantesimi:
    - Dardo di fuoco → `'attack'`; Cura ferite → `'heal'`; Palla di fuoco → `'area'`; Scudo → `'utility'`; Benedizione → `'utility'`; Passo velato → `'utility'`, ed è in `MOVE_AFTER`; Parola guaritrice → `'heal'`;
    - una tabella di tutti i 339 `spellKind` nascosta in un `<details>`, da controllare una volta sola;
  - costruzione della barra, con una scheda finta che ha:
    - attacco "Spada lunga";
    - trucchetto "Dardo di fuoco";
    - incantesimi preparati "Palla di fuoco" (liv. 3) e "Scudo" (liv. 1);
    - slot `{1:{max:2,used:2},3:{max:2,used:0}}`;
    - capacità "Ira" e "Scurovisione";
    - `classStats {x:{label:'Ire', value:'3'}}`;
    - inventario: "Pozione di guarigione" ×2, "Corda" ×1, "Pergamena di scudo" ×0 con `bar:{cost:'action', icon:'scroll'}`.

    Asserzioni: ordine dei gruppi `base, weapons, class, spells, items`. Nel gruppo `spells` il trucchetto viene prima dei livelli. Scudo ha `off: true` e `offReason` "Nessuno slot di livello I libero". Ira ha `uses: 3` e `cost: 'bonus'`. Scurovisione non c'è. La Corda non c'è. La pergamena c'è, con `off: true`. Palla di fuoco ha `act.area = {tool:'circle', meters:6}` e `act.slotLevel = 3`. Spada lunga ha `act = {type:'target', attack:true, …}`;
  - casi limite:
    - `buildBar(null, …)` restituisce solo `base`;
    - un incantesimo della scheda che non è nel libro compare con l'icona di riserva (scuola sconosciuta = `generic-feature`) e `act.type: 'target'`;
    - un incantesimo aggiunto a mano (`custom_…`) con `icon` lo usa; senza `icon` ha `icon: 'sch-<scuola>'` e `initials` (aggiungere il campo `initials` a `Item`).
- [ ] **Step 2:** Eseguire `test/run.sh actionBar.html`. Atteso: FAIL.
- [ ] **Step 3:** Implementare. `spellKind`:
  - `area` se `record.area`;
  - altrimenti `heal` se la descrizione EN contiene `regain` + `Hit Points`;
  - altrimenti `attack` se `record.attack` o (`record.save` e `damageTypes.length`);
  - altrimenti `utility`;
  - poi si applicano le eccezioni.

  Metri: `feet × 0,3` arrotondati al mezzo metro, come `feetToMeters` in `bestiary.js` (riusarla). Il raggio di sfera, emanazione e cilindro è `feet`; il cubo diventa un cerchio con raggio pari a metà lato, e il riquadro descrittivo dice "(cubo: area approssimata)". Un'icona che non esiste (`iconExists` falso) cade sulla riserva del gruppo.
- [ ] **Step 4:** Eseguire `test/run.sh actionBar.html`. Atteso: `✓`. Leggere la tabella dei 339 e aggiungere le eccezioni evidenti (incantesimi di danno senza area né attacco classificati male).
- [ ] **Step 5: Commit** `feat(barra): costruzione della barra dalla scheda e classificazione degli incantesimi`

### Task 6: Segnalini del turno

**Files:**
- Create: `src/logic/turnUse.js`
- Modify: `src/logic/combatantRules.js` (`applyTurnUse`), `src/data/Combatant.js` (`setTurnUse`), `src/views/core.js` (azzeramento in `advanceTurn` e `takeMyTurn`; annullamento in `undoLastHpAction`)
- Test: `test/turnUse.html`, `test/combatantRules.html`

**Interfaces:**
- Produces:
  - `readTurn(raw, attacksMax) -> {action: 'full'|'partial'|'spent', attacksLeft, bonus: boolean, reaction: boolean}` (`raw` null = tutto pieno);
  - `spendTurn(raw, cost, {attack, attacksMax}) -> raw`;
  - `toggleTurn(raw, which, attacksMax) -> raw`;
  - `undoTurn(raw, spent) -> raw`, dove `spent = {cost, attack}`;
  - `Combatant.setTurnUse(id, updater: (raw) => raw)`: transazione sul nodo combattente con `applyTurnUse(current, updater)`, che non fa nulla se il combattente manca; `NO_OPTIMISTIC` come le altre.
- Forma di `raw`: `{attacksUsed: number, actionSpent: boolean, bonus: boolean, reaction: boolean}`, salvata in `combatants/{id}/turnUse`.

- [ ] **Step 1: Test che fallisce:**
  - `readTurn(null, 2)` vale `{action:'full', attacksLeft:2, bonus:true, reaction:true}`;
  - due `spendTurn` di un attacco con `attacksMax` 2 danno `'partial'` e poi `'spent'`;
  - `spendTurn(raw, 'action', {attack:false})` (lancio di un incantesimo) dà subito `'spent'`;
  - `'bonus'` spegne `bonus`; `'reaction'` spegne `reaction`; `null` non cambia niente;
  - una spesa oltre il limite resta `'spent'`, senza contatori negativi;
  - `undoTurn` riporta esattamente allo stato precedente e non va mai sotto zero;
  - `toggleTurn(raw, 'action', 2)` su uno stato spento torna a `'full'`;
  - in `test/combatantRules.html`: `applyTurnUse(null, f)` restituisce `undefined` (si annulla) e non chiama `f`.
- [ ] **Step 2:** Eseguire `test/run.sh turnUse.html combatantRules.html`. Atteso: FAIL.
- [ ] **Step 3:** Implementare. Azzeramento: dopo che `nextTurnAtomic`/`jumpTurnAtomic` hanno avuto successo, nella **stessa azione dell'utente** (`advanceTurn`, `takeMyTurn` in `core.js`), si chiama `update` con `turnUse: null` sul combattente che ora ha il turno. Mai nel listener. `previousTurn` non tocca niente. Lo spec preferiva `turnKey`; si sceglie l'azzeramento esplicito perché la Reazione deve tornare all'inizio del **proprio** turno, e un turnKey per round sbaglia quando la Reazione è stata spesa prima del proprio turno nello stesso round.
- [ ] **Step 4:** Eseguire `test/run.sh turnUse.html combatantRules.html`. Atteso: `✓`.
- [ ] **Step 5: Commit** `feat(barra): segnalini azione, bonus e reazione con conteggio degli attacchi`

---

## Fase C — Interfaccia

### Task 7: Barra su desktop e telefono, riquadro descrittivo, interruttore

**Prerequisito:** Task 2 approvato dall'utente.

**Files:**
- Create: `src/utils/actionIcons.js`: `loadActionIcons()`, `preloadActionIcons()`, `actionIconSvg(name, {size}) -> string` (`''` se non caricate), `actionIconExists(name)`; evento `dnd:action-icons-loaded` (stesso schema di `spellData.js`).
- Create: `src/ui/ActionBarUI.js`: `render(container, groups, turn, {onActivate, onToggleTurn, tab, onTab})`, `hideTip()`.
- Create: `styles/actionbar.css` (collegato in `index.html`)
- Modify: `index.html` (`<div id="action-bar">` accanto a `#my-dock`; voce di menu `#btn-toggle-action-bar` nel gruppo "Sessione"; `<div id="ab-tip" role="tooltip">` figlio di `<body>`); `src/logic/combatChrome.js` (`readActionBarPref() -> 'on'|'off'`, `saveActionBarPref(v)`, come `readDensity`); `src/ui/CombatChrome.js` (`apply()` scrive `data-action-bar` su `#view-combat`); `app.js` (`_renderMyDock`: se la barra è accesa e `isLinkedAction(myId)`, `ActionBarUI.render` con `buildBar(state.sheetData, …)` e `readTurn(myC.turnUse, attacksPerAction(state.sheetData))`; listener di `dnd:action-icons-loaded` e `dnd:spells-loaded` → `_renderMyDock()`); `src/ui/InitSheet.js` (il ResizeObserver per `--dock-h` osserva l'elemento visibile tra `#my-dock` e `#action-bar`); `styles/base.css` (variabili `--c-cost-*`).

**Interfaces:**
- Consumes: `buildBar`, `readTurn`, `attacksPerAction` (Task 4–6).
- Produces: `onActivate(item)`, chiamata col solo `Item` di `buildBar` (la usa il Task 8); `state.ui.barTab` (`'all'|'base'|'weapons'|'spells'|'items'`, locale, azzerato in `CombatChrome.reset`).

- [ ] **Step 1:** Test in `test/combatChrome.html`: `readActionBarPref()` vale `'on'` senza valore salvato; `saveActionBarPref('off')` e poi la lettura danno `'off'`; un valore non valido viene ignorato.
- [ ] **Step 2:** Implementare l'interfaccia secondo il mockup A, come misure e struttura:
  - riquadri da 48px, icona da 32px, due file per gruppo;
  - etichetta del gruppo in maiuscoletto, filetti tra i gruppi;
  - a sinistra ritratto, vita e anello XP riusati dal dock;
  - poi i tre segnalini, cliccabili (`onToggleTurn`), con "1 di 2" sotto il pallino quando l'Azione è parziale, e gli slot a rombi (sola lettura qui);
  - a destra i bottoncini di servizio Attacca, Cura, Dadi, Note, Fine turno. Gli `id` non vanno duplicati: il dock resta nel DOM. I bottoncini hanno gli stessi `data-action` del dock (`dock-attack`, `dock-heal`, …) e la delega dei clic di `app.js` (riga ~445) si estende a `#action-bar`. Dadi e Note sono bottoni con id nuovi che chiamano gli stessi `CombatChrome.set`.

  Indicatori sul riquadro: segnalino del costo in alto a sinistra, livello romano in alto a destra, usi/quantità in basso a destra, iniziali della riserva in basso, stato spento (`opacity` + `grayscale`). ≤760px: una sola fila di linguette a sinistra con le icone `sword`/`spellbook`/`potion`… di `icons.js`, `aria-pressed`; "Tutto" mostra i gruppi in ordine.

  Riquadro descrittivo: un solo `#ab-tip`, riempito via `textContent`, posizionato sopra l'icona (sotto se non c'è spazio). Appare dopo 250 ms di passaggio, con il focus da tastiera, o con un tocco prolungato di 400 ms su telefono; il tocco breve conta come clic. Si nasconde con `hideTip()` all'inizio di ogni `render`, solo se l'icona sotto non esiste più.

  Delegazione dei clic sul contenitore (`data-key`). Il `render` rifà l'`innerHTML` del contenitore: la barra non ha campi di testo, quindi `captureFocusState` non serve, ma va conservato il focus da tastiera sul `data-key` attivo.

  Il primo `render` chiama `preloadActionIcons()` e `preloadSpellData()`; finché le icone non ci sono, i riquadri mostrano la riserva di `icons.js` (`sword`, `scroll`, `potion`, `star`).
- [ ] **Step 3:** L'interruttore del menu passa la preferenza da accesa a spenta, salva e chiama `CombatChrome.apply()` e `_renderMyDock()`. CSS: `#view-combat[data-action-bar="on"] #my-dock { display:none }` e viceversa. Il master non vede la barra in questa tappa: per lui resta sempre il dock.
- [ ] **Step 4:** Eseguire `test/run.sh`. Atteso: tutto `✓`. Poi verifica a mano con `python3 -m http.server`, un giocatore con scheda in sessione, tema chiaro e notte, finestra larga e 390px:
  - la barra c'è, i riquadri compaiono, le linguette filtrano, l'interruttore ripristina il dock di oggi;
  - un secondo client che muove un segnalino non fa sparire il riquadro descrittivo e non sposta il focus.

  Screenshot all'utente (`SendUserFile`).
- [ ] **Step 5: Commit** `feat(barra): barra azioni a icone su desktop e telefono, riquadro descrittivo, interruttore nel menu`

### Task 8: Clic sulle icone

**Files:**
- Create: `src/views/actionBar.js`: `activate(item)`, `toggleTurnFromBar(which)`.
- Modify:
  - `src/ui/UI.js`: `openDockActionModal(mode, myId, combatants, callbacks, preset)` con `preset = {text, targets: string[], slotLevel, spent: {cost, attack}, itemId, featureId, statLabel, docked: boolean}`; `isDockActionOpen()`; `toggleDockTarget(id)`. Con `docked: true` la finestra si apre senza velo che blocca la mappa: classe `.is-docked`, posizione sopra la barra, `pointer-events` solo sulla finestra; un clic fuori non la chiude, Esc e Annulla sì.
  - `src/views/sheet.js`: `onApplyToTargets` riceve anche `{spent, itemId, featureId, statLabel}`. Alla conferma: slot (come oggi); quantità dell'oggetto −1 con una transazione relativa nuova, `CharacterSheet.useItem(id, delta)`; uso della capacità −1 su `classStats` con l'etichetta, `CharacterSheet.useStat(label, delta)`; segnalino con `Combatant.setTurnUse(myId, r => spendTurn(r, spent.cost, …))`. Tutto finisce in `rememberHpAction`.
  - `src/views/core.js`: `undoLastHpAction` restituisce quantità, uso e segnalino (`undoTurn`).
  - `src/logic/grid.js`: in `selectToken` e nel clic dell'iniziativa, se `UI.isDockActionOpen()` si chiama `UI.toggleDockTarget(id)` al posto della selezione. Piazzamento dell'area con misura fissa: `state.templatePreset = {meters}`, passato a `GridUI.renderGrid` che usa `meters` al posto della distanza del mouse (cono e linea mirano ancora col secondo clic). Dopo il piazzamento, se c'era `state.pendingAreaAction`, si apre la finestra Attacca con i bersagli dati da `GridUI.combatantsInArea(area, gridPos, combatants, cols, rows) -> string[]` (estratta dal ciclo `areaHits` di `renderGrid`, che poi la usa).
  - `src/ui/GridUI.js`: export di `combatantsInArea`; parametro `templatePreset`.
  - `src/data/CharacterSheet.js`: `useItem`, `useStat`, entrambe transazioni relative che si annullano se la voce non c'è, quantità mai sotto 0; `updateClassFeature`/`updateInventoryItem` passano da `set` a `update` dei soli campi passati (non perdono `level` e `bar`).
  - `src/utils/state.js`: `templatePreset`, `pendingAreaAction`, da azzerare in `exitToHome`.
- Test: `test/actionBar.html` (logica pura di `activatePlan`, sotto), `test/combatChrome.html` (`toolTransition` azzera `templatePreset` e `pendingAreaAction` uscendo da `area`).

**Interfaces:**
- Consumes: `Item`/`Act` (Task 5), `spendTurn`/`undoTurn` (Task 6), `onActivate` (Task 7).
- Produces: `activatePlan(item) -> {open: 'damage'|'heal'|'area'|'confirm'|'declare', preset}`: funzione pura in `actionBar.js` che decide; `src/views/actionBar.js` la esegue.

- [ ] **Step 1: Test che fallisce** (`activatePlan` in `test/actionBar.html`):
  - Spada lunga → `{open:'damage', preset:{text:'Spada lunga', spent:{cost:'action', attack:true}, docked:true}}`;
  - Cura ferite → `open:'heal'` con `slotLevel` 1;
  - Palla di fuoco → `open:'area'` con `area {tool:'circle', meters:6}`;
  - Scudo → `open:'confirm'` con `spent.cost` `'reaction'`;
  - Passo velato → `open:'confirm'` con `moveAfter: true`;
  - Pozione → `open:'heal'` con `itemId`;
  - Scatto → `open:'declare'`;
  - un'icona spenta dà lo stesso piano, con `slotLevel: null`.
- [ ] **Step 2:** Eseguire `test/run.sh actionBar.html`. Atteso: FAIL.
- [ ] **Step 3:** Implementare `activatePlan` e `activate`:
  - `confirm` usa `askConfirm({title: 'Lancia Scudo', text: 'Slot di livello I', confirmLabel: 'Lancia'})`. Alla conferma: slot, segnalino, uso della capacità, voce nel diario con `session.addLogEvent` (`"Elora lancia Scudo (slot I)"`); con `moveAfter` poi `CombatChrome.set({tool:'move'})` e selezione del proprio segnalino.
  - `declare` usa `combatantManager.setAction(myId, nome)`, poi il diario, poi `spendTurn('action')`.
  - `area`: `state.pendingAreaAction = item`, `templatePreset`, `CombatChrome.set({tool:'area'})`, `toggleTemplatePlacement(tool)`.
  - Recuperare energie e le cure su sé stessi aprono `heal` con `targets: [myId]`.
- [ ] **Step 4:** Eseguire `test/run.sh`. Atteso: tutto `✓`. Verifica a mano con due browser:
  - Spada lunga due volte: il segnalino passa a "1 di 2", poi si spegne;
  - Palla di fuoco: area piazzata, creature dentro già spuntate, danno applicato, slot III −1;
  - "Annulla": tornano HP, slot e segnalino;
  - clic su un segnalino con la finestra aperta: lo spunta e non lo muove;
  - Pozione: quantità −1, "Annulla" la restituisce;
  - Scudo: foglio di conferma, Reazione spenta;
  - Passo velato: dopo la conferma si è in "Muovi";
  - "Fine turno": i segnalini del personaggio successivo sono pieni.
- [ ] **Step 5: Commit** `feat(barra): ogni icona apre l'azione vera, area dagli incantesimi, consumo alla conferma`

### Task 9: "Nella barra" a mano e icona degli incantesimi aggiunti

**Files:**
- Create: `src/ui/IconPicker.js`: `pickIcon({current}) -> Promise<string|null>`. Foglio con ricerca (`openSheet`) sulle chiavi non-incantesimo di `data/action-icons.json` più le `sch-*`; griglia di riquadri, nessun testo libero salvato.
- Modify:
  - `src/ui/SheetUI.js` (`renderClassFeatures`, `renderInventory`): sulle righe non riconosciute dal catalogo, un bottoncino `data-icon` "barra" con `aria-pressed`; sulle righe riconosciute, un segno "nella barra" in sola lettura.
  - `src/views/sheet.js`: il bottone apre un foglio con costo (Azione/Bonus/Reazione/nessuno), icona (`pickIcon`) e, solo per le capacità, la risorsa (scelta tra le etichette di `classStats`). Salva con `CharacterSheet.setBarConfig(path, cfg | null)` su `classFeatures/{id}/bar` o `inventory/{id}/bar`.
  - `src/logic/actionBar.js` (`buildBar` legge `bar`, validato: `cost` tra i quattro valori, `icon` che deve esistere).
  - `src/logic/spellBook.js` (`sanitizeCustomSpell` accetta `icon` con `/^[a-z0-9-]{1,40}$/`); `src/ui/SpellFormUI.js` (campo icona con `pickIcon`).
  - `src/logic/sheetImport.js` (`importSummary`: una nota "Le impostazioni della barra azioni di capacità e oggetti si perdono" se la scheda attuale ne ha).
- Test: `test/actionBar.html` (`bar` valido o non valido), `test/spellBook.html` (`icon` accettata o scartata), `test/sheetImport.html` (presenza della nota).

- [ ] **Step 1:** Scrivere i test che falliscono:
  - una capacità "Furia del drago" con `bar:{cost:'bonus', icon:'rage'}` compare con costo `bonus`;
  - con `bar:{cost:'boh', icon:'<script>'}` è assente;
  - `sanitizeCustomSpell(id, {…, icon:'fireball'}).icon === 'fireball'`, mentre `icon: 'a b'` diventa `undefined`;
  - `importSummary` ha la nota solo se la scheda attuale contiene un `bar`.
- [ ] **Step 2:** Eseguire i test. Atteso: FAIL.
- [ ] **Step 3:** Implementare.
- [ ] **Step 4:** Eseguire `test/run.sh`. Atteso: `✓`. A mano:
  - si segna "Furia del drago" e compare nella barra;
  - la si modifica (nome) e l'impostazione resta (verifica del cambio da `set` a `update`);
  - si aggiunge un incantesimo homebrew con un'icona e poi uno senza (iniziali).
- [ ] **Step 5: Commit** `feat(barra): capacità e oggetti nella barra a mano, icona degli incantesimi aggiunti`

### Task 10: Documentazione e consegna

**Files:**
- Modify: `CLAUDE.md` (tabella file, modello dati: `turnUse`, `bar`, `area`, `icon`; nuova sezione "Barra azioni" con invarianti, sotto "Combat tracker"; stato implementazione); `sw.js` (alzare `CACHE` se il service worker mette in cache i file nuovi); memoria di progetto (`project_dnd_tracker.md`: tappa 1 fatta, tappe 2–3 da fare).

- [ ] **Step 1:** Aggiornare i documenti.
- [ ] **Step 2:** Eseguire `test/run.sh`. Atteso: tutto `✓`.
- [ ] **Step 3:** `grep` delle emoji (deve dare 0 fuori dai commenti) e dei colori letterali nei CSS nuovi (solo variabili).
- [ ] **Step 4: Commit** `docs: barra azioni stile BG3, tappa 1`
- [ ] **Step 5:** Screenshot finali (desktop chiaro e notte, telefono) all'utente. Merge e push **solo dopo il suo ok**.
