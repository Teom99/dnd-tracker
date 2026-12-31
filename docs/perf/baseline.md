# Misura di partenza (tappa 0)

Data 2026-12-12 (misura sul commit f20be57; rimisurato dopo il fix dei sussurri in ?perf), Chrome 158.0.8127.108, commit di partenza f20be57 (più l'estrazione di `_onSessionData` e l'aggancio `?perf`).
Rilanciabile con `node scripts/perf.mjs --out docs/perf/baseline.json` (cache e service worker disattivati; mediana di 5 caricamenti a freddo e di 20 ridisegni dopo uno di riscaldamento).

| Misura | Desktop (1280x800) | Telefono (390x844, CPU x4, Fast 3G) |
|---|---|---|
| Caricamento home: `load` | 158 ms | 14 884 ms |
| Caricamento home: DOMContentLoaded | 155 ms | 14 871 ms |
| Caricamento home: LCP | 120 ms | 2 664 ms |
| Richieste | 104 | 117 |
| Trasferito | 1 528 KB | 1 606 KB |
| Ridisegno snapshot: mediana | 14,1 ms | 46,9 ms |
| Ridisegno snapshot: p90 | 15,7 ms | 59,3 ms |

Snapshot sintetico (`test/perf-snapshot.js`): 6 giocatori, 10 creature, griglia 30x30, 60 muri, 200 celle dipinte, 4 aree, 3 traiettorie, 6 effetti, 150 voci di diario. Il ridisegno è `_onSessionData`, la stessa funzione del listener di sessione, senza Firebase.

Note: il numero dominante è il caricamento da telefono (grafo di moduli ES a cascata su latenza di 562 ms); `load` aspetta tutto il grafo mentre l'LCP arriva molto prima.

> **Superata** dalla sezione seguente: questa misura usava un server senza compressione (GitHub Pages serve il testo in gzip), quindi la banda pesava 3-4 volte di più.

## Rimisura con gzip e tappa 1

`scripts/perf.mjs` ora comprime il testo con gzip come GitHub Pages, e con `--cache` tiene la cache attiva ma svuotata a ogni caricamento (con la cache disattivata via CDP i `modulepreload` non si abbinano e il numero di richieste sale: la tabella non compressa "dopo" con 197 richieste era in parte questo). Mediana di 5 caricamenti a freddo; dati in `docs/perf/tappa1.json`.

| Telefono (Fast 3G, CPU x4) | Senza preload | Preload completo (77 moduli) | Preload leggero (Firebase + import diretti di app.js, 46 moduli) |
|---|---|---|---|
| `load` | 10 629 ms | 10 360 ms | 10 167 ms |
| LCP | 1 992 ms | 2 424 ms | 2 176 ms |
| Richieste | 105 | 127 | 105 |
| Trasferito | 576 KB | 608 KB | 576 KB |
| Desktop `load` / LCP | 145 / 80 ms | 128 / 100 ms | 133 / 100 ms |

Esito: nessuna variante batte la base su `load` e LCP insieme (il `load` guadagna 2-4%, ma l'LCP peggiora del 9-22%). Tenuti solo i `preconnect` a `www.gstatic.com` e `fonts.gstatic.com`; niente blocco `modulepreload`.
Perché: con latenza 562 ms e il server HTTP/1.1 della misura (6 connessioni per host) le ~105 richieste sono ~18 giri di rete (~10 s) con o senza preload; il preload non toglie i giri, li anticipa e li fa concorrere con CSS e font che bloccano il rendering. GitHub Pages usa HTTP/2 (multiplexing), quindi il collo di bottiglia reale è diverso e questa misura non lo vede: va verificata sul sito pubblicato (o con un server h2) prima di giudicare i moduli.

## Dopo la tappa 2

Moduli usati solo da azioni esplicite (libro degli incantesimi e modulo, bestiario, Trame (editor e pannello del nodo), import/export Excel con xlsx/xlsxWrite/sheetExport, nave, scelta dell'icona, level-up) caricati con `import()` al primo uso (`src/utils/lazy.js`): grafo statico di `app.js` da 77 moduli / 960 KB (non compressi) a 66 / 791 KB (con `pickFile.js`). I tre JSON di `data/` non partono durante il caricamento della home né prima (`dataFiles: []` in entrambe le misure): già su richiesta, nessun cambio.

Stesso computer, stesse impostazioni (`--cache`, mediana di 5), "prima" = commit 3c6c464 rimisurato subito prima, "dopo" = commit 7be5821 più le rifiniture (`node scripts/perf.mjs --cache --out docs/perf/tappa2.json`, 2026-12-12); dati in `docs/perf/tappa2.json`.

| Telefono (Fast 3G, CPU x4) | Prima | Dopo la tappa 2 |
|---|---|---|
| `load` | 10 614 ms | 9 552 ms (−10%) |
| LCP | 1 988 ms | 1 992 ms |
| Richieste | 105 | 94 |
| Trasferito | 576 KB | 519 KB |
| Desktop `load` / LCP | 150 / 84 ms | 135 / 84 ms |
| Ridisegno snapshot (desktop / telefono) | 14,2 / 46,4 ms | 13,3 / 46,5 ms |

**Sito pubblicato (HTTP/2)**, `node scripts/perf.mjs --cache --base https://teom99.github.io/dnd-tracker/` su main (3c6c464, prima della tappa 2), dati in `docs/perf/live-main.json`: telefono `load` 5 551 ms, LCP 1 612 ms, 105 richieste, 580 KB; desktop `load` 229 ms, LCP 96 ms. Con HTTP/2 il telefono impiega circa metà del server locale HTTP/1.1: i numeri locali sovrastimano il costo delle richieste, ma la riduzione del loro numero resta il guadagno principale. Da rimisurare dal vivo dopo la pubblicazione della tappa 2.

## Dopo la tappa 3

Misura del 2026-12-12 (`node scripts/perf.mjs --cache`, mediana di 5). Il computer oggi è più lento di quando si è misurata la tappa 2: la tappa 2 rimisurata subito prima (commit senza la tappa 4 di questa serie) dà telefono `load` 9 845 ms; con le modifiche 9 859-9 881 ms (stesso valore, nel rumore). Ridisegno snapshot telefono 47-52 ms (prima 47), desktop 13-14 ms (prima 14); desktop `load` 140-144 ms (prima 146); LCP telefono 2 072 ms. Detto chiaramente: su questa macchina la soglia assoluta di 9,6 s per il `load` del telefono era già superata prima delle tappe 3 e 4 (la tappa 2 rimisurata dà 9 845 ms); il confronto a parità di macchina non mostra regressioni. La soglia va quindi letta sul rapporto con la base di oggi, non sul numero: nessuna regressione. Il sito pubblicato (HTTP/2) va rimisurato dopo la pubblicazione.

## Prima della tappa 4

Commit 3306338, 2026-12-12, Chrome 158, `node scripts/perf.mjs --cache --out docs/perf/tappa4-prima.json`; mediana / p90 in ms su 20 ridisegni per scenario (`_onSessionData`, snapshot sintetico). Il banco ora misura anche il giocatore (`?perf=player`, barra azioni disegnata) e la cella dipinta fuori griglia (0_30) è corretta in 0_29.

| Scenario | Master desktop | Giocatore desktop | Master telefono | Giocatore telefono |
|---|---|---|---|---|
| Una vita cambiata (master: creatura; giocatore: un PG) | 14,2 / 15,6 | 14,2 / 17,3 | 46,9 / 64,3 | 48,1 / 54,5 |
| Un segnalino spostato | 12,8 / 15,4 | 14,1 / 14,8 | 43,1 / 44,4 | 48,6 / 52,1 |
| Una voce di diario (con la notifica broadcast) | 13,1 / 14,6 | 14,4 / 15,1 | 43,4 / 46,5 | 49,2 / 53,7 |
| Snapshot identico | 13,6 / 14,3 | 14,1 / 14,6 | 42,2 / 43,7 | 48,8 / 53,5 |
| Misto (vita + cella) | 12,8 / 15,8 | 14,3 / 14,8 | 42,8 / 43,8 | 47,0 / 48,6 |

Lettura: ogni scenario costa quanto lo snapshot identico, cioè oggi il ridisegno è sempre completo.

## Dopo la tappa 4

Commit d6995e6 più le rifiniture di questa serie (cancelli del listener, mappa a strati, anteprime sotto il mouse dopo il disegno), 2026-12-12, Chrome 158, `node scripts/perf.mjs --cache --out docs/perf/tappa4-dopo.json`; mediana / p90 in ms, prima = sezione precedente.

| Scenario | Master desktop | Giocatore desktop | Master telefono | Giocatore telefono |
|---|---|---|---|---|
| Una vita cambiata | 14,2 -> 5,3 / 6,8 | 14,2 -> 5,0 / 5,7 | 46,9 -> 15,9 / 20,1 | 48,1 -> 13,4 / 16,5 |
| Un segnalino spostato | 12,8 -> 2,6 / 2,8 | 14,1 -> 3,3 / 3,5 | 43,1 -> 7,9 / 8,2 | 48,6 -> 7,4 / 7,7 |
| Una voce di diario | 13,1 -> 3,6 / 4,3 | 14,4 -> 2,1 / 3,0 | 43,4 -> 5,8 / 6,4 | 49,2 -> 6,0 / 6,4 |
| Snapshot identico | 13,6 -> 1,1 / 1,6 | 14,1 -> 1,0 / 1,3 | 42,2 -> 1,1 / 1,7 | 48,8 -> 1,3 / 1,8 |
| Misto (vita + cella) | 12,8 -> 4,6 / 4,9 | 14,3 -> 5,4 / 5,6 | 42,8 -> 15,8 / 16,5 | 47,0 -> 14,3 / 15,0 |

Soglie: telefono mediana <= 25 ms: rispettata (peggiore 15,9); desktop <= 8 ms: rispettata (peggiore 5,4). Caricamento (stesso computer, stessa sessione di misura): telefono `load` 9 894 ms (9 859-9 881 prima, nel rumore), LCP 2 004 ms, 98 richieste, 529 KB; desktop `load` 152 ms, LCP 92 ms: nessuna regressione. Dati in `docs/perf/tappa4-dopo.json`.

## Dopo la tappa 5

2026-12-13, Chrome 158, `node scripts/perf.mjs --cache --out docs/perf/tappa5.json`; prima = "Dopo la tappa 4". `app.js` da 1990 a 1579 righe; 70 moduli nel grafo statico, 98 richieste (come prima).

| Misura | Tappa 4 | Tappa 5 |
|---|---|---|
| Caricamento desktop `load` / LCP | 152 / 92 ms | 142,5 / 92 ms |
| Caricamento telefono `load` / LCP | 9 894 / 2 004 ms | 10 040 / 2 000 ms |
| Ridisegno master desktop: vita / segnalino / diario / identico / misto | 5,3 / 2,6 / 3,6 / 1,1 / 4,6 | 5,1 / 2,7 / 3,6 / 1,0 / 4,5 |
| Ridisegno giocatore desktop | 5,0 / 3,3 / 2,1 / 1,0 / 5,4 | 4,3 / 3,2 / 1,8 / 0,8 / 5,3 |
| Ridisegno master telefono | 15,9 / 7,9 / 5,8 / 1,1 / 15,8 | 15,8 / 7,2 / 5,8 / 1,3 / 15,6 |
| Ridisegno giocatore telefono | 13,4 / 7,4 / 6,0 / 1,3 / 14,3 | 16,3 / 10,7 / 5,8 / 1,2 / 18,0 |

Lettura: nessuna regressione nel caricamento (telefono +1,5%, nel rumore; la soglia assoluta di 9,6 s era già superata su questa macchina, vedi "Dopo la tappa 3"). Il ridisegno del giocatore da telefono è più lento di tappa 4 (`move` 10,7 contro 7,4 ms), ma un controllo a parte lo dava già ~11 ms prima di questa serie: variazione della macchina, non effetto della tappa 5; le soglie di tappa 4 (telefono <= 25 ms, desktop <= 8 ms) restano rispettate. Il vantaggio della tappa 5 è nella struttura (`app.js` più piccolo, finestre rare fuori dal percorso di avvio), non nei millisecondi.

## Misura finale (tappa 6)

2026-12-16, Chrome 159, commit 91e1a6e (= tappa 5 su `main`). Locale: `node scripts/perf.mjs --cache --out docs/perf/tappa6.json`; sito pubblicato: `node scripts/perf.mjs --cache --base https://teom99.github.io/dnd-tracker/ --out docs/perf/live-tappa6.json`. "Partenza" = la base con gzip ("Rimisura con gzip", senza preload) per il caricamento e la tappa 0 / "Prima della tappa 4" per il ridisegno; il sito pubblicato di partenza è `live-main.json` (3c6c464).

| Misura | Partenza | Fine percorso |
|---|---|---|
| Sito pubblicato, telefono `load` / LCP | 5 551 / 1 612 ms | 4 957 / 1 612 ms (−11%) |
| Sito pubblicato, desktop `load` / LCP | 229 / 96 ms | 279 / 132 ms (rete, vedi sotto) |
| Locale, telefono `load` / LCP | 10 629 / 1 992 ms | 9 975 / 1 996 ms (−6%) |
| Locale, desktop `load` / LCP | 145 / 80 ms | 168 / 116 ms |
| Richieste / trasferito (telefono) | 105 / 576 KB | 98 / 525 KB |
| Moduli JS all'avvio | 77 | 70 |
| Ridisegno master telefono: vita / segnalino / diario / identico / misto | 46,9 / 43,1 / 43,4 / 42,2 / 42,8 | 16,0 / 7,8 / 5,4 / 1,3 / 15,7 |
| Ridisegno giocatore telefono | 48,1 / 48,6 / 49,2 / 48,8 / 47,0 | 15,6 / 10,3 / 5,2 / 1,4 / 17,6 |
| Ridisegno master desktop | 14,2 / 12,8 / 13,1 / 13,6 / 12,8 | 4,9 / 2,5 / 2,9 / 0,9 / 4,3 |
| Ridisegno giocatore desktop | 14,2 / 14,1 / 14,4 / 14,1 / 14,3 | 4,7 / 3,2 / 1,7 / 0,7 / 5,3 |

Soglie: ridisegno telefono ≤ 25 ms (peggiore 17,6) e desktop ≤ 8 ms (peggiore 5,3) rispettate; sito pubblicato telefono ≤ 5,6 s rispettata (4,96 s). Il `load` locale del telefono (9,97 s) resta sopra i 9,6 s fissati dopo la tappa 2: come già scritto in "Dopo la tappa 3", su questa macchina la tappa 2 stessa misura oltre quella soglia, quindi conta il confronto con la partenza (−6%) e il sito vero. I millisecondi del desktop (`load` 145 → 168 ms in locale, 229 → 279 ms dal vivo, LCP sotto i 140 ms) sono nel rumore di una misura sotto i 300 ms con server e rete diversi da un giorno all'altro; nessuna modifica del percorso aggiunge lavoro all'avvio (meno richieste, meno moduli, stessi CSS).

Lettura: il guadagno grosso è il ridisegno della partita (da sempre completo a solo ciò che cambia: 3–30 volte più veloce secondo lo scenario, snapshot identico quasi gratis); il caricamento è migliorato poco perché il collo di bottiglia è il numero di giri di rete di un grafo di moduli senza build, scelta dell'utente (opzione A).

## Revisione del 31/12/2026

Service worker che chiede tutti i moduli insieme dalla seconda visita, CSP, SDK 13.5.1, `boot.js` al posto degli script in linea, caratteri che non fermano la pagina. Server HTTP/2 con ritardo su ogni risposta (come GitHub Pages dal telefono), CPU x4, 180 KB/s con 560 ms e 700 KB/s con 150 ms; prima = `main` a 7c46860.

| `load` / primo disegno | Prima | Dopo |
|---|---|---|
| Prima visita, ritardo 560 ms | 4 935 / 1 620 ms | 5 150 / 1 730 ms |
| Visite dopo, ritardo 560 ms | 2 990 / 1 210 ms | 795 / 705 ms |
| Prima visita, ritardo 150 ms | 1 395 / 500 ms | 1 510 / 550 ms |
| Visite dopo, ritardo 150 ms | 950 / 405 ms | 385 / 290 ms |

Provati alla prima visita (ritardo 560 ms): `app.js` in fondo alla pagina 5 710 / 1 620 ms (la CSP lo nasconde alla lettura anticipata), `modulepreload` di `app.js` e SDK 4 940 / 1 990 ms, SDK con `fetchpriority="low"` 5 070 / 1 785 ms. Tenuto `app.js` nella testata, senza preload: con quello Safari, ricaricando senza service worker, teneva `app.js` vecchio insieme agli altri file nuovi. Ridisegno invariato (`perf.mjs`: telefono 17,1 contro 15,9 ms, desktop 4,8 contro 4,8).

## Soglie di successo

Decise dal controllore, da confrontare con `node scripts/perf.mjs --cache` (stesso computer, stesse impostazioni):

- **Tappa 4**: ridisegno snapshot da telefono, mediana ≤ 25 ms (oggi ~46 ms); da desktop ≤ 8 ms (oggi ~13 ms).
- **Tappe 3 e 5**: nessuna regressione rispetto alla tappa 2: telefono `load` locale ≤ 9,6 s, sito pubblicato (`--base`) ≤ 5,6 s.

Non è misurato il caricamento a freddo della vista di combattimento: serve una sessione Firebase vera (con `?perf` non c'è rete); il costo del suo disegno lo copre il ridisegno dello snapshot sintetico.
