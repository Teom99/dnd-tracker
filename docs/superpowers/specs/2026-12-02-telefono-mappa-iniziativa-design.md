# Telefono: gesti sulla mappa e iniziativa da trascinare — design

Data: 2026-12-02 · Primo dei quattro lavori per il master (telefono → bestiario 2024 → incontri preparati → nebbia di guerra).

## Perché

Al tavolo, da telefono, vengono automatici due gesti che oggi non funzionano: **pizzicare la mappa per lo zoom** e **scorrere col dito per vedere i personaggi** del combattimento. Oggi lo zoom si fa solo coi bottoni +/−, il trascinamento sposta la mappa solo a zoom > 1, e l'iniziativa è un foglio che si apre toccando la striscia del turno in alto. Obiettivo: che il telefono si usi coi gesti che la mano fa da sola, senza perdere la mappa mentre si guardano i personaggi. Tutto nello stile "Manuale" (variabili `--c-*`, icone da `icons.js`, niente emoji).

## Obiettivi

1. **Gesti sulla mappa** (ovunque ci sia il touch: telefono e tablet)
   - Due dita: pizzico = zoom centrato tra le dita; trascinamento a due dita = spostare la mappa. Sempre, con qualunque strumento (Muovi, Area, Traiettoria, Disegna, muri del master).
   - Un dito: fa quello che fa lo strumento scelto. Con "Muovi", trascinare (non toccare) sposta la mappa, come oggi.
   - Bottoni +/−, reset e "Adatta allo spazio" restano.
2. **Iniziativa da trascinare** (solo layout telefono, ≤760px) — scelta A dell'utente
   - Sotto la mappa una **maniglia sempre visibile**: turno attuale e prossimo (le stesse informazioni dell'attuale `#turn-pill`).
   - Trascinandola su diventa l'elenco dell'iniziativa a **metà schermo**; più su, a **schermo pieno**. Giù per richiudere. Toccare la maniglia alterna chiuso ↔ metà.
   - Toccare una card apre il dettaglio come oggi (`#panel-side` a tutto schermo).
   - La mappa resta visibile e usabile sopra il foglio a metà.

## Non-obiettivi

- Nessun cambiamento al layout desktop/tablet largo (>760px), salvo i gesti a due dita che valgono anche lì sul touch.
- Zoom col pizzico del trackpad (`ctrl`+rotella) sul desktop: non ora.
- Nessuna modifica a Firebase: zoom, pan e altezza del foglio sono stato locale.
- Non si rifanno card, dock o dettaglio: cambia solo come si arriva all'elenco.

## Anti-obiettivi (sarebbe un fallimento anche se "funziona")

- Un pizzico che lascia segni: un muro, una pennellata, un segnalino spostato o un'area piazzata dal primo dito appoggiato.
- Il browser che zooma la pagina intera al posto della mappa, o la pagina che "rimbalza" mentre si trascina il foglio.
- Pizzico a scatti: oggi ogni `pointermove` del pan ricostruisce tutto l'SVG (`_reRenderCallback`); con due dita sarebbe lento.
- Il foglio che si apre da solo mentre si gioca sulla mappa, o che copre i bottoni del dock del giocatore.

## Com'è oggi (da tenere presente)

- `#grid-container` ha `touch-action: none`. Due gestori `pointerdown` separati: `_bindCellPaint` (muri, disegno, forme, secchiello) e il pan in `initGridControls` (`GridUI.js` ~1185, solo `_zoom > 1`, un puntatore alla volta, `_panStart`). Il clic sulla cella (muovere segnalini, area, traiettoria) passa da `click`.
- Zoom: `_zoom` 1–4, `_panX/_panY` sullo spazio del viewBox; `_zoomTo(z)` zooma attorno al centro.
- Telefono: `#turn-pill` in cima allo shell apre `#panel-init` come foglio dal basso (`data-init-sheet="open"`, `translateY`, `.sheet-dim` dietro); `#my-dock` (solo giocatori) sta in fondo allo schermo.

## Approcci considerati

Gesti sulla mappa — una sola strada sensata: due dita = zoom/pan sempre, un dito = strumento. Scartati "un dito sposta sempre la mappa" e un interruttore "modalità sposta": obbligano a scegliere tra muovere la mappa e giocare, e al tavolo ci si sbaglia.

Personaggi sul telefono:
- **A. Foglio trascinabile a tre altezze** (scelto dall'utente): corrisponde al gesto di scorrere su, la mappa resta. Costo: gestione del trascinamento, convivenza col dock.
- B. Striscia orizzontale di ritratti: economica ma nomi e vita poco leggibili.
- C. Due schede Mappa/Combattenti: semplice, ma la mappa sparisce.

## Design

### Gesti sulla mappa

- **Riconoscimento a due dita**: si tengono i puntatori attivi sul `#grid-container`. Quando ce ne sono due, si entra in "gesto": zoom = rapporto fra distanza attuale e iniziale delle dita × zoom iniziale (limitato a 1–4); il punto della mappa sotto il centro delle dita resta sotto il centro delle dita (zoom ancorato, non al centro dello schermo); lo spostamento del centro sposta la mappa.
- **Niente segni dal primo dito** *(mia scelta)*: un'azione a un dito che lascia segni (muro, pennellata, forma, secchiello) non scrive finché non è chiaro che non è un pizzico. Regola: il primo dito "parte" quando si muove oltre una piccola soglia **oppure** dopo ~120 ms senza secondo dito; se il secondo dito arriva prima, il primo non fa nulla. Se una pennellata è già partita e arriva il secondo dito, la pennellata finisce lì (quello che è dipinto resta, ed è un solo passo di annulla). Dopo un gesto a due dita, il `click` che il browser emette alla fine non deve muovere segnalini né piazzare aree/traiettorie (si sopprime il prossimo click se c'è stato un gesto).
- **Fine gesto**: sollevando un dito si resta fermi (nessun salto); per ricominciare a usare lo strumento si alzano tutte le dita.
- **Prestazioni**: durante il gesto si aggiorna solo il `viewBox` dell'SVG esistente (e lo strato dei cursori, che dipende dalla matrice schermo↔SVG), a ogni frame (`requestAnimationFrame`); un `renderGrid` completo solo a fine gesto. Lo stesso trattamento conviene al pan a un dito esistente.
- **Pagina**: il resto della schermata di combattimento su telefono non deve zoomare né rimbalzare col pizzico (`touch-action` adeguato su shell/foglio, `overscroll-behavior: contain` sull'elenco). Il `<meta viewport>` resta com'è (niente `user-scalable=no` sulla pagina intera: le altre viste restano zoomabili).
- La matematica (zoom ancorato, limiti del pan, soglia del primo dito) va in una funzione pura testata in pagina, come le altre in `src/logic/` *(mia scelta: `src/logic/touchGestures.js` + `test/touchGestures.html`)*.

### Foglio dell'iniziativa (≤760px)

- **Tre altezze**: *chiuso* (solo la maniglia, ~56px), *metà* (~50% dell'altezza visibile), *pieno* (fino sotto la topbar). Sopra `#my-dock` quando c'è (giocatori), a filo del fondo per il master, rispettando `safe-area-inset-bottom`.
- **Maniglia**: un tratto in alto al centro (la "presa") + turno attuale (ritratto/iniziale col colore del tipo, nome) e "poi: X". È la `#turn-pill` di oggi spostata in fondo: in cima allo shell sparisce, così la mappa guadagna una riga *(mia scelta)*. È un `<button>` con `aria-expanded` e `aria-label` "Apri l'iniziativa"/"Chiudi l'iniziativa"; tocco = chiuso ↔ metà; da tastiera Invio fa lo stesso.
- **Trascinamento**: il foglio segue il dito; al rilascio va all'altezza più vicina, tenendo conto della velocità (una spinta veloce su/giù salta all'altezza successiva). Dall'elenco: se l'elenco è scrollato in cima e si trascina giù, si trascina il foglio, non l'elenco (come i fogli di iOS/Google Maps). Animazione breve (~200 ms, `ease`), nessuna con `prefers-reduced-motion`.
- **Mappa sopra**: a *metà* niente velo scuro e la mappa resta usabile; a *pieno* il velo `.sheet-dim` torna e un tocco sul velo riporta a *metà*. Il bottone `#btn-init-close` (X) chiude.
- **Contenuto**: l'elenco di `#panel-init` com'è oggi (densità Compatta/Dettagli comprese). Toccare una card apre il dettaglio a tutto schermo; chiudendo il dettaglio il foglio torna all'altezza in cui era.
- **Chi ha il turno in vista**: quando il foglio passa da *chiuso* a *metà* o *pieno*, l'elenco scorre da solo fino alla riga del turno attivo (approvato dall'utente). Non scorre mentre è già aperto (i cambi di turno non spostano ciò che si sta leggendo).
- **Stato**: `state.ui.initSheetOpen` (booleano) diventa un'altezza *(mia scelta: `state.ui.initSheet: 'closed' | 'half' | 'full'`, scritta da `CombatChrome.set` su `#view-combat[data-init-sheet]`)*. Locale, mai su Firebase; si azzera in `exitToHome`. Durante il trascinamento l'altezza è uno stile inline temporaneo, poi si consegna all'attributo.
- **Si apre solo per mano dell'utente**: nessun cambio di turno o snapshot apre o chiude il foglio. Il listener di sessione aggiorna soltanto il contenuto della maniglia (già oggi `turn-pill-name/next`).
- **Popover del dock** (Incantesimi, Altro, Note, Dadi): oggi sono a `bottom: 180px` sopra il dock; restano sopra il foglio chiuso. Se il foglio è a metà o pieno e se ne apre uno, il foglio torna *chiuso* *(mia scelta)*.

### Risposte della revisione (scelte mie, segnate come tali)

- **Dove sta il foglio chiuso**: la maniglia occupa il fondo dello shell **nel flusso**, quindi la mappa finisce sopra di essa e i bottoni flottanti dello zoom (in basso a destra della mappa) non si sovrappongono. Per il master è l'ultima cosa in basso; per i giocatori sta subito sopra `#my-dock`. La barra degli strumenti della mappa è in alto e non è toccata.
- **Foglio a metà o pieno**: si **sovrappone** alla mappa, che non si ridimensiona (niente ri-adattamento a ogni trascinamento). La parte coperta si raggiunge spostando la mappa; tocchi e gesti sulla parte visibile funzionano.
- **Un dito con "Muovi" a zoom 1**: non succede niente, come oggi (la mappa intera è già visibile, non c'è dove spostarsi). Il pan a un dito vale a zoom > 1, su touch e mouse, come oggi.
- **Mouse e desktop**: il comportamento col mouse non cambia (clic, trascinamento dei muri e del disegno, pan). L'attesa di ~120 ms del primo dito vale **solo per `pointerType === 'touch'`**: col mouse la pennellata parte subito. Se i gestori dei puntatori vengono unificati, il percorso del mouse va riprovato a mano (muri, pennello, forme, secchiello, pan, clic su cella) oltre ai test puri.
- **Dettaglio sopra il foglio**: `#panel-side` (z-index 58) si apre sopra il foglio (56) e il suo velo; l'altezza del foglio resta memorizzata e, chiuso il dettaglio, il foglio è ancora lì com'era.

## Vincoli

- Stile: solo variabili di `base.css`, icone da `icons.js`, un solo `.btn--primary` per schermata, testi in italiano.
- Pattern del progetto: i nodi statici non si ricreano via `innerHTML`; i clic fuori usano `composedPath`; `CombatChrome.apply()` dopo ogni modifica di `state.ui`.
- Nessuna libreria esterna (niente Hammer.js): pointer events nativi.
- Da provare davvero su un telefono (iPhone Safari e Chrome Android) o almeno con l'emulazione touch di Chrome a due dita; il pizzico non si prova col mouse.

## Lasciato a chi costruisce

- Valori esatti di soglie (px, ms, velocità) e altezze, purché rispettino il comportamento sopra.
- Come unificare i due `pointerdown` di `GridUI.js` (consigliato: un solo coordinatore dei puntatori che decide se è gesto, pan o strumento).
- Disegno della presa della maniglia, nel vocabolario "Manuale" (`--c-rule`, `--c-paper*`).
