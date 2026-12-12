# Tappa 4: ridisegno mirato della partita (design)

Data 2026-12-12, su main e82812c. È solo un design: nel repo non è cambiato nulla. Misure e prototipo stanno in una copia in `/private/tmp/claude-501/s/390471664446/scratchpad/repo`.

## In breve

- **Dove va il tempo oggi.** Su telefono un ridisegno costa ~43 ms. **La mappa ne prende ~30**: due terzi sono la ricostruzione dell'SVG (~11 ms) e il layout che subito dopo si è costretti a ricalcolare (~15 ms). Le card dei combattenti costano ~7,5 ms, il diario ~3,8, tutto il resto insieme ~1,5 ms.
- **Saltare soltanto i renderer non basta.** Con un cambio di vita o una mossa la mappa va ridisegnata comunque: la barra della vita sta sul segnalino. Il telefono resterebbe a 40 ms (vita) e 32 ms (mossa).
- **Proposta in due pezzi.**
  1. Il listener confronta lo snapshot nuovo con il precedente, sottoalbero per sottoalbero (con `JSON.stringify`, che costa 0,1 ms in tutto), e salta diario, card e mappa quando i loro dati non sono cambiati.
  2. La mappa smette di ricostruire tutto l'SVG. Lo divide in 4 strati: caselle, colore, segnalini, celle cliccabili. Ricostruisce solo lo strato il cui markup è cambiato e tiene l'SVG (e i suoi gestori) fra un disegno e l'altro.
- **Risultato misurato con un prototipo su telefono:** vita 15,8 ms, mossa 8,8 ms, voce di diario 4,9 ms. Lo scenario dello script di misura scende da ~43 a 17,9 ms (soglia 25). Su desktop i valori sono 5,1 / 2,8 / 3,5 ms, e lo scenario dello script 5,3 ms (soglia 8).
- **Rischio principale:** una dipendenza dimenticata lascia a schermo un dato vecchio. Lo contengono tre cose:
  - dentro la mappa il confronto è sul markup generato, quindi non serve nessun elenco di dipendenze;
  - le chiavi dei renderer includono anche lo stato locale che leggono;
  - tutti i ridisegni chiamati dai clic (selezioni, strumenti, eventi `dnd:*`) restano incondizionati.

---

## 1. Inventario: cosa legge ciascun renderer del listener

`_onSessionData` è in `app.js:1735-1851`. Le righe citate sono di main e82812c.

| # | Passo (app.js) | Sottoalberi dello snapshot | Stato locale letto | Note |
|---|---|---|---|---|
| 1 | customSpells, 1739-1745 | `customSpells` | `_lastCustomSpellsJson` | **già confrontato con JSON** (è il modello da seguire) |
| 2 | effetti, 1747-1748 | `effects` | `actionIconExists` (icone caricate) | ricalcola `state.effects`, costo ~0 |
| 3 | turno/annuncio, 1750-1757 | `currentTurnId`, `combatants[cur].type/name` | `_lastTurnId`, `isMaster`, `myCombatantId` | può cambiare `state.selectedDockId` (prima del gate delle card!) |
| 4 | `UI.renderLogs`, 1759 (UI.js:354) | `logs` | `lastLogId` interno | `replaceChildren` + 100 voci |
| 5 | `DiceUI.setColors`, 1760 (DiceUI.js:54) | `diceColors` | `myUid` | riscrive solo `.dice-colors` |
| 6 | `GridUI.setCursorColors`, 1761 (GridUI.js:781) | `diceColors` | — | **già confrontato con JSON** |
| 7 | `refreshWhispers`, 1762 (whispers.js:27) | `diceColors`, `combatants` (nomi), `masterUid` | `_list` (ha un listener suo) | costo ~0 |
| 8 | notifiche dal diario, 1764-1789 | `logs` | `seenLogIds`, `myUid` | ciclo su `Set`, ~0,1 ms; **deve restare sempre attivo** (prima istantanea, tiri altrui) |
| 9 | uscita se rimosso, 1791-1795 | `combatants` | `isMaster`, `myCombatantId` | sempre attivo |
| 10 | notifica vita propria, 1797-1809 | `combatants[my].hpCurrent` | `lastKnownHp` | sempre attivo |
| 11 | ordinamento + `UI.renderRound`, 1811-1813 (UI.js:406) | `combatants`, `currentTurnId`, `round` | — | `textContent`, ~0,1 ms |
| 12 | `_renderCombatLists`, 1814 (app.js:1684 → UI.js:595) | `combatants`, `currentTurnId`, `progressionMode`, `xp`, `levelUpGranted`, `effects` (via `state.effects`) | `myUid`, `session.masterUid`, `acMap`, `sheetData` (`deathSaves`, `isLinkedAction`, dettaglio dell'azione), `sheet`, `myCurrentCharId`, `myCombatantId`, `selectedDockId`, mostri caricati (`monsterKeys`), `_prevHp`/`_hpFlash` | `captureFocusState`, `_rendering`, `ActionPicker.reattach` |
| 13 | `_renderMyDock`, 1816 (app.js:1661) | master: `combatants[selectedDockId]`, `currentTurnId`. Giocatore: `combatants[my]`, `currentTurnId`, `progressionMode`, `xp`, `levelUpGranted` | `selectedDockId`, `myCombatantId`, `sheetData`, `ui.barTab`, `ui.barLive`, preferenza `dnd-action-bar`, mostri/incantesimi/icone caricati | chiama `refreshMyTurnButton`, `_renderActionBar`/`_renderMasterBar` (app.js:1586/1621), `UI.renderPlayerDock`/`renderMasterDock` (UI.js:1156/1211); scrive `ui.barLive` via `CombatChrome.set` |
| 14 | `renderGrid`, 1818 (grid.js:61) | `grid`, `combatants`, `currentTurnId`, `gridConfig`, `walls`, `paint`, `templates` + `template` (`listAreas`), `trajectories`, `effects` (via `state.effects`), `masterUid` (via `session.isMaster`) | `myUid`, `myCombatantId`, `selectedGridTokenId`, `selectedDockId` (iniziativa del master), `gridEditMode`, `drawMode/Color/Tool/Size/Shape/Fill`, `templatePlacingShape/Origin/Preset`, `trajectoryFrom`, `ui.tool`, `acMap`, `sheetData.deathSaves`, `readDensity()`, zoom/pan (`_zoom`, `_panX`, `_panY`) | contiene `renderInitiativeList` (GridUI.js:1400), `GridUI.renderGrid` (GridUI.js:874), `renderTokenBar` (grid.js:330), `updateTokenSizeControl` (grid.js:320), `updateUndoRedoButtons` (grid.js:34) |
| 15 | `_syncGridModeUI`, 1819 (app.js:1266) | `templates`/`template`, `combatants` (autori delle aree), `trajectories` | tutte le modalità della mappa, `ui.tool`, `trajectoryFrom` | può chiamare `_rerenderGridFromSnapshot` e `CombatChrome.apply`; ricostruisce i chip di `#area-list` |
| 16 | campi colonne/righe, 1821-1827 | `gridConfig` | `activeElement` | ~0 |
| 17 | `UI.renderScene`, 1830 (UI.js:156) | `sceneImageUrl`, `sceneImageName` | `_sceneFirst`, `_prevSceneUrl` | idempotente: apre da sola solo a URL cambiato |
| 18 | progressione, 1832-1835 | `progressionMode`, `masterUid` | — | nota a margine: `selLive.value` si scrive senza il controllo su `activeElement` |
| 19 | nave, 1837-1845 (`_renderShipPanel`, app.js:1103) | `shipEnabled`, `ship`, `combatants` | `shipPanelOpen`, `_selectedShipToken`, `isMaster` | `captureFocusState`; solo con il pannello aperto |
| 20 | `_renderSessionNotes`, 1847 (app.js:816 → UI.js:196) | `sessionNotes` | `_noteLocks` (ha un listener suo), `_expandedNoteIds` | già incrementale |
| 21 | `CombatChrome.apply`, 1848 (CombatChrome.js:60) | `combatants` (`detailStillValid`) | tutto `state.ui`, densità, preferenza della barra | niente `innerHTML`, ~0 |
| 22 | `dnd:session-update`, 1850 | `xp`, `progressionMode`, `levelUpGranted`, `combatants[my]` | `sheet`, `sheetData`, `sheetReturnView` | `syncXpWithSession` + `refreshSessionDerived` (sheet.js:250, 285, 306-309) |

**Ridisegni avviati da azioni locali, fuori dal listener.** Restano tutti come sono, senza condizioni:

- `_rerenderGridFromSnapshot` (app.js:1257), chiamato dagli eventi `dnd:rerender-grid` (536, da CombatChrome.js:159 e views/actionBar.js:32,54), `dnd:sheet-changed` (1678), `dnd:action-icons-loaded` (1648) e da `_setDockSubject` (523);
- `renderGrid` richiamato direttamente in grid.js: selezione e passaggi della traiettoria (80-92, 185-199), `commitArea` (226), `toggleTemplatePlacement` (241), `toggleDrawMode` (257), `setDrawColor/Tool/Fill/Size/Shape` (262-315), barra dei segnalini (375);
- zoom e ResizeObserver con `setReRenderCallback` (grid.js:66, app.js:1193);
- `_renderCombatLists`/`_renderMyDock` da `dnd:monsters-loaded` (556) e `_setDockSubject`;
- `_renderCombatantLists` di sheet.js:167/364, a ogni cambio della scheda.

Nota a margine, fuori tappa: questa copia in sheet.js non passa `selectedDockId`, quindi l'evidenziazione del soggetto del dock si perde finché non arriva il prossimo snapshot.

## 2. Dove va il tempo

**Come si è misurato.** Copia del repo con marcatori `performance.now()` fra i passi di `_onSessionData`, dentro `logic/grid.js:renderGrid` e dentro `GridUI.renderGrid`. Snapshot sintetico di `test/perf-snapshot.js` (master, 16 combattenti, griglia 30×30). Mediana di 20 ridisegni, Chrome headless, profili di `scripts/perf.mjs` (telefono = CPU ×4). Lo script è `scratchpad/repo/scripts/perf-breakdown.mjs`.

Scenari, ognuno sullo snapshot precedente:

| Scenario | Cosa cambia |
|---|---|
| **harness** | quello di `perf.mjs`: vita di cr1 e la cella `paint['0_30']` |
| **hp** | solo la vita |
| **move** | un segnalino si sposta |
| **log** | una voce nuova nel diario |
| **none** | nulla |

### Oggi (ms, mediana)

| Passo | Desktop | Telefono |
|---|---|---|
| **Totale** (harness / hp / move / log / none) | 13,4 / 13,1 / 13,2 / 13,1 / 13,2 | 46,8 / 43,3 / 43,8 / 43,2 / 43,3 |
| `UI.renderLogs` | 1,2 | 3,8 |
| `_renderCombatLists` (16 card) | 2,3 | 7,5 |
| `_renderMyDock` (master, nessuna selezione) | 0 | 0 |
| `renderGrid` in tutto | 9,4 | 30,5-33 |
| · `renderInitiativeList` | 0,3 | 0,9 |
| · `GridUI.renderGrid`: preparazione + cicli sulle stringhe (caselle, segnalini, celle cliccabili) | 1,0 | 3,3 |
| · `container.innerHTML` (~2 000 nodi SVG) | 3,3 | 10,7 |
| · `_renderCursorOverlay` + `_updateScrollbars` (legge `offset*`/`getScreenCTM`: **style e layout forzati** dell'SVG appena creato) | 4,5 | 15,0 |
| · barra dei segnalini e resto | 0,1 | 0,1 |
| `_syncGridModeUI` | 0,2 | 0,8 |
| tutti gli altri passi (1-3, 5-11, 16-22) | <0,2 | <0,3 |
| `JSON.stringify` di tutti i sottoalberi (costo del confronto) | 0,03 | 0,1 (diario 0,08, combattenti 0,02, colore 0,01) |

**Cosa dicono questi numeri:**

- Il 70% del tempo su telefono è la ricostruzione della mappa, e metà di quella è il layout forzato subito dopo.
- Le stringhe in sé costano poco (3,3 ms). Costano il parsing e lo stile di 2 000 nodi.
- Le celle e le celle cliccabili (900 + 900 rettangoli) dipendono solo da dimensioni, muri, raggio di movimento e aree. Con un cambio di vita o una mossa restano identiche.
- Lo scenario "harness" di `perf.mjs` dipinge la cella `0_30`, che sta fuori da una griglia 30×30 (righe 0-29): quella parte del cambio non si vede. Va corretta in `0_29`.

### Con il solo salto dei renderer (prototipo, telefono)

| | harness | hp | move | log | none |
|---|---|---|---|---|---|
| Telefono | 41,5 | 39,9 | 32,1 | 5,1 | 1,2 |
| Desktop | 12,8 | 12,3 | 10,9 | 3,4 | 1,5 |

Esito: **non basta.** Vita e mossa devono ridisegnare la mappa, e la mappa da sola vale 30 ms.

### Con il salto dei renderer + mappa a strati (prototipo)

| Scenario | Desktop | Telefono | Composizione sul telefono |
|---|---|---|---|
| harness | 5,3 | **17,9** | card 8,0 + mappa 7,8 + resto |
| hp | 5,1 | **15,8** | card 7,6 + mappa 6,8 |
| move | 2,8 | **8,8** | mappa 7,2 (le card si saltano) |
| log | 3,5 | **4,9** | diario 3,7 |
| paint (una cella dentro la griglia) | 3,4 | 8,6 | mappa 6,9 |
| solo `round` | 1,2 | 1,2 | — |
| nulla | 1,7 | 1,2 | — |

Dentro la mappa a strati, un cambio di vita costa:

| Pezzo | Telefono |
|---|---|
| stringhe | 3,3 ms |
| `innerHTML` del solo strato segnalini | ~1,9 ms |
| iniziativa | 1,0 ms |
| layout forzato | 0 (non c'è più: l'SVG resta e il viewBox non cambia) |

Il prototipo è grezzo: niente rilegatura dei gestori quando l'SVG resta, quindi i clic sulla mappa usavano closure vecchie. Va bene solo per misurare. La versione vera (§3e) sposta lo stato delle closure in un contesto del modulo, a costo trascurabile.

**Limite della misura.** `renderSnapshot` misura solo il lavoro sincrono. Oggi quel lavoro include il layout forzato. Dopo la modifica, lo stile e il layout dei pochi nodi cambiati si pagano nel fotogramma successivo e non compaiono nel numero, ma riguardano ~100 nodi invece di ~2 000. Per controllarlo si può aggiungere allo script la misura fino al `requestAnimationFrame` successivo (facoltativo).

## 3. Design

### (a) Funzione pura "cosa è cambiato": `src/logic/renderGate.js`

```js
// Confronto per valore (Firebase dà oggetti nuovi a ogni snapshot): JSON per sottoalbero.
export function makeGate() {
  let last = new Map();
  return {
    // true se è la prima volta o se un valore è cambiato; aggiorna la memoria
    changed(name, values) { const j = JSON.stringify(values ?? null); if (last.get(name) === j) return false; last.set(name, j); return true; },
    reset() { last = new Map(); },
  };
}
export const RENDER_DEPS = { logs: ['logs'], lists: [...], grid: [...], ship: [...] };
export const depsOf = (data, name) => RENDER_DEPS[name].map(k => data?.[k] ?? null);
```

**Perché JSON per sottoalbero:**

- costa 0,1 ms su telefono per tutto lo snapshot (misurato), mentre un hash costerebbe di più in JS;
- l'ordine delle chiavi di `snap.val()` è stabile per lo stesso contenuto;
- non serve una dipendenza esterna.

**Riferimenti, non JSON.** Lo stato locale che viene sostituito a ogni cambio, come `state.sheetData` (oggetto nuovo a ogni snapshot della scheda), entra nella chiave per riferimento con una seconda memoria: `gate.changedRef(name, ref)`, oppure un contatore. Serializzare la scheda costerebbe di più.

**Dove si azzera il gate:** in `_startListening` (accanto a `_lastCustomSpellsJson = null`, app.js:1709) e in `exitToHome`. Senza questo, rientrando nella stessa sessione con gli stessi dati il DOM svuotato resterebbe vuoto.

### (b) Tabella delle dipendenze (solo nel listener)

| Renderer | Sottoalberi | Stato locale nella chiave | Condizione |
|---|---|---|---|
| `UI.renderLogs` | `logs` | — | gate |
| `_renderCombatLists` | `combatants`, `currentTurnId`, `progressionMode`, `xp`, `levelUpGranted`, `effects`, `masterUid` | `selectedDockId`, `myCombatantId`, `myCurrentCharId`, `JSON(acMap)`; per riferimento `sheetData`, `sheet` | gate |
| `_renderMyDock` | come le card | come le card, più `ui.barTab`, `readActionBarPref()` | gate (vedi §3d: da confermare con la misura del giocatore) |
| `renderGrid` (logic/grid.js) | `grid`, `combatants`, `currentTurnId`, `gridConfig`, `walls`, `paint`, `templates`, `template`, `trajectories`, `effects`, `masterUid` | `selectedGridTokenId`, `selectedDockId`, `myCombatantId`, `gridEditMode`, `drawMode`, `drawColor`, `drawTool`, `drawSize`, `drawShape`, `drawFill`, `templatePlacingShape`, `templateOrigin`, `templatePreset`, `trajectoryFrom`, `ui.tool`, `JSON(acMap)`, `readDensity()`; per riferimento `sheetData` | gate. Dentro, gli strati si confrontano da soli (§3e) |
| `_renderShipPanel` | `ship`, `shipEnabled`, `combatants` | `_selectedShipToken`, `shipPanelOpen` | gate (solo con il pannello aperto; guadagno piccolo, bassa priorità) |

I gate si valutano **dopo** il passo 3: il cambio di turno può spostare `selectedDockId` e la chiave deve vederlo.

**Perché nella chiave entra anche lo stato locale.** Oggi un cambio locale senza ridisegno esplicito viene "raccolto" dal prossimo snapshot qualunque. Un esempio è `state.acMap` impostato in sheet.js:118. Con lo stato locale nella chiave quel comportamento resta: il primo snapshot dopo il cambio apre il gate. Senza, il dato vecchio resterebbe a schermo finché non cambia proprio un sottoalbero della tabella.

### (c) Cambi di stato locale

I gate esistono **solo** dentro `_onSessionData`. Tutti i percorsi locali dell'inventario chiamano ancora i renderer senza condizioni:

- clic sulla mappa, `dnd:rerender-grid`, `dnd:dock-select` / `_setDockSubject`;
- `dnd:sheet-changed`, `dnd:monsters-loaded`, `dnd:action-icons-loaded`;
- `CombatChrome.set` → `dnd:rerender-grid`;
- zoom e ResizeObserver.

Quindi la regola "lo stato locale che oggi forza un ridisegno continua a farlo" vale per costruzione. Un percorso locale non aggiorna la memoria del gate. Al prossimo snapshot la chiave può risultare "uguale", ma il DOM è già aggiornato, perché il percorso locale ha disegnato con lo stesso stato. Non c'è nessuna incoerenza.

Siccome le chiavi includono lo stato locale, nel peggiore dei casi (stato locale cambiato senza ridisegno esplicito) il primo snapshot successivo ridisegna come oggi.

### (d) Cosa resta sempre attivo

Passi 1 (già con gate), 2, 3, 5, 6 (già con gate), 7, 8, 9, 10, 11, 15, 16, 17, 18, 20, 21, 22.

- Costano tutti meno di 1 ms in totale.
- Diversi hanno logica di stato che deve vedere ogni snapshot: notifiche (`seenLogIds`), uscita se rimosso, `lastKnownHp`, annuncio del turno, `toolFromState` in `_syncGridModeUI`, `detailStillValid` in `CombatChrome.apply`, `syncXpWithSession`.
- Metterli dietro un gate aggiungerebbe rischio senza guadagno.

**Il dock è l'unico punto aperto.** Per il master senza selezione costa 0. Per il giocatore (barra azioni: `buildBar`, `ActionBarUI.render`) non è misurato, perché `?perf` gira solo da master. Proposta:

1. aggiungere `?perf=player` (sessione finta con `myCombatantId` e una `sheetData` sintetica) come primo passo della tappa;
2. decidere il gate del dock sui numeri. La tabella sopra è pronta.

### (e) Aggiornamento incrementale dentro la mappa: serve

Senza, vita e mossa restano a 40 e 32 ms (§2). Design, tutto dentro `GridUI.renderGrid`:

1. **Quattro strati** in un SVG che resta:

   ```html
   <svg class="sq-svg"><defs>(pattern fisso)</defs>
     <g data-layer="board">caselle .sq con classi muro/raggio/area</g>
     <g data-layer="paint">rettangoli del colore</g>
     <g data-layer="tok"><defs>clipPath dei ritratti</defs> contorni e etichette delle aree, segnalini, traiettorie</g>
     <g data-layer="hit">.sq-hit</g></svg>
   ```

   Oggi il colore è mescolato alle caselle (GridUI.js:957-963). Separarlo non cambia la resa: i rettangoli del colore coprono solo la propria cella e stanno comunque sopra tutte le caselle.

2. **Confronto per markup, non per dipendenze.** Le stringhe dei quattro strati si generano come oggi (3,3 ms su telefono) e si confrontano con quelle dell'ultimo disegno. Si sostituisce l'`innerHTML` del solo `<g>` diverso. Nessuna tabella può dimenticare qualcosa: se il markup è uguale, il DOM è già giusto. Il raggio di movimento e le aree cambiano lo strato `board`: ricostruirlo costa quanto oggi, ma succede solo con un clic locale o un'area nuova.

3. **L'SVG resta.** Si ricostruisce intero solo se manca: primo disegno, oppure `exitToHome` ha svuotato `#grid-container`. Il controllo è `_svg?.isConnected && container.contains(_svg)`. Il viewBox si scrive solo se `_viewBoxAttr()` è cambiato. `_ensureCursorLayer`, `_renderCursorOverlay` e `_updateScrollbars` girano solo con un SVG nuovo o un viewBox cambiato. Il ResizeObserver e `_applyViewBox` li chiamano già per conto loro. Così sparisce il layout forzato da 15 ms.

4. **Gestori legati una volta sola.** Oggi `mousemove`, `mouseover`, `mouseleave` e `click` si aggiungono a ogni SVG nuovo (GridUI.js:1310-1395) con closure su `occCell`, `selectedId`, `placingShape`, `canPlace`, … Si passa a un contesto del modulo `_view = {…}` riscritto a ogni `renderGrid`, come già fa `_ctx` per il disegno (GridUI.js:1192). I gestori, legati quando l'SVG nasce, leggono `_view` al momento dell'evento.

5. **Anteprime.** Oggi la ricostruzione cancellava `ghost`, `templateGhost`, `drawGhost`, `nameTooltip` e la classe `.sq-hover`. Per lo stesso effetto, ogni `renderGrid` le rimuove esplicitamente (variabili del modulo). Il `mousemove` successivo le ridisegna con il `_view` nuovo. `_renderShapeGhost` (GridUI.js:317) già rimuove prima di ridisegnare: va solo verificato che non duplichi con l'SVG che resta.

6. **Gesti touch.** Sono compatibili: `_applyViewBox` scrive già sull'SVG esistente. In più, uno snapshot a metà gesto non sostituisce più l'SVG sotto le dita.

7. **`renderInitiativeList`, barra dei segnalini, `#area-hit`, `#grid-hint`.** Restano come sono: costano ~1 ms e girano solo quando il gate della mappa è aperto.

**Non serve nella tappa:**

- diario incrementale: il caso "una voce" è già a 4,9 ms;
- card per singolo combattente: il caso "vita" arriva a 15,8 ms, sotto 25.

Restano margini per il futuro se il giocatore risultasse più lento.

### (f) Rischi rispetto alle regole di CLAUDE.md e come li coprono i test

| Regola / rischio | Effetto | Copertura |
|---|---|---|
| Nessuna scrittura nel listener | il gate è puro, nessuna scrittura | — |
| `captureFocusState`, `_rendering` | invariati dentro i renderer; meno ricostruzioni = meno occasioni di perdere il fuoco (miglioramento) | `test/inlineEdit.html` invariato |
| `composedPath` | invariato; con l'SVG che resta il bersaglio del clic non viene più sostituito sotto il puntatore | — |
| Listener staccati | invariato; `gate.reset()` in `_startListening`/`exitToHome` | test puro: dopo `reset()` `changed` torna true |
| **Dipendenza dimenticata → dato vecchio** | il rischio vero | mappa: confronto sul markup, nessuna tabella. Card/diario/dock: `test/renderGate.html` con uno snapshot campione: (1) per ogni sottoalbero di `RENDER_DEPS[name]` un cambio apre il gate; (2) un cambio di un sottoalbero non elencato (es. `logs` per `grid`, `round` per `lists`) non lo apre; (3) prima chiamata = true; (4) ordine delle chiavi uguale per lo stesso contenuto. Un test di "copertura" fa l'elenco dei campi di `data.*` letti dai renderer (tabella §1) e controlla che siano nella tabella: così il test va aggiornato insieme al codice |
| Stato locale "raccolto" dal prossimo snapshot | coperto mettendo lo stato locale nella chiave | test puro: cambiando solo il valore locale il gate si apre |
| Lampeggio della vita (`_hpFlash`, `until > Date.now()`) | se le card si saltano, la classe `anim-dmg/heal` resta sul nodo. L'animazione è finita (`2.5s ease-out`, base.css:526) e non riparte: innocuo | — |
| Mappa: `exitToHome` svuota il container | ricostruzione intera perché l'SVG non è connesso | manuale + harness (il primo disegno è sempre intero) |
| Anteprime e hover con l'SVG che resta | rimosse a ogni `renderGrid` come faceva la ricostruzione | prova a mano: selezione → anteprima → snapshot da un altro client |

**Scenari dello script** (`scripts/perf.mjs`, esteso e non duplicato): oltre a quello attuale (corretto in `paint['0_29']`), hp, move, log, nulla e, dopo `?perf=player`, gli stessi da giocatore. Le soglie della tappa si leggono sullo scenario attuale. Gli altri servono a mostrare che ogni cambio tipico resta sotto i 25 ms.

**Ordine di lavoro** (come chiede la spec: prima il salto, piccolo e sicuro):

1. `renderGate.js` + test + gate di diario/card/mappa nel listener;
2. scenari nello script (e `?perf=player`);
3. mappa a strati (§3e), con test manuali su gesti, anteprime, area, traiettoria, disegno e forme;
4. gate del dock e della nave solo se la misura del giocatore lo giustifica.

## 4. Guadagni attesi (telefono, mediana, dai numeri del prototipo)

| Cambio tipico | Oggi | Solo salto | Salto + mappa a strati | Desktop (oggi → dopo) |
|---|---|---|---|---|
| Vita di un combattente | 43,3 | 39,9 | **15,8** | 13,1 → 5,1 |
| Un segnalino si sposta | 43,8 | 32,1 | **8,8** | 13,2 → 2,8 |
| Una voce nel diario | 43,2 | 5,1 | **4,9** | 13,1 → 3,5 |
| Scenario di `perf.mjs` (soglia) | 46,8 | 41,5 | **17,9** (≤ 25) | 13,4 → **5,3** (≤ 8) |
| Una cella colorata | ~43 | ~32 | 8,6 | → 3,4 |
| Snapshot che non tocca nulla di disegnato (round, cursore del dado, …) | 43,3 | 1,2 | 1,2 | 13,2 → 1,2-1,7 |

Restano al costo di oggi (~30 ms su telefono), ma sono rari e quasi sempre locali:

- strato `board` ricostruito (muro, area nuova, selezione con raggio di movimento);
- ricostruzione intera (primo disegno, dimensioni della griglia).
