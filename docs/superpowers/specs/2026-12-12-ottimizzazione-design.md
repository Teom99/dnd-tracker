# Ottimizzazione del sito — design (percorso a tappe)

## Perché

L'utente vuole "il sito più ottimizzato e scritto bene possibile". Oggi funziona, ma:
- ogni snapshot della sessione ridisegna l'intera schermata di combattimento su ogni client (mappa SVG, iniziativa, card, dock/barra, diario): con 5–6 giocatori e mappe grandi i telefoni meno recenti lo sentono, ed è stata la radice di più bug storici (clic mangiati, campi che perdevano il testo), risolti con toppe (`captureFocusState`, `_rendering`, `composedPath`) che restano necessarie;
- il primo caricamento scarica a catena ~60 moduli JS (1,1 MB) e 12 fogli di stile; manca il `preconnect` a `fonts.gstatic.com`;
- `app.js` (~1950 righe) fa da coordinatore di quasi tutto;
- il controllo automatico Modern Web Guidance ha coperto solo ~20% delle guide.

## Obiettivi

- Partita più reattiva, soprattutto su telefono, misurata.
- Primo caricamento più rapido senza cambiare il modo di lavorare.
- Codice più leggibile e diviso per responsabilità, **senza cambiare comportamento**.
- Allineamento alle guide Modern Web Guidance dove non contraddicono le regole del progetto.

## Non obiettivi / anti-obiettivi

- **Niente build** (decisione dell'utente, opzione A): nessun bundler, nessuna GitHub Action di build, i file pubblicati restano quelli scritti; nessuna dipendenza npm a runtime.
- Nessuna nuova funzione di gioco, nessun cambio visivo voluto (salvo correzioni di accessibilità approvate).
- Nessun cambio del modello dati Firebase (salvo che una tappa lo motivi e l'utente lo approvi).
- Anti-obiettivo: una regressione dei bug storici di concorrenza (focus rubato, listener duplicati, transazioni invalidate); un "refactor" che cambia comportamento senza test.

## Approcci per il caricamento (scelto dall'utente: A)

- **A. Senza build**: `modulepreload` dei moduli principali, `preconnect` dei caratteri, CSS uniti in meno file. Scelto.
- B. Bundler esbuild + GitHub Action: un solo file, più veloce al primo avvio, ma passo di build, sviluppo e test da adattare, codice pubblicato diverso da quello scritto. Scartato.

## Tappe

Ogni tappa: design breve (o sezione qui se basta) → piano → esecuzione su branch separato (subagent + revisioni come per le feature) → merge e push su `main` → aggiornamento di `CLAUDE.md`. L'ordine conta: la 0 dà i numeri, la 4 riscrive il codice che la 5 riorganizza.

### Tappa 0 — Misura di partenza
- Script di misura riproducibile in `scripts/` o `test/` (Chrome headless, server locale):
  - caricamento della home e della vista combattimento a freddo (senza cache e senza service worker): tempo fino a pagina pronta, numero e peso delle richieste, LCP se misurabile;
  - con throttling "telefono lento" (CPU 4×, rete Fast 3G) e senza;
  - **costo di un ridisegno della partita**: tempo del listener di sessione su uno snapshot finto con 6 giocatori, 10 creature, mappa 30×30 con muri e colori, effetti e diario lungo (snapshot sintetico, nessun Firebase reale), ripetuto N volte, mediana.
- **"Pronta"** per la home = evento `load` più la home visibile; la vista combattimento si misura con l'imbragatura qui sotto, non con un Firebase vero.
- **Imbragatura**: una pagina `test/perf.html` che importa la pipeline di render della partita con uno snapshot sintetico. Per permetterlo è ammesso un piccolo aggancio in `app.js` senza effetti sul comportamento (es. esportare la funzione che il listener chiama sullo snapshot).
- Risultati in `docs/perf/baseline.md` (committato).

### Tappa 1 — Caricamento iniziale
- `<link rel="modulepreload">` per il grafo **statico** di moduli dell'avvio (gli `import` in testa ai file a partire da `app.js`; gli `import()` dinamici e i dati caricati su richiesta restano fuori), scritto a mano in `index.html`, con un test che percorre gli import statici e segnala un modulo dell'avvio non annunciato.
- `preconnect` a `https://fonts.gstatic.com` con `crossorigin`.
- `preconnect` anche a `https://www.gstatic.com` (SDK di Firebase), che oggi probabilmente domina il caricamento.
- CSS: **restano divisi per area** (la divisione documentata in CLAUDE.md è parte del "scritto bene"); i 12 fogli sono tutti nell'HTML, quindi si scaricano in parallelo (HTTP/2 su GitHub Pages), non a catena. Si uniscono solo se la tappa 0 mostra un costo reale, e a mano (mai un file generato).
- Service worker: aggiornare `CACHE` se cambiano i file.

### Tappa 2 — Dati pesanti su richiesta
- Ricontrollare quando partono `action-icons.json` (600 KB), `spells-2024.json` (790 KB), `monsters-2024.json` (450 KB): caricarli solo quando la vista che li usa compare (es. icone: alla prima barra azioni visibile), mantenendo il comportamento attuale (eventi `dnd:*-loaded`).

### Tappa 3 — Controllo mirato con le guide
- Leggere le guide locali del plugin (nessun `npx`) per: accessibilità (fogli, finestre, focus, annunci), moduli e validazione, reattività (INP: lavoro lungo nei gestori di clic/tasti), prestazioni del rendering (content-visibility, layout thrashing), sicurezza lato client.
- Elenco ragionato come per il controllo automatico (tieni/scarta con motivo, conflitti con CLAUDE.md), approvato dall'utente, poi correzioni.

### Tappa 4 — Ridisegno mirato della partita
- Il listener di sessione confronta lo snapshot nuovo con il precedente per sottoalbero (`combatants`, `grid`, `walls`, `paint`, `templates`, `trajectories`, `effects`, `logs`, `diceColors`, `ship`, …) e chiama solo i renderer interessati; la mappa SVG non si ricostruisce se non cambia nulla che la riguardi.
- Vincoli: restano tutte le regole di CLAUDE.md (nessuna scrittura nel listener, `captureFocusState`, `_rendering`, `composedPath`, listener staccati), lo stato locale che oggi forza un ridisegno (selezioni, strumenti) continua a farlo; test puri della funzione di confronto; misura con lo script della tappa 0.
- Richiede un design suo (prima di toccare il codice) con l'inventario di cosa dipende da cosa. Ordine: prima "salta il renderer se il suo sottoalbero non è cambiato" (piccolo, sicuro); l'aggiornamento incrementale *dentro* un renderer (es. mappa SVG a pezzi) solo dove la misura mostra che serve, deciso nel design della tappa con l'utente.

### Tappa 5 — Codice scritto bene
- Dividere `app.js` per argomento (moduli in `src/views/` come gli esistenti), togliere duplicazioni e codice morto, uniformare i nomi; stesso comportamento.
- Rete di sicurezza: tutti i test in pagina, più una prova automatica in Chrome headless delle schermate principali raggiungibili senza Firebase (home, imbragatura della partita, campionario), più una lista di prove manuali per l'utente.

### Tappa 6 — Misura finale
- Rilanciare lo script della tappa 0, confrontare in `docs/perf/` e riassumere all'utente.

## Scelte di Claude

- **Supporto browser**: si usano le funzioni "Baseline widely available"; per quelle più nuove si seguono le alternative indicate dalle guide. Da scrivere in CLAUDE.md come politica del progetto.
- **Soglie di successo**: fissate dopo la tappa 0 sui numeri veri (es. ridisegno della partita su "telefono lento" almeno dimezzato, caricamento a freddo più rapido), non inventate prima.
- Le prove dal vivo con due dispositivi (Trame, messaggi, barra azioni) e la protezione delle sessioni restano fuori da questo percorso (non sono ottimizzazioni); si possono fare in qualunque momento.

## Lasciato a chi costruisce

Strumenti esatti di misura, come raggruppare i CSS, quali moduli dividere e con che nomi, purché rispettino i vincoli sopra.
