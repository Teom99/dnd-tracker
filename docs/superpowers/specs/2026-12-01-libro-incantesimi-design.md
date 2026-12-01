# Libro degli incantesimi — design + piano

## Contesto
Al tavolo serve un manuale degli incantesimi 2024 da consultare senza lasciare il combattimento, e da usare per costruire la lista incantesimi della propria scheda. Modello: https://redrick99.github.io/dnd-spell-book/ (filtri classe/livello/scuola/azione, raggruppamento per livello, IT/EN, dettaglio in finestra). Va fatto nello stile "Manuale", senza emoji, solo icone di `src/ui/icons.js`.

**Decisioni dell'utente**
- Uso: consultazione **e** collegamento alla scheda.
- Lingua: entrambe, **italiano predefinito**, interruttore IT/EN.
- Dati: **inclusi nel repo** (approccio A), costruiti una volta da uno script.

**Vincolo legale**: si possono pubblicare solo i **339 incantesimi del SRD 5.2.1** (CC-BY-4.0), non i ~390 del PHB 2024. Va inserita l'attribuzione CC-BY (in `CREDITS.md` e nel piede del libro).

## Approcci considerati
- **A (scelto)**: JSON bilingue statico in `data/`, caricato in modo lazy. Non dipende da servizi esterni, il testo si corregge una volta.
- B: inglese da open5e a runtime, italiano statico. Scartato: dipende da un servizio esterno, CORS non verificato, abbinamento a ogni caricamento.
- C: file dell'amico. Scartato: nessuna licenza, testi sporchi.

## 1. Dati — `scripts/build-spells.py` → `data/spells-2024.json`
- **EN**: open5e v2 `https://api.open5e.com/v2/spells/?document__key=srd-2024` (339, paginato), con campi strutturati: level, school, classes, casting_time, ritual, concentration, range_text, verbal/somatic/material, material_specified, duration, desc, higher_level, saving_throw_ability, attack_roll, damage_roll, damage_types, shape_type/size. Normalizzare le stranezze (`"1minute"` → `minute`).
- **IT**: PDF ufficiale `https://media.dndbeyond.com/compendium-images/srd/5.2/IT_SRD_CC_v5.2.1.pdf` → `pdftotext -layout` (verificare che sia disponibile, altrimenti `pypdf`) → parser della sezione incantesimi (nome, riga "Livello N Scuola (Classi)", Tempo di lancio, Gittata, Componenti, Durata, descrizione, "Con slot di livello superiore" / "Potenziamento del trucchetto"). Ripulire i difetti noti: piè di pagina "NNN System Reference Document 5.2.1", sillabazioni a fine riga, parentesi spezzate.
- **Abbinamento IT↔EN** per livello + scuola + classi + componenti. I casi ambigui o non trovati vanno in una tabella di override scritta a mano, `scripts/spell-names-it-en.json`. Lo script **fallisce** se non abbina tutti i 339 e stampa un report dei campi sospetti (descrizione vuota, testo che inizia con parole di durata, parentesi sbilanciate).
- Formato per record: `{ key, level, school, classes[], cast:{type, ritual}, concentration, components:{v,s,m}, attack, save, damageTypes[], en:{name, castingTime, range, duration, material, desc, higher}, it:{…stessi campi} }`. Scuole e classi come chiavi inglesi; le etichette IT/EN stanno in `src/logic/spellBook.js`.
- Lo script è solo per noi (non gira nel sito). Il JSON viene committato. Revisione a campione del testo italiano su circa 20 incantesimi, scelti tra quelli con tabelle, elenchi e testi lunghi.

## 2. Logica pura — `src/logic/spellBook.js` (testata in `test/spellBook.html`)
- `filterSpells(spells, {q, classes, levels, schools, castTypes, conc, ritual, onSheet}, lang)`: OR dentro un gruppo, AND tra gruppi. La ricerca guarda il nome in **entrambe** le lingue, senza accenti né maiuscole.
- `groupSpells(list, by, lang)`: `level` (predefinito) · `school` · `class` (un incantesimo compare sotto ogni classe) · `none`. Ordina per nome secondo la lingua attiva, con le etichette localizzate (corregge il difetto dell'amico, che ordinava le scuole in inglese).
- `facetCounts(spells, filters)`: conteggi **del risultato corrente** per ogni valore di filtro.
- `sheetSpellIndex(sheetData, spells)`: abbina gli incantesimi della scheda (`cantrips` sono stringhe, `spells/{lvl}/{id}.name`) ai record **per nome IT o EN**, normalizzato. Nessuna migrazione dello schema Firebase: le schede esistenti, scritte con i nomi inglesi del 2014, vengono già riconosciute quando il nome coincide.
- `formatDesc(text)`: piccolo formattatore sicuro (paragrafi, **grassetto**, elenchi, tabelle markdown di open5e). Fa sempre escape, nessun HTML grezzo dai dati.
- Preferenze locali in `localStorage['dnd-spellbook']` (lingua, raggruppamento), lette e scritte dentro try/catch.

## 3. Interfaccia — `src/ui/SpellBookUI.js`, `styles/spellbook.css`
- **Apertura**: voce di menu `#btn-open-spellbook` (`data-icon="spellbook"`) nel gruppo "Sessione" di `#topbar-more`. Inoltre un link "Libro degli incantesimi" nel popover Incantesimi del dock (`renderSpellsPopover` in `UI.js`) e nella scheda Incantesimi della scheda personaggio.
- **Finestra sopra la mappa**: `#spellbook-modal` con classe `veil` (stesso schema di `#scene-modal`), quasi a tutto schermo. Si chiude con X, Esc o clic fuori, solo localmente, e la mappa resta viva sotto. Lo stato UI va in `state.ui.spellbookOpen` (`CombatChrome`), mai su Firebase. Va chiusa in `exitToHome`.
- **Layout desktop** (tre zone):
  - **testata**: titolo, ricerca, interruttore IT/EN e chiudi;
  - **colonna sinistra**: filtri a chip con conteggio (Classe, Livello, Scuola, Tempo di lancio: azione/bonus/reazione/più lungo; Concentrazione, Rituale; "Sulla mia scheda"), più "Azzera filtri" e "Raggruppa per";
  - **centro**: lista compatta raggruppata con intestazioni `.rule-head`; ogni riga mostra nome, nome nell'altra lingua come sottotitolo, scuola, tempo di lancio, segni C/R come piccoli badge testuali e un segno se l'incantesimo è sulla scheda;
  - **destra**: dettaglio con statistiche in griglia (Livello e scuola, Tempo, Gittata, Componenti, Durata, Tiro salvezza/Attacco, Danno), materiale, descrizione e livelli superiori.
- **Telefono**: i filtri vanno in un foglio aperto da "Filtri (n)". Il dettaglio sostituisce la lista, con "indietro".
- **Aggiungi alla scheda**: un bottone nel dettaglio, visibile solo se c'è una scheda collegata (`state.sheet` / `state.sheetData`).
  - Trucchetto → `state.sheet.addCantrip(nome)`; livello N → `state.sheet.addSpell(N, nome)`. Il nome viene scritto nella lingua attiva.
  - Se l'incantesimo c'è già, il bottone diventa "Sulla scheda", con l'opzione per rimuoverlo.
  - Scritture tramite i metodi esistenti di `src/data/CharacterSheet.js`, nessun nuovo path.
- **Dalla scheda al libro**: in `SheetUI.renderSpellsByLevel` e nel popover del dock, i nomi riconosciuti da `sheetSpellIndex` diventano bottoni che aprono il libro sul loro dettaglio (evento `dnd:open-spell`, per evitare import circolari).
- **Rendering**: la lista è costruita una volta per ogni cambio di filtro e mai dal listener Firebase. Unica eccezione: il segno "sulla scheda", aggiornato a ogni `dnd:sheet-changed` toccando solo le classi. Testo sempre via escape o `textContent`.
- **Stile**: solo variabili `--c-*` e `--f-*`, quindi temi chiaro e notte gratis. Colori delle scuole come **dato** (eccezione già prevista per condizioni e palette, da aggiungere in CLAUDE.md), sobri e leggibili in entrambi i temi. Nessuna emoji; icone nuove solo se servono (es. `filter`, `search`), disegnate a tratto in `icons.js`, con `aria-label` e `title` sui bottoni solo-icona.
- **Accessibilità**: focus intrappolato nella finestra, frecce su/giù nella lista, Invio apre il dettaglio, `/` mette il focus sulla ricerca.

## 4. Preferiti (per personaggio) e incantesimi personali (per utente)

### Preferiti: sulla scheda del personaggio
```
characters/{uid}/{charId}/spellFavorites/{spellKey}: true
    (chiave SRD, es. "srd-2024_fireball", oppure "custom_{pushId}")
```
- Il "personaggio attivo" è quello della scheda in `state.sheet` / `state.sheetData`:
  - in combattimento, il proprio combattente;
  - aperto da una scheda della libreria, quella scheda.
- Le regole esistenti su `characters/$uid` coprono già il nodo, quindi **nessuna regola nuova**.
- Nessun listener nuovo: arrivano con lo snapshot della scheda che già si ascolta. Il libro aggiorna le stelle su `dnd:sheet-changed`, toccando solo le classi.
- Scrittura con un metodo nuovo `CharacterSheet.toggleSpellFavorite(key)`, una `runTransaction` sul booleano.
- **Gli altri incantesimi della scheda.** Il ciclo dei campi della scheda (`populateSheet` / `bindSheetEvents`) non deve toccare `spellFavorites`. La lista Incantesimi della scheda e il popover del dock restano invariati: i preferiti sono una cosa del libro, separata da conosciuti e preparati.
- **Interfaccia**:
  - stella (icona `star`, piena o a tratto) su ogni riga e nel dettaglio, con `aria-pressed`;
  - in testata un interruttore "Tutti / Preferiti di {nome personaggio} (n)";
  - in vista Preferiti restano ricerca, filtri e raggruppamento.
- **Senza personaggio attivo** (il master senza scheda, o nessuna scheda collegata): le stelle sono nascoste e la vista Preferiti mostra "Apri il libro dalla scheda di un personaggio per segnare i preferiti."

### Incantesimi personali: nel proprio account
Sono contenuto, non scelte di un personaggio: li scrivi una volta e valgono per tutti i tuoi personaggi. Questa è una mia scelta, dimmi se li vuoi per personaggio.

Nuovo nodo, fuori da `sessions/`:
```
spellbook/{uid}/custom/{pushId}/  level, school, classes{}, castType, ritual, concentration,
                                  components{v,s,m}, attack, save,
                                  it{name, castingTime, range, duration, material, desc, higher},
                                  en{…stessi campi, facoltativi}, updatedAt
```
- **Regola** da aggiungere a mano in Console, da documentare anche nel blocco regole di CLAUDE.md:
  `"spellbook": { "$uid": { ".read": "auth != null && auth.uid === $uid", ".write": "auth != null && auth.uid === $uid" } }`
- **`src/data/SpellBookStore.js`**:
  - `listen(uid, cb)`, che restituisce l'unsubscriber, conservato in `state._spellbookUnsub`;
  - `saveCustom(id|null, data)`, `removeCustom(id)`;
  - si attacca alla prima apertura del libro; si stacca al cambio di utente e in `exitToHome`.
- **Incantesimi personali** — "Aggiungi incantesimo" nel libro apre un modulo nella finestra (mai `prompt()`):
  - campi: nome (lingua attiva), nome nell'altra lingua (facoltativo), livello, scuola, classi, tempo di lancio, rituale, concentrazione, gittata, componenti, materiale, durata, descrizione, livelli superiori;
  - si modifica e si elimina dal proprio dettaglio; l'eliminazione chiede conferma con `askConfirm`;
  - nella lista ha il segno "personale" (icona `quill`) e un filtro "Personali";
  - si mescola agli SRD in filtri, gruppi, preferiti e "Aggiungi alla scheda";
  - se manca il testo nella lingua attiva, mostra l'altra con un'etichetta "testo in inglese/italiano".
- **Lettura difensiva**: `sanitizeCustomSpell` (pura, testata) controlla i valori ammessi (livello 0–9, scuola e classi note), taglia le lunghezze (nome 80, descrizione 8000) e scarta i record non validi. Il testo passa sempre da escape.
- **Avviso** nel modulo: "Resta privato nel tuo account." Nessun incantesimo non-SRD nel repo.
- **Utente anonimo**: funziona, perché ha un uid. Il modulo avvisa però che passando a Google i dati restano sull'account anonimo, salvo l'upgrade con `linkWithPopup`, che conserva l'uid.

## 5. Icone
Si riusano le icone esistenti:
- `spellbook` per la voce di menu e il titolo;
- `star` per il preferito attivo;
- `quill` per gli incantesimi personali;
- `close`, `chevron`, `back`, `plus`, `edit`, `trash`, `check`.

Le nuove seguono lo stesso schema già usato nel progetto.

**A tema: tracciati pieni da game-icons.net** (CC BY 3.0, stessi autori Lorc e Delapouite). Si ricolorano in `currentColor`, si toglie lo sfondo e si aggiungono a `SOLID` e a `CREDITS.md`. Candidati, da verificare uno per uno sul sito prima di prenderli:

| Uso | Nome nel sito | Originale (candidato) |
|---|---|---|
| Abiurazione | `sch-abjuration` | magic-shield |
| Evocazione (conjuration) | `sch-conjuration` | magic-portal |
| Divinazione | `sch-divination` | crystal-ball |
| Ammaliamento | `sch-enchantment` | hypnotize |
| Invocazione (evocation) | `sch-evocation` | fire-ray |
| Illusione | `sch-illusion` | domino-mask |
| Necromanzia | `sch-necromancy` | raise-zombie |
| Trasmutazione | `sch-transmutation` | cauldron |
| Concentrazione | `concentration` | meditation |
| Rituale | `ritual` | pentacle |

Dove compaiono le icone di scuola:
- nella riga della lista, nel colore della scuola;
- come testata dei gruppi "per scuola";
- nel dettaglio;
- sui chip del filtro.

Concentrazione e rituale diventano icone con `title` e `aria-label` al posto dei badge di testo, così la riga resta pulita e leggibile anche a 375px.

**Di servizio: disegnate a tratto su griglia 512**, come annulla e cestino:
- `search` (lente);
- `filter` (imbuto);
- `star-outline` (preferito non attivo, stesso profilo di `star`, solo contorno).

Tutte finiscono anche nel campionario `test/icons.html`, così si confrontano accanto a quelle esistenti in entrambi i temi prima di usarle.

## File toccati
Nuovi:
- `scripts/build-spells.py`, `scripts/spell-names-it-en.json`
- `data/spells-2024.json`
- `src/logic/spellBook.js`, `src/ui/SpellBookUI.js`, `src/data/SpellBookStore.js`
- `styles/spellbook.css`
- `test/spellBook.html`
- `docs/superpowers/specs/2026-12-01-libro-incantesimi-design.md` (questo design)

Modificati:
- `index.html`: voce di menu, markup della finestra, link al css
- `app.js`: handler di apertura, evento `dnd:open-spell`
- `src/ui/CombatChrome.js`: `spellbookOpen`, Esc, clic fuori con `inPath`
- `src/views/core.js` (`exitToHome`)
- `src/ui/UI.js` e `src/ui/SheetUI.js`: nomi cliccabili, link
- `src/ui/icons.js`: eventuali icone nuove
- `src/data/CharacterSheet.js`: `toggleSpellFavorite`
- `CREDITS.md`: attribuzione SRD 5.2.1 CC-BY
- `CLAUDE.md`: tabella dei file, feature, eccezione dei colori delle scuole

## Fuori scopo
- Includere nel repo i testi degli incantesimi non-SRD: si coprono con gli incantesimi personali.
- Condividere gli incantesimi personali con altri giocatori.
- Sostituire l'autocompletamento 2014 dei campi "Nome incantesimo". Si potrebbe fare in seguito puntandolo al nuovo JSON: lo propongo, ma non è incluso.

## Verifica
1. `python3 scripts/build-spells.py`: 339 abbinati e report pulito. Leggere a campione 20 incantesimi IT/EN.
2. `test/run.sh spellBook.html` e tutte le pagine (`test/run.sh`) restano verdi.
3. Nel browser (`python3 -m http.server`, Chrome):
   - aprire il libro dal menu in combattimento; filtrare, raggruppare per livello, scuola e classe; passare IT/EN;
   - aggiungere un trucchetto e un incantesimo di 3° livello alla scheda, controllare che compaiano nella scheda e nel popover del dock;
   - cliccare il nome dalla scheda e verificare che il libro si apra sul dettaglio;
   - Esc, X e clic fuori chiudono;
   - provare tema notte e larghezza telefono (375px);
   - con due client, verificare che una scrittura dell'altro non chiuda né resetti il libro.
4. Preferiti e personali:
   - segnare 3 preferiti sul personaggio A, ricaricare e verificare che restino;
   - aprire il libro dal personaggio B e verificare che i suoi preferiti siano vuoti e separati da quelli di A;
   - controllare che il master senza scheda non veda le stelle;
   - creare un incantesimo personale, filtrarlo, aggiungerlo alla scheda, modificarlo ed eliminarlo;
   - dopo aver aggiunto la regola `spellbook` in Console, verificare che un altro uid non possa leggerli.
5. `grep` dei blocchi emoji = 0.

## Emendamento (2026-12-01): incantesimi aggiunti condivisi nella sessione
Decisione dell'utente, che sostituisce la parte "Incantesimi personali: nel proprio account" della sezione 4:
- **Visibilità**: gli incantesimi aggiunti a mano sono visibili a **tutti i giocatori della stessa sessione**. Restano legati a quella sessione: una sessione nuova parte senza.
- **Modifica**: **chiunque sia nella sessione** può modificarli o eliminarli. L'eliminazione chiede conferma. Ogni incantesimo mostra chi l'ha aggiunto e chi l'ha modificato per ultimo.
- **Dove**: `sessions/{code}/customSpells/{pushId}/ { …stessi campi…, createdByUid, createdByName, updatedByName, updatedAt }`. È un dato di gioco a bassa frequenza, quindi può stare sotto `sessions/`, e lo coprono le regole esistenti. **Non serve più la regola `spellbook/$uid`.**
- **Lettura**: arriva con lo snapshot di sessione già ascoltato, senza un listener nuovo. Il listener di sessione passa al libro solo quel sottoalbero, e solo quando cambia (confronto JSON). Il libro ricalcola la lista conservando ricerca, filtri, scroll e dettaglio. È l'unica reazione del libro al listener di sessione.
- **Fuori sessione** (libro aperto da una scheda della libreria in home): solo gli SRD. "Aggiungi incantesimo" mostra: "Gli incantesimi aggiunti si condividono con la sessione: entra in una sessione per aggiungerne."
- **Sicurezza**: chiunque sia autenticato può scrivere sotto `sessions/{code}`, quindi `sanitizeCustomSpell` resta obbligatorio in lettura.
- **Preferiti**: una stella su `custom_{id}` resta sulla scheda. In un'altra sessione quell'incantesimo non esiste, e la stella viene ignorata.
- **Avviso legale nel modulo**: "Lo vedranno i giocatori di questa sessione."
