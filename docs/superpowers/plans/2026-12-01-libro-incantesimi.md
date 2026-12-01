# Libro degli incantesimi — Implementation Plan

> **Nota:** dove questo piano contraddice l'"Emendamento" della spec (`docs/superpowers/specs/2026-12-01-libro-incantesimi-design.md`) — in particolare "nessun dato nuovo sotto `sessions/{code}`", `spellbook/{uid}/custom` e il testo del Task 4 — valgono l'Emendamento e il Task 7 (incantesimi aggiunti in `sessions/{code}/customSpells`).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un Libro degli incantesimi 2024 (SRD 5.2.1, IT/EN) in finestra sopra la schermata corrente, con filtri, raggruppamenti, preferiti per personaggio, incantesimi personali per utente e collegamento con la scheda.

**Architecture:**
- I dati sono un JSON bilingue statico (`data/spells-2024.json`), generato una volta da uno script Python e caricato in modo lazy.
- La logica pura (filtri, gruppi, abbinamento con la scheda, sanificazione) sta in `src/logic/spellBook.js` ed è testata in pagina.
- La UI (`src/ui/SpellBookUI.js`) è una finestra `veil` figlia di `<body>`, aperta dal menu, dal dock e dalla scheda. Non viene mai ridisegnata dal listener di sessione.
- I preferiti stanno sulla scheda del personaggio; gli incantesimi personali in `spellbook/{uid}/custom`.

**Tech Stack:**
- Sito: HTML + CSS + moduli ES6 senza bundler, Firebase Realtime Database (SDK 10.12.0 da gstatic), test in pagina con `test/run.sh`.
- Script dati: Python 3 + `pypdf`, in un venv nella scratchpad, mai nel repo.

**Spec:** `docs/superpowers/specs/2026-12-01-libro-incantesimi-design.md`

## Global Constraints

- Nessuna emoji: solo `icon('nome')` da `src/ui/icons.js`. Ogni bottone solo-icona ha `aria-label` e `title`.
- Nei CSS e negli stili scritti dal JS solo variabili `--c-*` e `--f-*`. Unica eccezione sono i colori delle scuole, che sono un dato (`SCHOOLS` in `spellBook.js`).
- Testo dai dati o da Firebase sempre via `escapeHtml` o `textContent`; nessun HTML grezzo.
- Mai `confirm()`, `prompt()` o `alert()`: si usano `askConfirm` e `openSheet` di `src/ui/dialogs.js`.
- Ogni `onValue` restituisce un unsubscriber, da conservare e staccare.
- Nessun dato nuovo sotto `sessions/{code}`.
- Lingua predefinita **italiano**; interruttore IT/EN.
- Pubblicare solo i 339 incantesimi del SRD 5.2.1 (CC-BY-4.0), con attribuzione in `CREDITS.md` e nel piede del libro.
- I testi dell'interfaccia sono in italiano, nel tono del sito ("Manuale").
- Il PDF e il venv dello script vanno nella scratchpad, non si committano.

## Review Focus

1. **Snapshot concorrenti mentre il libro è aperto.** Un altro giocatore muove un token o tira i dadi: il libro non deve perdere ricerca, filtri, scroll né dettaglio aperto. Pinnato in Task 5, step 6, con la verifica a due client.
2. **Nomi della scheda sporchi o vecchi.** Esempi: `"Fireball "`, `"palla di fuoco"`, `"FIREBALL"`, nomi 2014 come `"Acid Arrow"` (coincide con il 2024), un nome homebrew `"Fulmine di Gino"`. I primi vanno riconosciuti; l'ultimo va ignorato senza errori. Pinnato in Task 2 (`sheetSpellIndex`).
3. **Ricerca con accenti e apostrofi.** `"dardo incantato"` trova "Dardo Incantato", `"mordenkainen"` trova "Spada di Mordenkainen", e `"palla"` in modalità EN trova comunque Fireball tramite il nome IT. Con zero risultati compare uno stato vuoto con "Azzera filtri". Pinnato in Task 2 (`normalize`, `filterSpells`) e Task 5.
4. **Incantesimo personale malformato da Firebase.** Esempi: `level: "abc"`, scuola inesistente, nomi mancanti in entrambe le lingue, `desc` di 50 000 caratteri, `<img onerror>` nel nome. Il record va scartato o tagliato e mai eseguito. Pinnato in Task 2 (`sanitizeCustomSpell`, `formatDesc`).
5. **Doppio clic su "Aggiungi alla scheda".** Non deve creare due voci: il bottone si disabilita durante la scrittura e l'operazione ricontrolla `sheetSpellIndex`. Senza personaggio attivo il bottone non c'è. Pinnato in Task 6.

---

### Task 1: Dati bilingue — script e JSON

**Files:**
- Create: `scripts/build-spells.py`
- Create: `scripts/spell-names-it-en.json` (override `{ "<chiave en>": "<nome it>" }`; parte come `{}`)
- Create: `data/spells-2024.json` (generato)
- Modify: `CREDITS.md` (sezione "Incantesimi")

**Interfaces:**
- Produces: `data/spells-2024.json` = `{ "source": "SRD 5.2.1", "license": "CC-BY-4.0", "spells": Spell[] }`. Un record `Spell` ha questa forma:
  ```
  { key: "srd-2024_fireball", level: 0..9, school: "evocation", classes: ["sorcerer","wizard"],
    castType: "action"|"bonus"|"reaction"|"minute"|"hour"|"other", ritual: bool, concentration: bool,
    components: {v,s,m: bool}, attack: bool, save: "dex"|…|null, damageTypes: ["fire"],
    en: { name, castingTime, range, duration, material, desc, higher },
    it: { name, castingTime, range, duration, material, desc, higher } }
  ```
  - `school` è una chiave inglese tra: abjuration, conjuration, divination, enchantment, evocation, illusion, necromancy, transmutation.
  - `classes` sono chiavi inglesi minuscole.
  - `desc` e `higher` sono testo con `\n\n` tra i paragrafi, `**grassetto**`, righe `- ` per gli elenchi e tabelle markdown con `|`. `higher` vale `""` se manca.

- [ ] **Step 1: Ambiente e sorgenti (scratchpad)**
  - Creare il venv e installare `pypdf`: `python3 -m venv $SCRATCH/venv && $SCRATCH/venv/bin/pip install pypdf`.
  - Scaricare il PDF italiano in `$SCRATCH/srd/`: `curl -L -o $SCRATCH/srd/IT_SRD.pdf https://media.dndbeyond.com/compendium-images/srd/5.2/IT_SRD_CC_v5.2.1.pdf`.
  - `$SCRATCH` è la scratchpad della sessione.

- [ ] **Step 2: Ispezionare il testo del PDF prima di scrivere il parser**
  - Estrarre con `pypdf` le pagine del capitolo incantesimi.
  - Annotare il formato reale di: testata (nome, riga livello/scuola/classi), campi (Tempo di lancio, Gittata, Componenti, Durata), sezioni "Con uno slot di livello superiore" e "Potenziamento del trucchetto", piè di pagina ("NNN System Reference Document 5.2.1") e sillabazione a fine riga.
  - I nomi esatti dei campi italiani vanno presi da qui, non indovinati.

- [ ] **Step 3: Implementare `scripts/build-spells.py`** con uso `$SCRATCH/venv/bin/python scripts/build-spells.py <pdf-it> > report`. Scrive `data/spells-2024.json`.
  - **EN**:
    - paginare `https://api.open5e.com/v2/spells/?document__key=srd-2024&format=json&limit=100` seguendo `next`;
    - `casting_time` si mappa su `castType` (`"1minute"`→`minute`, `"bonus_action"`→`bonus`, …; un valore non mappato fa fallire lo script);
    - `range_text`, `duration`, `material_specified`, `desc`, `higher_level`;
    - `school.key`, `classes[].key` ridotto a nome classe minuscolo;
    - `saving_throw_ability`, `attack_roll`, `damage_types`.
  - **IT**:
    - si segmenta per testata e si tolgono piè di pagina e numeri di pagina;
    - si ricongiungono le parole sillabate (`-\n` + minuscola) e si uniscono le righe dentro un paragrafo;
    - si portano elenchi e tabelle nello stesso markup dell'EN.
  - **Abbinamento IT→EN**, da applicare in quest'ordine:
    1. override da `spell-names-it-en.json`;
    2. firma unica `(level, school, sorted(classes), v,s,m, ritual, concentration)`;
    3. a parità di firma, multiinsieme delle espressioni di dadi (`\d+d\d+`) in `desc`+`higher`.
  - **Uscita con codice ≠ 0** se gli abbinati non sono esattamente 339 o se un IT resta senza coppia. Il report elenca i non abbinati con le firme candidate.
  - **Report "sospetti"** (non bloccante): `desc` vuota, `desc` che inizia con parole di durata ("fino a", "ore", "minuti"), parentesi sbilanciate, residui di "System Reference Document", `damage` duplicati.

- [ ] **Step 4: Eseguire, completare gli override, rieseguire finché passa**
  - Run: `$SCRATCH/venv/bin/python scripts/build-spells.py $SCRATCH/srd/IT_SRD.pdf`
  - Expected: `339 abbinati, 0 non abbinati` ed elenco dei sospetti vuoto, oppure ogni sospetto controllato a mano e risolto nel parser.

- [ ] **Step 5: Revisione a campione** di 20 incantesimi, confrontando JSON e PDF in entrambe le lingue.
  - Includere: Fireball, Magic Missile, Wish, Prestidigitation, Counterspell, Polymorph, Mordenkainen's Sword, Teleport (ha una tabella), Animate Objects (tabella), Alarm (rituale, `1minute`), Guidance (trucchetto, concentrazione), più 9 a caso.
  - Correggere il parser, non il JSON a mano.

- [ ] **Step 6: `CREDITS.md`** — sezione "Incantesimi" con:
  - fonte: SRD 5.2.1 EN e IT di Wizards of the Coast, CC-BY-4.0, con link `https://creativecommons.org/licenses/by/4.0/`;
  - testo di attribuzione copiato dalla pagina legale del PDF;
  - nota che i dati inglesi sono passati da open5e.

- [ ] **Step 7: Commit**
  ```bash
  git add scripts/build-spells.py scripts/spell-names-it-en.json data/spells-2024.json CREDITS.md
  git commit -m "feat(incantesimi): dati SRD 5.2.1 bilingui IT/EN (339) e script di generazione"
  ```

---

### Task 2: Logica pura `spellBook.js`

**Files:**
- Create: `src/logic/spellBook.js`
- Test: `test/spellBook.html` (stesso scheletro di `test/sceneView.html`: `check(label, got, want)` e `#summary`)

**Interfaces:**
- Consumes: la forma `Spell` di Task 1.
- Produces:
  - **Etichette e dati**:
    - `SCHOOLS: { [key]: { it, en, color } }`. Etichette IT: abjuration→"Abiurazione", conjuration→"Evocazione", divination→"Divinazione", enchantment→"Ammaliamento", evocation→"Invocazione", illusion→"Illusione", necromancy→"Necromanzia", transmutation→"Trasmutazione". Colori sobri a tono medio, leggibili su carta chiara e su notte.
    - `CLASSES: { [key]: { it, en } }`, con le classi presenti nel JSON (bard→"Bardo", cleric→"Chierico", druid→"Druido", paladin→"Paladino", ranger→"Ranger", sorcerer→"Stregone", warlock→"Warlock", wizard→"Mago").
    - `CAST_TYPES: { action, bonus, reaction, minute, hour, other }`, ciascuno con `{ it, en }`. Etichette IT: "Azione", "Azione bonus", "Reazione", "1 minuto", "1 ora o più", "Altro".
  - **Funzioni di formato**:
    - `levelLabel(level, lang) -> string`: 0 → "Trucchetto" / "Cantrip"; poi "1° livello" / "Level 1".
    - `normalize(s) -> string`: minuscole, senza diacritici (NFD + rimozione dei combinanti), apostrofi tipografici resi `'`, spazi compressi, trim.
    - `spellName(spell, lang) -> string` e `otherName(spell, lang) -> string|null`, che è `null` se coincide con il nome principale.
  - **Filtri e gruppi**:
    - `filterSpells(spells, f, ctx) -> Spell[]`.
      - `f = { q, classes:Set, levels:Set, schools:Set, castTypes:Set, conc:bool, ritual:bool, onSheet:bool, favorites:bool, custom:bool }`.
      - `ctx = { onSheetKeys:Set, favoriteKeys:Set }`.
      - OR dentro un insieme, AND tra filtri. Un insieme vuoto o un flag `false` non filtra.
      - `q` si confronta con `normalize` dei nomi IT **e** EN.
    - `facetCounts(spells, f, ctx) -> { classes:{}, levels:{}, schools:{}, castTypes:{} }`: per ciascun gruppo conta sui risultati dei **filtri degli altri gruppi** (faccette classiche).
    - `groupSpells(list, by, lang) -> [{ id, label, spells }]`.
      - `by ∈ level|school|class|none`.
      - I gruppi sono ordinati per livello, oppure per etichetta localizzata con `localeCompare(lang)`.
      - Nei gruppi gli incantesimi sono ordinati per `spellName(…, lang)` con `localeCompare`.
      - Con `class` un incantesimo compare in ogni classe che lo ha; `none` produce un solo gruppo con `label` vuota.
  - **Scheda e personali**:
    - `sheetSpellIndex(sheetData, spells) -> Map<spellKey, { level, id|null }>`.
      - `cantrips/{id}: "nome"` vale livello 0; `spells/{lvl}/{id}: { name }`.
      - Abbinamento per `normalize(name)` contro i nomi IT ed EN. I nomi non riconosciuti vengono ignorati.
    - `sanitizeCustomSpell(id, raw) -> Spell|null`.
      - `key = "custom_" + id`, `custom: true`.
      - `level` intero 0–9, `school` in `SCHOOLS`, classi filtrate su `CLASSES`, `castType` in `CAST_TYPES` (altrimenti `other`), booleani forzati.
      - Ogni stringa è tagliata: nome 80, campi brevi 120, `desc`/`higher` 8000.
      - `null` se manca un nome in entrambe le lingue o se il livello o la scuola non sono validi.
    - `textFor(spell, lang) -> { lang: 'it'|'en', fallback: bool }`: la lingua da cui prendere il testo. Usa l'altra lingua se la `desc` della lingua attiva è vuota.
  - **Testo**:
    - `formatDesc(text) -> string` (HTML).
      - Si fa prima `escapeHtml` su tutto, poi: paragrafi `<p>`, `**x**` → `<strong>`, blocchi di righe `- ` → `<ul><li>`, blocchi di righe `|…|` → `<table>`, con la riga `|---|` scartata e la prima riga resa `<th>`.

- [ ] **Step 1: Scrivere i test** in `test/spellBook.html`, su un piccolo fixture inline di 5 incantesimi.
  - Fixture: Fireball (3, evocation, sorcerer+wizard, IT "Palla di Fuoco"), Magic Missile (1), Guidance (0, divination, concentration), Alarm (1, abjuration, ritual, minute), Mordenkainen's Sword (7, IT "Spada di Mordenkainen").
  - Assert, con `check(label, got, want)`:
    - **normalize**:
      - `normalize("  Spada di MORDENKÀINEN ")` vale `"spada di mordenkainen"`;
      - `normalize("Mordenkainen’s")` vale `"mordenkainen's"`.
    - **filterSpells**:
      - `filterSpells(fx, {q:'palla'}, ctx)` trova Fireball, anche quando la lingua attiva è EN;
      - `{levels:{1}, schools:{abjuration}}` trova solo Alarm;
      - `{levels:{0,1}}` trova Guidance, Magic Missile e Alarm;
      - `{conc:true}` trova solo Guidance;
      - `{favorites:true}` con `favoriteKeys={fireball}` trova solo Fireball;
      - `{q:'zzz'}` restituisce `[]`.
    - **facetCounts**: con `levels:{1}` attivo, `facetCounts(...).levels` conta ancora tutti i livelli (0:1, 1:2, 3:1, 7:1), mentre `.schools` conta solo fra quelli di livello 1.
    - **groupSpells**:
      - per `level` gli id dei gruppi sono `[0,1,3,7]` e la prima etichetta IT è "Trucchetto";
      - per `class`, Fireball compare sotto Stregone e sotto Mago;
      - per `school` in IT, "Abiurazione" precede "Divinazione".
    - **sheetSpellIndex**:
      - `{cantrips:{a:'guidance'}, spells:{3:{x:{name:'Fireball '}}, 1:{y:{name:'Fulmine di Gino'}}}}` dà una Map con Guidance→{level:0} e Fireball→{level:3}, size 2;
      - `"palla di fuoco"` al livello 3 viene riconosciuto.
    - **sanitizeCustomSpell**:
      - `('p1', {level:'abc', school:'evocation', it:{name:'X'}})` vale `null`;
      - `('p1', {level:2, school:'nope', it:{name:'X'}})` vale `null`;
      - `('p1', {level:2, school:'evocation'})` (senza nomi) vale `null`;
      - `('p1', {level:2, school:'evocation', classes:{wizard:true, hacker:true}, it:{name:'<b>X</b>', desc:'a'.repeat(9000)}})` ha `key` `'custom_p1'`, `classes` `['wizard']`, `it.desc.length` 8000 e il nome **non** escapato (l'escape si fa nel rendering).
    - **formatDesc**:
      - `formatDesc('<img src=x onerror=alert(1)>')` non contiene `<img`;
      - `formatDesc('A **b**\n\nC')` vale `'<p>A <strong>b</strong></p><p>C</p>'`;
      - una tabella di 2 righe più il separatore produce un `<th>` e un `<td>` per colonna.
    - **levelLabel e textFor**:
      - `levelLabel(0,'it')` vale `"Trucchetto"` e `levelLabel(3,'en')` vale `"Level 3"`;
      - `textFor` su un personale con solo `en.desc`, in IT, dà `{lang:'en', fallback:true}`.

- [ ] **Step 2: Verificare che fallisca**
  - Run: `test/run.sh spellBook.html`
  - Expected: `NESSUN RISULTATO` oppure `✗ modulo non caricato`.

- [ ] **Step 3: Implementare `src/logic/spellBook.js`** con le firme esatte del blocco Interfaces. Il modulo è puro: niente DOM e niente Firebase.

- [ ] **Step 4: Eseguire i test**
  - Run: `test/run.sh spellBook.html`
  - Expected: summary che inizia con `✓`.
  - Aggiungere poi un check sul JSON reale: `fetch('../data/spells-2024.json')` deve dare 339 record, ognuno con `school` in `SCHOOLS`, classi in `CLASSES` e nomi IT ed EN non vuoti.

- [ ] **Step 5: Commit** di `src/logic/spellBook.js` e `test/spellBook.html`, con messaggio `feat(incantesimi): logica pura del libro (filtri, gruppi, scheda, sanificazione) con test`.

---

### Task 3: Icone nuove

**Files:**
- Modify: `src/ui/icons.js` (`SOLID`, `LINE`)
- Modify: `CREDITS.md` (tabella icone)
- Test: `test/icons.html` (controllare che iteri `ICON_NAMES`; se non lo fa, aggiungere i nomi nuovi)

**Interfaces:**
- Produces:
  - `icon(name)` per gli 8 nomi `sch-abjuration`, `sch-conjuration`, `sch-divination`, `sch-enchantment`, `sch-evocation`, `sch-illusion`, `sch-necromancy`, `sch-transmutation`;
  - `icon(name)` anche per `concentration`, `ritual`, `search`, `filter`, `star-outline`;
  - `SCHOOL_ICON = key => 'sch-' + key`, una convenzione e non una funzione esportata.

- [ ] **Step 1: Verificare su game-icons.net i candidati della spec**: magic-shield, magic-portal, crystal-ball, hypnotize, fire-ray, domino-mask, raise-zombie, cauldron, meditation, pentacle.
  - Per ciascuno: esistenza, autore, e se in tinta unita a 18px si legge accanto a `spellbook` e `scroll`.
  - Se un candidato non esiste o non si legge, scegliere l'alternativa più vicina dello stesso autore e annotarla.

- [ ] **Step 2: Aggiungere i tracciati a `SOLID`** come le icone esistenti: solo il `d` dell'icona, scartando lo sfondo `M0 0h512v512H0z`.

- [ ] **Step 3: Aggiungere a `LINE`**, nello stile a tratto su griglia 512:
  - `search`: il cerchio e il manico di `zoom-in`, senza il più;
  - `filter`: un imbuto;
  - `star-outline`: il contorno della stella, che deve coincidere visivamente con `star`.

- [ ] **Step 4: Aggiornare `CREDITS.md`**, una riga per ogni icona a tema.

- [ ] **Step 5: Verificare**
  - Run: `test/run.sh icons.html`, con summary `✓`.
  - Aprire `test/icons.html` nel browser in tema chiaro e notte e confrontare le nuove con le esistenti.
  - Run: `grep -nP '[\x{1F300}-\x{1FAFF}\x{2600}-\x{27BF}]' -r src styles index.html`, che deve restituire 0 righe fuori dai commenti.

- [ ] **Step 6: Commit**, con messaggio `feat(icone): scuole di magia, concentrazione, rituale, ricerca, filtro, stella vuota`.

---

### Task 4: Dati utente — preferiti per personaggio e incantesimi personali

**Files:**
- Modify: `src/data/CharacterSheet.js` (metodo nuovo)
- Create: `src/data/SpellBookStore.js`
- Modify: `src/utils/state.js` (`_spellbookUnsub: null`, `customSpells: {}`)
- Modify: `src/views/core.js` (`exitToHome`: stacca e azzera)
- Modify: `src/views/sheet.js`: controllare che `populateSheet` e `bindSheetEvents` ignorino `spellFavorites`. Oggi lavorano su `data-path`, quindi non serve nulla se nessun input ha quel path.

**Interfaces:**
- Produces:
  - `CharacterSheet#toggleSpellFavorite(key: string): Promise<void>`: `runTransaction` su `spellFavorites/{key}`, con `cur => cur ? null : true`. `null` rimuove la voce, così il nodo non si riempie di `false`.
  - `class SpellBookStore` con questi metodi:
    - `constructor(db, uid)`;
    - `listen(cb: (customMap: object|null) => void): () => void`: `onValue` su `spellbook/{uid}/custom`;
    - `saveCustom(id: string|null, data: object): Promise<string>`: `push` se `id` è null, altrimenti `set`; aggiunge `updatedAt: serverTimestamp()` e restituisce l'id;
    - `removeCustom(id: string): Promise<void>`.
  - `state.customSpells`: la mappa grezza dell'ultimo snapshot. La UI la passa da `sanitizeCustomSpell`.

- [ ] **Step 1: Implementare i due moduli** con le firme qui sopra, nello stile di `CharacterSheet` (`_ref(path)`, import da gstatic 10.12.0).

- [ ] **Step 2: Gestire l'unsubscriber in `exitToHome`**: `state._spellbookUnsub?.(); state._spellbookUnsub = null; state.customSpells = {};`.

- [ ] **Step 3: Documentare la regola in `CLAUDE.md`**: aggiungere `spellbook/$uid` al blocco delle regole raccomandate e il nodo al "Modello dati Firebase":
  - `characters/.../spellFavorites/{key}: true`;
  - `spellbook/{uid}/custom/{id}`.

- [ ] **Step 4: Verificare a mano** in console del browser, con l'app servita e l'utente loggato:
  - `new SpellBookStore(state.db, state.myUid).saveCustom(null, {level:1, school:'evocation', it:{name:'Prova'}})` scrive il nodo;
  - `listen` lo riceve;
  - `removeCustom` lo toglie.
  - **Se la regola non c'è ancora in Console, la scrittura viene negata (`PERMISSION_DENIED`).** In quel caso fermarsi e chiedere all'utente di aggiungere la regola. Non aggirarla.

- [ ] **Step 5: Commit**, con messaggio `feat(incantesimi): preferiti per personaggio e store degli incantesimi personali`.

---

### Task 5: Finestra del libro — consultazione

**Files:**
- Create: `src/ui/SpellBookUI.js`
- Create: `styles/spellbook.css` (link in `<head>` di `index.html` dopo `dice.css`)
- Modify: `index.html`:
  - `#spellbook-modal` vuoto come figlio di `<body>`, accanto a `#scene-modal`, con `class="veil hidden" role="dialog" aria-modal="true" aria-labelledby="spellbook-title"`;
  - voce di menu `<button id="btn-open-spellbook" class="btn btn--ghost menu-item" data-icon="spellbook"><span class="lbl">Libro degli incantesimi</span></button>` nel gruppo "Sessione" di `#topbar-more`, dopo Diario eventi.
- Modify: `app.js` (handler di `#btn-open-spellbook` e listener `dnd:open-spell`)
- Modify: `src/ui/CombatChrome.js`: in testa al keydown Esc, `if (state.ui.spellbookOpen) return;` perché Esc lo gestisce il libro. Il clic su `#btn-open-spellbook` chiude il menu: c'è già la regola `#topbar-more button`.
- Modify: `src/utils/state.js` (`ui.spellbookOpen: false`, anche in `DEFAULT_UI` di `CombatChrome.js`)
- Modify: `src/views/core.js` (`exitToHome` chiama `SpellBookUI.close()`)

**Interfaces:**
- Consumes: Task 2 (tutto), Task 3 (icone), `state.customSpells` (Task 4).
- Produces:
  - `SpellBookUI.open({ spellKey?: string, from?: 'combat'|'sheet' }) => Promise<void>`: carica il JSON una volta (`new URL('../../data/spells-2024.json', import.meta.url)`, promise in cache), apre la finestra e, se c'è `spellKey`, mostra quel dettaglio;
  - `SpellBookUI.close() => void`;
  - `SpellBookUI.refreshMarks() => void`: aggiorna solo le classi di stelle e segni "sulla scheda". La userà Task 6;
  - `document` event `dnd:open-spell` con `detail: { key }`, che chiama `open({ spellKey })`.

- [ ] **Step 1: Struttura e apertura/chiusura**
  - Markup generato una volta alla prima apertura. Al posto di "Preferiti" c'è un segnaposto, che arriva in Task 6.
    - testata `.rule-double`: titolo con `icon('spellbook')`, campo di ricerca con `icon('search')`, interruttore IT/EN (due bottoni `aria-pressed`), chiudi `icon('close')`;
    - corpo a tre colonne: `.sb-filters`, `.sb-list`, `.sb-detail`;
    - piede con l'attribuzione: "Contiene materiale del System Reference Document 5.2.1 di Wizards of the Coast LLC, licenza CC-BY-4.0".
  - Si chiude con X, con Esc (se il focus non è in un campo di testo, Esc prima lo toglie dal campo) e con un clic sul velo (`e.target === modal`).
  - Imposta `state.ui.spellbookOpen` e restituisce il focus all'elemento che l'aveva aperto.
  - Focus intrappolato: Tab e Shift+Tab girano dentro la finestra.

- [ ] **Step 2: Filtri, raggruppamento e lista**
  - **Filtri**: chip `aria-pressed` per Classe, Livello, Scuola (con icona e colore), Tempo di lancio, Concentrazione e Rituale. Ogni chip mostra il conteggio da `facetCounts`; con conteggio 0 è attenuato ma resta cliccabile. Sotto ci sono "Raggruppa per" (Livello · Scuola · Classe · Nessuno) e "Azzera filtri".
  - **Lista**: intestazioni `.rule-head` per gruppo. Ogni riga è un `<button class="sb-row" data-key>` con icona della scuola nel colore `--sb-school` (variabile inline: è un dato), nome, sottotitolo con `otherName`, livello breve, tempo di lancio, icone `concentration`/`ritual` (con `title`) e, nel testo, il conteggio "N incantesimi".
  - **Stato vuoto**: "Nessun incantesimo corrisponde" con bottone "Azzera filtri".
  - **Errore di caricamento del JSON**: messaggio e bottone "Riprova".
  - La ricerca filtra a ogni `input`, con debounce di 120 ms.
  - Preferenze `{ lang, groupBy }` in `localStorage['dnd-spellbook']`, lette e scritte dentro try/catch. Default `{ lang:'it', groupBy:'level' }`.

- [ ] **Step 3: Dettaglio**
  - Contenuto:
    - nome, `otherName`;
    - riga "Invocazione di 3° livello · Stregone, Mago";
    - griglia di statistiche: Tempo di lancio, Gittata, Componenti (con materiale), Durata, Tiro salvezza o Attacco, Tipi di danno;
    - `formatDesc(desc)`;
    - sezione "Ai livelli superiori" / "Potenziamento del trucchetto" se `higher` c'è.
  - Gli incantesimi personali mostrano l'etichetta "testo in inglese/italiano" quando `textFor().fallback` è vero.
  - Il dettaglio aperto resta selezionato (`aria-current`) nella lista.

- [ ] **Step 4: Tastiera e telefono**
  - **Tastiera**: `/` porta il focus sulla ricerca; frecce su e giù tra le `.sb-row`; Invio apre il dettaglio.
  - **Telefono** (≤ 720px): una colonna sola.
    - I filtri vanno in un foglio aperto da "Filtri (n)", con `icon('filter')` e n = filtri attivi.
    - Il dettaglio sostituisce la lista e ha "Indietro" con `icon('back')`.
    - Margine laterale di 16px, nessuno scroll orizzontale.

- [ ] **Step 5: Stile** in `styles/spellbook.css`, solo con `--c-*`/`--f-*`:
  - riusa `.btn`, `.rule-head`, `.rule-double`, `.modal-frame`, `.veil`;
  - finestra quasi a tutto schermo: `inset: 24px` su desktop, `0` su telefono;
  - confronto visivo con `test/componenti.html`.

- [ ] **Step 6: Verifica nel browser** (Review Focus 1 e 3)
  - Servire con `python3 -m http.server` e controllare in Chrome:
    - il libro si apre dal menu;
    - filtri, gruppi e ricerca funzionano (`"dardo"`, `"mordenkainen"`, e `"palla"` in EN);
    - stato vuoto e Azzera filtri;
    - IT/EN e preferenze ricordate dopo il reload;
    - tema notte e larghezza 375px.
  - **Concorrenza**: con un secondo client (finestra in incognito) nella stessa sessione, l'altro client muove un token e tira i dadi mentre il primo ha ricerca, filtri e un dettaglio aperto. Al primo non deve cambiare nulla, scroll compreso.
  - Run: `test/run.sh`: tutte le pagine `✓`.

- [ ] **Step 7: Commit**, con messaggio `feat(incantesimi): finestra del Libro degli incantesimi con filtri, raggruppamenti e dettaglio`.

---

### Task 6: Scheda, preferiti e collegamenti

**Files:**
- Modify: `src/ui/SpellBookUI.js`
- Modify: `app.js` (il listener `dnd:sheet-changed` esistente, riga ~1573, chiama anche `SpellBookUI.refreshMarks()`)
- Modify: `src/ui/SheetUI.js` (`renderSpellsByLevel`: nomi riconosciuti come bottoni; link al libro in testa al pane)
- Modify: `index.html` (`#pane-spells`: bottone "Libro degli incantesimi" con `data-icon="spellbook"`)
- Modify: `src/ui/UI.js` (`renderSpellsPopover`: nomi riconosciuti come bottoni, più un bottone "Libro degli incantesimi" accanto a `#btn-spells-sheet`)
- Modify: `src/views/sheet.js` (i chiamanti di `renderSpellsByLevel` restano invariati; il JSON va passato già caricato o letto da `SpellBookUI.loaded()`)

**Interfaces:**
- Consumes:
  - `sheetSpellIndex` e `filterSpells` (Task 2), `toggleSpellFavorite` (Task 4), `open`/`refreshMarks` (Task 5);
  - `state.sheet`, `state.sheetData`, `state.myCurrentCharId`;
  - `sheetMatchesCombatant` (`src/logic/sheetView.js`);
  - i metodi esistenti `addCantrip`, `addSpell`, `removeCantrip`, `removeSpell`.
- Produces:
  - `SpellBookUI.loaded() => Spell[]|null`: i record SRD già caricati, `null` se non ancora;
  - `activeCharacter() => { sheet, data, name } | null`, interna al modulo.
    - Con `from === 'sheet'` vale `state.sheet` se esiste.
    - Con `from === 'combat'` vale `state.sheet` solo se `sheetMatchesCombatant({ combatantCharId: state.myCurrentCharId, sheetCharId: state.sheet?._charId })`.
    - Altrimenti vale `null`.

- [ ] **Step 1: "Aggiungi alla scheda"** (Review Focus 5)
  - Nel dettaglio, solo se `activeCharacter()` non è null.
  - Etichetta "Aggiungi alla scheda di {name}". Il nome scritto è `spellName(spell, lang)`, nella lingua attiva.
  - Trucchetto → `addCantrip(nome)`, altrimenti `addSpell(level, nome)`.
  - Il bottone si disabilita fino alla fine della scrittura e, prima di scrivere, ricontrolla `sheetSpellIndex(activeCharacter().data, …).has(key)`.
  - Se l'incantesimo è già sulla scheda, il bottone mostra "Sulla scheda" con `icon('check')` e un secondario "Togli dalla scheda": `askConfirm`, poi `removeCantrip(id)` / `removeSpell(level, id)` usando l'`id` dell'indice.
  - Filtro "Sulla mia scheda" (`f.onSheet`) tra i chip, solo con un personaggio attivo.

- [ ] **Step 2: Preferiti**
  - **Stella** su ogni riga e nel dettaglio: `icon('star')` se attiva, altrimenti `icon('star-outline')`, con `aria-pressed` e `aria-label` "Aggiungi ai preferiti" / "Togli dai preferiti". Al clic chiama `toggleSpellFavorite(key)`.
    - Il clic sulla stella della riga non apre il dettaglio.
  - **Interruttore in testata**: "Tutti" / "Preferiti di {name} (n)", che imposta `f.favorites`. In vista Preferiti restano ricerca, filtri e gruppi.
  - **Senza personaggio attivo**: stelle e filtro scheda sono nascosti. L'interruttore Preferiti mostra "Apri il libro dalla scheda di un personaggio per segnare i preferiti."
  - **`refreshMarks()`** aggiorna solo attributi e classi di stelle, segni e bottone del dettaglio, senza `innerHTML` della lista. Se è attivo un filtro che dipende dalla scheda (`onSheet`/`favorites`), ricalcola la lista conservando lo scroll.

- [ ] **Step 3: Dalla scheda e dal dock al libro**
  - In `renderSpellsByLevel` e `renderSpellsPopover`, un nome che `sheetSpellIndex` riconosce diventa `<button class="spell-link" data-spell-key>` con lo stesso aspetto del testo e il sottolineato al passaggio del mouse.
  - Il clic fa `dispatchEvent(new CustomEvent('dnd:open-spell', { detail: { key } }))`.
  - Finché il JSON non è caricato (`loaded() === null`) i nomi restano testo. Alla prima apertura della scheda o del dock si avvia il caricamento in background, poi `dnd:sheet-changed` li ridisegna.
  - Il bottone "Libro degli incantesimi" nella scheda apre con `from:'sheet'`, quello nel dock con `from:'combat'`.

- [ ] **Step 4: Verifica nel browser** come giocatore con una scheda collegata:
  - aggiungere un trucchetto e uno di 3° livello; un doppio clic veloce deve produrre una sola voce;
  - le voci compaiono nella scheda e, se preparate, nel dock;
  - il clic sul nome dalla scheda apre il dettaglio; togliere dalla scheda funziona;
  - segnare 3 preferiti su A, ricaricare e verificare che restino; aprire dal personaggio B e trovare i preferiti vuoti;
  - il master senza scheda non vede né stelle né "Aggiungi".
  - Run: `test/run.sh`: tutte le pagine `✓`.

- [ ] **Step 5: Commit**, con messaggio `feat(incantesimi): aggiungi alla scheda, preferiti per personaggio, nomi della scheda collegati al libro`.

---

### Task 7: Incantesimi aggiunti, condivisi nella sessione

> Sostituisce la versione per utente. Vedi l'"Emendamento" in fondo alla spec.

**Files:**
- Modify: `src/data/SpellBookStore.js`: punta alla sessione e perde `listen`
- Modify: `src/utils/state.js`, `src/views/core.js` (`exitToHome`): togliere `_spellbookUnsub`; `customSpells` resta, con reset in `exitToHome`
- Modify: `app.js`: nel listener di sessione, `state.customSpells = data.customSpells || {}` e, solo se il JSON è cambiato, `SpellBookUI.refreshCustom()`
- Modify: `src/ui/SpellBookUI.js`, `styles/spellbook.css`
- Modify: `CLAUDE.md`: togliere la regola `spellbook/$uid` e il nodo `spellbook/` dal modello dati; aggiungere `sessions/{code}/customSpells/{id}`

**Interfaces:**
- Consumes:
  - `sanitizeCustomSpell` e `textFor` (Task 2);
  - `askConfirm` (`src/ui/dialogs.js`);
  - `state.session` (il codice di sessione: verificare il campo in `src/utils/state.js` / `Session.js`);
  - `state.myUid`, e il nome del proprio combattente o personaggio per `createdByName`.
- Produces:
  - `class SpellBookStore { constructor(db, code); saveCustom(id|null, data, byName): Promise<string>; removeCustom(id): Promise<void> }` su `sessions/{code}/customSpells`. Un nuovo record riceve `createdByUid`/`createdByName`; ogni salvataggio aggiorna `updatedByName` e `updatedAt: serverTimestamp()`. `set` sostituisce il record, quindi i campi `createdBy*` vanno conservati nella modifica.
  - `SpellBookUI.refreshCustom() => void`: ricalcola l'elenco unito (SRD + personali sanificati) e ridisegna la lista conservando ricerca, filtri, scroll e dettaglio. Se il dettaglio aperto era un personale ora eliminato, torna alla lista.

- [ ] **Step 1: Store e collegamento alla sessione**
  - Riscrivere `SpellBookStore` come nelle Interfaces.
  - Togliere `_spellbookUnsub` da `state` e `exitToHome`.
  - Nel listener di sessione, confronto JSON con l'ultimo `customSpells` visto; chiamare `refreshCustom` solo se è diverso.
  - Aggiornare `CLAUDE.md` (modello dati, regole, nota "unica reazione del libro al listener di sessione").

- [ ] **Step 2: Modulo "Aggiungi incantesimo"**, come nella versione precedente, con queste differenze:
  - **Campi**: nome nella lingua attiva (obbligatorio) e nome nell'altra lingua (facoltativo); livello 0–9 e scuola come `<select>`; classi come chip; tempo di lancio con `<select>` di `CAST_TYPES` più un testo libero; rituale e concentrazione; gittata, componenti V/S/M, materiale, durata; descrizione e livelli superiori come `<textarea maxlength=8000>`.
  - **Avviso**: "Lo vedranno i giocatori di questa sessione."
  - **Salva** è disabilitato durante la scrittura e poi apre il dettaglio del nuovo incantesimo. **Annulla** non scrive nulla.
  - **Fuori sessione** (nessun `state.session`): il bottone apre solo il messaggio "Gli incantesimi aggiunti si condividono con la sessione: entra in una sessione per aggiungerne."

- [ ] **Step 3: Nella lista e nel dettaglio**
  - Nella lista: icona `quill` con `title` "Aggiunto da {createdByName}" e filtro "Aggiunti" (`f.custom`).
  - Nel dettaglio:
    - riga "Aggiunto da X · modificato da Y";
    - "Modifica" per chiunque sia nella sessione;
    - "Elimina" con `askConfirm({ danger:true, text:'Sparirà per tutti i giocatori della sessione.' })`.
  - Se manca il testo nella lingua attiva, etichetta "testo in inglese" o "testo in italiano" (`textFor`).

- [ ] **Step 4: Verifica**
  - Dove possibile, con una pagina di prova o con due client nel browser:
    - creare un incantesimo da A e vederlo comparire da B senza riaprire il libro;
    - mentre B ha ricerca e scroll aperti, A ne aggiunge un altro: B non perde nulla;
    - B lo modifica e A vede la modifica;
    - A lo elimina mentre B ha il dettaglio aperto: B torna alla lista;
    - fuori sessione compare il messaggio.
  - Run: `test/run.sh`, tutte `✓`.

- [ ] **Step 5: Commit**, messaggio `feat(incantesimi): incantesimi aggiunti condivisi nella sessione (crea, modifica, elimina)`.

---

### Task 7b: Cornice "libro aperto"

> Richiesta dell'utente durante l'esecuzione: la finestra deve sembrare un libro aperto.

**Files:**
- Modify: `styles/spellbook.css`
- Modify: `styles/base.css`: nuove variabili in `:root` **e** nel tema notte
- Modify: `src/ui/SpellBookUI.js`: solo il markup statico della finestra e il toggle dei filtri; la logica resta invariata

**Interfaces:**
- Consumes: la finestra delle Task 5–7.
- Produces: solo aspetto. Gli id, le classi usate dal JS e `data-*` esistenti non cambiano.

**Decisioni:**
- **Copertina**: cornice in cuoio con angoli leggermente arrotondati e un filetto oro (`--c-gold`) inciso a qualche pixel dal bordo.
  - Nuove variabili: `--c-binding` (cuoio) e `--c-binding-edge` (bordo e ombra del cuoio), definite in `:root` e nel tema notte di `base.css`.
  - Nessun colore letterale in `spellbook.css`.
- **Due pagine (≥ 721px)**:
  - **pagina sinistra**: titolo "Libro degli incantesimi", ricerca, nastro "Filtri (n)", lista;
  - **pagina destra**: interruttore Tutti/Preferiti, IT/EN, chiudi, dettaglio, e in fondo l'attribuzione SRD come piè di pagina;
  - **carta**: `--c-paper`;
  - **rilegatura al centro**: ombra a gradiente (`color-mix` con `--c-text` verso `transparent`) sul bordo interno di ciascuna pagina e una linea sottile;
  - **bordi pagina**: un leggero effetto "pagine impilate" sui bordi esterni (2-3 filetti `--c-rule`).
- **Filtri**:
  - diventano una striscia a scomparsa sopra la lista della pagina sinistra, aperta da un **nastro segnalibro**: un bottone `Filtri (n)` a forma di nastro, con icona `filter`, che pende dal bordo superiore della pagina;
  - stessa logica del foglio filtri del telefono, con `aria-expanded`;
  - aperta, la striscia spinge giù la lista senza coprirla;
  - "Raggruppa per" resta nella striscia.
- **Telefono (≤ 720px)**:
  - una pagina sola, con un bordo di copertina sottile (6–8px) e senza rilegatura;
  - lista e dettaglio si alternano come oggi;
  - il nastro filtri funziona allo stesso modo.
- **Nessuna animazione di apertura**: l'utente ha scelto la versione senza.
- **Leggibilità prima di tutto**: le pagine restano di larghezza utile, la lista è almeno di 320px, e sotto i 900px la pagina destra si restringe prima della sinistra. Contrasti del testo invariati.

- [ ] **Step 1: Variabili** in `base.css`, in tema chiaro e notte. Aggiungere un campione in `test/componenti.html` (copertina con due pagine in miniatura).
- [ ] **Step 2: Markup e CSS** della cornice, del nastro dei filtri e del layout a due pagine e a una pagina.
- [ ] **Step 3: Verifica visiva**
  - Screenshot headless a 1400×900, 1000×800 e 375×812, in tema chiaro e notte; leggerli e rifinire.
  - Controllare che filtri, lista, dettaglio, stelle, "Aggiungi alla scheda" e incantesimi aggiunti funzionino come prima, che Tab resti intrappolata nella finestra e che a 375px non ci sia scroll orizzontale.
- [ ] **Step 4**: `test/run.sh` tutte `✓`, controllo emoji pulito, poi commit `feat(incantesimi): cornice a libro aperto`.

---

### Task 8: Documentazione e verifica finale

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Aggiornare `CLAUDE.md`**:
  - **tabella dei file**: `src/logic/spellBook.js`, `src/ui/SpellBookUI.js`, `src/data/SpellBookStore.js`, `styles/spellbook.css`, `data/spells-2024.json`, `scripts/build-spells.py`, `test/spellBook.html`;
  - **sezione "Libro degli incantesimi"** in "Documentazione per feature", con Cosa fa, File, Firebase paths e Invarianti. Invarianti:
    - mai ridisegnato dal listener di sessione;
    - `refreshMarks` tocca solo le classi;
    - personaggio attivo secondo `activeCharacter`;
    - preferiti sulla scheda;
    - personali in `spellbook/{uid}`;
    - solo SRD nel repo;
    - lo script si rilancia per rigenerare i dati;
  - **"Eccezioni note ai letterali"**: i colori delle scuole (`SCHOOLS` in `spellBook.js`);
  - **"Stato implementazione"**: una riga in "Completato".

- [ ] **Step 2: Verifica finale**
  - Run: `test/run.sh`: tutte le pagine `✓`.
  - Run: il grep delle emoji del Task 3, con 0 risultati.
  - Ripercorrere tutta la sezione "Verifica" della spec, punti 1–5.

- [ ] **Step 3: Commit**, con messaggio `docs: Libro degli incantesimi in CLAUDE.md`.
