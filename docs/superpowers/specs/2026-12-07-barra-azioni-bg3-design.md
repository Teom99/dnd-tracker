# Barra azioni stile Baldur's Gate 3 — design

Data: 2026-12-07 · Stato: in approvazione · Sostituisce il tentativo del 2026-12-06 (branch `barra-azioni`, 09a07ff, annullato su `main` con 8e3df84).

## Perché

Il tavolo vuole il sito "più giocabile": durante il turno ogni giocatore deve vedere **a colpo d'occhio tutto quello che il suo personaggio può fare**, come nella hotbar di BG3, e farlo con un clic. Il tentativo di ieri è stato scartato perché era una barra a scorrimento di **blocchetti testuali** che, cliccati, **non facevano niente**. Questa versione è l'opposto: icone quadrate senza testo, raggruppate per tipo, coerenti con la scheda del personaggio, e ogni icona porta all'azione vera (finestra Attacca/Cura, area sulla mappa, lancio).

Esempi che l'utente vuole funzionanti: un nano barbaro vede **Ira** tra le capacità; un mago vede **i suoi** incantesimi della scheda; un giocatore multiclasse monaco con molti attacchi per turno capisce cosa gli resta.

## Obiettivi

- Barra a icone quadrate (game-icons.net, CC BY 3.0, come il resto del sito), tooltip ricco al passaggio del mouse (nome, costo, tipo, danno/cura, gittata, descrizione breve, usi/slot).
- Gruppi: **azioni base · armi e classe · incantesimi · oggetti**.
- Contenuto derivato dalla scheda del personaggio, mai una lista separata da mantenere.
- Ogni icona fa qualcosa di concreto (vedi "Clic").
- Risorse del turno (Azione / Azione bonus / Reazione) come **promemoria** che si aggiorna da solo, mai un blocco.
- Desktop: barra unica a gruppi (variante A del mockup). Telefono: barra compatta con linguette di filtro (variante B).
- Attivabile e disattivabile da ciascun giocatore (menu), accesa di default; spenta resta il dock di oggi.

## Non obiettivi (di questa prima tappa)

- Effetti attivi sui segnalini (tappa 2, sotto).
- Barra del master per le creature (tappa 3, sotto).
- Riordino a trascinamento, barre personalizzate, scorciatoie da tastiera.
- Tiro automatico dei dadi: i danni li scrive il giocatore dopo averli tirati al tavolo (resta possibile usare il vassoio dadi a parte).
- Validare le regole: il sito non impedisce mai un'azione.

## Anti-obiettivi (sarebbe un fallimento anche se funzionasse)

- Icone con testo dentro o elenchi di parole al posto delle icone.
- Icone cliccabili che non fanno niente.
- Due icone uguali per due cose diverse nella stessa barra (per gli incantesimi: un'icona per incantesimo, non per scuola).
- Un secondo contatore da tenere allineato a mano con la scheda (slot, usi, quantità vivono nella scheda).
- Una barra che scrive su Firebase dal listener o che si ridisegna rubando focus/clic (vedi pattern del CLAUDE.md).

## Approcci considerati

**Da dove vengono le capacità di classe** (la scheda le ha solo come nome + testo libero, `classFeatures/{id}: {name, description, level}`):
1. Catalogo: elenco curato delle capacità attive SRD con costo, usi, icona, riconosciute per nome. Zero lavoro per il giocatore, ma una capacità scritta diversa o homebrew non compare.
2. A mano: ogni capacità della scheda ha un interruttore "nella barra" con costo e usi. Universale ma ogni giocatore deve configurarsi.
3. **Scelto — entrambi**: il catalogo riconosce da solo; per ciò che non riconosce c'è l'interruttore a mano. Stesso meccanismo per gli oggetti.

**Icone degli incantesimi:**
1. Una per scuola: scartata dall'utente (due incantesimi della stessa scuola non si distinguono).
2. Icona della scuola + iniziali: brutta, non BG3.
3. **Scelto**: un'icona game-icons per ciascuno dei 339 incantesimi SRD, **colorata col colore della sua scuola** (`SCHOOLS` in `spellBook.js`); per gli incantesimi aggiunti a mano un selettore d'icona nel modulo, con riserva "icona della scuola sbiadita + iniziali" se non scelta. Prova su 63 incantesimi approvata dall'utente, con 5 correzioni (sotto).

**Forma:** barra unica a gruppi (A) per desktop, barra a linguette (B) per telefono — scelte dall'utente sul mockup. La variante C (due ali attorno al ritratto) scartata.

## Cosa contiene la barra (giocatore)

Fonte unica: la scheda aperta del proprio combattente (stessa condizione già usata dal selettore d'azione: proprio combattente, non master, `sheetMatchesCombatant`). Senza scheda giusta la barra mostra solo le azioni base e i bottoni di servizio.

| Gruppo | Fonte | Costo | Note |
|---|---|---|---|
| Azioni base | elenco fisso: Scatto, Disimpegno, Schivata, Aiuto, Nascondersi, Spinta, Lotta, Preparare | Azione | Nessun "Attacco" generico: gli attacchi sono le armi |
| Armi | `attacks/` della scheda; numeri da `attackNumbers` (`actionLink.js`) | Azione (un attacco) | Icona: catalogo per nome dell'arma (spada lunga, ascia, arco, pugnale, bastone, mazza…), riserva generica "arma" |
| Classe | `classFeatures/` riconosciute dal catalogo + quelle segnate a mano | dal catalogo o scelto a mano | Usi: da `classStats` se il catalogo/l'utente indica l'etichetta (es. "Ire", "Ki"); altrimenti nessun numero |
| Incantesimi | trucchetti + incantesimi **preparati** (`actionOptions`: se nessuno è segnato preparato, tutti) | da `castType` del libro (`action`/`bonus`/`reaction`; minuti/ore = nessun segnalino) | Livello in numero romano; slot accanto al ritratto; spento se non c'è uno slot libero di quel livello o superiore |
| Oggetti | `inventory/` riconosciuti dal catalogo oggetti (pozioni, pergamene, acqua santa, olio, frecce/munizioni, fiaccola…) + segnati a mano | dal catalogo | Numero = `quantity`; a quantità 0 l'icona è spenta |

Ordine: azioni base, armi, classe, trucchetti, incantesimi per livello, oggetti. Nessun riordino.

**Barra o dock di oggi: sceglie il giocatore** (decisione dell'utente). Voce di menu "Barra azioni" con interruttore; **accesa per impostazione predefinita**; scelta salvata sul dispositivo (`localStorage`, come il tema; es. `dnd-action-bar`), non su Firebase. Spenta: il dock di oggi, identico (popover Incantesimi compreso). Accesa: la barra, con come bottoncini sul bordo destro Attacca e Cura generici (per qualcosa non in barra), Dadi, Note, Fine turno; ritratto, vita e anello XP a sinistra come oggi. Il dock di oggi **non si cancella**: le due versioni convivono (costo accettato: le correzioni future toccano entrambe; vantaggio: in partita, se la barra dà problemi, si spegne). Lo stato si applica come gli altri stati UI (`#view-combat[data-…]` via `CombatChrome`), e anche `--dock-h` del foglio iniziativa deve seguire quella visibile.

### Catalogo (nuovo, dati)

Un modulo dati puro (es. `src/data/actionCatalog.js` o JSON in `data/`) con:
- **capacità di classe attive** SRD delle 12 classi (~30): nome IT e varianti (IT/EN, con e senza articoli), costo, icona, etichetta della risorsa in `classStats` se esiste (es. Ira → "Ire"/"Ira", Raffica di colpi → "Ki"/"Punti focus"), eventuale flag `extraAttacks` (vedi sotto). Le capacità passive (Difesa senza armatura…) non sono nel catalogo e non compaiono.
- **oggetti usabili** comuni con costo e icona.
- **armi** comuni → icona.
- **incantesimi**: chiave del libro (`srd-2024_…`) → nome icona game-icons. Il costo viene dal libro, non dal catalogo.

Riconoscimento per nome con la stessa normalizzazione già esistente (`normName`/`foldText` in `actionLink.js`).

### Interruttore a mano

Nella scheda, su ogni capacità di classe e ogni oggetto non riconosciuti: "nella barra" + costo (Azione / Bonus / Reazione / nessuno) + icona da un selettore con ricerca. Salvato sulla voce stessa (es. `classFeatures/{id}/bar: {cost, icon, statLabel?}`, `inventory/{id}/bar: {…}`).

**Attenzione:** `CharacterSheet.updateClassFeature` e `updateInventoryItem` oggi fanno `set` dell'intera voce e **cancellerebbero** `bar` (e `updateClassFeature` già perde `level`). Vanno cambiate in `update` dei soli campi modificati. L'import Excel (`IMPORT_FIELDS`) sovrascrive `classFeatures`/`inventory`: le impostazioni a mano si perdono a un reimport — accettabile, va detto nell'anteprima dell'import.

## Icone

- Fonte: game-icons.net (CC BY 3.0), tracciati estratti come in `icons.js` (senza lo sfondo `M0 0h512v512H0z`), crediti in `CREDITS.md` (una riga per icona o un rimando all'elenco).
- Le icone della barra sono **tante** (339 incantesimi + catalogo): non vanno in `icons.js`, ma in un file dati caricato su richiesta, come `spells-2024.json` (cache condivisa, evento di caricato). Nome suggerito `data/action-icons.json` `{nome: [tracciati]}`.
- Colori: armi = `--c-text`, classe = `--c-gold`, oggetti = `--c-pc`, incantesimi = colore della scuola (`SCHOOLS`, è un dato: eccezione ai letterali già documentata).
- Prova approvata: 63 incantesimi di Mago/Chierico/Druido + capacità di Guerriero/Mago/Chierico/Druido (mockup in `.superpowers/brainstorm/…/prova-icone.html`). **Correzioni chieste dall'utente:** Palla di fuoco prende l'icona di Dardo di fuoco (`burning-meteor`) e Dardo di fuoco ne ha una nuova; Dardo incantato deve mostrare tre dardi; nuove icone per Passo velato, Silenzio, Incanalare divinità. Già notate da Claude: Raggio di gelo (sembra corallo), Guardiani spirituali, Passare senza tracce (troppo piccola).
- Processo per gli altri 276 incantesimi e il catalogo: primo giro di Claude, poi galleria da scorrere e segnare per l'utente (come la prova), poi correzioni. Le icone si scelgono prima di implementare la barra.

## Risorse del turno (promemoria)

- Tre segnalini accanto al ritratto: ● Azione (verde), ▲ Azione bonus (arancio), ◆ Reazione (viola). Colori nuovi da definire come variabili `--c-*` in entrambi i temi.
- **Si spengono da soli alla conferma** di un'azione col costo corrispondente; si riaccendono all'inizio del turno del personaggio; un clic li accende/spegne a mano. Non bloccano mai niente.
- **Attacchi multipli:** se la scheda ha "Attacco extra" (o capacità del catalogo con `extraAttacks`), il segnalino Azione conta gli attacchi ("1 di 2"): ogni attacco con un'arma ne consuma uno, l'ultimo spegne l'Azione. Guerriero 11/20 → 3/4 attacchi dal catalogo per livello. Le capacità a Azione bonus del monaco (Raffica di colpi, Arti marziali) spengono il triangolo e scalano la risorsa da `classStats`.
- Dove si salvano: sul combattente (dato di gioco a bassa frequenza, sotto `sessions/{code}/combatants/{id}/turnUse`: `{action, attacks, bonus, reaction, turnKey}`). L'azzeramento avviene **nell'azione che avanza il turno** (stessa scrittura di `nextTurnAtomic`/`jumpTurnAtomic`, o una `update` subito dopo nella stessa azione utente), **mai nel listener**. In alternativa un `turnKey` (round + id del turno) che, se diverso da quello corrente, fa leggere i segnalini come pieni: niente scrittura all'avanzamento. Scelta lasciata al piano; preferenza per `turnKey` (nessuna scrittura in più su transazioni delicate).
- Il master **non** vede i segnalini dei giocatori (decisione del 2026-12-06).
- Stesso concetto del branch `barra-azioni` (`combatants/{id}/economy`): si può recuperare codice da lì, ma non l'interfaccia.

## Clic

Il consumo (slot, quantità, segnalini) avviene **alla conferma**, mai al clic: un clic sbagliato si annulla chiudendo la finestra. "Annulla ultimo danno/cura" restituisce già lo slot; deve restituire anche la quantità dell'oggetto e il segnalino.

| Clic su | Succede |
|---|---|
| Arma, incantesimo a bersaglio (attacco o TS su creature scelte), oggetto che fa danno | Si apre la finestra Attacca (`openDockActionModal('damage')`) con azione già scritta e slot già scelto. Bersagli dall'elenco; **a finestra aperta un clic su un segnalino della mappa lo spunta/toglie**. Danni scritti a mano. Conferma = danni + slot + segnalino |
| Incantesimo/oggetto che cura | Stessa cosa con la finestra Cura |
| Incantesimo ad area | Parte lo strumento Area con forma e misura dell'incantesimo; piazzata l'area si apre la finestra Attacca con le creature dentro già spuntate (stesso calcolo di `#area-hit`) |
| Incantesimo senza tiro di danno/cura (Scudo, Benedizione, Passo velato…) | Piccolo foglio "Lancia Scudo · slot I" (`askConfirm`/`openSheet`); conferma = slot + segnalino + voce nel diario. Passo velato (e simili teletrasporti) dopo il lancio attiva lo strumento Muovi |
| Capacità di classe | Come sopra secondo il tipo (Ira → foglio di conferma; Recuperare energie → Cura su sé stessi); scala l'uso da `classStats` se collegato |
| Azione base | Dichiara l'azione (`currentAction`) e scrive nel diario; nessuna finestra; spegne l'Azione |
| Icona spenta | Tooltip col motivo ("nessuno slot di livello II libero"); il clic apre comunque la finestra senza consumo (promemoria, non blocco) |

**Area e forma dagli incantesimi:** il file del libro non ha un campo area. Va ricavata dal testo inglese (`(\d+)-foot[- ](radius|long|…) (Sphere|Cone|Line|Cube|Emanation|Cylinder)`) in `scripts/build-spells.py` e salvata nel JSON (`area: {shape, sizeFeet}`), convertita in metri come il resto. Conteggi nel JSON attuale: Sphere 28, Cube 24, Emanation 13, Cylinder 8, Cone 6, Line 3. La mappa sa fare cerchio/cono/linea: **Sphere, Emanation e Cylinder → cerchio; Cube → cerchio finché non si aggiunge il quadrato** (limite accettato, da dire nel tooltip). Gli incantesimi aggiunti a mano non hanno area: si piazza scegliendo la forma a mano.

**Distinguere "a bersaglio" / "area" / "senza danno":** dai dati del libro (`attack`, `save`, `damageTypes`, `area` nuovo, parola "heal"/"regain" nel testo) — regola pura e testata nel modulo logico, con eccezioni scritte nel catalogo quando la regola sbaglia.

## Telefono

Variante B: larghezza fissa, linguette a sinistra (Tutto, Base, Armi e classe, Incantesimi, Oggetti). "Tutto" mostra le icone dei gruppi in ordine finché ci stanno; le altre linguette filtrano. Tooltip al tocco prolungato; tocco breve = clic. Il foglio dell'iniziativa e `--dock-h` (`InitSheet.js`) devono continuare a funzionare con la nuova altezza.

## Tappe

1. **Barra giocatore** (questo documento): icone + catalogo + interruttore a mano, gruppi, tooltip, clic, risorse del turno, area dagli incantesimi, desktop + telefono.
2. **Effetti attivi** (design a parte prima di iniziarla): ogni incantesimo o capacità con durata (tutto tranne "Istantaneo") lascia un'icona sul bordo del segnalino dei bersagli (max 3 + "+N", colore della scuola) e una riga nella card (chi l'ha lanciato, quanto manca, X per togliere). Scadenza: quelli in round scadono al cambio turno (Scudo all'inizio del turno successivo di chi l'ha lanciato, 1 minuto = 10 round), quelli lunghi restano finché qualcuno non li toglie; li tolgono chi l'ha lanciato e il master. Concentrazione: un nuovo incantesimo a concentrazione dello stesso personaggio toglie il precedente. Dati sul combattente bersaglio; pulizia nell'azione di cambio turno, mai nel listener.
3. **Barra del master**: le azioni della creatura di turno dal bestiario (`monsterKey`, `sanitizeMonster`), icona generica per tipo di attacco (morso, artiglio, arma, soffio, incantesimo…), stessi clic. Il dock del master segue il turno.

## Scelte di Claude (dopo la revisione, da controllare)

1. **Le icone vengono prima del codice.** La tappa 1 parte con la cura delle icone: primo giro di Claude, galleria all'utente, correzioni. Solo dopo si costruisce la barra. Finché un'icona manca, si usa la riserva generica del gruppo (arma / capacità / scuola + iniziali / oggetto). Il mockup sta in `.superpowers/` (ignorato da git): conta solo `data/action-icons.json`.
2. **Il catalogo lo scrive Claude**, partendo dall'SRD 5.2.1 (regole 2024), e l'utente lo rivede nella stessa galleria. Attacchi per Azione: Barbaro, Monaco, Paladino, Ranger e Guerriero hanno 2 attacchi dal 5° livello; il Guerriero ne ha 3 dall'11° e 4 dal 20°. Nei multiclasse si prende il valore più alto, non la somma: le regole non le sommano.
3. **I segnalini del turno** stanno in `combatants/{id}/turnUse`. Li scrive chi può modificare il combattente (`canEdit`: il proprietario e il master). Il master non li vede nella sua interfaccia. "Annulla" ripristina slot, quantità dell'oggetto e segnalino insieme.
4. **Come si classificano gli incantesimi** (a bersaglio / area / cura / senza danno): una regola sui dati del libro, più un breve elenco di eccezioni. La regola si fa girare su tutti i 339 incantesimi e il risultato si controlla una volta sola, come tabella nella pagina di test. Non si rivede a mano ogni incantesimo.
5. **L'interruttore a mano** sta sulla riga della capacità (scheda Capacità) e dell'oggetto (scheda Zaino): un bottoncino "barra" apre un piccolo foglio con costo, icona (selettore minimo con ricerca, lo stesso del modulo degli incantesimi aggiunti) e risorsa collegata. L'anteprima dell'import avvisa che le impostazioni della barra si perdono.
6. **Bersagli sulla mappa:** con la finestra Attacca/Cura aperta, un clic su un segnalino lo spunta o lo toglie e **non** lo muove né lo seleziona. La finestra ha la precedenza su Muovi. Chiusa la finestra, tutto torna come prima.
7. **Testo del riquadro descrittivo:** per gli incantesimi viene dal libro, in italiano. Per le capacità del catalogo è un testo breve in italiano scritto nel catalogo; per quelle a mano è la descrizione della scheda, accorciata. Per le armi sono i numeri di `attackNumbers` e le note.
8. **Branch:** se ne crea uno nuovo da `main`. Da `barra-azioni` si recupera solo il codice utile (per esempio l'azzeramento di `economy`), copiandolo a mano: niente merge, perché quel branch su `main` risulta già unito e poi annullato.

## Lasciato al piano / al costruttore

- Nomi di file e moduli (logica pura testata in `test/*.html` per: costruzione della barra dalla scheda, riconoscimento catalogo, classificazione degli incantesimi, conteggio attacchi, parsing dell'area).
- `turnKey` o azzeramento esplicito per i segnalini.
- Come la finestra Attacca riceve l'azione precompilata e la mappa spunta i bersagli (estensione di `openDockActionModal` e del clic sui segnalini in `GridUI`).
- Rispetto dei pattern del CLAUDE.md: niente scritture nel listener, `captureFocusState` se la barra contiene input (non dovrebbe), `composedPath` per i clic fuori, nessun colore letterale tranne i dati (scuole), `aria-label`/`title` su ogni icona-bottone, nessuna emoji.
- Aggiornare CLAUDE.md (architettura, modello dati, pattern) a fine tappa.
