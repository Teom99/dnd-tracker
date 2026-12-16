# Incontri preparati — design

Roadmap del master, punto 4 (concordata il 2026-12-02). L'utente ha lasciato la proposta a Claude ("vai pure con una proposta tua", 2026-12-16): ogni scelta qui sotto è di Claude, correggibile.

## Perché

Al tavolo il master oggi monta uno scontro pezzo per pezzo mentre i giocatori aspettano: aggiunge le creature (bestiario o libreria), corregge nomi e HP, le trascina sulla mappa, disegna muri e colori. Il nodo "Incontro" delle Trame aggiunge solo mostri del bestiario con le quantità: niente creature della libreria, niente HP o nomi decisi, niente posizioni, niente mappa. Obiettivo: preparare tutto prima e, in partita, caricarlo con un gesto.

## Obiettivi

- Salvare lo scontro com'è adesso in partita (creature + mappa) come "incontro preparato" con un titolo.
- Caricare un incontro preparato in qualunque sessione del master: creature con i loro dati e posizioni, e a scelta la mappa (dimensioni, muri, colori).
- Elenco degli incontri con Carica, Rinomina, Elimina.

## Non obiettivi

- Nessun editor a parte: si prepara in partita, con gli strumenti che già ci sono (anche in una sessione creata dal master da solo). Niente sezione nella home.
- Nessun collegamento con le Trame per ora (un nodo che rimanda a un incontro preparato è un possibile passo dopo).
- Nessun "aggiorna incontro": per cambiarlo lo si carica, si modifica, si salva con un titolo nuovo e si elimina il vecchio.
- Giocatori, compagni (`type: 'pet'`), condizioni, effetti, aree, traiettorie, diario e scena non si salvano.

## Anti-obiettivi

- Caricare un incontro non deve mai cancellare o spostare i combattenti già in sessione né i loro segnalini.
- Nessuna regola Firebase nuova da aggiungere a mano.
- Nessuna scrittura a metà: un caricamento è una sola `update()` multi-path.

## Approcci considerati

- **A. Salva lo scontro attuale (scelto).** Il master monta l'incontro in partita con gli strumenti esistenti e lo salva; zero interfaccia nuova di preparazione, posizioni e mappa vengono gratis.
- B. Editor di incontri dalla home (elenco creature + mini-mappa). Più comodo fuori partita, ma duplica mappa, bestiario e libreria: molto più codice per lo stesso risultato.
- C. Estendere il nodo Incontro delle Trame. Ristretto ai mostri del bestiario e senza mappa; aggiungere posizioni e muri a un nodo vuol dire comunque un editor (B).

## Dati

`plotGraphs/{uid}/encounters/{id}` — dentro il nodo privato delle Trame, così vale la regola già attiva in Console (`$uid === auth.uid`) e non serve una regola nuova. `PlotGraphStore` legge solo `index/` e `graphs/`, quindi non lo vede.

```
encounters/{id}/
  title (1-80), createdAt, updatedAt
  creatures/{i}/  name, hpMax, armorClass?, size, speed?, initiative, faction (good|evil),
                  monsterKey?, charId?, avatarThumb?, col?, row?
  map?/  cols, rows, walls/{col_row}: true, paint/{col_row}: "#rrggbb"
```

Uid: sempre `state.session.currentUid` (come le Trame). Regola mancante → `RULE_MSG` di `PlotGraphStore` (stesso nodo, stessa regola).

Limiti (`ENCOUNTER_LIMITS`): 50 incontri, 40 creature per incontro, titolo 80 caratteri, nome 60, mappa fino a 60×60 (limite di `setGridConfig`). Ogni lettura passa da `sanitizeEncounter` (dati vecchi o scritti a mano: voci rotte ignorate, colori validati con lo stesso regex della mappa, `avatarThumb` solo `data:image/`).

## Comportamento

**Salva** (menu del master, gruppo "Incontro e mappa": "Salva incontro"): `askText` per il titolo (proposto "Incontro N"). Si salvano tutti i combattenti `type: 'creature'`, con `hpMax` (si ricaricano a piena vita), la posizione in `grid/` se c'è, e sempre la mappa attuale (`gridConfig`, `walls`, `paint`). Con zero creature e mappa vuota il salvataggio non parte (messaggio). Oltre 50 incontri: messaggio, niente scrittura. Oltre 40 creature: si salvano le prime 40 per iniziativa e il messaggio lo dice.

**Carica** ("Incontri preparati" nello stesso gruppo): foglio con l'elenco (titolo, numero di creature, "con mappa"), per ogni voce Carica / Rinomina / Elimina (con `askConfirm`). Su Carica, se l'incontro ha una mappa: `askChoice` "Sostituisci la mappa" / "Tieni la mappa attuale" / Annulla.
- Creature: chiavi nuove (push), piena vita, nessuna condizione, `ownerUid` = master. Iniziativa ritirata (`rollInitiative`) per chi ha `monsterKey` presente nel bestiario caricato (si prova `loadMonsterData`; se fallisce si tiene quella salvata); le altre tengono quella salvata.
- Nomi: come salvati. Caricare due volte lo stesso incontro dà nomi doppi (accettato: si rinominano dalla card).
- Posizioni: una creatura va al suo posto solo se il footprint intero sta nella griglia (quella finale) e non tocca muri (finali) né segnalini già presenti né creature appena piazzate; altrimenti resta fuori mappa (barra dei segnalini del master).
- "Sostituisci la mappa": `gridConfig`, `walls`, `paint` dell'incontro sostituiscono quelli della sessione nella stessa `update()`. I segnalini esistenti restano; quelli che con le nuove dimensioni uscirebbero dalla griglia si tolgono dalla mappa (non dalla sessione), come fa già `setGridConfig`.
- Una voce di diario: "Il master ha caricato l'incontro «Titolo» (N creature)". Un diario fallito non annulla il caricamento.

## Codice (scelte di Claude)

- `src/logic/encounters.js` (pura, test in `test/encounters.html`): `ENCOUNTER_LIMITS`, `captureEncounter(sessionData, masterUid, title, now)`, `sanitizeEncounter(raw)`, `sanitizeEncounterList(raw)`, `encounterSummary(enc)`, `loadUpdates(enc, sessionData, { replaceMap, newKey, ownerUid, monsterByKey, rnd })` → `{ updates, placed, total }` (mappa di path relativi a `sessions/{code}`).
- `src/data/EncounterStore.js`: `list()`, `save(enc)`, `rename(id, title)`, `remove(id)`; `isPermissionError`/`RULE_MSG` da `PlotGraphStore`.
- `src/views/encounters.js`, caricato al primo uso (voce `encountersView` in `src/utils/lazy.js`): `saveCurrentEncounter()`, `openEncounterPicker()`; letture dello snapshot da `state.snapshot`.
- Due voci in `#master-controls` (`#btn-save-encounter`, `#btn-open-encounters`), gestori statici in `app.js` che fanno `encountersView().then(…)`.
- Fuori dal listener di sessione: nessun renderer nuovo, nessuna modifica a `renderGate`.

## Lasciato a chi costruisce

Testi esatti dei messaggi, icone delle voci di menu (tra quelle di `icons.js`), forma del foglio dell'elenco purché usi `openSheet`/`askChoice`/`askText`/`askConfirm`.

## Prove manuali

Con Firebase vero: salvare uno scontro con creature del bestiario e della libreria, muri e colori; caricarlo in un'altra sessione con "Sostituisci la mappa" e con "Tieni la mappa attuale" (una creatura su un muro resta fuori mappa); rinominare ed eliminare; un giocatore non vede le voci.
