# Bestiario 2024 — design

Data: 2026-12-02 · Secondo dei quattro lavori per il master (telefono ✓ → **bestiario 2024** → incontri preparati → nebbia di guerra).

## Perché

Il master oggi cerca i mostri solo dentro "Aggiungi creatura", e i dati sono quelli del 2014 (dnd5eapi.co, chiamata a ogni ricerca e a ogni "Scheda mostro"). L'utente vuole il bestiario del 2024 e lo usa in due momenti: **per scegliere** cosa mettere contro il gruppo (sfogliare, confrontare) e **durante lo scontro** per leggere le azioni. Gli incontri preparati, il prossimo lavoro, partiranno da qui: devono già salvare mostri 2024.

## Obiettivi

1. **Bestiario** in una finestra a libro aperto, gemella del Libro degli incantesimi (stessa cornice, stesso vocabolario visivo), con i **331 mostri SRD 5.2 (2024)** da open5e, **solo in inglese** (decisione dell'utente: niente traduzione per ora).
   - Elenco: ricerca per nome; filtri per grado di sfida (intervallo da/a), tipo (14 tipi 5e) e taglia; raggruppamento per grado di sfida; ogni riga con nome, taglia, tipo (icona del tipo) e GS.
   - Dettaglio: la scheda completa 2024 (vedi "Scheda").
2. **Aggiungi allo scontro** dal dettaglio (solo master, solo in sessione): quantità, nome base e HP modificabili prima di aggiungere.
   - HP: **medi** della scheda come valore di partenza, **modificabili dal master** (decisione dell'utente). Valgono per tutte le copie; dopo restano modificabili dalla card come oggi.
   - Quantità 1–20; con più di una copia i nomi sono numerati ("Goblin Warrior 1", "…2"); con una sola copia nessun numero.
   - Ogni copia tira la **propria iniziativa**: d20 + `initiative_bonus` della scheda.
   - CA, taglia e velocità dalla scheda (velocità in metri, vedi sotto). La creatura ricorda il mostro da cui viene (`monsterKey`).
3. **"Scheda mostro" sulla card** di una creatura apre la scheda **nel pannello laterale** accanto alla mappa (nuovo `drawer: 'monster'`), così si leggono le azioni senza coprire la griglia; lì un link "Apri nel bestiario" apre la finestra su quel mostro. *(Proposta mia, accettata con la scelta A; l'utente può toglierla.)*
4. **"Aggiungi creatura"** resta per le creature inventate; la sua ricerca usa i mostri 2024. Scegliere un suggerimento riempie il modulo (nome, HP medi, CA, iniziativa tirata, taglia, `monsterKey`) invece di aprire la vecchia finestrella della scheda, che sparisce; accanto un bottone "Sfoglia il bestiario" apre la finestra.
5. **Creature già in sessione** col vecchio `monsterApiIndex` (indici 2014, es. `"goblin"`): si ricollegano a un mostro 2024 quando lo slug coincide (`skeleton` → `skeleton`, `wolf` → `wolf`; `goblin` e `orc` → nessuno: nel 2024 ci sono `goblin-warrior`/`goblin-boss`/`goblin-minion` e l'orco non è nell'SRD 2024). Se non coincide, "Scheda mostro" non compare. Nessuna migrazione dei dati su Firebase.
6. **Dati nel sito**: `data/monsters-2024.json`, generato da uno script (`scripts/build-monsters.py`) da open5e v2 (`/v2/creatures/?document__key=srd-2024`). Scheda istantanea, anche senza rete. Attribuzione CC-BY (SRD 5.2.1 + open5e) nel piè del libro e in `CREDITS.md`, come per gli incantesimi.

## Non-obiettivi

- Traduzione italiana dei mostri.
- Mostri aggiunti a mano condivisi (come gli incantesimi aggiunti): non ora.
- Apertura del bestiario dalla home: arriverà con gli incontri preparati, che si preparano prima della sessione.
- Il resto di `DndApi.js` (suggerimenti dei nomi degli incantesimi nella scheda, descrizioni delle condizioni): resta com'è; si tolgono solo `getMonsterList`/`getMonster`.
- Tirare gli HP coi dadi vita (l'utente ha scelto i medi).

## Anti-obiettivi

- Un giocatore che vede le schede dei nemici: bestiario, "Scheda mostro" e il pannello `monster` sono **solo per il master**.
- Il libro che si ridisegna dal listener di sessione (perde ricerca, scroll, dettaglio): come il libro degli incantesimi, si costruisce dalle proprie interazioni.
- Testo del file o di open5e inserito nell'HTML senza escape.
- Un file di dati che rallenta l'apertura dell'app: si carica solo quando serve (apertura del bestiario, della ricerca di "Aggiungi creatura", di "Scheda mostro").

## Approcci considerati (scelto A)

- **A. Finestra a libro aperto dedicata** (scelta): la più comoda per sfogliare e confrontare, coerente col libro degli incantesimi; copre la mappa, da cui la scheda nel pannello laterale per la lettura in combattimento.
- B. Ingrandire "Aggiungi creatura": meno lavoro ma stretta, e il bestiario esisterebbe solo per aggiungere.
- C. Solo nel pannello laterale: mappa sempre visibile, ma 360px non bastano per elenco + scheda.

## Design

### Dati (`data/monsters-2024.json`, artefatto committato)

Un oggetto per mostro, campi ridotti a quelli che si mostrano (gli altri di open5e si scartano: `document`, `crossreferences`, `illustration`, `environments`, `creaturesets`…):
- `key` (slug open5e senza il prefisso `srd-2024_`), `name`, `size` (chiave 5e: tiny…gargantuan), `type` (chiave), `subcategory`, `alignment`
- `cr` (numero: 0, 0.125, 0.25, 0.5, 1…30), `xp`, `pb`
- `ac`, `acDetail`, `hp` (medi), `hitDice`, `initBonus`
- `speed` (oggetto in piedi come open5e: walk, fly, swim, climb, burrow, hover)
- `abilities` (punteggi), `saves` (solo quelli con competenza, se open5e li distingue; altrimenti tutti), `skills`
- `senses` (blindsight/darkvision/tremorsense/truesight in piedi), `passive`, `languages` (stringa)
- `immunities`, `resistances`, `vulnerabilities`, `conditionImmunities` (stringhe "display")
- `traits[]`, `actions[]`, `bonusActions[]`, `reactions[]`, `legendaryActions[]` (ognuno `{name, desc}`, ordinati per `order_in_statblock`), (open5e non dà un testo introduttivo per le azioni leggendarie: nessuno). Tipi di azione in open5e: ACTION, BONUS_ACTION, REACTION, LEGENDARY_ACTION
Lo script verifica che i mostri siano **331** (codice d'uscita ≠ 0 altrimenti) e che ogni `action_type` di open5e finisca in una delle cinque liste (un tipo sconosciuto fa fallire lo script).

### Logica pura (`src/logic/bestiary.js`, test in `test/bestiary.html`)

- `MONSTER_TYPES` (14 tipi: chiave → nome inglese + icona), `SIZES`
- `crLabel(cr)` → `"1/8" | "1/4" | "1/2" | "N"`
- `filterMonsters(list, {q, crMin, crMax, types[], sizes[]})`, `facetCounts`, `groupByCr` (gruppi in ordine di GS)
- `feetToMeters(ft)` → arrotondato al mezzo metro come la griglia (30 → 9, 5 → 1.5, 25 → 7.5); `speedText(speed)` → `"30 ft (9 m), fly 60 ft (18 m)"`
- `numberedNames(base, n)` → `[base]` se n = 1, altrimenti `base 1…n`
- `rollInitiative(bonus, rnd)` (rnd iniettabile per i test)
- `legacyMonsterKey(c, keys)` → `c.monsterKey` se esiste tra le chiavi, altrimenti `c.monsterApiIndex` se coincide con una chiave, altrimenti `null`
- `sanitizeMonster(raw)` → il file è nel repo, ma passa comunque da qui (numeri limitati, stringhe accorciate), come `sanitizeRoll`

### Finestra (`#bestiary-modal`, `src/ui/BestiaryUI.js`, stili accanto a quelli del libro)

- Voce di menu **"Bestiario"** (`#btn-open-bestiary`, icona del drago o un'icona "libro di mostri" a tema) nel gruppo master `#master-controls` ("Incontro e mappa (master)"), accanto ad "Aggiungi creatura".
- Stessa cornice del Libro degli incantesimi (copertina `--c-binding`, due pagine, stesso layout telefono ≤720px: elenco poi dettaglio con "indietro"). Si riusano le classi/regole esistenti dove possibile invece di duplicarle *(scelta lasciata al costruttore: estrarre una base comune o usare le stesse classi; vietato copiare blocchi interi di CSS)*.
- Esc, X e clic sul velo chiudono; il fuoco torna a chi l'ha aperto (come il libro).
- **Scheda** (in inglese, ordine dello stat block 2024): nome; "Size Type (subcategory), Alignment"; AC (+ dettaglio), Initiative (+bonus), HP (medi + dadi), Speed (`speedText`); tabella delle sei caratteristiche con modificatore e tiro salvezza; Skills, Senses (+ Passive Perception), Languages, Immunities/Resistances/Vulnerabilities/Condition Immunities (solo se presenti), CR (con XP e PB); poi Traits, Actions, Bonus Actions, Reactions, Legendary Actions (titoli con `.rule-head`, solo le sezioni non vuote). Il testo delle azioni passa da escape e da un formattatore minimo (grassetto per "Melee Attack Roll:"/"Hit:" ecc. se utile; `formatDesc` del libro se basta).
- **Riquadro "Aggiungi allo scontro"** in fondo al dettaglio, solo master in sessione: nome base (precompilato col nome del mostro), HP (precompilato coi medi, numero ≥ 1), quantità con − / + (1–20), bottone primario "Aggiungi allo scontro" (un solo `.btn--primary` nella finestra). Dopo l'aggiunta: notifica "Aggiunti 4 Goblin Warrior" e il libro resta aperto (si può aggiungerne altri). Fuori sessione o per i giocatori il riquadro non c'è.
- Icone dei 14 tipi: da game-icons.net come le altre (crediti in `CREDITS.md`), tinta unita `currentColor`, aggiunte in `icons.js`. Nessuna emoji.

### Scheda nel pannello laterale

- `drawer: 'monster'` con `state.ui.monsterKey` (stato locale, mai su Firebase; azzerato in `exitToHome`). Titolo del pannello: il nome del mostro.
- Contenuto: la stessa scheda del dettaglio (stessa funzione di render), senza riquadro "Aggiungi"; in alto il link "Apri nel bestiario".
- Si apre da "Scheda mostro" sulla card del dettaglio combattente e dal dock del master (oggi `data-action="view-stat-block"`); il bottone compare solo se `legacyMonsterKey` trova il mostro. Se la creatura viene rimossa la scheda resta aperta (è il mostro, non la creatura).

### Aggiunta delle creature

- Una sola `update()` multi-path per tutte le copie (non N scritture separate), con gli stessi campi di `Combatant.add` per una creatura (`type: 'creature'`, `ownerUid` del master, `hpMax`/`hpCurrent` = HP scelti, `initiative`, `armorClass`, `size`, `speed` in metri) più `monsterKey`. *(Mia scelta: nuovo metodo su `Combatant`, es. `addMany(list)`.)* Un'unica voce nel diario: "Il master ha aggiunto 4 Goblin Warrior".
- `monsterApiIndex` non si scrive più per le creature nuove; si legge ancora (vedi `legacyMonsterKey`).

### "Aggiungi creatura"

- La ricerca (`#input-monster-search`) filtra i mostri 2024 (prime 8 per nome, con GS e taglia nel suggerimento). Scegliere un suggerimento riempie il modulo; un campo nascosto porta `monsterKey`. "Sfoglia il bestiario" apre la finestra.
- La vecchia `#monster-stat-block-modal` e `_renderMonsterStatBlock` si eliminano; `getMonsterList`/`getMonster` escono da `DndApi.js`.


## Risposte della revisione (scelte mie)

- **"Solo master" è una cortesia d'interfaccia**, come la vita nascosta dei nemici oggi: chi è in sessione può leggere tutto `sessions/{code}` e le schede SRD sono pubbliche. Nessuna regola Firebase nuova, nessun nodo nascosto.
- **`monsterKey` sta nel nodo del combattente**, come oggi `monsterApiIndex`: il nome che i giocatori vedono è già quello scelto dal master (che può rinominare prima di aggiungere per non svelare il mostro).
- **Iniziativa tirata in silenzio**: scritta direttamente in `initiative`, senza voce di tiro nel diario né animazione dei dadi; nessuno spareggio speciale (vale l'ordinamento attuale).
- **Script**: fallisce se i mostri non sono 331 o se compare un `action_type` sconosciuto. Tiri salvezza = `saving_throws` di open5e, che li dà tutti e sei col bonus già calcolato (verificato: non distingue le competenze). `hover` resta un booleano ("fly 60 ft (hover)"). "Spellcasting"/"Multiattack" restano dove li mette open5e (tra le azioni). Lo script si scrive e si esegue **per primo**, così il resto si costruisce sui dati veri.
- **Modulo "Aggiungi creatura"**: `monsterKey` resta se il master modifica nome, HP o iniziativa dopo aver scelto un suggerimento; si sostituisce scegliendo un altro suggerimento e si azzera se il campo di ricerca viene svuotato.

## Vincoli

- Stile "Manuale": solo variabili `--c-*`/`--f-*`, icone da `icons.js`, niente emoji, un solo `.btn--primary` per schermata; testi d'interfaccia in italiano, contenuti dei mostri in inglese.
- Ogni testo dai dati via `textContent` o escape; nessun `innerHTML` con dati grezzi.
- Il libro non si ridisegna dal listener di sessione; nessuna scrittura nel listener.
- `test/run.sh` tutto verde; nuovo `test/bestiary.html`.
- Dopo aver cambiato `sw.js` (se serve aggiungere il JSON alla cache offline) alzare `CACHE`.
- CLAUDE.md aggiornato (tabella file, modello dati: `combatants/{id}/monsterKey`, `monsterApiIndex` legacy; sezione "Bestiario").

## Lasciato a chi costruisce

- Come condividere la cornice CSS col libro degli incantesimi senza duplicare.
- Formattazione fine del testo delle azioni.
- Quale icona per la voce di menu.
- Ordine all'interno di un gruppo di GS (alfabetico, consigliato).
