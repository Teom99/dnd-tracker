# Grafo delle possibilità del master — design

## Perché

Il master prepara le sessioni pensando a cosa potrebbero fare i giocatori: scene, incontri, bivi. Oggi lo fa fuori dal sito. Vuole una mappa delle possibilità **interattiva e bella**, ispirata al diagramma di fine capitolo di *Detroit: Become Human*: nodi collegati da rami secondo le scelte dei giocatori, con la strada già percorsa illuminata e il resto in penombra. È **solo del master**: i giocatori non devono poterla vedere, nemmeno leggendo il database.

## Obiettivi

- Più grafi per master, nella sua libreria (uno per capitolo o avventura), apribili **dalla home** (preparazione) e **in partita** dal menu del master (a schermo intero sopra la mappa).
- Modificabile in qualunque momento: aggiungere, spostare, modificare ed eliminare nodi e rami.
- Ogni nodo contiene: titolo, tipo (Inizio, Luogo, Incontro, Scelta, Finale, Altro), note libere, creature del bestiario con quantità, personaggi (PNG scritti a mano o schede della libreria del master), oggetti (nome + nota).
- **Percorso visibile**: "I giocatori sono qui" su un nodo; la strada presa si illumina, le scelte possibili da lì sono tratteggiate, i rami non presi restano in penombra, quelli lontani quasi spenti con il titolo "???". Interruttori "Percorso" e "Rami non scoperti". Il percorso si può correggere (togliere l'ultimo passo, spostare "siete qui").
- In partita, da un nodo con creature: "Aggiungi allo scontro" (come il riquadro del bestiario: quantità, nomi numerati, HP medi).

## Non obiettivi / anti-obiettivi

- I giocatori non vedono nulla (niente riepilogo del percorso a fine capitolo per ora: eventuale tappa futura).
- Nessuna disposizione automatica dei nodi: li mette il master (un nodo nuovo compare accanto a quello da cui parte il ramo).
- Nessuna immagine nei nodi, nessuna collaborazione tra più master.
- Anti-obiettivo: un editor goffo su telefono che rompe lo zoom della pagina, o un grafo che legge da `sessions/{code}` (leggibile da tutti).

## Approcci (scelto dall'utente: 1)

1. **SVG disegnato in casa** — come la griglia (`GridUI.js`): zoom/pan/gesti a due dita già risolti (`touchGestures.js`), variabili del tema "Manuale", nessuna dipendenza. Scelto.
2. Libreria per grafi da CDN (Cytoscape, Drawflow): editor pronto, ma prima dipendenza esterna, stile da adattare, peggio su telefono, da mettere in cache per la PWA. Scartata.

## Aspetto (deciso dall'utente)

Stile **"Pergamena"** del prototipo (`grafo-prova.html`, variante B): nodi come cartigli su carta, inchiostro, strada presa nel colore d'accento (`--c-accent`), "siete qui" più marcato. **Segue il tema del sito**: in notte usa le stesse variabili (l'effetto è quello della variante C, oro su scuro). Solo variabili `--c-*`, nessun colore letterale, nessuna emoji; in ogni nodo un riassunto ("5 creature · 1 PNG · 1 oggetto").

## Dati (scelte di Claude)

Fuori da `sessions/` (leggibile da chiunque abbia il codice), in un nodo privato per uid:

```
plotGraphs/{uid}/index/{graphId}/   title, updatedAt, nodeCount     (elenco leggero per la libreria)
plotGraphs/{uid}/graphs/{graphId}/
  title, updatedAt
  nodes/{nodeId}/   x, y, kind (start|place|encounter|choice|end|other), title, notes,
                    creatures/{id}: {monsterKey, name, count}
                    people/{id}: {name, note, charId?}   (nome copiato alla scelta; charId solo per "Apri scheda", nascosto se la scheda non c'è più)
                    items/{id}: {name, note}
  edges/{edgeId}/   from, to, label
  path/             visited: [nodeId, …] (ordine), current: nodeId|null
```

Regola da aggiungere a mano in Console (come `characters`):
`"plotGraphs": { "$uid": { ".read": "$uid === auth.uid", ".write": "$uid === auth.uid" } }` (copre sia `index/` sia `graphs/`)

Ogni nodo/ramo si salva per conto suo (`update` sul singolo figlio), così due dispositivi dello stesso master non si sovrascrivono a vicenda; lo spostamento di un nodo scrive solo `x, y` al rilascio. Eliminare un nodo elimina i suoi rami nella stessa `update()` e lo toglie dal percorso. Tutto ciò che si legge passa da una funzione di sanificazione (testi accorciati, `kind` dall'elenco, coordinate numeriche limitate, `monsterKey` controllata con `monsterKeys()`), anche se scrive solo il proprietario.

Un listener `onValue` sul grafo aperto (staccato alla chiusura, come gli altri) ridisegna; nessuna scrittura nel listener. Mentre il master sta scrivendo nel pannello del nodo, il campo non viene sovrascritto (`captureFocusState` / stesso schema delle Note).

## Interfaccia

- **Home**: nella libreria, una sezione/filtro "Trame" (solo per chi ha un account; l'anonimo vede comunque le proprie) con le carte dei grafi: titolo, numero di nodi, ultima modifica; "Nuovo grafo", apri, rinomina, elimina con conferma (`askConfirm`).
- **In partita**: voce di menu solo master "Trame" → elenco dei grafi → grafo a schermo intero (sopra la mappa, chiudibile con X/Esc).
- **Editor**: barra in alto (titolo modificabile, "+ Nodo", interruttori Percorso / Rami non scoperti, chiudi); tela SVG con pan, zoom (rotella, +/−, due dita); clic su un nodo apre il pannello laterale (su telefono un foglio dal basso); trascinare un nodo lo sposta; per creare un ramo si trascina dalla maniglia sul bordo destro del nodo a un altro nodo; clic su un ramo per modificarne l'etichetta o eliminarlo. Doppio clic sullo sfondo crea un nodo lì.
- **Pannello del nodo**: titolo, tipo, note (area di testo, salvataggio automatico come le Note), Creature (cerca nel bestiario, quantità, "Scheda" apre il bestiario sul mostro, "Aggiungi allo scontro" solo in partita), Personaggi (testo libero o scelta dalla libreria del master), Oggetti; "I giocatori sono qui" / "Togli dal percorso"; "Elimina nodo" con conferma.
- Tastiera: Canc/Backspace sul nodo selezionato chiede conferma; Esc chiude il pannello.

## Stati del percorso (puri, testati)

Da `path.visited` e `path.current`: nodo `current`; `taken` (in `visited`); `next` (raggiungibile con un ramo da `current`); `unseen` (raggiungibile da un nodo `taken` ma non preso); `locked` (tutto il resto, titolo "???" quando il percorso è acceso). Ramo `taken` se collega due nodi consecutivi di `visited`→`current`. Grafo senza percorso: tutti i nodi normali.

## Vincoli di progetto

Logica pura in `src/logic/plotGraph.js` (stati del percorso, sanificazione, operazioni sui dati: aggiungi/elimina nodo con i suoi rami, avanza/arretra percorso) con test `test/plotGraph.html`; dati in `src/data/PlotGraphStore.js`; interfaccia in `src/ui/PlotGraphUI.js` + `styles/plotgraph.css`; riuso di `touchGestures.js` per i gesti. Regole del progetto: niente `confirm()`, testi via escape, `aria-label`+`title` sui bottoni a icona, `composedPath` per il clic fuori, `exitToHome` chiude l'editor e stacca il listener; `CLAUDE.md` aggiornato (modello dati, regola Firebase, file).

## Scelte di Claude dopo la revisione

- **Account anonimo**: le trame si possono creare, ma la sezione mostra un avviso "Accedi con Google per non perderle" con il bottone di collegamento già esistente (l'uid anonimo si perde cancellando i dati del browser).
- **Percorso concorrente**: "I giocatori sono qui" / "Togli dal percorso" sono transazioni su `path/` con updater puri (`advancePath(path, nodeId)`, `retreatPath(path)`), non riscritture dell'intero array.
- **Rami**: orientati (da → a), niente ramo da un nodo a sé stesso né due rami uguali da → a; i cicli sono ammessi. `visited` può contenere lo stesso nodo più volte (ci si torna). Ramo `taken` = coppia consecutiva del percorso; `next` = rami in uscita da `current`; `unseen` = destinazioni di rami in uscita da nodi presi, non visitate; `locked` = il resto.
- **Eliminare un nodo nel percorso**: si tolgono tutte le sue occorrenze da `visited`; se era `current`, `current` diventa l'ultimo nodo rimasto in `visited` (o nessuno).
- **"Aggiungi allo scontro"** (solo in partita, solo master): apre un foglio con le creature del nodo e le quantità salvate, modificabili, poi la stessa aggiunta del bestiario (`buildCreatureEntries` + `Combatant.addMany`: nomi numerati, HP medi, iniziativa tirata). I personaggi non si aggiungono. Aperto dalla home il bottone non c'è.
- **Limiti**: 50 grafi per master, 200 nodi e 400 rami per grafo, testi accorciati (titolo 80, note 4000, nomi 60); oltre il limite il bottone si disattiva con un messaggio.
- **Telefono**: oltre alla maniglia (mouse), "Collega a…" nel pannello del nodo e poi un tocco sul nodo di arrivo; il trascinamento di un nodo su touch parte dopo una breve pressione (stesse soglie `touchIntent`), altrimenti il dito sposta la vista.
- **Regola mancante**: un errore `PERMISSION_DENIED` su `plotGraphs` mostra un messaggio chiaro ("manca la regola di Firebase per le Trame, vedi CLAUDE.md"); la home legge solo `index/`, il grafo intero solo quando lo si apre.
- **In partita**: l'editor è un livello a schermo intero sopra la mappa (`state.ui.plotOpen` → `#view-combat[data-plot]`); mentre è aperto le scorciatoie e i gesti della mappa sotto non ricevono nulla. Offline vale quello che vale per il resto (cache di Firebase), nessun comportamento speciale.

## Lasciato a chi costruisce

Forma esatta dei cartigli e delle maniglie, dimensioni su telefono, ordine dei campi nel pannello, testo delle etichette dei tipi.
