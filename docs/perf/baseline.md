# Misura di partenza (tappa 0)

Data 2026-12-12 (rimisurato dopo il fix dei sussurri in ?perf), Chrome 158.0.8127.108, commit di partenza f20be57 (più l'estrazione di `_onSessionData` e l'aggancio `?perf`).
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
