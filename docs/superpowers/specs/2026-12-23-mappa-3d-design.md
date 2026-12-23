# Mappa 3D esplorabile — progetto

Data: 2026-12-23. Prova usa e getta: `spike/3d/` (non va nel sito; serve da riferimento visivo e va buttata a fine tappa 1).

## Intento

Il master crea un ambiente con pareti, porte, oggetti e nemici; i giocatori lo esplorano passando dalla griglia 2D alla vista 3D con una transizione continua. Al tavolo deve sembrare un diorama da tavolo uscito dal manuale del sito, non un videogioco.

## Obiettivi

- 2D e 3D mostrano gli stessi dati: nessuna mappa doppia.
- **Parità: tutto ciò che si vede e si fa in 2D si vede e si fa in 3D.**
- Gratis: GitHub Pages + Firebase Spark, nessuna API a pagamento.
- Telefono: non deve scaldare. Scena ferma = nessun disegno.
- Stile low poly, superfici piatte, contorno a inchiostro, colori dalle variabili `--c-*`, temi chiaro e notte.

## Fuori dagli obiettivi

Fotorealismo; personaggi animati che camminano o attaccano; piani sopraelevati e scale; visuale in prima persona; generazione di poligoni con l'AI dentro il sito; nebbia "a prova di curioso" (vedi Limiti).

## Approcci considerati

| Approccio | Pro | Contro |
|---|---|---|
| **3D come seconda vista della griglia attuale (scelto)** | riusa sessioni, turni, sincronizzazione; transizione naturale | la mappa resta a caselle e a un piano |
| Scena 3D "esplorazione" separata, con dati propri | più libertà (forme, altezze) | due mappe da preparare e tenere allineate |
| Adottare un tavolo virtuale 3D esistente | parte già fatta | altra architettura, altro stile |

Dalle parole alla mappa: **ponte con una chat gratuita (scelto)**, contro chiave API personale (configurazione, quote, termini d'uso) e modello nel browser (GB di download, solo desktop, qualità bassa). I termini di Gemini richiedono il servizio a pagamento per app offerte in Europa: niente chiave Gemini incorporata.

## Decisioni prese guardando la prova

- Muri: un blocco pieno per casella, un solo materiale per muro (stesso su tutte le facce).
- Muri tutti alti, nessuno si abbassa (deciso dall'utente il 2026-12-23 dopo averli visti: con pavimento attorno erano quasi sempre bassi).
- Porte: due stipiti bassi e l'anta, senza architrave.
- Pietre e mattoni disegnati dal sito su canvas; pavimenti e oggetti dal pacchetto KayKit Dungeon Remastered (CC0), ridipinti.
- Torce automatiche sulle pareti in base alle stanze; il master le sposta o spegne.
- Nebbia di guerra: il master vede tutto; i giocatori vedono in linea d'occhio, le zone già viste restano in penombra senza nemici. **Esplorazione condivisa** da tutto il gruppo.
- Due muri che si toccano per lo spigolo chiudono la vista.
- Transizione: telecamera a picco quasi ortografica coincidente con la griglia, la griglia 2D sfuma, la telecamera si inclina, i muri si alzano, le miniature si mettono in piedi (circa 1,4 s; con `prefers-reduced-motion` cambio secco).

## Tappe

Ogni tappa è usabile da sola e ha il suo piano.

### 1. Vista 3D e transizione, alla pari con la 2D (prossimo piano)

Sui dati che esistono oggi. Il bottone 3D si pubblica solo quando la parità è completa; il piano la divide in passi interni (1a vista, pedine e movimento; 1b strumenti).

**Interfaccia.** La 3D occupa lo stesso riquadro della mappa; topbar, strumenti e riga di opzioni, iniziativa, pannello laterale, dock e barra azioni restano dove sono. L'unico comando nuovo è `2D|3D` accanto allo zoom, per ciascun client (`localStorage`), mai su Firebase. La griglia è la vista di partenza; la 3D parte dalla stessa inquadratura (`_zoom`, `_panX`, `_panY` di `GridUI.js` vanno esposti).

**Parità, elenco da spuntare:** muri (anche in modifica), disegno (pennello, gomma, secchiello, forme, anteprime, annulla/ripeti), aree (piazzamento, anteprima, misura, bersagli), traiettorie e distanze, cursori degli altri, segnalini (anello HP secondo `combatantView`, nomi, taglie multi-casella, morti, selezionato, di turno, ritratto), cerchietti degli effetti e concentrazione, raggio di movimento e anteprima di spostamento, barra dei segnalini, tocco su un bersaglio e finestra Attacca/Cura.

**Come (scelta mia).**
- La logica di interazione di `GridUI.js`, oggi legata all'SVG, si separa dal disegno: le due viste le passano "casella toccata / sorvolata" e usano gli stessi gestori. È la parte più rischiosa perché tocca la 2D: `test/gridLayers.html` e `scripts/smoke.mjs` devono restare verdi.
- Ciò che sta a terra (colori, aree, raggio, traiettorie, anteprime) si disegna su una tela applicata al pavimento, così muri e pedine lo coprono correttamente; la geometria (`shapeCellKeys`, `areas.js`, `trajectory.js`) è quella esistente.
- Nomi, misure, cursori e cerchietti sono elementi sempre rivolti alla telecamera.
- Con uno strumento che disegna, il trascinamento disegna e due dita (o tasto destro) ruotano.
- Tecnica: `three.js` copiato nel repo (così il service worker lo gestisce come il resto), moduli caricati al primo uso tramite `src/utils/lazy.js`; modelli in `assets/3d/`; logica pura (vista, muri da abbassare, inquadratura) in `src/logic/` con pagina di test.
- Prestazioni: disegno solo su cambiamento; 30 fps su puntatore grossolano; risoluzione massima 2; ombre ricalcolate solo se si muove la geometria; luci delle torce solo di notte (4 su telefono, 8 altrove); pezzi uguali raggruppati (`InstancedMesh`) fin da subito, per mappe 20×20 e oltre. La prova faceva circa 600 disegni a fotogramma su 14×10.
- Se WebGL non c'è o i file non si caricano: avviso, resta la griglia.
- Finito quando: sul telefono dell'utente, con una mappa 20×20 e 10 segnalini, ruota fluida, ferma non disegna, e `scripts/smoke.mjs` non cambia.

### 2. Strumenti del master

Materiali di pavimento e muro (temi pronti: cripta, taverna, caverna; bosco da valutare), porte, oggetti, torce. Nodi nuovi sotto `sessions/{code}/` (`floors/`, `doors/`, `props/`, `lights/`, materiale dei muri in un nodo a parte perché `walls/{key}` resta `true`). Vanno inclusi in "Svuota mappa", ridimensionamento griglia, "Resetta incontro" e incontri preparati. In 2D: tinte per i materiali, simboli per porte e oggetti.

### 3. Nebbia di guerra

Calcolata da ogni client; salvato solo l'esplorato (`sessions/{code}/explored/{col_row}: true`). Vale identica in 2D e 3D, anche per aree, cursori e anello HP: ciò che non si vede non si disegna. Interruttore del master (spenta di default) e "Nascondi di nuovo tutto". La prova usa un raggio di 8 caselle.

### 4. Modellini dei personaggi

Pedina predefinita → modello pronto CC0 con colore → modello personale: il giocatore lo genera fuori (Gemini per l'immagine, TRELLIS.2 o Meshy per il `.glb`) e lo carica. Il sito lo semplifica, lo ridipinge e lo salva compresso in un nodo leggibile da tutti, fuori da `sessions/`. Obiettivo circa 300 KB, **da verificare** con un modello vero prima di pianificare la tappa. Niente Firebase Storage (richiede il piano Blaze).

### 5. Dalle parole alla mappa

Il sito scrive la richiesta da incollare in una chat; il master incolla la risposta (mappa in testo/JSON). Il sito la valida (dimensioni, stanze raggiungibili, porte tra muri, nemici dal bestiario su pavimento), mostra l'anteprima e solo dopo scrive.

## Tappa 2, decisioni (2026-12-23, dopo la prova dei terreni)

Sostituiscono quanto sopra dove differiscono.

- Stile dei terreni approvato dall'utente sulla prova: suolo dipinto come immagine unica, bordi irregolari, rive d'acqua. La stessa immagine fa da sfondo in 2D.
- Terreni: pietra, legno, terra, strada, prato, sottobosco, sabbia, neve, acqua, lava. L'acqua è solo aspetto: niente terreno difficile.
- Oggetti: barile, cassa, baule, tavolo, colonna, torcia, pino, quercia, cespuglio, roccia, tronco. Uno per casella, ruotabili, mai in grado di bloccare la vista; bloccano il passaggio tranne torcia e cespuglio.
- Oggetti, alberi e muri sono forme generate dal codice, non modelli scaricati (scelta mia: stesso stile della prova, nessun file in più).
- Temi pronti (cripta, taverna…): rimandati; si scelgono terreno e materiale direttamente.
- Torce (scelta mia): automatiche nelle stanze chiuse, con un interruttore per spegnerle; quelle messe a mano sono oggetti. Non si spostano le automatiche.
- Porte: le apre e chiude chiunque toccandole; niente serrature (proposta, da confermare).
- "Resetta incontro" non tocca la mappa, come oggi per i muri.

## Limiti accettati

- La nebbia nasconde solo a schermo: `sessions/{code}` è leggibile da chiunque abbia il codice, quindi un giocatore esperto può leggere mappa e nemici dagli strumenti del browser.

## Tappa 3, decisioni

Deciso dall'utente (2026-12-23): con la nebbia, le creature mai viste non compaiono ai giocatori nemmeno nell'iniziativa.

Approvate col piano della tappa:
- **Chi guarda**: tutti i personaggi dei giocatori sulla mappa, vista comune. Linea d'occhio da muri e porte chiuse (spigoli compresi), raggio scelto dal master (default 8 caselle).
- **Tre stati**: in vista (tutto); già esplorato (in penombra, senza creature); mai visto (coperto).
- **Creatura "vista"**: la prima volta che entra in vista resta nell'iniziativa anche se poi sparisce dalla mappa. Una creatura non ancora piazzata è "mai vista". Si salva in un nodo a parte, `sessions/{code}/seen/{combatantId}: true` (una scrittura sotto `combatants/` ricreerebbe a pezzi un combattente appena rimosso). Vede chi è `player` o `pet` con HP > 0; le creature alleate sono nascoste come le altre.
- **Turno di una creatura mai vista**: i giocatori leggono "una creatura nascosta", anche nel diario e nell'annuncio.
- **Master**: vede tutto; bottone per vedere come i giocatori; "Nascondi di nuovo tutto". Niente pennello per scoprire a mano in questa tappa.
- **Chi scrive l'esplorato**: il client che muove il segnalino, apre la porta o cambia i muri, nella stessa azione; mai il listener.

## Non verificato

Telefono con mappe oltre 14×10; un modello generato vero (peso e resa della ridipintura); compressione nel browser.
