# D&D Combat Tracker — Guida per Claude Code

## Cos'è questo progetto

Combat tracker real-time per D&D 5e, condiviso tra master e giocatori durante una sessione.  
**Stack**: HTML + CSS + ES6 modules (no bundler, no framework) · Firebase 13.5.1 (Realtime Database + Auth) da gstatic · GitHub Pages.

---

## Architettura file

| File | Ruolo |
|---|---|
| `index.html` | Struttura viste: `#view-home`, `#view-combat`, `#view-character` + modal condizioni |
| `styles/base.css` | Variabili CSS (`--c-*`, `--f-*`) per i temi chiaro/notte, reset, tipografia, bottoni, input — identità "Manuale" |
| `styles/home.css` | Home view, auth panel, libreria personaggi, picker join/creature |
| `styles/combat.css` | Vista combat, card combattente, dock giocatore, modal condizioni, log |
| `styles/character.css` | Scheda personaggio, stat block, slot magia, inventario, level-up |
| `styles/grid.css` | Griglia SVG, token, muri, movimento, pannello scena |
| `styles/ship.css` | Pannello nave, ponti, armi, token equipaggio |
| `styles/dice.css` | Vassoio dei dadi e palco del lancio (volo, rimbalzi, ombra, critici) |
| `styles/map3d.css` | Vista 3D: canvas, scritte sopra il canvas, transizione, bottone 2D/3D |
| `styles/touch.css` | Telefono e tablet, caricato per ultimo: orizzontale basso, schermi strettissimi, bersagli da 44px e campi da 16px col dito |
| `manifest.webmanifest`, `sw.js`, `icons/` | App installabile (PWA): nome "Combat Tracker", icone dal drago (`icons/icon.svg`; PNG 192/512/maskable/apple-touch generati con Chrome headless; favicon 32/16 ridotte dalla 512), service worker "prima la rete" con copia completa (vedi "PWA" nelle note operative) |
| `boot.js` | Script classico nel `<head>`: tema prima del primo disegno, caratteri, velo del rientro, `#boot-help` ("Riprova") se l'app non parte, registrazione del service worker |
| `.nojekyll` | GitHub Pages pubblica i file come sono |
| `config.js` | `FIREBASE_CONFIG`: pubblica per natura, a proteggere i dati sono le regole. **Mai un segreto qui** (webhook, chiavi): il file è sul sito e resta nella storia di git |
| `app.js` | Entry point: event listeners top-level, `_enterCombatView`, `_startListening`, `_rejoinSession` |
| `src/utils/state.js` | Singleton `state` con tutto lo stato globale (`db`, `auth`, `session`, `myUid`, `myCombatantId`, `snapshot`, ecc.) |
| `src/data/Session.js` | Create/join/restore sessione, auth, `nextTurnAtomic` (runTransaction), log eventi (`addLogEvent`, `addActionLog`, `clearLogs`) |
| `src/data/Combatant.js` | CRUD combattenti: add/updateHp/setMaxHp/setCondition/setDeathSave/rollDeathSave/remove |
| `src/data/CharacterLibrary.js` | CRUD libreria personaggi/creature per utente (`characters/{uid}/{charId}/`) |
| `src/data/CharacterSheet.js` | Scheda PG: lettura/scrittura su `characters/{uid}/{charId}/` |
| `src/data/Ship.js` | CRUD nave (`sessions/{code}/ship`): hp, armi, equipaggio, posizioni token |
| `src/ui/UI.js` | Render lista combattenti, finestra Condizioni (`openConditionModal`, `refreshConditionModal`: resta aperta e segue i cambi di tutti), tiri contro la morte, render log (`renderLogs`) `announce(text)` (annunciatore unico `#sr-announcer`, aria-live polite, coda: notifiche, turno e `showError` sotto una finestra passano da qui) |
| `src/ui/GridUI.js` | Griglia quadrata SVG (dimensioni da `gridConfig`, 1 casella = 1m), muri, token multi-cella per taglia |
| `src/logic/mapScene.js` | Scena della mappa come dati (pura), per SVG e 3D: `tokenViews`, `tokenMark` (sigla: Goblin 2 → G2), `labelRoom` (quanto possono allargarsi le scritte), aree, raggio (`reachCells`), frecce, forme; unità = casella — test in `test/mapScene.html` |
| `src/views/map3d.js` | Passaggio 2D ↔ 3D (transizione, bottone, preferenza, errori), al primo uso (`map3dUI`) — test in `test/map3dView.html` |
| `src/ui/Map3D.js` | Mappa in 3D (three.js): telecamera, pavimento, muri, gesti; `surface`, `stats`, `debug` — test in `test/map3dCamera.html`, `test/map3d.html` |
| `src/ui/Map3DTokens.js`, `Map3DLabels.js`, `Map3DGround.js` | Pedine; scritte HTML sopra il canvas; ciò che sta a terra (raggio, aree, frecce, anteprime) su una tela stesa sul pavimento |
| `src/logic/mapBuild.js` | Mappa costruita (pura): `TERRAINS`, `WALL_MATS`, `PROP_KINDS`, colori, `readBuild`, `cellUpdates` (una pennellata = una sola `update`), `solidCells`, `autoTorches`/`spreadTorches`, `outsideKeys` — test in `test/mapBuild.html` |
| `src/logic/fog.js` | Nebbia di guerra (pura): `readFog`, `visibleCells`/`lineOfSight`, `fogView` (`visible`, `explored`, `hidden`, `offMap`), `revealUpdates`, `nameFor`/`shownName`/`castTargetName`/`addedLog`/`listable` — test in `test/fog.html` |
| `src/views/fog.js` | `revealFog()` (scrive le novità dopo un'azione utente), `seesAll()` (master senza anteprima) |
| `src/ui/terrainPainter.js` | Suolo dipinto a terreni, al primo uso (`terrainPainter`): `createGround(cols, rows)` → `{canvas, update(floors)}`, `lavaGlow` — test in `test/terrain.html` |
| `src/ui/Map3DProps.js` | Porte, oggetti, torce (un `InstancedMesh` per tipo, più il contorno) e texture dei materiali dei muri nella 3D |
| `src/logic/map3dCamera.js`, `map3dGestures.js` | Puri: inquadratura da zoom/pan, `transitionParts`; `gestureIntent` — test in `test/map3dCamera.html`, `test/map3dGestures.html` |
| `vendor/three/`, `assets/3d/` | three.js 0.188.0 copiato nel repo (importmap in `index.html`), piastrella del pavimento KayKit (crediti in `CREDITS.md`) |
| `test/gridGolden.html`, `test/gridSurface.html`, `test/realtime.mjs` | Fotografia del disegno 2D (`grid-golden.json`); superficie intercambiabile; apertura in tempo reale delle pagine con WebGL |
| `src/ui/SheetUI.js` | Render scheda personaggio (abilità, slot, incantesimi, inventario) |
| `src/ui/ShipUI.js` | Render pannello nave Damselfly: ponti/stanze CSS grid, token equipaggio, carte armi |
| `src/ui/LevelUpUI.js` | Finestra delle classi (`#levelup-modal`): personaggio nuovo in due passi e "Sali di livello" |
| `src/logic/CombatTracker.js` | `nextTurn(combatants)`, `sortedCombatants()`, `reset()` |
| `src/ui/dialogs.js` | Fogli "Manuale" al posto di `confirm()`/`prompt()`: `askConfirm`, `askText`, `askChoice`, `openSheet` (Promise, uno alla volta in coda, testo sempre via `textContent`) — test in `test/dialogs.html` `holdFocus(frame, {onEscape, initial})` → release: fuoco dentro, Tab ciclico (esclusi `[hidden]`, `type=hidden`), Esc, `inert` sul resto tranne `KEEP_REACHABLE` (`.notification-stack`, `#whisper-stack`, `#dice-stage`, `#sr-announcer`) |
| `src/utils/inertHold.js` | `holdInert(el)` → release: `inert` con conteggio per elemento (finestre, fogli, editor Trame, `CombatChrome.apply`); l'ultimo rilascio ripristina lo stato di prima. Mai `inert` diretto |
| `src/ui/veilFocus.js` | `VEILS` (id del velo → bottone che lo chiude) e `initVeilFocus()`: un osservatore sulla classe `hidden` applica a ogni velo `holdFocus`; `xp-award-modal` e `add-pet-modal` si aprono col fuoco sul riquadro |
| `src/ui/kbdModality.js` | `initKbdModality()`: `html[data-kbd]` sì dopo un tasto, no dopo un puntatore; il contorno di fuoco "da tastiera" sta solo sotto `html[data-kbd]` |
| `src/logic/sceneView.js` | `safeSceneUrl` (solo `scene:{id}`, https, data:image), `sceneRef`/`sceneRefId` e `sceneAction` (quando la scena si apre da sola) — test in `test/sceneView.html` |
| `src/logic/sessionNotes.js` | Cronache lette dal database, anche rovinate: `listSessionNotes`, data ↔ campo (`noteDateValue`/`noteDateFrom`) — test in `test/sessionNotes.html` |
| `src/logic/sheetView.js` | Logica pura della scheda: `XP_THRESHOLDS`, `xpProgress`, `levelUpReady`, `sheetSubtitle`, `effectiveXp`, `xpSyncAction`, schede (`SHEET_TABS`, `readSheetTab`/`saveSheetTab`) — test in `test/sheetView.html` `skillPipLabel(name, level)` (etichetta dei pallini competenza) |
| `src/logic/conditionLog.js` | Voce del diario per una condizione (pura): `conditionLogMessage` ("Lyra ha messo Prono a Orco", "… a sé"), `splitOnCondition` (dove colorare il nome) — test in `test/conditionLog.html` |
| `src/logic/actionLink.js` | Azione dichiarata ↔ scheda (pura): `attackNumbers` (formula unica di scheda ed export), `spellNumbers` (bonus, CD e dadi di un incantesimo a un certo slot), `mod`, `profBonus`/`proficiencyAt` (competenza scritta, o quella del livello), `actionOptions`, `matchAction`, `slotChoices`, `applySlotUse`, `spellDetail`, `attackDetail`, `foldText`, `pickerGroups` (gruppi e filtro del selettore) — test in `test/actionLink.html` |
| `src/ui/ActionPicker.js` | Selettore dell'azione (combobox a mano, niente `<datalist>`): `attach`, `reattach`, `refresh`, `close`, `openKey` |
| `src/ui/ActionBarUI.js` | Barra azioni a icone del giocatore (`#action-bar`, al posto del dock se `localStorage['dnd-action-bar']` non è `'off'`): `render(container, groups, turn, opts)`, `clear`, `hideTip` (riquadro unico `#ab-tip`, testo via `textContent`); clic sui riquadri → `src/views/actionBar.js` `activate(item, actorId)`; per il master (creatura selezionata) `MONSTER_TABS`, "Scheda mostro" (`monsterKey`) al posto di Scheda; stili in `styles/actionbar.css`. La decide `_renderActionBar` in `app.js` (`state.ui.barLive` → `#view-combat[data-action-bar]`): solo giocatore non KO con scheda collegata (`isLinkedAction`) |
| `src/utils/actionIcons.js` | Cache di `data/action-icons.json`: `loadActionIcons`, `preloadActionIcons`, `actionIconExists`, `actionIconSvg`; emette `dnd:action-icons-loaded` |
| `src/logic/actionCatalog.js` | Catalogo (puro) di capacità di classe e oggetti noti: nome → costo, icona, risorsa che consuma e che cosa fa (regole 2024; i campi sono spiegati sopra `F()`), match senza articolo/maiuscole, prefisso solo se seguito da cifra/+/( ; azioni base (`BASE_ACTIONS`), `attacksPerAction`, `effectDC`, `catalogIconNames()` — test in `test/actionCatalog.html` |
| `src/logic/actionBar.js` | Barra azioni, logica pura: `buildBar(sheet, ctx)` (gruppi Azioni/Armi/Capacità/Reazioni/Incantesimi/Oggetti con `off`/`offReason`), `featureCost`, `validBar` (la config `bar` di capacità/oggetti, mai chiavi ereditate), `baseGroup`, `tip`, `activatePlan(item, myId)` (cosa apre un clic: damage/heal/area/confirm/declare/`effect` (`'buff'`) + preset, `preset.amount` per i mostri), `applyItemUse` (updater della transazione; per le risorse `applyStatUse` in `resources.js`) — test in `test/actionBar.html` |
| `src/logic/effects.js` | Effetti attivi (puri): `effectDuration`, `EFFECT_NOTES`, `sanitizeEffect`/`listEffects`, `effectsOn`, `concentrationOf`, `effectColor`, `durationLabel`, `castLogText` e gli updater delle transazioni (`addEffect`, `tickEffects`, `removeEffect`, `removeEffectTarget`, `dropCombatant`, `restEffects`) — test in `test/effects.html` |
| `test/effects.html` | Test della logica degli effetti attivi (durata, sanificazione, scadenza, rimozioni, riposi, etichette, colore) |
| `test/fog.html` | Test della nebbia: linea d'occhio, muri e porte, chi vede, novità da scrivere, nomi nascosti |
| `src/logic/turnUse.js` | Segnalini del turno (puri): `readTurn`, `spendTurn`, `undoTurn`, `toggleTurn`, `turnChanged` (Annulla restituisce solo ciò che è davvero cambiato) — test in `test/turnUse.html` |
| `src/views/actionBar.js` | `activate(item, actorId)`: esegue il piano (finestra Attacca/Cura docked, strumento Area, conferma, dichiarazione); ascolta `dnd:area-placed` |
| `src/ui/IconPicker.js` | Scelta dell'icona (griglia con ricerca) per capacità, oggetti e incantesimi aggiunti |
| `styles/actionbar.css` | Barra azioni, riquadro `#ab-tip`, finestra Attacca/Cura docked (`.is-docked`), layout telefono; solo variabili (`--c-cost-action/bonus/reaction` in `base.css`) |
| `data/action-icons.json` | 432 icone (game-icons.net, tracciati SVG) per incantesimi SRD, catalogo e azioni dei mostri (13 `monster-*`); artefatto committato |
| `src/logic/monsterBar.js` | Barra del master (pura): `buildMonsterBar(monster, {iconExists})` (gruppi base, attacks, other, bonus, reactions, legendary con Item `kind:'monster'`), `monsterAction` (tipo, costo, danno medio, area), `multiattackCount`, `monsterAttacksMax`, `monsterIconNames` — test in `test/monsterBar.html` (anche un giro sui 331 mostri) |
| `scripts/build-action-icons.py` | Rigenera `data/action-icons.json` da `scripts/action-icons-src.json` (nome → autore/icona; rete, cache in `scripts/.icon-cache` ignorata) e i crediti in `CREDITS.md` |
| `scripts/add-spell-areas.py` | Aggiunge `area` (`{shape, feet}` o null) a ogni incantesimo di `data/spells-2024.json` (regex + `AREA_OVERRIDES`; la stessa logica è in `build-spells.py`) |
| `test/run.sh` | (dopo ogni modifica anche `node scripts/smoke.mjs`) Esegue le pagine di test in Chrome headless (senza argomenti: tutte tranne componenti), con un profilo temporaneo pulito a ogni lancio: col profilo predefinito Chrome teneva in cache moduli vecchi e dava "modulo non caricato" a intermittenza |
| `src/logic/LevelUp.js` | Classi 2024 da `json/classes.json` (riassunto in italiano dell'SRD 5.2.1): `levelChanges`, `creationData`, `missingStats`, `slotsAt` — test in `test/levelUp.html` |
| `src/logic/grid.js` | `renderGrid`, `renderTokenBar` — orchestrazione render griglia |
| `src/logic/conditions.js` | Condizioni (pure): nomi ufficiali italiani, testo delle regole 2024, livelli di Indebolimento, nomi vecchi ancora letti (`findCondition`), `moveOf` (velocità e strisciare) — test in `test/conditions.html` |
| `src/logic/resources.js` | Risorse della scheda (`classStats`: `{label, value, max?, rest?}`): `RESOURCES` (quando tornano), `statUses`, `useStat`, `applyRests` — test in `test/resources.html` |
| `json/classes.json` | Le 12 classi 2024 in italiano: dado vita, TS, slot, risorse e capacità livello per livello, una sottoclasse d'esempio. Testi scritti con parole nostre dall'SRD 5.2.1 (CC-BY-4.0, crediti in `CREDITS.md`) |
| `src/logic/classes.js` | Nomi delle classi: la scheda salva la chiave inglese, a schermo `className`; `classKey`, `hitDie` |
| `src/utils/imageUtils.js` | Immagini ridotte nel browser prima di salvarle: `resizeToBase64` (ritratti, quadrati), `fitToBase64` (scene, intere), `dataUrlToBlob` |
| `src/utils/domPreserve.js` | `captureFocusState`/`restoreFocusState` — preserva focus, valore, cursore e scroll di un input durante un rebuild `innerHTML`; `captureEdits`/`restoreEdits` — testi a metà e riquadri aperti; `keepInView` — le righe che stai guardando non si spostano — test in `test/domPreserve.html` |
| `src/utils/theme.js` | Tema chiaro/notte: `resolveTheme`, `initTheme`, `toggleTheme` — `<html data-theme>` + `localStorage['dnd-theme']` |
| `src/utils/viewport.js` | Parte di finestra davvero in vista con la tastiera del telefono aperta: `watchKeyboard`, `visibleBand`, `onViewportChange` |
| `src/utils/browser.js` | `inAppBrowser`/`inAppNote` — browser interni di Instagram, WhatsApp…: lì Google rifiuta l'accesso, lo si dice prima |
| `src/ui/netStatus.js` | `watchConnection`, `isConnected` — striscia `#net-pill` quando il database non risponde da 3 secondi; appena torna la rete fa riprovare subito Firebase, che da solo aspetterebbe anche minuti |
| `src/ui/update.js` | `watchVersion` — versione nuova del sito a pagina aperta (app sulla schermata Home) |
| `src/ui/spellSuggest.js` | Suggerimenti mentre scrivi un incantesimo sulla scheda, dal Libro (`suggestSpells` in `spellBook.js`) |
| `src/ui/icons.js` | `icon(name, {size, title})` — icone SVG in tinta unita (`currentColor`); a tema da game-icons.net (crediti in `CREDITS.md`), di servizio disegnate a tratto |
| `src/logic/combatChrome.js` | Logica pura dell'interfaccia di combattimento: `toolTransition`, `toolFromState`, `detailStillValid`, densità iniziativa, `nextInTurnOrder` `turnAnnouncement(name, isMine)` (testo dell'annuncio del turno) |
| `src/logic/visibility.js` | `combatantView` (cosa vede/modifica ciascun utente di ciascun combattente), `healthHintKey/Text`, `hpBarSegments` (vita + PV temporanei nella barra) — usata da card, dock e riga iniziativa |
| `src/logic/dice.js` | Logica pura dei dadi: vassoio (`addDie`/`removeDie`/`poolLabel`), `rollPool` (vantaggio/svantaggio), `critKind`, `rollMessage`, `sanitizeRoll` (tiro letto da Firebase), `restSlots`/`throwKeyframes` (traiettoria del lancio) — test in `test/dice.html` |
| `src/ui/NotesPop.js` | Diario personale del giocatore per la sessione (`#notes-pop`, bottone "Note" di dock e barra): `userSessions/{uid}/{code}/notes`, privato, NON le note della scheda; letto a ogni apertura, salvataggio automatico |
| `src/ui/DiceUI.js` | Vassoio `#dice-pop` (`initTray`, `renderTray`) e palco `#dice-stage` su `<body>` (`play` in coda, `stop`) |
| `src/logic/touchGestures.js` | Gesti su telefono (puri): `clampView`, `zoomAround`, `pinchView` (zoom ancorato + spostamento a due dita), `touchIntent` (attesa del primo dito, `TOUCH_HOLD_MS` 120, `TOUCH_MOVE_PX` 6) — test in `test/touchGestures.html` |
| `src/logic/renderGate.js` | Cancelli del listener di sessione (puro): `makeGate().run(name, key, fn)` salta `fn` se i dati (JSON) e i riferimenti della chiave sono gli stessi dell'ultima volta, `forget(name)`, `reset()`, singleton `sessionGate`; `RENDER_DEPS` (tabella: per ogni renderer — logs, lists, dock, grid — sottoalberi dello snapshot, stato locale per valore e per riferimento) e `gateKey` — test in `test/renderGate.html` |
| `src/logic/gridMath.js` | `footprintOf`, `squareDistance` (puri; GridUI li ri-esporta) |
| `src/logic/trajectory.js` | `trajectoryEndpoints`, `trajectoryDistance` — freccia di attacco |
| `src/logic/areas.js` | Aree incantesimo (pura): `listAreas` (valide, per `createdAt`, il vecchio `template` come chiave `legacy`), `areaKeysOf`, `areasToDrop`, `removableAreas`, `areaLabel`, `areaAuthor`, `MAX_AREAS_PER_PLAYER` — test in `test/areas.html` |
| `src/ui/InitSheet.js` | Foglio dell'iniziativa su telefono (≤760px): trascinamento della maniglia `#turn-pill` (ora dentro `#panel-init`) e dell'elenco in cima, aggancio a chiuso/metà/pieno, `--dock-h` (ResizeObserver su `#my-dock`), turno attivo in vista all'apertura; `init()` una volta |
| `src/ui/CombatChrome.js` | Applica `state.ui` a `#view-combat` (attributi `data-*`), menu, pannello laterale, popover; `hydrateIcons` per `data-icon` nel markup statico |
| `src/logic/combatantRules.js` | Regole pure del combattente e updater delle transazioni: turni (`turnOrder`, `turnStep`, `applyNextTurn`…), PF (`applyHpDelta`, `hpChange`, `applyHpRevert`, `applyMaxHp`), tiri contro la morte (`readDeathSaves`, `isDead`, `isStable`, `applyDeathSave`, `applyDeathRoll`), riposi (`restFields`), `applyFields` — test in `test/combatantRules.html` |
| `src/logic/spellBook.js` | Logica pura del libro: `SCHOOLS` (colori delle scuole), `CLASSES`, `filterSpells`/`facetCounts`/`groupSpells`, `sheetSpellIndex`, `sanitizeCustomSpell`, `formatDesc` — test in `test/spellBook.html` |
| `src/ui/SpellBookUI.js` | Libro degli incantesimi a libro aperto (`#spellbook-modal`): `open`, `close`, `refreshCustom`, `refreshMarks`, `activeCharacter` |
| `src/ui/SpellFormUI.js` | Modulo Aggiungi/Modifica/Elimina incantesimo aggiunto (chi lascia un modulo sporco passa da `askConfirm`) |
| `src/data/SpellBookStore.js` | `saveCustom`/`removeCustom` su `sessions/{code}/customSpells` |
| `src/utils/spellData.js` | Cache condivisa di `data/spells-2024.json` e ricerca nome→chiave (`spellKeyLookup`); emette `dnd:spells-loaded` |
| `styles/spellbook.css` | Libro aperto, cornice in cuoio (`--c-binding`/`--c-binding-edge`), elenco, dettaglio, modulo |
| `data/spells-2024.json` | 339 incantesimi SRD 5.2.1 bilingui IT/EN (solo SRD nel repo) |
| `scripts/build-spells.py` | Rigenera il JSON (serve rete e `pypdf`; completa i buchi di open5e dal PDF EN; usa `scripts/spell-names-it-en.json`) |
| `styles/bestiary.css` | Bestiario: finestra a libro aperto (riusa `.sb-*` di spellbook.css) e scheda `.mb` |
| `data/monsters-2024.json` | 331 mostri SRD 2024 da open5e (solo inglese, sola lettura nel repo) |
| `scripts/build-monsters.py` | Rigenera il JSON dei mostri (rete, solo standard library) |
| `src/logic/whispers.js` | Messaggi effimeri (puri): `WHISPER_LIMITS`, `sanitizeWhisper`/`listWhispers`, `groupBySender`, `splitVisible`, `quoteOf`, `senderName` (personaggio → Master → fromName → "Qualcuno"), `recipients`, `buildWhisper` — test in `test/whispers.html` |
| `src/data/WhisperStore.js` | Messaggi su Firebase (`whispers/{code}/{uid}`): `listen(cb, onError)`, `send(toUid, record)`, `remove(ids)` (solo la propria casella); `RULE_MSG_WHISPERS`, ri-esporta `isPermissionError` |
| `src/ui/WhisperUI.js` | Riquadri dei messaggi (`#whisper-stack`, uno per mittente, nodi riusati): `render(groups, opts)`, `closeGroupNow`, `clear` |
| `src/views/whispers.js` | Collegamento in partita: `startWhispers`, `refreshWhispers`, `openWhisperPicker`, `openComposer` (evento `dnd:whisper`) |
| `styles/whispers.css` | Riquadri a sinistra (`z-index: 66`), barra "+ altri N messaggi" |
| `src/logic/plotGraph.js` | Trame (grafo della trama, solo master), logica pura: `NODE_KINDS`, `KIND_LABELS`, `LIMITS`, `sanitizeGraph`/`sanitizeIndex`, `pathStates`, `advancePath`/`retreatPath`, `removeNodeUpdates`, `removeFromPath`, `canAddEdge`, `nodeSummary`, `newNodePosition`, `encounterLogText` (voce del diario di "Aggiungi allo scontro" da un nodo), file .json (`PLOT_FILE_FORMAT`, `exportGraph`, `importGraph`, `plotFileName`) — test in `test/plotGraph.html` |
| `src/data/PlotGraphStore.js` | Trame su Firebase (`plotGraphs/{uid}`): `listIndex`/`listenIndex`, `create(title, contents?)`/`rename`/`remove`, `read`, `listen`, `addNode`/`updateNode`/`moveNode`/`deleteNode`, `addEdge`/`updateEdge`/`deleteEdge`, `advance`/`retreat` (transazioni su `path`, `applyLocally: false`), `isPermissionError`, `RULE_MSG` (unico testo del messaggio "regola mancante") |
| `src/logic/encounters.js` | Incontri preparati (puri): `ENCOUNTER_LIMITS`, `captureEncounter` (creature + mappa da uno snapshot), `sanitizeEncounter`/`sanitizeEncounterList`, `encounterSummary`, `loadUpdates` (una mappa di path per una sola `update` su `sessions/{code}`) — test in `test/encounters.html` |
| `src/data/EncounterStore.js` | Incontri su Firebase (`plotGraphs/{uid}/encounters`): `list`, `save` (rifiuta oltre 50), `rename`, `remove` |
| `src/views/encounters.js` | Al primo uso (`encountersView`): `saveCurrentEncounter`, `openEncounterPicker` (voci "Salva incontro" / "Incontri preparati" del menu del master) |
| `src/ui/PlotGraphUI.js` | Editor delle Trame a schermo intero (`#plot-editor`, figlio di `<body>`, z-index 65 sotto bestiario/fogli): `open(graphId, {inSession})`, `close`, `isOpen`, `context()` (per il pannello del nodo), `renderNodes(svg, graph, states, opts)` e `shellMarkup()` puri sul markup (usati anche dal campione in `test/componenti.html?plot`, `?plot=390` telefono). Clic su un nodo → evento `dnd:plot-node-select` `{graphId, nodeId|null}`; slot `#plot-node-panel` (`PlotNodePanel.js`); `selectNode(id)`, `startLink(fromId)`. Pan/zoom solo locali (viewBox, tela illimitata: niente `clampView`), due dita su touch, nodo spostato su touch dopo `TOUCH_HOLD_MS`; maniglia a destra del nodo = nuovo ramo (mouse), clic sul ramo = foglio etichetta/Elimina; il listener ridisegna senza toccare la vista né scrivere |
| `src/ui/PlotNodePanel.js` | Pannello del nodo (`#plot-node-panel`, a destra; su telefono foglio dal basso): si apre su `dnd:plot-node-select`, `refresh()` lo chiama il listener dell'editor (riscrive titolo/tipo/note solo se non li si sta scrivendo: le note hanno `_notesDirty`/`_notesSaving`, salvataggio 0,7 s dopo l'ultimo tasto e al blur; gli elenchi sono solo bottoni e si ridisegnano). Tipo, titolo, note, creature dal bestiario (prime 8, quantità 1–20, "Scheda" apre il bestiario), "Aggiungi allo scontro" (solo in partita e master: foglio con le quantità → `buildCreatureEntries` + `addMany` + diario), personaggi (testo o libreria; "Apri scheda" solo dalla home, chiude l'editor: in partita non si tocca `state.sheet` del master), oggetti con nota, "I giocatori sono qui"/"Togli dal percorso", "Collega a…" (`PlotGraphUI.startLink`: poi tocco sul nodo di arrivo; intanto il pannello si nasconde, `data-pick`), `confirmDelete` (anche Canc/Backspace con il fuoco sulla tela o sul body, non sul pannello). Su telefono scegliere un nodo sposta la vista (zoom almeno 0,8) perché resti sopra il foglio. Esc in un campo del pannello esce dal campo; fuori chiude il pannello |
| `src/views/plots.js` | Entrate delle Trame: `loadPlotLibrary(user)` (sezione "Le tue trame" della home: `listenIndex` conservato e staccato a ogni cambio utente, carte con nodi e ultima modifica, Nuova/Apri/Rinomina/Elimina con `askText`/`askConfirm`, Esporta (scarica `<titolo>.json`) e "Importa .json" (sempre una trama nuova), avviso ospite col bottone "Accedi con Google") e `openPlotPicker()` (voce "Trame" del menu del master: foglio con l'elenco → `PlotGraphUI.open(id, {inSession: true})`) |
| `styles/plotgraph.css` | Tela delle Trame "Pergamena": cartigli, rami, stati del percorso, pannello del nodo (`.pg-panel`, `.pn-*`); `--pg-path` = `--c-accent` in chiaro, `--c-gold` in notte; layout telefono con `@container` (≤760px) |
| `src/logic/bestiary.js` | Logica pura del bestiario: filtri/GS/tipi, `feetToMeters`, `rollInitiative`, `numberedNames`, `buildCreatureEntries`, `suggestMonsters` (il nome scritto per intero è sempre il primo: Invio prende quello), `legacyMonsterKey`, `sanitizeMonster` — test in `test/bestiary.html` |
| `src/utils/monsterData.js` | Cache condivisa di `data/monsters-2024.json`: `loadMonsterData`, `monsterByKey`, `monsterKeys`, `allMonsters`; emette `dnd:monsters-loaded` |
| `src/ui/MonsterSheet.js` | `renderStatBlock(m, {compact, showName})`: scheda del mostro (testi sempre in escape) |
| `src/ui/BestiaryUI.js` | Finestra Bestiario (`open({monsterKey})`, `close`, `init` chiamata da `open`) e riquadro "Aggiungi allo scontro"; caricata al primo uso (`src/utils/lazy.js`) |
| `src/utils/pickFile.js` | Finestra di scelta del file da chiamare nel gestore del clic, PRIMA di aspettare un modulo caricato al primo uso (statico) |
| `scripts/perf.mjs` | Misura con Chrome headless (Node): `node scripts/perf.mjs [--cache] [--base URL] [--runs N] [--out file.json]`. Caricamento home a freddo (desktop e telefono Fast 3G/CPU x4) e ridisegno dello snapshot sintetico. **`--cache` serve per confrontare con le tabelle di tappa 1/2** (cache attiva ma svuotata a ogni caricamento, server con gzip); `--base` misura un sito vero (solo caricamento a freddo); `--runs` cambia le ripetizioni |
| `test/perf-snapshot.js` | Snapshot sintetico per la misura (`makeSnapshot`, `MASTER`); caricato solo con `import()` dinamico da `_perfMode` in `app.js`, mai nel grafo statico |
| `docs/perf/` | Misure (`baseline.md` con soglie di successo, JSON di `perf.mjs`) |
| `src/utils/lazy.js` | Moduli caricati con `import()` al primo uso: `x()` → Promise del modulo, `x.loaded()` → modulo o null — test in `test/lazy.html` |
| `scripts/cdp.mjs` | Base comune di `perf.mjs` e `smoke.mjs`: server statico con gzip, Chrome headless e helper CDP |
| `scripts/smoke.mjs` | Prova a fumo della partita in Chrome headless (≈50 s): `node scripts/smoke.mjs --record` scrive `docs/perf/smoke-baseline.json`, senza opzioni confronta (exit 1 se la firma cambia o ci sono errori nuovi). Va rilanciata dopo ogni modifica |
| `test/*.html` | Test in pagina (niente Node): `shapes`, `theme`, `icons`, `combatantRules`, `combatChrome`, `visibility`, `trajectory`, `areas`, `sheetView`, `homeView`, `dialogs`, `sceneView`, `dice`, `inlineEdit`, `spellBook`, `sheetImport`, `bestiary`, `whispers`, `touchGestures`, `actionBar`, `actionCatalog`, `actionIcons`, `turnUse`, `effects`, `monsterBar`, `plotGraph`, `encounters`, `a11y`, `toast`, `lazy`, `gridLayers`, `renderGate`, `sessionNotes`, `domPreserve`, `conditions`, `resources`, `levelUp`, `keyboard` (tastiera e aperture, coi pezzi veri di `index.html`), `csp` (testata di `index.html`, versione dell'SDK, niente segreti in `config.js`) + campionario `componenti.html` (`?bar` / `?bar=390`: solo la barra del master con un Goblin Boss vero, per gli screenshot); servire con `python3 -m http.server` |
| `database.rules.json`, `firebase.json`, `test/rules.mjs` | Regole del database e loro prove sugli emulatori (vedi "Security Rules"); `firebase.json` serve solo a questo, il sito sta su GitHub Pages |
| `src/utils/xlsx.js` | `readXlsx(arrayBuffer)` — lettore .xlsx senza librerie (indice dello zip + `DecompressionStream`), valori salvati delle formule, celle unite |
| `src/logic/sheetImport.js` | Import da Excel, puro: `parseCharacterSheet` (per etichette, non celle fisse), `buildImportUpdate` (`IMPORT_FIELDS`), `importSummary` — test in `test/sheetImport.html` sul file vero `docs/examples/DND_SCHEDA_THEOMIR.xlsx` |
| `src/utils/xlsxWrite.js` | `writeXlsx(sheet)` — scrittore .xlsx senza librerie (zip senza compressione + CRC32, testi inline, 5 stili); serve `sheetFormatPr defaultRowHeight` o Numbers/Quick Look disegnano righe alte zero |
| `src/logic/sheetExport.js` | Export puro: `characterToSheet` (stesso modello del foglio d'esempio, rileggibile dall'import), `exportFileName` |
| `src/views/sheetImport.js` | `importIntoCurrentSheet` (`#btn-import-xlsx` nella scheda: anteprima "adesso → diventa", conferma esplicita, "Scarica prima la scheda attuale"), `downloadCurrentSheet` (`#btn-export-xlsx`), `importNewCharacter` (`#btn-import-character` nella libreria) |
| `src/utils/presence.js` | `playerColor(uid)` — colore deterministico per giocatore (hash su palette fissa), usato per lock note e cursori live |
| `src/logic/homeView.js` | Logica pura della home: `splitSessions` (la più recente = "Riprendi"), `filterLibrary`, `libraryMeta`, `lastSeenLabel` — test in `test/homeView.html` |
| `src/views/home.js` | Auth UI, libreria personaggi (carte, filtro, conferma di eliminazione in pagina, ingresso rapido), picker join a chip/creature, sessioni utente salvate |
| `src/views/sheet.js` | Sheet listener, `makeCallbacks`, `initSheet`, `openCharacterSheet`, `openLibrarySheet`, `bindSheetEvents` |
| `src/views/join.js` | Ingresso del giocatore, caricato al primo uso (`joinView`): `joinAsCharacter(code, name, charId, initiative, { enterCombatView })` (form "Entra" e tasto "Entra" della libreria); `_enterCombatView` arriva come argomento, un modulo al primo uso non importa `app.js` |
| `src/views/creatures.js` | Finestre "Aggiungi creatura" (master, con ricerca nel bestiario) e "Aggiungi compagno", al primo uso (`creaturesView`): `openAddCreature`, `openAddPet`; i gestori si legano alla prima apertura |
| `src/views/sceneUpload.js` | Riduzione, caricamento ed eliminazione della scena, al primo uso (`sceneUploadView`): `openSceneUpload`, `handleSceneFile`, `deleteScene`; scelta del file, trascina e incolla restano in `app.js` (leggono il File durante l'evento) |
| `src/views/xpAward.js` | Finestra "Assegna XP" del master, al primo uso (`xpAwardView`): `openXpAward` |
| `src/views/ship.js` | Pannello nave, al primo uso (`shipView`): `renderShipPanel`, `bindShipEvents`; importa `ShipUI.js` in modo statico (non più voce di `lazy.js`) |
| `src/views/core.js` | `initCombatManagers`, `exitToHome`, `esc`, `openConditionModal`, `removeCombatant`, `closeConditionModal` |

---

## Modello dati Firebase

```
sessions/{code}/
  masterUid, round, currentTurnId
  shipEnabled                              (nave attiva in questa campagna; assente = attiva, le sessioni nuove nascono con false)
  gridConfig/  cols, rows                  (dimensioni decise dal master, default 20x20)
  combatants/{id}/  name, type (player|creature), initiative, hpMax, hpCurrent, hpPending (true finché la scheda non ha dato l'HP max),
                    conditions/{nome: true} (Indebolimento: livello 1–6 al posto di true; sempre da `activeConditions`), ownerUid, charId, armorClass,
                    deathSaves/  successes, failures, stable   (solo personaggi a 0 PF; null appena tornano sopra 0)
                    currentAction, showHealthHint, inspiration (bool),
                    size (tiny|small|medium|large|huge|gargantuan),
                    monsterKey (chiave del bestiario 2024; `monsterApiIndex` = vecchio indice dnd5eapi, solo lettura legacy via `legacyMonsterKey`), speed
                    turnUse/  attacksUsed, actionSpent, bonus, reaction   (segnalini del turno della barra azioni; assente = tutto pieno; reset solo da `advanceTurn`/`takeMyTurn` su chi riceve il turno)
  effects/{pushId}/  name, icon, school, casterId, casterName, ownerUid, targets/{combatantId: true}, concentration, turnsLeft (null = senza conteggio), durationText, note, createdAt
             (effetti attivi; sempre da `listEffects` in lettura. Transazioni `Session.addEffect/tickEffects/removeEffect/removeEffectTarget/dropCombatantEffects/restEffects` sull'intero nodo, `applyLocally: false`, updater in `src/logic/effects.js`.
             Scadenza (`tickEffects`) SOLO da `advanceTurn`/`takeMyTurn` su chi riceve il turno, mai dal listener; "Resetta incontro" = `clearEffects`; riposi = `restEffects`; `removeCombatant` = `dropCombatantEffects`; `state.effects` azzerato in `exitToHome`; `lastHpAction.effectId` fa rimuovere l'effetto da Annulla)
  grid/{combatantId}/  col, row            (angolo top-left del footprint)
  walls/{col_row}: true
  floors/{col_row}: terreno · wallMat/{col_row}: brick|wood|cave (assente = pietra) · doors/{col_row}: closed|open
  props/{col_row}/  kind, rot (0-3)        · autoTorches: false (assente = accese)   (mappa costruita dal master; sempre da `readBuild`)
  fog/  on (bool), radius (2-30 caselle, default 8)   (nebbia di guerra, la scrive il master; sempre da `readFog`)
  explored/{col_row}: true · seen/{combatantId}: true   (caselle già scoperte e creature già viste, comuni a tutto il gruppo; vedi "Nebbia di guerra")
  trajectories/{chiave}/  fromId, toId | toCol+toRow, ownerUid, createdAt   (chiave push; più per giocatore, max 6: oltre, si toglie la più vecchia; il proprietario si legge da ownerUid, le voci vecchie hanno per chiave l'uid; tutte dello stesso colore (`--c-ally`); frecce tra gli stessi due punti, anche in versi opposti, si affiancano con le etichette sfalsate (`GridUI.renderGrid`); freccia con distanza dal segnalino di chi attacca al bersaglio; durano un turno — le cancella CombatTracker.nextTurn/reset, "Svuota mappa" e chi la rimuove; mai dal listener)
  paint/{col_row}: "#rrggbb"               (colore libero sulla mappa, disegnabile da chiunque)
  templates/{chiave push}/  shape (circle|cone|line), originCol, originRow, size (metri), angleDeg, ownerUid, createdAt
             (più aree contemporanee, al massimo 4 per giocatore: aggiungendo la quinta si toglie la più vecchia nella stessa `update()`;
             il vecchio nodo singolo `template/` si legge ancora come area `legacy` e si toglie scrivendo null)
  diceColors/{uid}/  color, name          (colore dei dadi di ciascun giocatore, esclusivo: transazione Session.claimDiceColor)
  customSpells/{id}/  level, school, classes[], castType, ritual, concentration, components{v,s,m}, it{name,castingTime,range,duration,material,desc,higher}, en{…},
                      icon (opzionale: nome in `action-icons.json` o `sch-<scuola>`, per la barra azioni),
                      createdByUid, createdByName, updatedByName, updatedAt
                      (incantesimi aggiunti a mano, condivisi con la sessione: li modifica/elimina chiunque ci sia; sempre da `sanitizeCustomSpell` in lettura)
  logs/{logId}/
    message, type, actor, target, amount, createdByUid,
    roll (solo type 'roll': dice[{s, v, drop?}], mod, adv, total, color?),
    condition (solo type 'condition': nome della condizione messa/tolta; il colore NON è nel log),
    (type 'conc' = concentrazione da provare o persa, si mostra a tutti; type 'death' = tiro contro la morte)
    rest ('long'|'short', solo voce del riposo: ogni client lo applica alle proprie schede, `applyMyRests`),
    timestamp (serverTimestamp), clientTimestamp

presence/{code}/                           (presenza volatile — NON sotto sessions/, vedi sotto)
  cursors/{uid}/   col, row (float, spazio griglia), name, color
                   (posizione live del mouse sulla griglia; rimosso su disconnessione)
  noteLocks/{noteId}/  uid, name, color    (chi sta editando una cronaca; rimosso su disconnessione)
  scene/  id, image (data:image)           (immagine della scena, tolta da `clearSceneImage`; in `sessions/{code}/sceneImageUrl` c'è solo "scene:{id}", o un https delle partite di prima)

characters/{uid}/{charId}/
  name, type, class (chiave inglese, a schermo `className`), armorClass, hpMax, abilities/{str,dex,...}, skills/,
  classStats/{id}/  label, value, max?, rest? (short|short1|long|none)   (risorse a consumo: Ira, Punti concentrazione…)
  lastRest                                 (ultima voce di riposo del diario già applicata a questa scheda)
  savingThrows/, spellSlots/, spells/, cantrips/, attacks/,
  inventory/, deathSaves/{successes, failures}, tempHp, hitDiceUsed,
  spellBonusModifier, spellcastingAbility, size, ...
  spellFavorites/{key}: true               (preferiti del libro incantesimi; null = rimosso)
  classFeatures/{id}/bar, inventory/{id}/bar   {cost: action|bonus|reaction|null, icon, statLabel}  (opzionale: porta la voce nella barra azioni; sempre da `validBar` in lettura)

whispers/{code}/{uid destinatario}/{pushId}   (messaggi effimeri: privati, FUORI da sessions/)
  fromUid, fromName, text (1-500), createdAt (serverTimestamp), replyTo?/{text} (citazione, max 140); sempre da `sanitizeWhisper` in lettura

plotGraphs/{uid}/                          (trame del master: private, FUORI da sessions/)
  encounters/{id}/  title, createdAt, updatedAt, creatures[{name,hpMax,size,initiative,faction,armorClass?,speed?,monsterKey?,charId?,avatarThumb?,col?,row?}], map?{cols,rows,walls,paint}   (incontri preparati; max 50, 40 creature; sempre da `sanitizeEncounter`)
  index/{graphId}: {title, updatedAt, nodeCount}
  graphs/{graphId}/  title, updatedAt, path {visited[nodeId…], current},
    nodes/{id}/  x, y, kind (start|place|encounter|choice|end|other), title, notes, creatures/{id}{monsterKey,name,count}, people/{id}{name,note,charId?}, items/{id}{name,note}
    edges/{id}/  from, to, label
  (limiti 50 trame, 200 nodi, 400 rami; sempre da `sanitizeGraph` in lettura)

userSessions/{uid}/{code}/
  combatantId, characterName, role, charId, lastSeen
  notes                                    (diario personale della sessione, `NotesPop.js`; per questo `saveUserSession` usa `update`, non `set`)
```

**Perché `presence/` sta fuori da `sessions/`** — non è un dettaglio estetico, è la causa del bug di concorrenza più grosso che il progetto ha avuto. Un `onValue` su `sessions/{code}` scatta per **qualunque discendente**, e i cursori si scrivono ogni 120ms per ogni mouse in movimento. Tenendoli sotto `sessions/` succedeva che:
1. un solo giocatore che muoveva il mouse faceva rieseguire a **ogni** client l'intera pipeline di render ~8 volte al secondo (all'epoca con l'SVG della griglia distrutto e ricostruito; oggi cancelli e mappa a strati rendono uno snapshot senza novità quasi gratis, ma la regola resta) — da cui click mangiati, ghost che lampeggiano, UI che sembra "rotta";
2. **ogni `runTransaction` su `sessions/{code}` veniva invalidata di continuo.** `nextTurnAtomic` gira proprio là: l'SDK riprova 25 volte e poi falla con `maxretry`. Era la causa di "Fine Turno non ha fatto niente / ha avanzato due volte / ci ha messo tre secondi".

Regola: **qualunque dato scritto ad alta frequenza, o non di gioco, va fuori da `sessions/{code}`.**

**Firebase Security Rules**: stanno in `database.rules.json`, da incollare in Console (o `firebase deploy --only database --project <progetto>`) da chi ha il progetto. **Pubblicarle è un passo a parte dal push**: cambiare il file non cambia il database. Prima si provano, mai sul progetto vero:
```
firebase emulators:start --only auth,database --project demo-dnd     (serve Java)
node test/rules.mjs
```
Cosa garantiscono:
- `sessions/{code}`: legge chi ha il codice, scrive chi ha un accesso. Solo il master la crea (a suo nome) e la cancella, e `masterUid` non cambia più; una scrittura in ritardo su una partita chiusa non la fa rinascere senza master.
- `presence/{code}`: cursori e blocchi delle note solo a proprio nome; scena fino a 3 milioni di caratteri.
- `characters`, `plotGraphs`, `userSessions`: solo il proprietario.
- `whispers`: legge e cancella il destinatario, scrive il mittente a proprio nome, 1-500 caratteri.

Senza le regole `whispers` e `plotGraphs` l'app mostra "Manca la regola di Firebase per…". **Limite noto**: dentro una partita chi ha il codice può scrivere tutto (è un tavolo di amici); le regole non sanno contare quante partite crea un utente.

Note: `.indexOn: ["ownerUid"]` serve a `Combatant.findByOwner`. `.read`/`.write` di `sessions` vanno sotto `$code`, non sul nodo `sessions`: i permessi Firebase **discendono a cascata e non si possono revocare più in basso**, quindi metterli in alto permetterebbe a qualunque utente autenticato di scrivere su `/sessions` e cancellare tutte le sessioni in un colpo. Nessun punto del codice accede a `/sessions` senza un codice.

---

## Stato implementazione

### Completato
- Auth Google + anonima con fallback, upgrade anonimo -> Google
- Sessioni: crea (master), join (player), rejoin automatico al reload
- Libreria personaggi/creature dalla home (CRUD, `characters/{uid}/{charId}/`)
- Picker libreria nel form join e nel form aggiungi creatura
- Scheda personaggio completa (abilità, skill, tiri salvezza, slot magia, attacchi, incantesimi, inventario, death saves)
- Lista combattenti real-time con HP, iniziativa, condizioni, azioni dichiarate
- Visibilità HP: master vede solo creature · player vede tutti i PG · hint opzionale su creature
- HP max editabile inline (card combat) e dalla scheda PG, con sync automatico al combattente
- CA sincronizzata dalla scheda al combattente in real-time
- Griglia quadrata: si adatta sempre al contenitore (SVG `viewBox` + `preserveAspectRatio`); zoom +/−/reset con pulsanti flottanti in basso a destra e pan con trascinamento quando zoom > 1 (pointer events, funziona anche touch); dimensioni fisse decise dal master in "Modifica griglia" (`gridConfig`, default 20x20, resize anytime con drop fuori bordi); in modalità modifica il master clicca/trascina sulle caselle vuote per disegnare/rimuovere muri (bloccano il movimento); reset (solo master) svuota token e muri
- Raggio di movimento: selezionato un token vivo, le caselle raggiungibili (diagonali alternate, 1 casella = 1 m) sono evidenziate (`.sq-reach`), girando attorno a muri e spazi altrui e pagando doppio il terreno difficile (`reachCells`, `hardCells`, `spacePass`); condizioni e indebolimento cambiano la velocità (`moveOf`); velocità sincronizzata dalla scheda (`speed` → combattente), default 9 m se assente (creature); hint della toolbar contestuale a modifica/selezione (gestito da `GridUI.renderGrid`)
- Taglia token: Piccola/Media (1×1), Grande (2×2), Enorme (3×3), Mastodontica (4×4); default dalla libreria/scheda, override del master in sessione; distanza bordo-a-bordo a diagonali alternate (variante DMG 5-10-5: `max + floor(min/2)`, 1 casella = 1m)
- Token rotondi a sfondo opaco con un unico bordo che è anche la barra HP (arco proporzionale, traccia al 25% di opacità): colore per tipo (verde = giocatori, azzurro = creatura alleata, rosso = nemica, grigio = morto); master vede la frazione HP di tutti, i player vedono il bordo pieno sulle creature (HP nascosti); dentro al token la sigla (`tokenMark`: iniziale, col numero se il nome finisce con un numero), nome in maiuscoletto sotto; alone oro per attivo/selezionato; movimento valida bordi, muri e sovrapposizioni sull'intero footprint; preview di spostamento al passaggio del mouse (ghost del footprint colorato come il token, grigio se la destinazione non è piazzabile); la cella cliccata è ~il centro del footprint per i token grandi (offset `floor((n-1)/2)`, 1×1 e 2×2 invariati)
- Token morti grigi con teschio
- Tasto "Fine Turno" sulla card del giocatore attivo
- Tiri contro la morte nella card e nel dock a 0 PF: 3 successi = stabile
- `nextTurn` atomico con `runTransaction` (no race condition)
- `updateHp` atomico su nodo intero combattente (legge `hpMax` e aggiorna `hpCurrent` in un solo transaction)
- I player KO restano nel turno per death saves; creature KO saltate
- Notifiche popup per danni/cure ricevuti dal proprio personaggio; popup di riepilogo broadcast (attore, bersaglio, ammontare) visibile a tutti ad ogni danno/cura diretta a un bersaglio; entrambe impilate in un container invece di sovrapporsi
- Log eventi condivisi e realtime su Firebase (`sessions/{code}/logs`)
- Log azioni attaccante->bersaglio (es. "A ha colpito B infliggendogli N danni")
- Cancellazione log condivisa (`session.clearLogs`)
- Favicon: la stessa icona del manifest (drago su carta) in PNG, `icons/favicon-32.png`/`favicon-16.png` (ridotte da `icon-512.png` con `sips`) + `icon-192.png`; niente favicon SVG inline: Safari non lo legge e mostrava una lettera al posto del drago nei segnalibri
- Slot incantesimo con counter numerico +/− e max editabile inline; scritture atomiche con `runTransaction`
- Campo `spellBonusModifier` per modificatore extra su CD e bonus attacco magia
- Refactor struttura progetto: `app.js` ridotto, stato in `src/state.js`, logica in moduli separati
- Fix inventario: risolta eliminazione oggetti e blocco form; allineamento tasti rimozione a destra
- Rework "Cenere e Verderame" scheda personaggio: testata con nome/sottotitolo/barra XP, layout 2 colonne a sezioni `details.tome`, pip CSS per competenze/expertise, cstat per statistiche, slot incantesimo a rombi, righe attacchi/incantesimi/inventario a tema (mockup `Rework/04 Scheda.html`)
- Fight card e player dock: barra XP resa come cornice del ritratto (`.fc-pframe`/`.dock-pframe`, conic-gradient con `--xp`); quando il level-up è pronto la cornice diventa oro pieno e pulsa (`.lvlup`, niente badge testuale); numero XP visibile nel dock (`.dock-xp`) e nel tooltip del ritratto; campo quantità danno/cura compatto (placeholder "0", stessa altezza dei bottoni)
- Rework pannello nave Damselfly: ponti renderizzati come stanze CSS grid (tutti i deck visibili, niente tab), spostamento equipaggio token→stanza, carte armi con chip equipaggio e select stato, barra integrità scafo (mockup `Rework/06 Damselfly.html`)
- Fix concorrenza multi-giocatore: `src/utils/domPreserve.js` (`captureFocusState`/`restoreFocusState`) preserva focus, valore, cursore e scroll di un input quando il suo contenitore viene ricostruito da un re-render non correlato (es. un giocatore muove un token mentre un altro scrive). Applicato a Cronache (`UI.renderSessionNotes`, riscritta a patch incrementale — non ricrea mai i nodi title/textarea), editor inline iniziativa/HP max/HP temp/CA sulle card (`UI.renderCombatantList`), scheda personaggio (`SheetUI.renderClassFeatures/renderInventory/renderSpellSlots/populateSheet`), pannello nave (`renderShipPanel` in `src/views/ship.js`)
- Tasto ispirazione (✦) su ogni card combattente: `combatants/{id}/inspiration`, visibile a tutti (si illumina oro via `.insp-btn.active` in `index.html`), ma cliccabile solo da proprietario/master (`disabled` altrimenti; `Combatant.setInspiration`)
- Flash colorato sulla card a ogni variazione di `hpCurrent`: rosso neon per danno, verde neon per cura, ~2.5s (`dmg-flash`/`heal-pulse` in `styles/base.css`, applicate da `UI.renderCombatantList` tramite una mappa `_prevHp`/`_hpFlash` che confronta l'HP col render precedente — sopravvive a rebuild concorrenti)
- Template ad area sulla griglia (cerchio/cono/linea): piazzamento clic-clic (origine poi conferma con anteprima live), più aree contemporanee (max 4 per giocatore, `sessions/{code}/templates`), condivise in tempo reale, celle coperte evidenziate e combattenti coinvolti elencati per area, ogni area rimovibile da una chip
- Riposo breve/lungo: bottoni in topbar visibili a tutti (non master-only), con conferma; riposo breve cura PG+famigli di metà `hpMax` (**regola della casa voluta dal gruppo**, non toccarla), riposo lungo li porta a piena vita, azzera i PF temporanei e toglie un livello di Indebolimento (`Combatant.restParty`); slot, Dadi Vita e risorse li rimette ciascuno sulla propria scheda
- Disegno libero sulla mappa: bottone 🎨 in toolbar griglia, aperto a chiunque; palette di 8 colori predefiniti + color picker custom + gomma; drag-to-paint come i muri (stesso binder generalizzato `_bindCellPaint` in `GridUI.js`); "Pulisci tutto" aperto a chiunque con conferma; mutuamente esclusivo con modifica muri e piazzamento template (`state.drawMode`)
- Cursori live multiplayer sulla griglia: ogni giocatore vede il puntatore colorato (colore deterministico per uid) con nome di tutti gli altri (mai il proprio riflesso — si ha già il puntatore reale del sistema), sempre attivo mentre il mouse resta sulla griglia; posizione in coordinate griglia (non pixel), indipendente da zoom/pan locale di ciascun viewer; scritti su `presence/{code}/cursors`, **fuori** dal nodo sessione, perché un `onValue` su `sessions/{code}` scatta per qualunque discendente (vedi "Perché `presence/` sta fuori da `sessions/`"); cleanup automatico alla disconnessione
- Barra token: cliccare la chip di un personaggio già piazzato sulla griglia lo rimuove (`clearGridPosition`), invece di limitarsi a selezionarlo; riposizionare resta possibile cliccando il token direttamente sulla griglia
- Barra token del master: mostra tutti i segnalini, non solo le creature — i giocatori (bordo sinistro verde, `.is-player`) compresi, così il master può toglierli dalla mappa col click sulla chip; i giocatori continuano a vedere solo i propri
- Anteprima template (cerchio/cono/linea): durante il piazzamento, prima della conferma, mostra una misura in metri sulla mappa accanto al cursore (riusa `.sq-dist`), aggiornata in tempo reale mentre si mira
- Secchiello (🪣) per il disegno sulla mappa: riempie ad area le zone delimitate da muri o celle di colore diverso (flood fill BFS, `_floodFillKeys` in `GridUI.js`); flusso select-tool-poi-colore (si attiva il bottone, poi si sceglie il colore — un pallino di fianco al bottone mostra il colore corrente), click singolo sulla griglia per riempire; scrittura batch (`Session.setPaintCells`, un solo `update()` multi-path)
- Dimensione regolabile (1×1-4×4) di pennello e gomma sul disegno della mappa: selettore `#select-draw-size` in toolbar, blocco N×N centrato sulla cella sotto il cursore (`_paintAt` in `GridUI.js`), disabilitato quando è attivo il secchiello (non applicabile al flood fill)
- Forma regolabile (quadrata/rotonda ⬛/⚪) di pennello e gomma: maschera a raggio inscritto sul blocco N×N (`_isInRoundMask` in `GridUI.js`), disabilitata quando è attivo il secchiello
- Anteprima dell'area pennello/gomma sotto al cursore: ghost locale (nessuna scrittura Firebase) che mostra le celle del blocco N×N che verrebbero toccate, rispettando dimensione e forma correnti
- Fix color picker custom del disegno mappa (`#input-draw-custom`): il colore selezionato poteva venire sovrascritto a metà scelta da un re-render concorrente (ogni snapshot Firebase, quindi ogni azione di un qualsiasi giocatore), perché `document.activeElement` non è affidabile su `<input type="color">` col picker nativo aperto. Aggiunto flag esplicito `_customColorPicking` su focus/blur in `app.js`
- Undo/redo (↶/↷) del disegno sulla mappa, locale a ciascun giocatore: annulla/ripete le proprie pennellate, secchiello e "Pulisci tutto" (non quelle di altri giocatori); non persistito, si perde al reload
- Forme nel disegno sulla mappa: rettangolo ▭, quadrato ◻ (da angolo ad angolo) e cerchio ◯ (dal centro, trascinando per il raggio), solo contorno (spessore = selettore dimensione) o piene (bottone ▢/■); anteprima locale con misura in metri durante il drag, scrittura batch al rilascio, un solo passo di undo; test della geometria in `test/shapes.html`

- Rework "Manuale", tappa 1 (fondamenta): identità carta/inchiostro in due temi (chiaro e notte, interruttore sole/luna in topbar), nuovo vocabolario di variabili, componenti di base rifatti, modulo icone. Layout e logica invariati. Design in `docs/superpowers/specs/2026-11-10-rework-manuale-design.md`; le tappe 2-5 (combattimento, scheda, home, resto) rifanno le schermate una alla volta
- Fix rientro in sessione: un combattente rimosso non viene più ricreato (a 0 HP) dalla sincronizzazione della scheda di chi rientra con il vecchio id, e chi entra col segnaposto 1/1 parte a piena vita quando la scheda porta l'HP max al valore vero

- Rework "Manuale", tappa 2 (schermata di combattimento): iniziativa a destra della mappa (compatta o con dettagli, per client), mappa che riempie il rettangolo (pulsante "Adatta allo spazio" nel menu muri), quattro strumenti con nome (Muovi · Area · Traiettoria · Disegna) e una riga di opzioni per strumento, area incantesimo guidata a passi, Traiettoria (nuova; più frecce per giocatore, max 6, tutte dello stesso colore, ognuno rimuove le proprie, il master tutte), dock con Incantesimi (popover con slot e preparati), tutto il resto nel menu, layout telefono (striscia del turno, foglio iniziativa, "Altro" del dock)

- Rework "Manuale", tappa 3 (scheda): testata con ritratto/anello XP, fascia vitale, cinque schede, slot a rombi, XP unica tra scheda e combattimento (vince sempre l'XP più alto, `Session.raiseXpTo`; si sincronizza solo se la scheda aperta è quella del proprio combattente, `sheetMatchesCombatant`)
- Rework "Manuale", tappa 4 (home e libreria): "Riprendi" (ultima sessione, un solo bottone pieno) + altre sessioni, schede Entra/Crea, scelta del personaggio a chip, libreria a carte con filtro Tutti/Personaggi/Creature, ingresso rapido dalla carta, eliminazione con conferma nella carta, crediti icone in fondo; nessuna emoji. Il bottone pieno è "Rientra" se c'è una sessione, altrimenti "Varca la soglia" (`_setJoinPrimary` in `home.js`)

- Rework "Manuale", tappa 5 (nave, finestre, pulizia): conferme e richieste di testo nella pagina (`dialogs.js`, mai più `confirm()`/`prompt()`/`alert()` del browser); **scena in finestra** (`#scene-modal`): si apre da sola a tutti quando qualcuno carica una scena nuova (mai al primo snapshot), X/Esc/clic fuori la chiudono solo per chi chiude, "Rivedi scena" nel menu la riapre, **carica/cambia/elimina per tutti**; nave con soli token (stanze a tono, scafo verde/oro/rosso); diario con icona per tipo; notifiche con filetto colorato; alias delle variabili e ~1300 righe di CSS morto eliminati (confronto dello stile calcolato prima/dopo: nessuna differenza)

- Rework "Manuale", tappa 6 (rifinitura): minor delle revisioni 3–5 — focus da tastiera sui rombi degli slot, scheda sbagliata non sincronizzata, tabs della libreria con frecce, stato vuoto con azione, errore di lettura delle sessioni gestito, codice dell'ingresso rapido che non si perde, scudo anti click-through e soglia di 350 ms sul velo dei fogli, focus sulla scena, link `data:` della scena, livello controllato prima della conferma, scheda orfana dopo "Rientra", doppia esecuzione dei calcoli della scheda, keyframe `fc-lvlup-pulse` in `base.css`, vecchio blocco `--cond-color` eliminato

- Dadi: bottone "Dadi" in topbar (master e giocatori) apre il vassoio (d4–d100, fino a 20 dadi, modificatore, vantaggio/svantaggio su un d20 singolo); il lancio si vede a tutti: dadi che volano dal bordo, rimbalzano con ombra a terra, facce che girano e rallentano, totale che conta; 20 naturale oro con onda, 1 naturale rosso che trema; il d20 scartato si spegne; rispetta `prefers-reduced-motion`; ogni giocatore sceglie il colore dei propri dadi da una palette di 10, esclusivo (agli altri appare col lucchetto)

- Annulla ultimo danno/cura: notifica con "Annulla" dopo ogni applicazione + voce di menu `#btn-undo-hp` (vedi Combat tracker)
- PV temporanei nella barra della vita: segmento azzurro (`--c-ally`) ancorato all'estremità destra, lungo quanto i PV temporanei, su card, dock e iniziativa. La scala della barra è HP max e si allarga a vita + temporanei solo se li superano, così l'azzurro non copre mai la vita: una sola funzione pura, `hpBarSegments` in `visibility.js` (testata). Visibile solo a chi vede gli HP (`showFullHp`)
- Libro degli incantesimi (rework "Manuale", tappa 7): finestra a libro aperto con i 339 incantesimi SRD 5.2.1 IT/EN, filtri e raggruppamenti, ricerca, dettaglio; aggiunta alla scheda con un clic, nomi della scheda e del dock collegati al libro, preferiti per personaggio; incantesimi aggiunti a mano condivisi nella sessione (crea, modifica, elimina con conferma, autore e ultimo modificatore); dati rigenerabili con `scripts/build-spells.py`; test in `test/spellBook.html`

- Import/export della scheda in Excel (.xlsx): import dalla scheda aperta (sovrascrive tutto, dopo un'anteprima "adesso → diventa" e la conferma del giocatore, con possibilità di scaricare prima una copia) o dalla libreria (personaggio nuovo); "Scarica in Excel" nella scheda, nello stesso formato rileggibile dall'import (andata e ritorno testati); modello di riferimento `docs/examples/DND_SCHEDA_THEOMIR.xlsx` (in `.gitignore`: è la scheda di un giocatore, il test sul file vero si salta se manca)

- Arma/incantesimo collegati alla scheda: l'azione dichiarata (card propria) e il campo "Arma o incantesimo" della finestra Attacca suggeriscono attacchi, trucchetti e incantesimi preparati della scheda (selettore `ActionPicker`), mostrano i dettagli sotto l'input (`.action-detail`) e, per gli incantesimi di livello 1+, le pillole dello slot da consumare; "Annulla" restituisce anche lo slot
- Diario personale del giocatore: bottone "Note" nel dock e nella barra (anche in "Altro" su telefono) apre `#notes-pop` (`src/ui/NotesPop.js`), testo libero privato **per sessione** in `userSessions/{uid}/{code}/notes` (non le "Note libere" della scheda), letto a ogni apertura e salvato da solo (0,7 s dopo l'ultimo tasto e all'uscita dal campo); `exitToHome` salva ciò che resta in sospeso (`NotesPop.flush`). Si perde se la sessione viene cancellata. Stato UI `state.ui.notesOpen` → `#view-combat[data-notes]`

- Condizioni aperte a tutti: chiunque in sessione aggiunge o toglie condizioni a qualunque combattente, anche fuori dal proprio turno, dal bottone "Condizioni" nel dettaglio (`canEditConditions` in `visibility.js`); ogni cambio scrive nel diario chi ha messo o tolto cosa a chi, con la condizione colorata come sulle card (tolta = barrata)

- App installabile (PWA): icona sul desktop/Dock/schermata Home, finestra propria, uso offline dell'interfaccia; provata con i motori di Chrome e Safari (rete assente, rete che non risponde, aggiornamenti), non su un iPhone vero

- Nave attivabile dal master: interruttore "Nave nella campagna" nel menu; spenta (default delle sessioni nuove) la voce "Nave" non compare a nessuno; le sessioni già esistenti restano con la nave

- Bestiario 2024: finestra a libro aperto con 331 mostri SRD (filtri GS/tipo), "Aggiungi allo scontro" con quantità, nome e HP modificabili, "Aggiungi creatura" sul bestiario, scheda mostro nel pannello laterale accanto alla mappa (solo master); via i mostri 2014 e il vecchio modal

- Barra azioni stile BG3, tappa 1 (giocatore): barra a icone al posto del dock con Azione/Azione bonus/Reazione come segnalini, attacchi, incantesimi (con slot e area dal libro), capacità e oggetti; clic = l'azione vera (finestra Attacca/Cura docked, area a un clic, conferma per lanci e usi), consumo di slot/quantità/usi/segnalino alla conferma e restituzione con "Annulla"; riquadro descrittivo, icone di game-icons.net, scelta dell'icona e del costo dalla scheda. Tappe 2 (effetti attivi) e 3 (barra del master) fatte. Spec in `docs/superpowers/specs/2026-12-07-barra-azioni-bg3-design.md`

- Barra azioni, tappa 3 (master): per la creatura selezionata (che segue il turno) con `monsterKey` del bestiario, la barra azioni sostituisce il dock del master: azioni base, attacchi, altre azioni, bonus, reazioni e leggendarie lette dal bestiario 2024, attacchi e soffi con il danno medio già nel campo (correggibile), aree dei soffi (l'emanazione parte dal segnalino della creatura senza clic), Multiattacco come "1 di 2" sul segnalino Azione, "Scheda mostro" tra i comandi. Spec in `docs/superpowers/specs/2026-12-07-barra-master-design.md`

- Effetti attivi: gli incantesimi e le capacità con una durata (dalla finestra Attacca/Cura, da "Lancia" della barra azioni o dalla conferma di un lancio) creano un effetto condiviso su `sessions/{code}/effects`; sui segnalini fino a 3 cerchietti con icona nel colore della scuola più "+N" e il segno della concentrazione su chi la mantiene; nella card la sezione "Effetti" (icona, nome, nota, chi, quanto manca) con la X per chi l'ha creato e il master; scadenza a turni di chi lancia, pulizia con rimozione del combattente, reset e riposi; "Annulla" toglie l'effetto appena creato

- Trame (grafo delle possibilità): il master disegna la trama della campagna come grafo di nodi (luoghi, incontri, scelte, finali) e rami, con percorso dei giocatori, creature dal bestiario da aggiungere allo scontro, personaggi e oggetti; dalla home ("Le tue trame") e in partita (menu del master "Trame"), dati privati in `plotGraphs/{uid}` (regola da aggiungere in Console). Spec in `docs/superpowers/specs/2026-12-07-grafo-trama-design.md`

- Ottimizzazione, tappa 5: finestre di ingresso, creature, scena, XP e pannello nave in moduli caricati al primo uso (`join.js`, `creatures.js`, `sceneUpload.js`, `xpAward.js`, `ship.js`), `app.js` da 1990 a 1579 righe; prova a fumo `scripts/smoke.mjs`; via codice morto e duplicati (`TOOLS`, `GOOGLE_BTN_HTML`, `hpBarColor`, `emptyPool`, `withPreservedFocus`, gli `escapeHtml` locali → `attr` di `sanitize.js`); `InitSheet` usa `holdInert`. Il ridisegno della mappa da snapshot passa da `rerenderGridFromSnapshot()` (`logic/grid.js`). Due correzioni di comportamento: `_rejoinSession` non scrive più `userSessions/null` (niente secondo errore) e il bottone "Accedi con Google" torna dopo il clic com'era al caricamento (logo in tinta unita)

- Ottimizzazione, tappa 6 (misura finale, percorso chiuso): ridisegno della partita da ~47 a ≤ 18 ms su telefono e da ~14 a ≤ 5,3 ms su desktop, sito pubblicato da telefono `load` 5,55 → 4,96 s, 105 → 98 richieste; tabella in `docs/perf/baseline.md` ("Misura finale")

- Incontri preparati: il master salva creature (con posizione) e mappa (muri, colori, dimensioni) dal menu e li ricarica in qualunque sessione; vedi la sezione omonima

- Mappa 3D, tappa 1: stessa mappa e stessi strumenti vista in 3D, bottone 2D/3D. Pubblicata il 2026-12-23; non ancora provata con due client veri su Firebase

- Mappa 3D, tappa 2: strumento "Costruisci" con materiali dei muri, porte, terreni dipinti, oggetti, gomma e torce automatiche, in 2D e 3D. Pubblicata il 2026-12-23; non ancora provata con due client veri su Firebase

- Nebbia di guerra, tappa 3 della mappa 3D: i giocatori vedono in linea d'occhio, l'esplorato resta in penombra senza nemici, le creature mai viste non compaiono nemmeno nell'iniziativa; in 2D e 3D. Pubblicata il 2026-12-23; non ancora provata con due client veri su Firebase

- Messaggi effimeri: messaggi privati con riquadri per mittente a sinistra, dal menu o dall'iniziativa (regola `whispers` da aggiungere in Console)

### Bug noti non ancora risolti
Nessuno al momento.

---

## Schermata di combattimento (rework "Manuale", tappa 2)

- **Stato di interfaccia locale** in `state.ui` (`tool`, `menuOpen`, `drawer` (`detail|log|notes|monster`), `detailId`, `monsterKey`, `spellsOpen`, `moreOpen`, `initSheet` (`'closed' | 'half' | 'full'`), `diceOpen`, `notesOpen`, `plotOpen` (editor delle Trame aperto: `data-plot` e `inert` su `#view-combat`)): mai su Firebase. `CombatChrome.apply()` lo scrive su `#view-combat` come `data-tool/menu/drawer/spells/more/init-sheet/density` e il CSS decide cosa si vede. `apply()` non fa `innerHTML`; va chiamata dopo ogni modifica (usa `CombatChrome.set(patch)`) e in coda al listener di sessione.
- **Foglio dell'iniziativa (telefono)**: `#panel-init` è fisso in basso, sopra il dock (`--dock-h` su `#view-combat`), a tre altezze (`data-init-sheet="closed|half|full"`, trascinabile; velo `.sheet-dim` solo a pieno). Si sovrappone alla mappa senza ridimensionarla (lo shell ha 56px di `padding-bottom` per la maniglia). `CombatChrome.set` passa da `sheetAfterPatch`: aprire un popover del dock chiude il foglio. Mai aperto o chiuso da uno snapshot.
- **I nodi si spostano, gli handler no**: ogni comando ha lo stesso `id` e lo stesso handler di prima, cambia dove sta nel markup e quando è visibile. Non rinominare un `id`/`data-action` senza aggiornare il JS.
- **Aggiungere una voce al menu**: un `<button class="btn btn--ghost menu-item" data-icon="nome"><span class="lbl">Etichetta</span></button>` dentro `#topbar-more` nel gruppo giusto; `CombatChrome.hydrateIcons` mette l'icona. Una voce solo-master va dentro `#master-controls`.
- **Aggiungere uno strumento alla mappa**: bottone `[data-tool]` in `#grid-tools`, riga `.opt-<nome>` in `#grid-options` (visibile con `#view-combat[data-tool="nome"]`), nome nelle tabelle di `src/logic/combatChrome.js` (`RESET_ON_EXIT`, `toolFromState`), clic gestito da `_selectTool` in `app.js`. Cambiando strumento si annulla ciò che il precedente aveva a metà (`toolTransition`).
- **Pannello laterale** (`#panel-side`): dettaglio, diario, cronache o scheda mostro (`monster`, solo master, `state.ui.monsterKey`) secondo `data-drawer`. Il dettaglio mostra una sola card tramite una regola CSS generata (`#detail-style`) sul `data-combatant-id`; si chiude da solo se il combattente sparisce.
- **Clic dentro un popover che si ridisegna**: i controlli "clic fuori" usano `e.composedPath()` (helper `inPath` in `CombatChrome.js`), mai `e.target.closest`: la scrittura su Firebase scatta i listener in modo sincrono e il bersaglio del clic può essere già stato ricostruito.
- **Eventi tra moduli** (come `dnd:dock-select`): `dnd:toggle-inspiration`, `dnd:rerender-grid`, `dnd:grid-mode-changed`, `dnd:sheet-changed`, `dnd:open-spell` (detail `{key}`: apre il libro sul dettaglio), `dnd:spells-loaded`, `dnd:monsters-loaded` (JSON dei mostri pronto), `dnd:bestiary-detail` (detail `{monsterKey}`: il bestiario mostra un mostro), `dnd:action-icons-loaded` (JSON delle icone pronto: ridisegna dock/barra), `dnd:area-placed` (detail `{item, targets}`: area della barra piazzata, apre Attacca/Cura con i bersagli già spuntati) — evitano import circolari tra `GridUI`/`logic/grid.js`/`app.js`.
- **Dock**: `_renderMyDock()` in `app.js`; si ridisegna a ogni snapshot di sessione **e** a ogni cambio della scheda (i tiri salvezza contro la morte stanno nella scheda).
- **Visibilità**: una sola fonte, `combatantView` in `src/logic/visibility.js` (ha test). Dei nemici i giocatori non vedono vita né CA a meno che il master non attivi "Mostra HP" / "Mostra CA". Le **condizioni** le modifica chiunque, su qualunque combattente e in qualunque turno (`canEditConditions`, bottone "Condizioni" nel dettaglio); ispirazione, HP e il resto restano a proprietario/master (`canEdit`).
- **Transazioni sul combattente avviate dalla scheda** usano `{ applyLocally: false }` (`NO_OPTIMISTIC` in `Combatant.js`): senza, la prima esecuzione su un nodo non ancora in cache applicava un `null` locale e i listener vedevano "combattente rimosso" (il rientro tornava alla home).

## Tema e variabili (rework "Manuale")

- **Due temi, una identità**: chiaro (default) e notte, scelti da `<html data-theme="light|night">`. Lo imposta `boot.js` prima del primo paint (niente lampo), che **duplica** `resolveTheme` di `src/utils/theme.js`: vanno tenuti allineati (lo prova `test/theme.html`). Scelta salvata in `localStorage['dnd-theme']`; senza scelta si segue il sistema. I vecchi temi (viola, `theme-old`) e il pannello "Aspetto" (palette/decorazioni/font) non esistono più.
- **Solo variabili nei componenti**: i colori stanno in `styles/base.css` come `--c-*` (carta `--c-paper*`, testo `--c-text`/`--c-mute`, filetti `--c-rule`, titoli `--c-heading`, azione principale `--c-accent`, oro `--c-gold`, significato `--c-pc`/`--c-foe`/`--c-ally`, mappa `--c-map*`/`--c-wall`/`--c-reach`/`--c-fog`, copertina del libro `--c-binding`/`--c-binding-edge`), i caratteri come `--f-display` (Alegreya SC) e `--f-body` (Alegreya). **Nessun colore letterale** in CSS o negli stili scritti dal JS: un letterale è leggibile in un tema solo. Negli attributi SVG generati dal JS `var(--c-…)` funziona (vedi i segnalini in `GridUI.renderGrid`).
- **Nessun alias**: i vocabolari vecchi (`--gold`, `--bone`, `--bg0`, `--line`…) non esistono più. Una variabile non definita vale "nessun valore" in silenzio: se ne aggiungi una nuova, definiscila in `:root` e nel tema notte di `base.css`.
- **Leggibilità**: nessun testo sotto 11px, contrasto almeno 4,5:1 nei due temi. **Sulla mappa** i `px` dei testi SVG sono unità della mappa e rimpiccioliscono con lei: `GridUI` scrive `--px` (unità in un pixel dello schermo) e `grid.css` tiene nomi, distanze e cartellini (`.sq-tag`) a 11px veri; `--fit` li stringe dove il vicino non lascia posto (`labelRoom`). Una scritta nuova sulla mappa usa una di quelle classi, mai un `font-size` suo
- **Nascondere**: `.hidden` o l'attributo `hidden`, una regola sola in `base.css` che vince su ogni `display`: niente regole `[hidden]` per componente. `accent-color` sta su `:root`
- **Un solo `.btn--primary` per schermata**; titoli di sezione con `.rule-head`, testate e dock con `.rule-double` / `.rule-double--top`. Campionario in `test/componenti.html`.
- **Icone**: sempre `icon('nome')` da `src/ui/icons.js`, mai emoji. Nessuna emoji nel progetto (`grep` dei blocchi Unicode emoji = 0 fuori dai commenti). Ogni bottone solo-icona ha `aria-label` e `title`.
- **Eccezioni note ai letterali**: colori delle condizioni (`CONDITIONS` in `src/logic/conditions.js`), stanze della nave (`ShipUI.js`), palette del disegno sulla mappa e dei dadi (`DICE_COLORS` in `src/logic/dice.js`), colori delle scuole di magia (`SCHOOLS` in `src/logic/spellBook.js`), terreni (`terrainPainter.js`), materiali e oggetti della mappa (`WALL_TINTS`/`PROP_COLORS` in `mapBuild.js`, forme di `Map3DProps.js`) (sono dati, non tema) e logo Google.

## Pattern ricorrenti da rispettare

**Finestre e tastiera:**
- Invio in un campo = il bottone principale, sempre con `preventDefault`: la finestra si chiude, il fuoco torna sul bottone che l'ha aperta e lo stesso Invio lo premerebbe
- Se manca qualcosa si dice che cosa e si mette lì il fuoco: mai un bottone che non fa niente
- Dentro la scheda o una finestra mai `scrollIntoView`: muove anche la pagina (sul telefono la scheda si apriva a metà). Si sposta `scrollTop`/`scrollLeft` del solo elenco (`_showTab` in `views/sheet.js`)
- Prove con i pezzi veri di `index.html` in `test/keyboard.html`

**Aggiungere un'azione a una card combattente** (la card è il *dettaglio* nel pannello laterale; il dock ha le azioni del turno):
1. Aggiungere `data-action="nome"` al bottone in `src/ui/UI.js` -> `renderCombatantList` (template HTML)
2. Aggiungere handler in `list.onclick` delegation nello stesso file
3. Aggiungere callback `onNome` in `makeCallbacks()` dentro `src/views/sheet.js`
4. Implementare la logica nel callback (usa `state.*` per accedere a db, session, ecc.)

**Aggiungere un campo alla scheda personaggio:**
1. Aggiungere `<input data-path="fieldName" data-number>` in `index.html` dentro `#view-character`
2. `SheetUI.populateSheet` lo popola automaticamente tramite `data-path`. I numeri passano da `fieldNumber` (valgono `min` e `max` del campo); `data-number="auto"` = vuoto vale null, cioè la regola (CA senza armatura, competenza dal livello…)
3. `CharacterSheet.setField` lo scrive su Firebase tramite l'event listener in `bindSheetEvents` (`src/views/sheet.js`)
4. Se serve sync al combattente: aggiungere logica in `setupSheetListener` in `src/views/sheet.js`

**Scritture concorrenti critiche:** usare `runTransaction` (vedi `Combatant.updateHp`, `Session.nextTurnAtomic`, `CharacterSheet.setSpellSlotsUsed`)

**Un input che salva su `blur` dentro un contenitore ricostruito via `innerHTML`:** Chrome emette `blur`/`focusout` quando `innerHTML = ''` rimuove l'input col focus. Se il `blur` salva o chiude l'editor, un ridisegno concorrente "conferma" un valore scritto a metà e fa sparire l'editor. In `renderCombatantList` il ridisegno è racchiuso dal flag `_rendering`: ogni gestore `blur` della lista deve uscire se è attivo (campo azione e `_openInlineNumberEdit` lo fanno; test in `test/inlineEdit.html`).

**Renderer con `innerHTML` chiamato dal listener Firebase (session o sheet):** se il contenitore include `<input>`/`<textarea>`/`<select>` editabili, avvolgere il rebuild con `captureFocusState`/`restoreFocusState` da `src/utils/domPreserve.js` (vedi `renderCombatantList`, `SheetUI.renderInventory` per l'uso); i campi che si salvano con un bottone anche con `captureEdits`/`restoreEdits`, gli elenchi che scorrono con `keepInView` (Safari da sé non tiene fermo il punto). Senza questo, un update Firebase non correlato (es. un altro giocatore che agisce) cancella focus/testo/scroll di chi sta scrivendo in quel momento — è la causa root del bug "la sessione si resetta quando un altro giocatore interagisce" riapparso più volte in passato.

**Cancelli del listener di sessione** (`src/logic/renderGate.js`, test `test/renderGate.html`): in `_onSessionData` card, dock, mappa e diario passano da `sessionGate.run`: se i sottoalberi dello snapshot e lo stato locale che quel renderer legge non sono cambiati, non si ridisegna. **Aggiungendo un renderer al listener**: metti la sua riga in tutte e quattro le tabelle (`RENDER_DEPS`, `COMBATANT_PICKS`, `LOCAL_DEPS`, `REF_DEPS`; una voce mancante vale vuota, non lancia) e le attese MUST/MUST_NOT (cosa deve riaprire il cancello, cosa no) in `test/renderGate.html`; ciò che il renderer legge e non è in tabella resta a schermo vecchio. I ridisegni diretti fuori dal listener (clic, eventi `dnd:*`, `CombatChrome.set`) restano incondizionati e chiamano `forget` del cancello (già in `renderGrid`, `renderCombatantList`, `_renderActionBar`); `sessionGate.reset()` in `_startListening`, `exitToHome` e al caricamento dei JSON (mostri, incantesimi, icone).

**Ogni `onValue` va conservato e staccato.** `onValue` restituisce un unsubscriber: va messo in `state._sessionUnsubs` (listener di sessione) o `state._sheetUnsub` (listener di scheda), mai scartato. `_startListening` chiama `detachSessionListeners()` (`src/views/core.js`) in testa e `setupSheetListener` stacca il precedente in testa: così tutti i punti d'ingresso sono coperti da una riga sola, senza doverli enumerare. Senza questo, `_startListening` (raggiungibile da 4 punti: crea / entra / rientra dalla lista / restore all'avvio) e `setupSheetListener` (4 punti: i 3 `initSheet` + `openLibrarySheet`) accumulavano listener: la pipeline di render girava N volte per snapshot, le notifiche arrivavano duplicate, e nel caso della scheda **N listener con le proprie closure `prevAc`/`prevHpMax`/`prevName`/… pubblicavano i valori di N personaggi diversi sullo stesso combattente** — causa diretta di "HP max/nome/avatar che tornano indietro da soli".

**Stato locale da azzerare in `exitToHome`.** Tutto ciò che in `state` fa riferimento alla sessione corrente (`seenLogIds`, `selectedGridTokenId`, `selectedDockId`, `templateOrigin`, `templatePlacingShape`) va azzerato lì, altrimenti si porta dietro nella sessione successiva. Nota che il layer dei cursori è un **sibling** di `#grid-container` (`insertAdjacentElement('afterend', …)`): `gridContainer.innerHTML = ''` non lo tocca, serve `GridUI.clearCursors()` — che non passa da `_renderCursorOverlay` proprio perché quello esce subito quando l'SVG non c'è.

**Controlli statici (mai ricreati via `innerHTML`) risincronizzati a ogni snapshot:** stessa classe di bug, causa diversa — una funzione tipo `_applyXUI()` chiamata a ogni render che fa `el.value = state.qualcosa` può comunque "rubare" un input mentre l'utente lo sta ancora modificando, anche se il nodo DOM non viene mai distrutto. `document.activeElement !== el` da solo non basta per `<input type="color">`: col picker nativo aperto (soprattutto macOS, finestra di sistema separata) l'input può smettere di risultare `activeElement` pur essendo ancora in modifica. Pattern usato per `#input-draw-custom` in `app.js`: un flag esplicito (`_customColorPicking`) settato su `focus`/`blur` dell'elemento, controllato in aggiunta al check su `activeElement` prima di sovrascrivere `.value`.

---

## Documentazione per feature

### Auth

**Cosa fa:** Login Google tramite popup; fallback a account anonimo se l'utente rifiuta o non è connesso. L'account anonimo può essere promosso a Google via `linkWithPopup` su richiesta.

**File:** `app.js` (init + `onAuthStateChanged`), `src/views/home.js` (`updateHomeAuthUI`)

**Firebase paths:** Firebase Authentication service (non Realtime Database)

**Invarianti:**
- `state.myUid` è sempre valorizzato dopo auth (uid anonimo o Google)
- `state.isAnon` = true quando l'utente è anonimo
- Il bottone "Accedi con Google" appare solo se `isAnon === true`

---

### Sessioni

**Cosa fa:** Il master crea una sessione con codice casuale a 4 cifre. I giocatori si uniscono inserendo il codice. Al reload la sessione viene rijoinnata automaticamente leggendo `userSessions/{uid}`.

**File:** `src/data/Session.js`, `app.js` (`_enterCombatView`, `_startListening`, `_rejoinSession`), `src/views/home.js` (`saveUserSession`, `loadUserSessions`)

**Firebase paths:**
- `sessions/{code}/` — nodo sessione completo (letto in streaming via `onValue`)
- `userSessions/{uid}/{code}/` — metadati join (combatantId, role, charId, lastSeen)

**Invarianti:**
- `nextTurnAtomic` usa `runTransaction` — nessuna race condition tra client
- Il listener `session.listen()` in `_startListening()` riceve l'intero nodo ad ogni aggiornamento e ri-renderizza tutto; non fare operazioni costose qui
- Scrivere log solo nelle azioni utente, mai nel listener, per evitare duplicati multi-client

---

### Libreria personaggi

**Cosa fa:** CRUD per profili PG e creature per utente. Visibile nella home e richiamabile nei form "unisciti" e "aggiungi creatura" come picker.

**File:** `src/data/CharacterLibrary.js`, `src/data/CharacterSheet.js`, `src/views/home.js` (`loadCharacterLibrary`, `populateJoinPicker`, `populateCreaturePicker`)

**Firebase paths:**
- `characters/{uid}/{charId}/` — profilo completo (name, type, hpMax, armorClass, abilities, size, avatar, …)

**Invarianti:**
- Le security rules limitano lettura/scrittura a `$uid === auth.uid`
- `charId` è un push-key Firebase; usarlo come riferimento in `combatants/{id}/charId`

---

### Combat tracker

**Cosa fa:** Ordina i combattenti per iniziativa, gestisce il turno corrente, permette danni/cure (atomici), toggle condizioni, azioni dichiarate, death saves. Riposo breve/lungo curano l'intero party (chiunque può premerli).

**File:** `src/logic/CombatTracker.js` (ordinamento, nextTurn), `src/data/Combatant.js` (CRUD Firebase), `src/ui/UI.js` (render lista), `src/views/core.js` (orchestrazione)

**Firebase paths:**
- `sessions/{code}/combatants/{id}/` — hpCurrent, hpMax, initiative, conditions, currentAction, size, ownerUid, charId
- `sessions/{code}/round`, `sessions/{code}/currentTurnId`

**Invarianti:**
- `updateHp` è atomico: legge `hpMax` e aggiorna `hpCurrent` in un solo `runTransaction`
- **Chiunque può far avanzare il turno**, anche se non è il suo: "Turno successivo" in topbar è visibile a tutti (pieno solo per il master; per i giocatori il bottone pieno è "Fine turno" del dock). Topbar, dock e card passano tutti da `advanceTurn()` in `src/views/core.js`, che scrive anche la voce "È il turno di X!". Accanto c'è **"Turno precedente"** (`#btn-prev-turn`, chiunque): `previousTurn()` → `CombatTracker.prevTurn` → `Session.prevTurnAtomic` con l'updater `applyPrevTurn` (speculare: dal primo si torna all'ultimo del round prima; annullata al primo turno del round 1 o se il turno è già cambiato); cancella le traiettorie come l'avanzamento. **"Il mio turno"** (`#btn-my-turn`, corona, solo giocatori con un personaggio in sessione e nascosto quando il turno è già loro — `refreshMyTurnButton` a ogni render del dock): `takeMyTurn()` → `CombatTracker.jumpTo` → `Session.jumpTurnAtomic` con `applyJumpTurn` (round invariato; annullata se il turno è già cambiato o se il personaggio non può avere il turno)
- **Fine turno non avanza due volte**: `Session.nextTurnAtomic(aliveIds, expectedTurnId)` usa l'updater `applyNextTurn` (`combatantRules.js`) e annulla la transazione se il turno corrente non è più quello che chi clicca vedeva (doppio clic, due client); `CombatTracker.nextTurn` ritorna `false` e non cancella le traiettorie né scrive il log. Ogni chiamante passa `state.snapshot.currentTurnId ?? null`
- `setMaxHp` e i campi sincronizzati dalla scheda (CA, taglia, livello, velocità, nome, avatar) scrivono con una transazione sul nodo combattente che **non fa nulla se il combattente non esiste** (`applyMaxHp`/`applyFields` in `src/logic/combatantRules.js`): una `set` su un path figlio ricreerebbe a pezzi un combattente rimosso. Chi entra prima che la scheda abbia comunicato l'HP max viene creato col segnaposto 1/1 e `hpPending: true` (`Combatant.add` con `hpMax` null): la prima `setMaxHp` lo porta a piena vita e consuma il segnaposto; in ogni altro caso `setMaxHp` limita soltanto gli HP correnti al nuovo massimo (alzare il massimo non cura)
- **Reload senza lampo della home**: se `localStorage['dnd_session_code']` esiste, `boot.js` mette `<html data-restoring>`: la home resta nascosta e si vede `#restore-veil` ("Rientro nella sessione…") finché `_restoreOnStartup` in `app.js` non ha deciso; `_endRestoring` lo toglie in ogni caso (`finally`). Se la rete è lenta, dopo 4 s il velo lo dice e offre "Vai alla home" (`_restoreLeft`). **Un errore di rete non fa dimenticare la sessione**: `dnd_session_code` si toglie solo se la partita non esiste più o le regole la negano
- Il rientro (`_rejoinSession` e restore all'avvio in `app.js`) verifica che il combattente salvato esista ancora prima di adottarne l'id
- Ritratti delle creature senza scheda in libreria: vivono solo sul combattente (`avatarThumb`), caricati dal master dalla card; le creature di libreria portano il proprio ritratto quando vengono aggiunte
- Player KO restano nel turno per death saves; creature KO vengono saltate
- Visibilità HP: master vede tutto · player vede tutti i PG · creature mostrano solo hint opzionale
- **Tiri contro la morte (regole 2024)**: stanno sul combattente (`combatants/{id}/deathSaves = {successes, failures, stable}`), nella stessa transazione dei PF (`applyHpDelta`, `applyDeathRoll`): 3 successi = stabile a 0 PF, 3 fallimenti = morto (non ha più turni), 20 naturale = 1 PF, 1 naturale = due fallimenti, un colpo a 0 PF = un fallimento. Li segnano o tirano il giocatore e il master, li vedono tutti
- **Ordine dei turni**: sempre `turnOrder`/`turnStep` (`combatantRules.js`), sull'elenco intero: se chi è di turno muore si passa a chi viene dopo, non al primo
- **Condizioni** (`src/logic/conditions.js`, regole 2024): si scrivono solo con `Combatant.setCondition`, si leggono solo con `activeConditions`/`findCondition` (accettano i nomi vecchi: Bloccato → Trattenuto, Esausto → Indebolimento). `moveOf` ne ricava velocità e strisciare, `INCAPACITATING` quelle che fanno perdere la concentrazione
- **Iniziativa sul telefono**: a metà il foglio mostra almeno 290px (`HALF_MIN_PX` in `InitSheet.js`, lo stesso numero in `combat.css`). Mentre si piazza un'area `#view-combat[data-placing]` lascia il posto alla mappa. Con la scheda aperta in partita dock e barra azioni sono nascosti
- **Chi può spostare**: un giocatore seleziona chiunque dall'iniziativa, ma l'invito "tocca la destinazione" compare solo sui suoi (`canMove` in `GridUI`)
- **Concentrazione**: dopo un danno `checkConcentration` (`core.js`) scrive il promemoria del TS con la CD; a 0 PF o incapacitati finisce (`endConcentration`). Vale per gli effetti attivi e per la condizione «Concentrato» messa a mano
- **Annulla ultimo danno/cura** (`undoLastHpAction` in `src/views/core.js`): locale a ciascun client, mai su Firebase (`state.lastHpAction`, azzerato in `exitToHome`), un solo livello, niente redo. Un'applicazione (`onApplyToTargets`, anche multi-bersaglio) registra per ogni bersaglio il cambio **reale** restituito da `Combatant.updateHp` (`hpChange`: 10 danni su 4 HP valgono −4; HP temporanei inclusi). `Combatant.revertHp` lo annulla in modo **relativo** (`applyHpRevert`, testato): i colpi dati da altri nel frattempo restano, limiti 0..max, combattente rimosso non rinasce; tornano com'erano anche i tiri contro la morte e la concentrazione persa (`Session.putEffect`). Scrive una voce di log `type: 'undo'` (gli altri la vedono come notifica). Copre solo danno/cura applicati a bersagli, non riposi, death saves o modifiche inline degli HP
- **Azione collegata alla scheda** (`src/logic/actionLink.js`, `UI.updateActionDetail`): nessun dato nuovo su Firebase, `currentAction` resta una stringa; il collegamento è per nome (senza maiuscole/spazi) e si ricalcola a ogni render, dal VALORE dell'input. Vale solo per il proprio combattente (non master) con la scheda giusta (`isLinkedAction`, `sheetMatchesCombatant`); per master, famigli e creature l'input resta libero. Lo slot si consuma solo alla conferma (Danno/Cura o Conferma del dock) con `CharacterSheet.useSpellSlot` (transazione relativa, `applySlotUse`, annulla se il livello non esiste) e il log dice "(slot III)"; `Annulla` lo restituisce se la scheda aperta è ancora quella (`slot: {level, charId}` in `lastHpAction`). Senza slot liberi l'azione si applica comunque, senza consumo
- `Combatant.restParty(kind)`: `'short'` cura PG+famigli di metà `hpMax` (cap al massimo, additivo); `'long'` li porta a piena vita e azzera `tempHp` (regola 5e: gli HP temporanei si perdono al riposo lungo) e toglie un livello di Indebolimento; chi era a 0 PF si rialza coi tiri contro la morte azzerati, chi è morto resta morto (`restFields`); scrittura multi-path in un'unica `update()`, non tocca creature/NPC. **Slot, Dadi Vita e risorse** stanno in `characters/{uid}` (scrive solo il proprietario): ogni client applica alle proprie schede i riposi che legge nel diario (`applyMyRests` → `CharacterSheet.applyRests`), anche quelli fatti mentre era via, ognuno una volta sola (`lastRest`). È l'unica scrittura avviata dal listener di sessione, ammessa perché va fuori da `sessions/`

---

### Scheda personaggio

**Rework "Manuale" (tappa 3):** testata con ritratto incorniciato dalla barra XP (`.pframe`, `--xp`; oro e pulsante quando il level-up è pronto), fascia vitale (`.vitals`: HP attuali/max/temp, CA, velocità, iniziativa, competenza, ispirazione), colonna sinistra (caratteristiche, tiri salvezza, abilità ripiegabili) e cinque schede a destra (Combattimento, Incantesimi, Zaino, Capacità, Personaggio; scelta ricordata in `localStorage['dnd-sheet-tab']`). Slot incantesimo a rombi cliccabili (`.dia`: libero → usato, usato → recuperato).

**XP unica (regola):** in sessione la fonte è `sessions/{code}/xp/{combatantId}` (assegnata dal master); la scheda la mostra in sola lettura (`effectiveXp`) e la rispecchia su `characters/.../xp` (`syncXpWithSession`, con guardie `_seededFor`/`_lastMirroredXp` contro i cicli). Se la sessione non ha XP si semina quello della scheda con `Session.raiseXpTo` (transazione `applyLocally:false`, alza soltanto: vince sempre l'XP più alto, nessuna delle due parti scende mai). Scheda e schermata combattimento devono sempre mostrare lo stesso valore.

**Aggiungere un campo alla scheda:** nuovo `data-path` in `#view-character` dentro la scheda giusta (`section.sheet-pane[data-pane]`); gli id esistenti (mod-*, save-*, skill-*, spell-slots-list…) non vanno rinominati.

**Cosa fa:** Stat block D&D 5e completo — abilità, skill, tiri salvezza, attacchi, slot magia, incantesimi, inventario, death saves. Sincronizza AC, HP max e velocità al combattente in sessione in real-time.

**File:** `src/data/CharacterSheet.js` (lettura/scrittura Firebase), `src/ui/SheetUI.js` (render), `src/views/sheet.js` (listener eventi, callbacks, sync al combattente)

**Firebase paths:**
- `characters/{uid}/{charId}/` — tutti i campi della scheda
- `sessions/{code}/combatants/{id}/armorClass`, `hpMax`, `speed` — sincronizzati da `setupSheetListener`

**Invarianti:**
- `setupSheetListener` usa `prevAc`/`prevHpMax` per evitare scritture Firebase inutili a ogni snapshot
- `setSpellSlotsUsed` usa `runTransaction` per slot incantesimo (scritture concorrenti)
- **PV temporanei**: in sessione (scheda del proprio combattente, `tempHpSource` in `sheetView.js`) il campo "Temporanei" mostra e scrive `combatants/{id}/tempHp` (`Combatant.setTempHp`), che è quello consumato dai danni; fuori sessione scrive `characters/…/tempHp`
- **Tiri contro la morte**: in sessione la scheda mostra e scrive quelli del combattente (`combatants/{id}/deathSaves`), non i propri
- **Risorse** (`resources.js`): ogni voce dice quante ne restano, il massimo e quando tornano (`restRule`: scelta a mano, o la regola 2024 della risorsa); "Aggiungi le risorse della classe" mette quelle che mancano (`missingStats`)
- **Campi vuoti = regola**: CA senza armatura (`unarmoredAc`), iniziativa = Destrezza, competenza dal livello, dado vita della classe (`hitDie`) si vedono in grigio e valgono nei conti
- `state.sheetReturnView` controlla dove torna il tasto "indietro" (combat o home)
- `_sheetBound` flag su elementi DOM per evitare listener duplicati su re-render
- I `data-path` input in `index.html` sono popolati automaticamente da `SheetUI.populateSheet` e scritti su Firebase da `bindSheetEvents`

---

### Griglia di battaglia

**Cosa fa:** Griglia quadrata SVG adattiva (viewBox + preserveAspectRatio). Zoom +/−/reset con pulsanti flottanti. Pan con drag quando zoom > 1. Il master disegna/rimuove muri cliccando. Selezione token mostra raggio di movimento. Token multi-cella per taglia. Ghost preview al passaggio mouse. Template ad area (cerchio/cono/linea) per incantesimi, condivisi in tempo reale con evidenziazione celle e combattenti coinvolti, con misura in metri live sulla mappa durante il piazzamento. Disegno libero a colori sulla mappa (chiunque), con palette predefinita + color picker, dimensione (1×1-4×4) e forma (quadrata/rotonda) di pennello e gomma regolabili con anteprima dell'area sotto al cursore, condiviso in tempo reale; strumento secchiello (🪣) per riempire ad area le zone delimitate da muri o celle di colore diverso (flood fill); undo/redo (↶/↷) locale per ogni giocatore delle proprie modifiche al disegno. Cursori live: ogni giocatore vede sulla griglia il puntatore colorato con nome di tutti gli altri (mai il proprio), sempre attivo mentre il mouse resta sull'area della griglia.

**File:** `src/logic/grid.js` (orchestrazione render), `src/ui/GridUI.js` (SVG, token, muri, movimento, template, disegno, cursori)

**Firebase paths:**
- `sessions/{code}/gridConfig/` — cols, rows (default 20×20)
- `sessions/{code}/grid/{combatantId}/` — col, row (angolo top-left del footprint)
- `sessions/{code}/walls/{col_row}` — true se muro presente
- `sessions/{code}/templates/{chiave}` — shape, originCol, originRow, size (metri), angleDeg, ownerUid, createdAt (più aree, max 4 per giocatore); `sessions/{code}/template/` = vecchio nodo singolo, ancora mostrato (chiave `legacy`)
- `sessions/{code}/paint/{col_row}` — colore hex `"#rrggbb"` se la cella è dipinta
- `presence/{code}/cursors/{uid}/` — col, row (float), name, color; **fuori da `sessions/`** di proposito; rimosso automaticamente alla disconnessione

**Invarianti:**
- **SVG a strati che resta** (`_applyLayers` in `GridUI.js`): quattro `<g data-layer>` (`board` caselle/muri/raggio/aree, `paint` colore, `tok` segnalini con anello e effetti, aree, traiettorie, `hit` celle cliccabili); a ogni `renderGrid` si rigenera il markup e si sostituisce l'`innerHTML` del solo strato diverso dall'ultimo. L'SVG si ricrea solo se manca (primo disegno, `exitToHome`) o se cambiano le dimensioni. I gestori `mousemove/mouseover/mouseleave/click` si legano una volta al contenitore (`_bindPointerMap`) e leggono `_view`, riscritto a ogni disegno: mai closure sui dati del disegno. Le anteprime sono dati (`_hover`: cell, move, template, draw, shape, sempre via `_setHover`) che `_drawHover` porta sull'SVG; quelle sotto il mouse si azzerano a ogni disegno. Se il puntatore è ancora su una cella (`_hoverCell`), dopo il disegno si rimettono `.sq-hover` e anteprima. Dentro gli strati si muta solo `.sq-hover`: ogni altra cosa imperativa (anteprime, forma in corso, tooltip) va sulla radice dell'SVG. Cursori e barre si riallineano al fotogramma dopo, solo con SVG nuovo o viewBox cambiato (e dal ResizeObserver; un contenitore che si sposta senza cambiare misura non li riallinea fino al prossimo evento). Test in `test/gridLayers.html`
- **Superficie intercambiabile** (per la vista 3D): `setSurface(s)` con `s = {cellFromPoint(x,y) → {col,row,tokenId?}|null, gridFromPoint(x,y), pointFromGrid(col,row) → {x,y}}` (x,y client); `null` = SVG. La superficie vive dentro `#grid-container` (il ridisegno sostituisce solo l'SVG, non gli altri figli) e riusa tutti gli strumenti. Con una superficie zoom, spostamento, rotella e pizzico della mappa 2D sono fermi (li gestisce lei con `getView`/`setView`); un trascinamento non conta come clic e due dita bloccano lo strumento. `getScene()` = dati dell'ultimo disegno più `hover`; `onSceneChange(fn)` avvisa; `endStroke()` chiude pennellata/forma prima di cambiare vista. Test in `test/gridSurface.html`
- 1 casella = 1 metro; diagonali alternate 5-10-5 (variante DMG: `max + floor(min/2)`)
- **Costruisci** (solo master, `#tool-walls`; scelte locali in `state.build`, azzerate in `exitToHome`): pennelli Muro (4 materiali), Porta, Terreno, Oggetto, Gomma; Dimensione 1-4 solo per terreno e gomma. Una casella ha un terreno e al massimo uno tra muro, porta e oggetto; una pennellata = una `update()` (`cellUpdates` → `Session.buildCells`). Niente di solido sotto i token; un Muro che parte da un muro dello stesso materiale cancella (solo muri); porta e oggetto un tocco = una casella (ripassare un oggetto lo ruota); la Gomma toglie uno strato per volta (oggetto, porta, muro, terreno)
- **Annulla/ripeti della costruzione** (`#btn-build-undo`/`#btn-build-redo`): locale, separato da quello del disegno (`history()` in `logic/grid.js`); una voce = una pennellata (`tools.buildEnd` di `GridUI`), riscritta con `historyUpdates` (salta le caselle fuori griglia e i solidi sotto un segnalino). Torce automatiche, dimensioni e svuotamento non si annullano
- **Porte**: con lo strumento Muovi chiunque apre una porta chiusa; la chiude solo senza segnalino selezionato (altrimenti il tocco su quella aperta è un movimento). `Session.setDoor` è una transazione che non ricrea una porta appena tolta
- **Caselle solide** (`solidCells`: muri, porte chiuse, oggetti tranne torcia e cespuglio) fermano movimento, raggio e posizionamento degli incontri; il secchiello si ferma su muri e porte chiuse
- **Suolo dipinto**: una tela sola (`terrainPainter`, caricato al primo terreno), ridipinta solo attorno alle caselle cambiate; in 2D è un'`<image>` PNG sotto gli strati (una codifica alla volta, URL revocati), le caselle con terreno sono `.sq-ground`; di notte si vela con l'opacità (Safari non filtra gli elementi SVG), mai ridipinta
- **Torce automatiche** (`autoTorches`, interruttore nella riga di Costruisci): zone chiuse da muri e porte che non toccano il bordo, circa una ogni 18 caselle, deterministiche e non salvate
- Footprint token: Tiny/Small/Medium=1×1, Large=2×2, Huge=3×3, Gargantuan=4×4
- La casella cliccata è ~il centro del footprint per token grandi (offset `floor((n-1)/2)`)
- Movimento valida bordi, muri e sovrapposizioni sull'intero footprint prima di scrivere
- Reset (solo master) svuota `grid/`, `walls/`, `wallMat/`, `floors/`, `doors/`, `props/` e le traiettorie (non tocca `templates/`/`template/` né `paint/`, che hanno i loro controlli dedicati)
- **Chi cancella combattenti deve cancellare anche le loro voci in `grid/`.** `grid/{id}` e `combatants/{id}` sono due sottoalberi separati che vanno tenuti consistenti a mano: `removeCombatant` (`src/views/core.js`) lo fa già per la rimozione singola, e "Resetta incontro" (`btn-reset` in `app.js`) ora chiama `Session.clearAllGridPositions()` dopo `removeAll()`. Una voce orfana in `grid/` non viene disegnata (il loop dei token fa `if (!occ) return`) ma **occupava** celle: il risultato era una casella occupata invisibile che bloccava per sempre movimento e muri. Il loop di `occCell` in `GridUI.renderGrid` ha ora lo stesso bail, come seconda linea di difesa
- Piazzamento template: clic-clic (origine poi conferma), non drag; mutuamente esclusivo con la modalità modifica muri e col disegno (`state.gridEditMode`, `state.drawMode`)
- Geometria template: cerchio = raggio; cono largo quanto la distanza dall'origine (regola 5e); linea = larghezza fissa 1.5m — celle incluse per centro-cella, non footprint esatto
- Aree (`src/logic/areas.js`): chi le ha piazzate le toglie dai chip di `#area-list` (`removableAreas`), il master tutte (e "Rimuovi tutte" con 2+ aree: `Session.clearAllAreas`); piazzarne una nuova non toglie le altre, salvo la più vecchia dello stesso giocatore oltre le 4 (`areasToDrop` + `Session.addArea`). Non si cancellano al cambio turno. Dopo la conferma la forma resta selezionata per piazzarne subito un'altra. Celle evidenziate = unione, ogni area ha origine ed etichetta (sfalsate se hanno la stessa origine), `#area-hit` una riga per area
- Disegno sulla mappa: chiunque (non master-only) colora con drag-to-paint, mutuamente esclusivo con modifica muri e template (`state.drawMode`); nessun owner per cella — "Pulisci tutto" (chiunque, con conferma) è l'unico modo per una cancellazione di massa; il colore letto da Firebase è validato con un regex hex prima di finire nell'SVG (`HEX_COLOR_RE` in `GridUI.js`), perché le security rules permettono a qualunque utente autenticato di scrivere direttamente su `sessions/{code}`
- Secchiello (`state.drawTool: 'brush' | 'bucket'`): flusso select-tool-poi-colore — si attiva il bottone 🪣, poi si sceglie il colore dalla palette (il pallino `#bucket-color-dot` di fianco al bottone riflette il colore corrente, con pattern a righe se è impostata la gomma), infine un click sulla griglia riempie l'area. BFS a 4 direzioni (`_floodFillKeys` in `GridUI.js`) a partire dalla cella cliccata attraverso celle dello stesso colore di partenza: si ferma su muri, bordo griglia e celle di colore diverso — i token non bloccano il riempimento (il colore è puramente cosmetico). Click singolo, non drag (un drag con il secchiello attivo non ripete il fill). Scrittura batch con `Session.setPaintCells` (un solo `update()` multi-path per tutte le celle riempite, invece di una scrittura per cella)
- Dimensione pennello/gomma (`state.drawSize`, 1-4, selettore `#select-draw-size`): applicata sia a colore che a gomma (stesso meccanismo, cambia solo `drawColor`), non al secchiello (disabilitato visivamente quando `drawTool === 'bucket'`). `_paintAt` in `GridUI.js` dipinge un blocco N×N centrato sulla cella sotto il cursore (offset `floor((n-1)/2)`, stessa convenzione del centro-footprint dei token grandi); scrittura singola (`onSetPaint`) se il blocco produce una sola cella nuova, altrimenti batch (`onPaintCells`, la stessa funzione riusata dal secchiello) — ripetuto ad ogni cella toccata durante il drag, deduplicato da `_paintedThisStroke`
- Forma pennello/gomma (`state.drawShape: 'square' | 'round'`, bottoni `#btn-draw-shape-square`/`#btn-draw-shape-round`): quadrata (default, blocco N×N pieno) o rotonda (`_isInRoundMask` in `GridUI.js`, maschera a raggio inscritto `floor(size/2)` applicata al blocco — size 1 e 2 restano piene per mancanza di risoluzione, 3 diventa un rombo a 5 celle, 4 un quadrato con i 4 angoli tagliati); come la dimensione, non si applica al secchiello (bottoni disabilitati quando `drawTool === 'bucket'`)
- Anteprima pennello/gomma: al passaggio del mouse in modalità disegno (non secchiello), un ghost SVG locale (`updateDrawGhost` in `GridUI.js`, puramente client-side, nessuna scrittura Firebase) evidenzia le celle del blocco N×N che verrebbero toccate cliccando lì, rispettando dimensione e forma correnti; riempito e tratteggiato nel colore corrente se si sta colorando, solo contorno tratteggiato bianco se è selezionata la gomma; mutuamente esclusivo con il ghost di spostamento token e quello del template (un solo ghost visibile alla volta, stesso pattern già usato da quei due)
- Forme (`state.drawTool: 'rect' | 'square' | 'circle'`, bottoni `[data-draw-tool]` come il secchiello; riselezionare lo strumento attivo torna al pennello): `shapeCellKeys` in `GridUI.js` (pura, testata in `test/shapes.html`) calcola le celle — rect/square da angolo ad angolo (square: lato = spostamento maggiore), circle centrato sulla cella di partenza con raggio = distanza arrotondata, cella inclusa se il centro è entro raggio + 0.5. `state.drawFill: 'outline' | 'filled'` (`#btn-draw-fill`): il contorno è la forma piena meno la sua erosione a 4 vicini ripetuta `drawSize` volte, calcolato **prima** del ritaglio sulla griglia (una forma che esce dal bordo resta aperta, non si chiude lungo il bordo). Durante il drag solo anteprima locale (`_shapeDrag`/`_renderShapeGhost`, aggiornata sul posto sull'SVG persistente, non più tolta dal disegno), nessuna scrittura; al rilascio un solo `onPaintCells` + `onStrokeEnd` (= un passo di undo). Con la gomma la forma cancella. La forma del pennello (⬛/⚪) è disabilitata per secchiello e forme; il selettore dimensione per secchiello e forme piene
- Undo/redo del disegno (`#btn-draw-undo`/`#btn-draw-redo`, bottoni ↶/↷): **locale a ciascun client**, non condiviso tra giocatori e non persistito (si perde al reload/rejoin, come il resto dello stato locale della griglia) — pile `_undoStack`/`_redoStack` in `src/logic/grid.js`, cap a 50 voci. Ogni voce è lo snapshot `[{key, before, after}]` di UNA pennellata (intera, non per singola cella — raccolta durante il drag in `_colorStrokeChanges` e inviata via `onStrokeEnd` al pointerup/pointercancel), UN secchiello, o UN "Pulisci tutto" **fatto da questo giocatore**: non si può annullare una modifica fatta da qualcun altro, e una nuova azione svuota la pila redo. Scrittura via `Session.setPaintMap` (valore diverso per cella, serve perché una pennellata può aver coperto celle che partivano da colori diversi tra loro). Limite noto e accettato: se un'altra cella viene ripitturata da un altro giocatore tra l'azione originale e l'undo, quest'ultimo sovrascrive comunque col valore "prima" registrato — nessuna risoluzione di conflitto, scelta deliberata per restare semplice (niente storico condiviso su Firebase)
- Gesti touch sulla mappa (`GridUI.js`, solo `pointerType === 'touch'`, mouse invariato): **due dita = zoom ancorato al centro delle dita + spostamento, con qualunque strumento** (`pinchView`; un coordinatore tiene `_touch`, mappa pointerId → posizione; il gesto prende `setPointerCapture` sul container perché un ridisegno non lo spezzi). Il **primo dito attende** con strumenti che lasciano segni (muri, pennello/gomma, forme, secchiello): agisce dopo `TOUCH_HOLD_MS` o oltre `TOUCH_MOVE_PX` (`touchIntent`), o al rilascio se è stato un tocco breve; se arriva un secondo dito prima, nessun segno (una pennellata già partita si chiude come al rilascio). Durante gesto e pan a un dito il `viewBox` si aggiorna **senza ricostruire** (`_applyViewBox`, una volta per frame); `_zoom/_panX/_panY` sono l'unica fonte di verità (anche `renderGrid` scrive il viewBox da lì con `_viewBoxAttr`). A fine gesto (nessun dito rimasto) un `_reRenderCallback()` e il click successivo entro 500 ms è ignorato (`_consumeGestureClick`). Alzando un dito a metà gesto la mappa resta ferma; un nuovo secondo dito riparte dalla vista corrente. Nessuna scrittura Firebase
- **Barre di scorrimento** (solo con zoom > 1): orizzontale in basso e verticale a destra, fratelli di `#grid-container` come il layer dei cursori (`_ensureScrollbars`/`_updateScrollbars` in `GridUI.js`, aggiornate da `renderGrid`, `_applyViewBox` e da un `ResizeObserver`); cursore trascinabile, clic sulla corsa = una schermata, rotellina/due dita sul trackpad scorrono (Maiusc = orizzontale). **Pizzico sul trackpad** = zoom attorno al puntatore: in Chrome/Firefox/Edge arriva come `wheel` con `ctrlKey` (vale anche Ctrl+rotella del mouse, che quindi sulla mappa non zooma più la pagina; fattore da `wheelZoomFactor`, testato), in Safari come `gesturestart`/`gesturechange` (`e.scale`); entrambi usano `zoomAround` e un ridisegno completo 180 ms dopo l'ultimo evento. Geometria pura `scrollThumb`/`panFromThumb` in `src/logic/touchGestures.js` (test in `test/touchGestures.html`); con le barre visibili lo stage ha `.grid-zoomed` e i bottoni dello zoom si scostano
- Cursori: posizione trasmessa in coordinate griglia (spazio SVG fisso, indipendente da zoom/pan di ciascun viewer — non pixel schermo), throttle a 120ms. **Scritti su `presence/{code}/cursors`, non sotto `sessions/`** (stesso trattamento per `noteLocks`): avere un listener dedicato `Session.listenCursors` **non basta**, perché il listener principale su `sessions/{code}` scatta comunque per qualunque discendente — era questo il bug, vedi "Perché `presence/` sta fuori da `sessions/`" nella sezione modello dati. Layer HTML **sibling** di `#grid-container` (`insertAdjacentElement('afterend', …)`), mai toccato dal disegno della mappa — e per lo stesso motivo svuotare l'innerHTML del container non lo pulisce: all'uscita serve `GridUI.clearCursors()`. Cleanup automatico via `onDisconnect`, riarmato a ogni nuovo codice sessione (`_cursorDisconnectArmed` azzerato in `create`/`join`/`restore`, perché l'istanza `Session` è unica e riusata tra sessioni)

---

### Mappa 3D

**Cosa fa:** il bottone 2D/3D sotto lo zoom mostra la stessa mappa in 3D, con gli stessi strumenti; la scelta è di ciascun client (`localStorage['dnd-map-view']` = `3d`|`2d`, riaperta al primo disegno della sessione). Spec in `docs/superpowers/specs/2026-12-23-mappa-3d-design.md`.

**File:** vedi la tabella dei file. Nessun dato nuovo su Firebase.

**Invarianti:**
- **Superficie**: strumenti, scritture e anteprime restano in `GridUI`; la 3D gli dà solo `GridUI.setSurface({cellFromPoint(x,y) → {col,row,tokenId?}|null, gridFromPoint(x,y), pointFromGrid(col,row)})` (x,y client) e legge `getScene()`/`onSceneChange`. Zoom e spostamento sono quelli della 2D (`getView`/`setView`); rotazione e inclinazione sono solo della 3D (lo zoom "reimposta" le azzera). Ciò che si aggiunge alla mappa 2D va messo in `mapScene.js` o in `_scene`, o in 3D non si vede
- **Caricamento pigro**: three.js si richiede solo aprendo la 3D (`map3dUI`, importmap). Niente import statici di `three`, `Map3D*` o `views/map3d.js` dal grafo di avvio. Modello o WebGL che mancano → avviso, si resta in 2D e la preferenza torna `2d`. Contesto WebGL perso e non ridato entro 3 s di pagina visibile (in secondo piano l'attesa non corre) → la 3D si chiude con "si è interrotta", la preferenza resta
- **Transizione** 1,4 s (`transitionParts`: SVG sfuma, telecamera si inclina, muri e pedine salgono; ritorno all'indietro, un clic a metà inverte; `prefers-reduced-motion` salta). Intanto mappa e zoom non ricevono input (CSS per il puntatore, ascolto in cattura su `.grid-zoom` per la tastiera). A k = 0 la telecamera coincide con l'SVG: non romperlo. Inclinata, arretra quanto serve perché il lato vicino resti dentro (telefono in verticale)
- **Gesti** (`gestureIntent`): un dito o tasto sinistro/destro ruota, rotella premuta sposta, due dita zoom + spostamento; con uno strumento che disegna il primo dito e il sinistro disegnano (si ruota con due dita o col destro). Pizzico del trackpad e rotella come in 2D
- **Suolo**: in 3D è la stessa tela del pittore della 2D (`getScene().ground`), su un piano sotto raggio e aree; si ricarica solo se cambia `version`, e solo il riquadro ridipinto (`changes` del pittore + `_patch`: ricaricarla intera a ogni pennellata faceva scattare il telefono), mai al cambio tema; la casella sotto il puntatore è un quadratino a sé, non sta sulla tela di `Map3DGround` (notte = tinta del materiale e lava emissiva); con il suolo le lastre scendono (a filo traspaiono). Il colore dipinto sopra un terreno sta sulla tela di `Map3DGround`. Con la sola 3D a schermo la 2D non codifica il PNG: chi la rende di nuovo visibile chiama `GridUI.refreshGround()`
- **Luci**: solo di notte e con almeno una torcia (quelle a mano prima delle automatiche), al massimo 4 col dito e 8 col mouse, senza ombre (attraversano i muri); gli shader illuminati si compilano di giorno (`_warmLights`)
- **Muri**: tutti alti (niente muri abbassati: con pavimento tutto attorno lo erano quasi sempre), un `InstancedMesh` per materiale; lo strumento "Costruisci" (solo master, `#tool-walls`) è la stessa modalità muri del menu
- **Prestazioni** (il prototipo scaldava il telefono): si disegna **solo su richiesta** (`invalidate`, nessun ciclo continuo: da ferma zero fotogrammi), col dito (`pointer: coarse`) al massimo 30 fps, `pixelRatio` ≤ 2, nessuna ombra calcolata (se si aggiungono, solo quando cambia la geometria), un `InstancedMesh` per tipo di casella. `Map3D.stats()` dà draw call, muri e fotogrammi
- **Test con WebGL** (e `gridLayers`, che misura le scritte sullo schermo): la pagina dichiara `<meta name="run" content="tempo-reale">` e `test/run.sh` la apre con `test/realtime.mjs` (Chrome headless, WebGL via SwiftShader, tempo vero)

---

### Nebbia di guerra

**Cosa fa:** interruttore del master nel menu (spenta di default), raggio "Vista", "Guarda come i giocatori", "Nascondi di nuovo tutto". Tre stati per casella: in vista; esplorata (velata, senza creature); mai vista (coperta). Spec in `docs/superpowers/specs/2026-12-23-mappa-3d-design.md` (tappa 3).

**File:** `src/logic/fog.js`, `src/views/fog.js`, `Session.setFog/hideAll/reveal`, `app.js` (menu, `_applyFogUI`, titolo del turno), `GridUI.js` (`_fogMarkup`), `Map3D.js` (`_syncFog`, `_dimStructure`), `styles/grid.css` (`.fog-*`), `test/fog.html`.

**Invarianti:**
- **Chi calcola**: ogni client, dallo snapshot (`fogView`, memorizzata per oggetto snapshot: non modificare mai lo snapshot sul posto né gli insiemi ritornati; `null` = spenta). Vedono i segnalini `player` e `pet` con HP > 0 (vista comune); muri e porte chiuse bloccano, spigoli compresi; gli oggetti no
- **Chi scrive**: il client che fa l'azione, con `revealFog()` subito dopo la scrittura (muovere, aprire porte, costruire e annulla, taglia, dimensioni, rimuovere o aggiungere combattenti, cure, riposi, annulla HP, comandi della nebbia), **mai dal listener di sessione**. Accendendola con creature già sulla mappa e non in `seen`, `turnFogOn` chiede se i giocatori le hanno già viste (sì: `seen` nella stessa `update` di `fog/on`; annulla: resta spenta). Una nuova azione che cambia chi vede o cosa si vede deve chiamarla. `seen` è un nodo a parte, non un campo del combattente. `explored`/`seen` si azzerano con "Nascondi di nuovo tutto", "Svuota mappa" e un incontro caricato con mappa (`seen` anche con "Resetta incontro"); restringendo la griglia si tolgono le caselle di `explored` rimaste fuori
- **A chi si filtra**: giocatori sempre, master solo con `state.fogPreview` (locale, azzerato in `exitToHome` e a nebbia spenta). Mappa: segnalini, frecce, bersagli delle aree e distanze saltano `offMap` (creature fuori vista); nessun cursore, raggio o anteprima riveli il mai visto, mentre `_canPlace` del movimento vero usa i dati interi. Elenchi (iniziativa, card, finestre dei bersagli, barra dei segnalini, nave) saltano `hidden` (mai viste) con `listable`. L'ordine dei turni resta intero: di una mascherata si tace il nome ("una creatura nascosta"). Con l'anteprima accesa dock, barra azioni e bersagli del master restano interi (le pastiglie della card no)
- **Testi condivisi** (diario): il nome passa sempre da `nameFor`/`castTargetName`/`addedLog`, anche se scrive il master; per il turno di una nascosta niente `actor`. Di una nascosta non si scrive nemmeno il nome dell'azione o dell'incantesimo (`isHidden`): danni e cure senza "con …", lanci "lancia un incantesimo", il resto "agisce"
- **2D**: strato `fog` sotto i segnalini, un rettangolo per tratto di riga; mai visto `--c-fog`, esplorato `--c-binding-edge` al 45%
- **3D**: muri, porte, oggetti e torce solo su caselle esplorate, scuriti per istanza se fuori vista; il velo è un piano con un texel per casella sopra suolo e raggio e sotto la tela di `Map3DGround` (frecce e anteprime), che perciò toglie da sé il mai visto
- **Il cancello del listener** conta anche `hidden` calcolato (`renderGate.js`, `lists`) e `fog`/`explored`/`seen` (`grid`)
- **Limiti noti**: nasconde solo a schermo (`sessions/{code}` è leggibile da chi ha il codice); le voci di diario scritte quando la nebbia era spenta restano in chiaro; una casella occupata da una creatura nascosta rifiuta il movimento, e il giocatore legge "Qualcosa blocca il passaggio" (`tools.blocked`; con nulla in vista il suggerimento della mappa dice "Nebbia attiva: nessun personaggio in vista", anche su telefono); il nome del lanciatore negli effetti (`casterName`) non è mascherato; l'area di un giocatore non colpisce una creatura nascosta (la applica il master); chi era scollegato non conta finché qualcuno non agisce; un cambio di taglia arrivato dalla scheda scopre alla prossima azione; in 3D raggio, aree e colore sull'esplorato fuori vista non si scuriscono

---

### Pannello nave (Damselfly)

**Cosa fa:** Gestione della nave Damselfly — integrità scafo, armi con stato e equipaggio assegnato, token equipaggio spostabili tra le stanze dei ponti.

**File:** `src/data/Ship.js` (CRUD Firebase), `src/ui/ShipUI.js` (render ponti, armi, token), `src/views/ship.js` (`renderShipPanel`, `bindShipEvents`, caricato al primo uso via `shipView`; `_setShipPanelOpen` resta in `app.js`)

**Firebase paths:**
- `sessions/{code}/ship/` — hp, weapons/{id}/state, crew/{id}/room, positions/

**Invarianti:**
- I ponti sono renderizzati tutti insieme (niente tab), come CSS grid
- **Attivabile dal master** (`#toggle-ship-enabled`, "Nave nella campagna" in `#master-controls`, `Session.setShipEnabled`): `sessions/{code}/shipEnabled`, letto sempre con `isShipEnabled` (`combatChrome.js`, testata). Campo assente = attiva (sessioni create prima dell'interruttore); `Session.create` scrive `false`. Spenta, la voce "Nave" (`#btn-toggle-ship`) sparisce a tutti e il listener chiude il pannello a chi lo aveva aperto (`_setShipPanelOpen(false)`, solo UI locale). Spegnere non cancella `ship/`: riaccesa, la nave torna com'era
- Il pannello nave è visibile solo al master e ai giocatori con ruolo "equipaggio"

---

### Classi e livelli

**Cosa fa:** personaggio nuovo (nome, classe, livello, caratteristiche → riepilogo coi numeri di partenza) e "Sali di livello" (PF tirati o medi, che cosa cambia, slot, capacità nuove da ritoccare, sottoclasse se manca). Regole 2024, tutto in italiano. La cornice XP del ritratto diventa oro pieno e pulsa quando il livello è pronto.

**File:** `json/classes.json` (dati), `src/logic/LevelUp.js` (pura: `levelChanges`, `creationData`, `missingStats`, `slotsAt`, `dieAverage`), `src/logic/classes.js`, `src/ui/LevelUpUI.js`, `CharacterSheet.levelUp`, `CharacterLibrary.createWithData`; test in `test/levelUp.html`.

**Firebase paths:** `characters/{uid}/{charId}/` — `class`, `subclass`, `level`, `hpMax`, `proficiencyBonus`, `spellSlots/`, `classFeatures/`, `classStats/`.

**Invarianti:**
- Si salva la chiave inglese della classe (`Wizard`), a schermo si scrive sempre `className(...)`; una classe scritta a mano che non si riconosce resta com'è
- Livello e personaggio nuovi sono **una sola `update()`**: mai una scheda a metà. Il livello nuovo rispetta ciò che il giocatore ha scritto a mano: una risorsa cresce di quanto dice la tabella (non torna al valore di classe) e gli slot non scendono (tranne quelli del patto)
- Mentre si scrive la sottoclasse si ridisegna solo `#lu-changes`, all'`input` e non all'uscita dal campo: lì il primo clic su "Sali di livello" andrebbe perso
- Il livello è pronto con gli XP (soglie `XP_THRESHOLDS`) o, a milestone, quando il master lo concede (`levelUpReady`)

---

### Log eventi

**Cosa fa:** Log condiviso e real-time di tutti gli eventi di combattimento (danni, cure, cambio turno, reset). Log azioni con formato "A ha colpito B infliggendogli N danni". Cancellazione condivisa.

**File:** `src/data/Session.js` (`addLogEvent`, `addActionLog`, `clearLogs`), `src/ui/UI.js` (`renderLogs`)

**Firebase paths:**
- `sessions/{code}/logs/{logId}/` — message, type, actor, target, amount, createdByUid, timestamp, clientTimestamp

**Invarianti:**
- Scrivere log solo nelle azioni utente (mai nel listener Firebase) per evitare duplicati multi-client
- Nel listener fare solo `UI.renderLogs(snapshot)`, mai `addLogEvent`
- **Condizioni** (`type: 'condition'`): la voce la scrive `openConditionModal` (`src/views/core.js`) dopo `Combatant.setCondition`, che ritorna il livello prima e dopo (0 = tolta) dal valore finale della transazione. Il colore viene da `findCondition` (`src/logic/conditions.js`) cercando il nome salvato nel log: un nome sconosciuto (scritto a mano su Firebase) si mostra come testo normale, mai come chip
- `clientTimestamp` è usato per ordinamento locale quando il server timestamp non è ancora disponibile

---

### Libro degli incantesimi

**Cosa fa:** finestra a libro aperto (`#spellbook-modal`, voce di menu `#btn-open-spellbook` nel gruppo "Sessione") con i 339 incantesimi SRD 5.2.1 in italiano e inglese: ricerca, filtri (livello, scuola, classe, tipo), raggruppamento, dettaglio. Dalla scheda si aggiunge un incantesimo con un clic e il suo nome nella scheda e nel dock apre il libro sul dettaglio (`dnd:open-spell`). Preferiti per personaggio. Gli incantesimi aggiunti a mano sono descritti nella sezione successiva. Le variabili `--c-binding`/`--c-binding-edge` colorano la copertina.

**File:** `src/logic/spellBook.js`, `src/ui/SpellBookUI.js`, `src/utils/spellData.js`, `styles/spellbook.css`, `data/spells-2024.json`, `scripts/build-spells.py`, `test/spellBook.html`; `CharacterSheet.toggleSpellFavorite`; `src/views/sheet.js` (chiama `refreshMarks`).

**Firebase paths:** `characters/{uid}/{charId}/spellFavorites/{key}: true`. Il libro non ha altri nodi propri (gli incantesimi aggiunti stanno in `sessions/{code}/customSpells`).

**Invarianti:**
- Il libro non viene ridisegnato dal listener di sessione, tranne `refreshCustom` quando cambia `customSpells` (vedi sotto). Il listener di scheda chiama `refreshMarks`: di norma tocca solo classi e attributi (stelle, "sulla scheda"); ricostruisce l'elenco (`redrawList`, conservando scroll e focus) solo se è attivo un filtro che dipende dalla scheda (sulla scheda, preferiti) e la firma è cambiata, o se il personaggio attivo compare/scompare. Ricerca, scroll e dettaglio restano.
- Personaggio attivo secondo `activeCharacter` (`SpellBookUI.js`, decisione pura `bookCharacter` in `spellBook.js`, testata): vale solo se il libro è aperto dalla scheda, o dal combattimento con una scheda che corrisponde al proprio combattente (`sheetMatchesCombatant`); altrimenti niente stelle né "aggiungi alla scheda" (es. master senza scheda, libreria in home).
- I preferiti sono della scheda (per personaggio, non per utente): personaggi diversi dello stesso uid hanno stelle separate.
- Nel repo stanno solo gli incantesimi SRD (CC-BY, attribuzione in `CREDITS.md`); i testi non-SRD si aggiungono come incantesimi aggiunti.
- Per rigenerare i dati si rilancia `python3 scripts/build-spells.py <pdf-it> [<pdf-en>]` (esce con codice diverso da 0 se gli abbinati non sono 339); il JSON è un artefatto committato.
- Colori delle scuole in `SCHOOLS` (dati, non tema): almeno 3:1 sulla carta chiara e sulla notte (test di contrasto in `test/spellBook.html`). L'icona della scuola nella riga ha il nome localizzato come titolo.
- `sheetSpellIndex` ritorna per ogni incantesimo `{level, id, entries}`: `level`/`id` sono la prima voce, `entries` tutte (la stessa magia può comparire due volte sulla scheda); "Togli dalla scheda" le rimuove tutte e `spellKeyLookup` collega tutte.
- Il JSON si precarica solo quando la scheda si vede (`body.sheet-only`: `openCharacterSheet`/`openLibrarySheet` e i render della scheda con la classe) o quando si apre il popover Incantesimi del dock, non a ogni render della scheda nascosta. Il listener di sessione chiama `refreshSpellLinks()` oltre a `refreshCustom()` quando cambia `customSpells`.
- I filtri per tempo di lancio sono i gruppi Azione/Azione bonus/Reazione/Minuti/Ore/Altro; la riga mostra il tempo vero dell'incantesimo per minuti, ore e altro (es. "10 minuti"). Lo script prende sempre il tempo di lancio inglese dal PDF (open5e codifica 10 minuti come `1minute`) e segnala come sospetto un numero diverso tra IT ed EN.
- Attribuzione CC-BY nel piè del libro (con link a licenza e SRD, "testi riformattati"), nella home e in `CREDITS.md`.

---

### Libro degli incantesimi: incantesimi aggiunti

**Cosa fa:** oltre agli SRD (`data/spells-2024.json`), chiunque sia in sessione può aggiungere incantesimi copiati dal proprio manuale. Sono visibili a tutta la sessione e li modifica o elimina chiunque (l'eliminazione chiede conferma); ognuno mostra chi l'ha aggiunto e chi l'ha modificato.

**File:** `src/data/SpellBookStore.js` (`constructor(db, code)`: `saveCustom`, `removeCustom`), `src/ui/SpellBookUI.js` (finestra a libro aperto, `refreshCustom`), `src/ui/SpellFormUI.js` (modulo Aggiungi/Modifica e eliminazione: `renderForm`, `isDirty`, `discard`, `deleteCustomSpell`; chi lascia un modulo modificato passa da `askConfirm`), `src/utils/spellData.js`, `src/logic/spellBook.js` (`sanitizeCustomSpell`), `app.js` (listener di sessione).

**Firebase paths:** `sessions/{code}/customSpells/{id}` (dato di gioco a bassa frequenza: sta sotto `sessions/`, nessuna regola in più).

**Invarianti:**
- Nessun listener dedicato: arrivano con lo snapshot di sessione. **Unica reazione del libro al listener di sessione**: `state.customSpells = data.customSpells || {}` e, solo se il JSON è cambiato rispetto all'ultimo visto (`_lastCustomSpellsJson` in `app.js`), `SpellBookUI.refreshCustom()`. Questa conserva ricerca, filtri, scroll e dettaglio; se il dettaglio aperto era un incantesimo ora eliminato torna alla lista; se un modulo è aperto non lo tocca; è un no-op se il libro non è mai stato costruito.
- Chiunque sia autenticato scrive sotto `sessions/{code}`: ogni lettura passa da `sanitizeCustomSpell` (chiave `custom_{id}`), ogni testo è scritto con escape, descrizioni con `formatDesc`.
- La modifica sostituisce il record: `createdByUid`/`createdByName` vanno rimandati indietro. È una `runTransaction` (`applyLocally: false`, updater puro `applyCustomEdit`) che si annulla se il record non c'è più: `saveCustom` ritorna `null` e il modulo mostra "eliminato da un altro giocatore". I nuovi restano `push`+`set`.
- `sanitizeCustomSpell` ammette solo `save` tra le sei abilità e `damageTypes` tra i 13 tipi di 5e: `tt.abil[save]` non deve mai leggere chiavi ereditate.
- Fuori sessione (`!state.session.code || !state.snapshot`; `state.session.code` resta valorizzato dopo l'uscita) "Aggiungi incantesimo" mostra solo un messaggio. `state.customSpells` si azzera in `exitToHome`.
- Una stella (`spellFavorites`) su `custom_{id}` resta sulla scheda ma in un'altra sessione l'incantesimo non esiste e viene ignorata.

---

### Bestiario

**Cosa fa:** solo per il master. Finestra a libro aperto (voce di menu "Bestiario") con i 331 mostri SRD 2024 (inglese): filtri GS e tipo, dettaglio, riquadro "Aggiungi allo scontro" (quantità 1-20, nome e HP modificabili, HP di partenza = medi). "Aggiungi creatura" cerca nello stesso elenco (prime 8 per nome) e riempie nome, HP, CA, iniziativa tirata, taglia e `monsterKey`; "Sfoglia il bestiario" apre la finestra. Sulle card creatura "Scheda mostro" apre il pannello `monster` accanto alla mappa (`CombatChrome.set({drawer:'monster', monsterKey})`).

**File:** `src/logic/bestiary.js`, `src/utils/monsterData.js`, `src/ui/MonsterSheet.js`, `src/ui/BestiaryUI.js`, `styles/bestiary.css`, `Combatant.addMany`, `data/monsters-2024.json`, `scripts/build-monsters.py`, `test/bestiary.html`.

**Invarianti:**
- Bestiario, "Aggiungi allo scontro", "Scheda mostro" e pannello `monster` solo master: i giocatori non vedono nessuna voce.
- Nessuna scrittura né ridisegno dal listener di sessione: il pannello `monster` si ridisegna solo quando cambia `state.ui.monsterKey` (`_renderMonsterPane` in `CombatChrome.js`); `monsterKey` è stato locale, azzerato da `CombatChrome.reset` in `exitToHome`; il pannello resta aperto se la creatura viene rimossa.
- I dati si caricano su richiesta (`loadMonsterData`: aprire il bestiario, cercare nel modulo creatura, Riprova); il caricamento automatico (`preloadMonsterData`) parte una volta per pagina, solo per il master e solo se qualche creatura ha `monsterKey`/`monsterApiIndex`; un fallimento non si ritenta da solo. `monsterKeys()` ritorna sempre lo stesso `Set` (sola lettura). La velocità di partenza è la modalità di movimento più alta (`maxSpeedFeet`); i nomi numerati continuano dopo quelli già in sessione (`nextNumberedNames`); le taglie in italiano stanno in `SIZE_LABELS`. Dopo il caricamento `dnd:monsters-loaded` ridisegna card, dock e titolo. "Scheda mostro" compare solo se `legacyMonsterKey(c, monsterKeys())` non è null.
- Ogni testo dei dati passa da escape/`textContent` (`sanitizeMonster` in lettura).
- `addMany` scrive tutte le copie in una sola `update()` multi-path; iniziativa = d20 + `initBonus` tirata in silenzio; velocità in metri (piedi × 0,3 al mezzo metro); nomi numerati solo con più di una copia. Un errore del diario dopo l'aggiunta non annulla né segnala fallita l'aggiunta.
- I vecchi mostri 2014 (dnd5eapi, `getMonster`/`getMonsterList`, modal `#monster-stat-block-modal`) non esistono più; anche i testi delle condizioni sono nell'app (`src/logic/conditions.js`).

---

### Trame (grafo delle possibilità)

**Cosa fa:** il master prepara la trama della campagna come grafo orientato: nodi (Inizio, Luogo, Incontro, Scelta, Finale, Altro) con note, creature del bestiario, personaggi e oggetti; rami etichettati tra i nodi (cicli ammessi). Il percorso dei giocatori ("I giocatori sono qui" / "Togli dal percorso") colora i nodi: attuale, presi, prossimi, non scoperti, bloccati ("???"). Si entra dalla home (sezione "Le tue trame": carte con titolo, numero di nodi, ultima modifica; Nuova, Apri, Rinomina, Elimina con conferma) o in partita dal menu del master ("Trame" → foglio con l'elenco). L'editor è a schermo intero sopra tutto; "Aggiungi allo scontro" dal nodo c'è solo in partita.

**File:** `src/logic/plotGraph.js` (puro, `test/plotGraph.html`), `src/data/PlotGraphStore.js`, `src/ui/PlotGraphUI.js`, `src/ui/PlotNodePanel.js`, `src/views/plots.js`, `styles/plotgraph.css`, `styles/home.css` (`.plot-mark`, `.plot-anon`), `index.html` (`#plot-library-section`, `#btn-open-plots` in `#master-controls`, `#plot-editor` su `<body>`).

**Firebase paths:** `plotGraphs/{uid}/index/{graphId}` = `{title, updatedAt, nodeCount}` (l'unica cosa che legge la home), `plotGraphs/{uid}/graphs/{graphId}` (grafo intero, letto solo dall'editor aperto). Mai sotto `sessions/`. Regola da aggiungere a mano in Console (è nel blocco delle regole sopra):
```json
"plotGraphs": { "$uid": { ".read": "$uid === auth.uid", ".write": "$uid === auth.uid" } }
```

**Invarianti:**
- **Regola mancante → messaggio, mai una lista vuota**: ogni lettura/scrittura rifiutata (`isPermissionError`) mostra `RULE_MSG` ("Manca la regola di Firebase per le Trame (vedi CLAUDE.md)"): nella home al posto delle carte (e "Nuova trama" si spegne), nel foglio del menu, nella barra dell'editor e nelle notifiche del pannello. `listenIndex` e `listen` hanno il callback d'errore
- Ogni nodo/ramo si salva per conto suo (`update` multi-path che tocca anche `index/{id}/updatedAt`); lo spostamento scrive solo `x, y` al rilascio; il percorso solo con transazione (`applyLocally: false`, updater puri `advancePath`/`retreatPath`/`removeFromPath`). Ogni lettura passa da `sanitizeGraph`/`sanitizeIndex` (dati vecchi o sporchi: le voci rotte si ignorano)
- Nessuna scrittura nei listener; il listener dell'indice in home (`_unsub` in `plots.js`) si stacca a ogni `updateHomeAuthUI` (anche all'uscita, che chiude pure l'editor), quello del grafo in `PlotGraphUI.close()`. `exitToHome` chiama `PlotGraphUI.close()`
- **Sopra la partita**: `PlotGraphUI.open/close` impostano `state.ui.plotOpen` con `CombatChrome.set`; `apply()` mette `data-plot="open"` e `inert` su `#view-combat` (niente focus né puntatore alla mappa). I gestori di Esc su `document` della partita (`CombatChrome`, scena in `app.js`, finestra Attacca/Cura in `UI.js`) escono se `plotOpen`: l'Esc è dell'editor. Bestiario e fogli (`dialogs.js`) stanno sopra l'editor (z-index 70/90 contro 65) e si prendono l'Esc prima
- **Ospite (account anonimo)**: le trame si creano, ma la sezione mostra "Accedi con Google per non perderle" che preme lo stesso `#btn-upgrade-google` della barra in alto (`linkWithPopup`: con un account Google nuovo l'uid resta e le trame anche; se l'account Google è già in uso si entra con quello (`signInWithCredential`), l'uid cambia e le trame dell'ospite restano sul vecchio uid)
- **File .json** (home): "Esporta" scrive `{format: 'dnd-tracker-trama', version: 1, title, nodes, edges, path}` (`exportGraph`); "Importa .json" (max 2 MB) passa da `importGraph` (= `sanitizeGraph`, più: formato diverso o nessun nodo valido → errore; il campo `format` può mancare, così si può scrivere un file a mano) e crea **sempre una trama nuova** con `create(title, contents)`, mai una sovrascrittura; oltre i limiti di nodi/rami il resto si scarta. `sanitizeGraph` scarta le chiavi che Firebase rifiuta (`. # $ [ ] /`, vuote, caratteri di controllo). L'uid delle Trame è sempre `state.session.currentUid` (Firebase Auth), mai `state.myUid` (vale solo in sessione)
- Limiti (`LIMITS`): 50 trame (oltre, "Nuova trama" si spegne con il motivo nel `title` e `create` rifiuta), 200 nodi, 400 rami, titolo 80 caratteri (`askText` con `maxLength`)

---

### Incontri preparati

**Cosa fa:** solo master. "Salva incontro" (menu) cattura le creature (non i giocatori) con posizione e la mappa (dimensioni, muri, colori; salvata solo se ha muri o colori o non è 20×20) e chiede un titolo; "Incontri preparati" elenca gli incontri con Carica / Rinomina / Elimina. Caricando, se l'incontro ha una mappa si sceglie se sostituire quella attuale; le creature si aggiungono con iniziativa ritirata (mostri del bestiario) e vita piena; quelle che non entrano in mappa restano fuori mappa (notifica).

**File:** `src/logic/encounters.js` (`test/encounters.html`), `src/data/EncounterStore.js`, `src/views/encounters.js`.

**Firebase paths:** `plotGraphs/{uid}/encounters/{id}`, coperto dalla regola delle Trame (senza, compare `RULE_MSG`).

**Invarianti:** il caricamento è una sola `update()` su `sessions/{code}` (`loadUpdates`, path relativi); non tocca mai i combattenti esistenti (solo, con mappa sostituita, toglie le posizioni dei token fuori dalla nuova griglia); il diario si scrive dopo, in try/catch separato; nessuna scrittura nei listener; limiti 50 incontri, 40 creature, titolo 80.

---

### Barra azioni

**Cosa fa:** per il giocatore con una scheda collegata (`isLinkedAction`) e vivo, `#action-bar` sostituisce il dock: ritratto con vita e anello XP, segnalini Azione (cerchio, "1 di 2" con più attacchi) / Azione bonus (triangolo) / Reazione (rombo), slot a rombi cliccabili (pieno = usa, vuoto = recupera: `onSlot` → `useSpellSlot`), riquadri a icona in gruppi (Azioni, Armi, Capacità, Reazioni, Incantesimi, Oggetti), servizio (Attacca, Cura, Condizioni, Scheda, Dadi, Note, Libro degli incantesimi in grande, Fine turno). Su telefono riquadri su due file con linguette di filtro (`state.ui.barTab`, solo CSS). Riquadro descrittivo `#ab-tip` (passaggio 60 ms, anche sul nome di comandi e segnalini via `data-tip`, focus da tastiera, tocco prolungato). Il riquadro si raggiunge col mouse (`TIP_LEAVE`, `TIP_SWITCH`), il testo scorre (rotella anche sull'icona, frecce da tastiera) e per gli incantesimi del libro (`item.spellKey`) ha "Apri nel libro" (`dnd:open-spell`).

**Master (tappa 3):** attore = `state.selectedDockId` se è una creatura viva con `monsterKey` (anche il vecchio `monsterApiIndex`, via `legacyMonsterKey`) e i dati del bestiario sono caricati (`monsterByKey`; `dnd:monsters-loaded` ridisegna); altrimenti resta il dock del master. `_renderMasterBar` in `app.js`: gruppi da `buildMonsterBar`, `attacksMax` da `monsterAttacksMax`, niente slot né anello XP, `monsterKey` a `ActionBarUI.render` (linguette Tutto / Azioni base / Attacchi (`attacks`, `other`) / Bonus e reazioni (`bonus`, `reactions`, `legendary`) e "Scheda mostro" = `view-stat-block` al posto di Scheda). Comandi di servizio come il dock del master: agiscono sul soggetto `selectedDockId`.

**File:** `src/logic/actionCatalog.js`, `src/logic/actionBar.js`, `src/logic/monsterBar.js`, `src/logic/turnUse.js`, `src/ui/ActionBarUI.js`, `src/views/actionBar.js`, `src/ui/IconPicker.js`, `src/utils/actionIcons.js`, `styles/actionbar.css`, `data/action-icons.json`, `app.js` (`_renderActionBar`), `src/views/core.js` (`spendResources`, `undoLastHpAction`), test `actionBar`, `actionCatalog`, `actionIcons`, `turnUse`.

**Firebase paths:** `sessions/{code}/combatants/{id}/turnUse`; `characters/{uid}/{charId}/classFeatures/{id}/bar`, `inventory/{id}/bar`; `area` negli incantesimi del JSON e `icon` negli `customSpells`.

**Invarianti:**
- **Il consumo avviene solo alla conferma** (Danno/Cura, Conferma, foglio "Lancia/Usa"), mai al clic sull'icona. `spendResources` (`core.js`) spende slot, quantità dell'oggetto, uso della capacità (`classStats`) e segnalino con transazioni relative separate (`CharacterSheet.useSpellSlot/useItem/useStat`, `Combatant.setTurnUse`, tutte `applyLocally: false`); un errore su una non ferma le altre. Un'icona spenta apre comunque la finestra senza spendere ciò che manca
- **Reazioni**: nessun dato dedicato, si ricavano dal costo. `buildBar` sposta ogni voce con `cost: 'reaction'` nel gruppo `reactions`, con "Attacco di opportunità" (`OPPORTUNITY` nel catalogo) sempre presente; nella scheda la sezione "Reazioni" (`#reactions-list`) mostra le capacità con `featureCost(f) === 'reaction'` e il suo "+ Aggiungi" scrive `bar: {cost: 'reaction'}` se il nome non è nel catalogo. I moduli di aggiunta sono statici in `index.html`: dentro un `innerHTML` perderebbero il gestore
- **"Annulla" restituisce solo ciò che è stato davvero speso**: il segnalino solo se `turnChanged` (reazione già usata, Scatto dopo l'azione non cambiano nulla), slot/quantità/uso solo se la scheda aperta è ancora quella. Un lancio confermato prende il posto dell'ultima azione annullabile. La dichiarazione di un'azione base non si annulla (si riaccende col clic sul segnalino)
- **`turnUse` si azzera solo in `advanceTurn` e `takeMyTurn`** (`core.js`, dopo il successo, su chi riceve il turno, in try/catch così il diario del turno si scrive comunque); mai dal listener
- La finestra Attacca/Cura **docked** (`.is-docked`, senza velo, sopra la barra) mentre è aperta fa spuntare i segnalini cliccati come bersagli invece di selezionarli (`logic/grid.js`); `exitToHome` la chiude (`UI.closeDockAction`) e azzera `templatePreset`/`pendingAreaAction`
- **Tocco su un segnalino** (giocatore vivo, strumento Muovi): `tapToken` in `logic/grid.js` → `tokenTapMode` (`combatChrome.js`, testata) → `dnd:token-target` (detail `{id, mode}`) → finestra docked su quel bersaglio con l'interruttore Attacca/Cura (`preset.switchable`). Proprio segnalino e famiglio si selezionano; le righe dell'iniziativa restano selezione
- **Preferenza** `localStorage['dnd-action-bar']`: accesa di default (interruttore `#btn-toggle-action-bar`, giocatori e master). La barra del giocatore c'è solo con scheda collegata e personaggio non a 0 PV (a 0 torna il dock con i tiri salvezza contro la morte); chi non ha scheda vede il dock
- **Chi agisce**: `activate(item, actorId = state.myCombatantId)` (`src/views/actionBar.js`): azione dichiarata, segnalino, finestra e diario vanno sull'attore; l'area ricorda l'attore in `state.pendingAreaAction.actorId` per `dnd:area-placed`. `spendResources` scrive il segnalino per `myCombatantId` o, se chi chiama è il master, per qualunque combattente; `spent.attacksMax` (messo da `activatePlan(item, id, {attacksMax})` quando agisce una creatura, azioni base comprese) vince sugli attacchi della scheda. Per i mostri non si spende altro (niente slot, oggetti, usi) e non si creano effetti
- **Mostri**: `activatePlan` mette `preset.amount = act.avg` (danno medio nel campo quantità di `openDockActionModal`); il Multiattacco si dichiara senza spendere l'Azione (la spendono gli attacchi, "1 di 2"); le leggendarie non hanno segnalino. Un'emanazione (`area.fromSelf`) si centra sul segnalino della creatura (centro del footprint) con `commitArea` (`logic/grid.js`) senza clic; se la creatura non è sulla mappa si piazza a mano
- **Il turno porta la selezione**: nel client del master, quando `currentTurnId` cambia (chiunque abbia passato il turno) e va a una creatura, il listener di sessione imposta `state.selectedDockId` (stato locale, nessuna scrittura; non al primo snapshot, `_lastTurnId` in `app.js`); così la barra mostra la creatura di turno. Nel turno di un giocatore il master può selezionare un mostro per reazioni e leggendarie
- **Area dagli incantesimi**: `area` `{shape: sphere|cube|emanation|cylinder|cone|line, feet}` nel JSON (`scripts/add-spell-areas.py`, con `AREA_OVERRIDES` per i falsi positivi); il cerchio si piazza con un solo clic (`templatePreset`), poi `dnd:area-placed` apre Attacca/Cura (Cura se `act.heal`). I `customSpells` non hanno `area`
- `bar` di capacità/oggetti passa sempre da `validBar` (costo con `hasOwnProperty`, icona `^[a-z0-9-]{1,40}$` esistente o `sch-<scuola>`); config non valida = voce assente. Le voci riconosciute dal catalogo (`actionCatalog.js`) hanno costo/icona automatici e nella scheda mostrano solo un segno in sola lettura. L'import Excel scrive le note `barLostNotes` perché sovrascrive e perde i `bar`
- **Icone**: tracciati SVG da game-icons.net (crediti in `CREDITS.md`) letti da `data/action-icons.json`, mai fetch a runtime e passano da un controllo di caratteri prima dell'SVG. Per cambiarne una: modifica la voce in `scripts/action-icons-src.json` (`nome: "autore/icona"`) e rilancia `python3 scripts/build-action-icons.py` (rete; rigenera JSON e CREDITS); la galleria `test/actionIcons.html` serve a controllare/segnare le dubbie. Le icone scelte a mano da una scheda stanno in `bar.icon`
- **Azioni base e capacità 2024**: Presa e Spinta valgono un attacco, non l'azione intera (`attack: true`); le riserve di punti chiedono quanti spenderne (`pool`: Imposizione delle mani, Punti stregoneria), Difesa paziente e Passo del vento si usano anche senza spendere (`free`)
- La descrizione aperta si chiude quando si usa la voce (`hideTip`, `_used`): resterebbe sopra "Annulla". Con il pannello nave aperto la barra non c'è
- **Limiti noti**: "Annulla" di un oggetto o di uno slot ha +1 senza tetto (non confronta col massimo). Non provato su Firebase reale con due client (transazioni su `inventory/{id}` e `classStats`)

### Effetti attivi

**Cosa fa:** un incantesimo o una capacità con durata, confermati, lasciano un effetto sui bersagli (o su chi lancia se è personale, un'area o non ci sono bersagli). Tutti vedono tutti gli effetti, anche sulle creature nemiche. Sul segnalino: cerchietti sul bordo in alto a destra (fino a 3, colore `SCHOOLS[school].color` o `--c-gold` per le capacità, poi "+N"), e chi mantiene una concentrazione ha il cerchietto `concentration` a sinistra della fila. Nella card (dettaglio) la sezione "Effetti": una riga per effetto con icona, nome, nota (`EFFECT_NOTES`), "da <lanciatore>" (se non c'è il conteggio a turni), `durationLabel` ("3 turni di Lyra", "8 ore", "finché non viene dissolto"); sulla card del lanciatore "Concentrazione: <nome>".

**File:** `src/logic/effects.js` (pura, `test/effects.html`), `src/data/Session.js` (`addEffect`, `tickEffects`, `removeEffect`, `removeEffectTarget`, `dropCombatantEffects`, `restEffects`, `clearEffects`), `src/views/core.js` (`createEffect`, scadenza in `advanceTurn`/`takeMyTurn`, `dropCombatantEffects` in `removeCombatant`, `undoLastHpAction`), `src/views/sheet.js` (`onApplyToTargets` con `effect`, `onCastBuff`, `onRemoveEffect`, `onRemoveEffectTarget`), `src/views/actionBar.js` (`confirmCast`), `src/ui/UI.js` (modalità `'buff'` di `openDockActionModal` = finestra "Lancia"; `effectsHtml` nella card), `src/ui/GridUI.js` (`effectBadges`, ultimo parametro `effects` di `renderGrid`), `app.js` (`state.effects` nel listener), `styles/combat.css` (`.fx-*`).

**Firebase paths:** `sessions/{code}/effects/{pushId}` (vedi il modello dati).

**Invarianti:**
- In lettura sempre `listEffects(data.effects, actionIconExists)` → `state.effects`; i bersagli che non esistono più si ignorano (`effectsOn` con gli id vivi). Quando arriva `data/action-icons.json` (`dnd:action-icons-loaded`) `state.effects` si ricalcola dallo snapshot (prima l'icona sconosciuta era quella di riserva) e si ridisegnano card, dock e mappa: nessuna scrittura
- Nessuna scrittura nel listener: la scadenza (`tickEffects`, un turno di chi lancia) gira solo in `advanceTurn`/`takeMyTurn`; "Turno precedente" la restituisce (`untickEffects`)
- **Chi toglie**: la X compare a chi ha creato l'effetto (`ownerUid`) e al master. Sulla card di un bersaglio toglie solo quel bersaglio (`removeEffectTarget`; l'ultimo cancella la voce); sulla riga "Concentrazione" del lanciatore cancella l'intera voce (`removeEffect`). Una nuova concentrazione dello stesso lanciatore sostituisce la precedente (`addEffect`)
- Pulizia: `removeCombatant` lo toglie dai bersagli e cancella i suoi effetti; "Resetta incontro" svuota `effects/`; riposo breve toglie gli effetti a turni e quelli di un'ora, riposo lungo tutti tranne quelli oltre le 8 ore, giorni o "finché non viene dissolto"
- `rememberHpAction` va chiamata **prima** della voce di diario (`onCastBuff`, `confirmCast`): un diario fallito non deve lasciare un effetto che "Annulla" non toglie
- I cerchietti sul segnalino hanno `pointer-events="none"` (i clic sulla mappa passano dalle celle `[data-c]`): niente tooltip, i dettagli sono nella card. Campionario in `test/componenti.html` ("Effetti: segnalini e card", `?theme=night` per il tema notte)

### Dadi

**Cosa fa:** Vassoio dei dadi aperto a tutti e lancio animato condiviso.

**File:** `src/logic/dice.js` (pura, testata), `src/ui/DiceUI.js` (vassoio e animazione), `styles/dice.css`, `app.js` (`_rollDice`, diff dei log), `Session.addRollLog`

**Firebase paths:** nessuno dedicato — il tiro è una voce di `sessions/{code}/logs` con `type: 'roll'` e il campo `roll` (bassa frequenza: va bene sotto `sessions/`).

**Invarianti:**
- Chi tira anima subito in locale (`_rollDice`); gli altri rianimano la voce nel listener di sessione, che salta le voci con `createdByUid === myUid` — mai doppia animazione, nessuna scrittura nel listener
- Il tiro letto da Firebase passa sempre da `sanitizeRoll` (facce valide, totale ricalcolato), perché chiunque autenticato può scrivere su `sessions/{code}`
- Il palco `#dice-stage` è figlio di `<body>`, `pointer-events: none` tranne il riquadro del totale (clic = chiudi): non blocca la mappa; i tiri si accodano (massimo 3); `exitToHome` chiama `DiceUI.stop()`
- Il vassoio si ridisegna solo dalle proprie interazioni (mai dal listener); stato UI in `state.ui.diceOpen` → `#view-combat[data-dice]`. Unica eccezione: `DiceUI.setColors` (chiamata dal listener) riscrive solo la riga `.dice-colors`, mai il campo modificatore
- **Colore dei dadi esclusivo**: `sessions/{code}/diceColors/{uid} = {color, name}`, scritto solo da `Session.claimDiceColor` con `runTransaction` sull'intero nodo `diceColors` e l'updater puro `applyDiceColorClaim` (annulla se il colore è di un altro uid; `null` libera il proprio; ritoccare il proprio colore lo lascia). Solo colori di `DICE_COLORS` (palette fissa: è un dato, non tema — eccezione ai letterali come la palette del disegno); il colore viaggia nel tiro (`roll.color`, validato da `sanitizeRoll`) e il dado lo legge da `--die-fill`/`--die-ink` (`inkFor` sceglie l'inchiostro col contrasto più alto). Limite accettato: un colore resta di chi l'ha preso anche se esce dalla sessione
- **Cursori nel colore dei dadi**: il listener di sessione passa `diceColorMap(data.diceColors)` a `GridUI.setCursorColors`, che vince sul colore scritto nel cursore (così il cursore cambia anche a mouse fermo); chi non ha scelto un colore resta su `playerColor(uid)`. Anche chi scrive il proprio cursore usa il colore dei dadi se c'è (`src/logic/grid.js`). L'etichetta prende l'inchiostro da `inkFor`. I lock delle cronache restano su `playerColor`

### Import ed export Excel

**Cosa fa:** legge un .xlsx nel browser e riempie la scheda. Dalla scheda aperta sostituisce la scheda; dalla libreria in home crea un personaggio nuovo. Prima di scrivere mostra un'anteprima (nome, caratteristiche, PF/CA/velocità, competenze, quanti attacchi/capacità/oggetti) e gli avvisi.

**File:** `src/utils/xlsx.js`, `src/logic/sheetImport.js`, `src/views/sheetImport.js`, `CharacterSheet.importData`, `CharacterLibrary.createFromImport`, `test/sheetImport.html`.

**Invarianti:**
- Si leggono **etichette, non celle fisse**: testate di sezione in maiuscolo senza cifre (CARATTERISTICHE, COMBATTIMENTO, ABILITÀ, ATTACCHI, CAPACITÀ…, TALENTI…, …BACKGROUND, …RISORSE, EQUIPAGGIAMENTO…); una sezione va dalla sua colonna alla prossima testata a destra e fino alla prossima testata sotto. Coppia = testo + cella che inizia subito dopo la fine (celle unite) dell'etichetta. Riga 1 = nome e "Razza · Classe (Sottoclasse)"
- Quello che non si riconosce va nelle **note** (le sezioni sconosciute anche con un avviso): niente si perde in silenzio
- **Sovrascrive tutto** (`IMPORT_FIELDS`, una sola `update()`; ciò che il foglio non ha diventa `null`, compresi incantesimi e slot, e l'anteprima lo dice). Restano ritratto, XP, taglia, tipo e preferiti del libro. In sessione la sincronizzazione normale della scheda porta al combattente nome, HP max, CA, velocità e livello
- Attacchi con `ability: 'manual'` e il bonus del foglio in `attackBonusOverride`: i numeri del foglio non si ricalcolano. Descrizione e colonne in più in `attacks/{id}/notes` (mostrate sotto la riga)
- Il file è un dato non fidato: numeri limitati (livello 1–20, punteggi 1–30, PF ≤ 999…), testi accorciati, 5 MB al massimo; il testo passa sempre da `textContent`/escape
- Avvisi quando il foglio calcola un TS o un'abilità diversamente dalla scheda (bonus extra a mano, es. +1 di "nano fortissimo"), per una velocità non intera, per un bonus di competenza fuori norma
- Velocità con decimali: l'input ha `data-decimal` (`parseFloat` in `bindSheetEvents`)
- **Anteprima e conferma**: `importSummary(nuovo, characterFromSheetData(attuale))` dà per ogni riga anche `before` dove cambia; `dialogs.js` la mostra barrata sopra al nuovo valore (opzioni `rows`/`notes` di `openSheet`/`askConfirm`, sempre `textContent`). Il bottone "Scarica prima la scheda attuale" scarica e ripropone la conferma: nulla si scrive senza "Sostituisci la scheda"
- **Export = formato dell'import**: `characterToSheet` scrive le stesse testate e coppie che `parseCharacterSheet` legge (anche INCANTESIMI, PERSONALITÀ, NOTE, Background/Allineamento in riga 2). Test di andata e ritorno in `test/sheetImport.html`. Perdite note e accettate: gli attacchi calcolati tornano come valori fissi (`manual`), il livello delle capacità non c'è, un oggetto senza categoria torna nel gruppo "Zaino". Un testo tutto maiuscolo che non sia una testata si esporta in "Iniziale maiuscola" (`safe`), altrimenti verrebbe riletto come testata di sezione
- `characterFromSheetData` converte i dati salvati (oggetti con push-key) nella forma del parser (array): la usano anteprima ed export; tratta anche questi dati come non fidati

### Messaggi effimeri

**Cosa fa:** messaggi privati tra chi è in sessione (anche master): dal menu "Messaggio" (foglio con i destinatari) o dal bottone a penna sulla riga dell'iniziativa di un giocatore. Il destinatario vede un riquadro per mittente (testi in ordine, nel colore dei dadi del mittente) con "Rispondi" (cita l'ultimo testo) e X; al massimo 3 riquadri (1 su telefono), gli altri nella barra "+ altri N messaggi". Chiudere o rispondere cancella i messaggi dalla propria casella.

**File:** `src/logic/whispers.js` (pura, `test/whispers.html`), `src/data/WhisperStore.js`, `src/ui/WhisperUI.js`, `src/views/whispers.js` (`startWhispers`, `refreshWhispers`, `openWhisperPicker`, `openComposer`), `styles/whispers.css`.

**Firebase paths:** `whispers/{code}/{uid destinatario}/{pushId}` = `{fromUid, fromName, text, createdAt, replyTo?:{text}}`, fuori da `sessions/`. Regola da aggiungere a mano in Console: quella del blocco delle regole sopra (`whispers`; solo il destinatario legge e cancella, chi scrive deve firmare con il proprio uid).

**Invarianti:** senza regola compare `Manca la regola di Firebase per i messaggi (vedi CLAUDE.md)`; lo store e "me" usano `state.session.currentUid`; `state.myUid` coincide solo in sessione (va bene per la riga dell'iniziativa, che esiste solo in sessione); l'unsub sta in `state._sessionUnsubs`, `exitToHome` chiama `WhisperUI.clear()`; il listener non scrive; il composer sta in un `openSheet`, quindi i re-render non cancellano il testo; Rispondi cancella solo gli id presenti al clic e il riquadro resta se è arrivato altro.

---

### Notifiche popup

**Cosa fa:** Due tipi di popup temporanei in alto a destra (3s, poi svaniscono), impilati verticalmente se più di uno è attivo insieme. (1) Notifica personale: avvisa il proprio giocatore quando il proprio PG subisce danno o cura (`hpNotice`: confronto coi PF di prima, zitto se è cambiato il massimo). (2) Riepilogo broadcast: ogni volta che un giocatore infligge danno o cura a un bersaglio, **tutti** i presenti in sessione vedono un popup col riepilogo (attore, bersaglio, ammontare) — nessuna scrittura Firebase aggiuntiva, deriva dalle voci di `sessions/{code}/logs` già trasmesse a tutti.

**File:** `src/ui/UI.js` (`showNotification`), `app.js` (diff delle voci di log nel listener di sessione)

**Firebase paths:** nessuno dedicato — legge `sessions/{code}/logs/{logId}/` (stesso nodo di "Log eventi"), nessuna scrittura propria.

**Invarianti:**
- Il riepilogo broadcast scatta solo per voci di log con `type` `damage`/`heal` **e** `actor`/`target` entrambi valorizzati — esclude automaticamente eventi di gruppo senza bersaglio specifico (es. riposo breve/lungo)
- Chi colpisce vede solo la propria notifica con "Annulla": il riepilogo salta le voci sue (`createdByUid`). Un tocco su una notifica la toglie. La concentrazione (`type: 'conc'`) si annuncia a tutti
- `state.seenLogIds` traccia le voci già viste da questo client per evitare una raffica di popup al primo caricamento di una sessione con storico; resettato a `null` ad ogni join/rejoin
- Nessuna scrittura Firebase nel listener — il popup è puramente una reazione locale allo snapshot già ricevuto (rispetta l'invariante di "Log eventi" sopra)
- `showNotification` accoda ogni notifica in un container fisso (`.notification-stack`, flex column) invece di posizionare ogni elemento singolarmente — così notifiche multiple e ravvicinate si impilano senza sovrapporsi

---

## Note operative

- **PWA** (`manifest.webmanifest`, `sw.js`, `boot.js`): installabile da Chrome/Edge (Mac e Windows), Safari 17+ ("Aggiungi al Dock"), Android e iPhone ("Aggiungi alla schermata Home"); nessun programma viene installato, solo un collegamento in finestra propria. **`sw.js` è "prima la rete"**: ogni file del sito va in rete con `cache: 'no-cache'` (un push si vede subito, non dopo i 10 minuti della cache di GitHub Pages); la copia serve solo se la rete manca o non risponde (pagina dopo 4 s, file dopo 10 s, poi 30 s tutto dalla copia per non mescolare versioni). SDK di Firebase e caratteri: prima la copia, in `combat-tracker-libs`, che resta tra una versione e l'altra. `boot.js` dice al service worker quali file ha caricato la pagina (`warm`): la copia è completa già dalla prima visita, e dalla seconda quei moduli si chiedono **tutti insieme** (`askAll`) invece che a gradini. **Dopo aver cambiato `sw.js` alza `CACHE` (`combat-tracker-vN`)**: la copia vecchia passa in quella nuova. Percorsi sempre relativi (`./`, `sw.js`, `icons/…`): il sito sta in una sotto-cartella di GitHub Pages. Il service worker si registra solo su https o localhost; chi sviluppa su `localhost:8000` lo ha attivo nel proprio browser (`navigator.serviceWorker.getRegistrations()` → `unregister()` per toglierlo). Senza rete si apre l'interfaccia, le sessioni restano legate al database. Da provare su un iPhone vero: login Google nell'app installata
- **Pagina protetta**: `index.html` ha una Content-Security-Policy (GitHub Pages non permette intestazioni, quindi in un `<meta>`). Niente script né `onclick` in linea (vanno in `boot.js` o collegati da JS); un servizio esterno nuovo va aggiunto lì, o il browser lo blocca; se cambia l'importmap va rifatta la sua impronta (`test/csp.html` scrive quella giusta). Ordine della testata: importmap, `app.js`, stili, `boot.js`. **Database solo via WebSocket** (`forceWebSockets()` in `app.js`): il ripiego di Firebase carica i dati come script da altri indirizzi, che la CSP blocca. La versione dell'SDK è scritta in ogni file che lo importa: deve essere una sola (lo prova `test/csp.html`)
- **Scritture rifiutate o in coda**: una scrittura che le regole negano finisce in un avviso (gestore di `unhandledrejection` in `app.js`), non nel nulla; senza rete resta in coda nella pagina e lo dice `#net-pill`

- **Prestazioni (tappa 1)**: in `index.html` ci sono i `preconnect` a gstatic e `app.js` sta nella testata invece che in fondo (gira comunque a pagina letta, ma parte subito: la CSP ferma la lettura anticipata del browser). **Niente `modulepreload`**: completi, ai primi livelli o dell'SDK ritardano il primo disegno su telefono (numeri in `docs/perf/baseline.md`), e senza service worker Safari, ricaricando, tiene la copia vecchia di quei file insieme ai nuovi. Ogni prova si rimisura con `node scripts/perf.mjs --cache` (server con gzip come GitHub Pages). Dalla seconda visita i moduli li chiede tutti insieme il service worker (vedi PWA), che `perf.mjs` esclude apposta: lì si misura la prima visita. Politica browser: Baseline widely available; per il resto le alternative delle guide
- **Moduli usati solo da azioni esplicite si caricano con `import()` al primo uso** (tappa 2: 77 → 66 moduli all'avvio, telefono −1 s in locale; tappa 5: `app.js` da 1990 a 1579 righe, 70 moduli nel grafo statico dopo i moduli aggiunti dalla tappa 4). Passano da `src/utils/lazy.js`: `spellBookUI`, `bestiaryUI`, `plotGraphUI`, `sheetImportView` (con xlsx/xlsxWrite/sheetExport), `shipView`, `joinView`, `creaturesView`, `sceneUploadView`, `xpAwardView`, `encountersView`, `terrainPainter`, `iconPicker`, `levelUpUI` (lega Conferma/Annulla del modal al caricamento). Aprire = `spellBookUI().then((m) => m.open(…))` (il clic aspetta il modulo, mai perso); chiudere/ridisegnare = `spellBookUI.loaded()?.close()` (mai caricato = niente di aperto). **Ciò che il browser concede solo durante il clic (finestra di scelta del file) va fatto prima di aspettare il modulo**: `pickFile` (`src/utils/pickFile.js`, statico) nel gestore, poi `importIntoCurrentSheet(file)`/`importNewCharacter(file)`. **Finestre della sessione o della scheda**: l'apertura passa da `whenStill(fn)` (`lazy.js`), che ignora il modulo arrivato in ritardo se nel frattempo sono cambiati sessione (uscita) o scheda. Un caricamento fallito mostra un solo avviso e lascia in attesa chi aspettava (niente errori non gestiti). Non importarli in modo statico da nessun modulo del grafo di avvio (`test/lazy.html` percorre tutto il grafo statico da `app.js`), e non metterci moduli che servono al listener di sessione o al primo disegno di home/partita. Il service worker salva solo ciò che la pagina ha già caricato: offline una funzione mai aperta prima non si carica (messaggio che invita a ricaricare: dopo un `import()` fallito il browser può tenere il fallimento nella mappa dei moduli, quindi un nuovo clic può fallire finché non si ricarica; la Promise si azzera comunque, è innocuo). I JSON di `data/` partono già solo quando la vista che li usa compare (`dataFiles` di `perf.mjs` = vuoto all'avvio della home). `perf.mjs --base https://…/` misura il caricamento a freddo su un sito vero (HTTP/2): numeri in `docs/perf/baseline.md`
- Lo stato globale è in `src/utils/state.js` come singleton `state` — tutti i moduli lo importano e lo mutano direttamente
- `app.js` è il coordinatore: event listeners top-level, `_enterCombatView`, `_startListening`, listener di sessione. Le finestre usate solo su azione (ingresso, creature, scena, XP, nave) stanno in `src/views/*.js` caricate al primo uso e si chiamano con `xView().then(m => m.fn(…))`; ciò che serve a `_enterCombatView` gli si passa come argomento
- Il listener Firebase `session.listen()` in `_startListening()` riceve l'intero nodo sessione ad ogni aggiornamento e ri-renderizza tutto — non fare operazioni costose qui
- Regola log realtime: nel listener fare solo render (`UI.renderLogs`), non scrivere nuovi log per diff snapshot
- Scrivere log solo nelle azioni utente (es. `onApplyToTarget`, cambio turno, reset) per evitare duplicati multi-client
- Il nome con cui gli altri mi vedono (cursore sulla mappa, "sta scrivendo") è `shownAs()` (`src/utils/state.js`): il personaggio in partita, per il master il nome dell'account
- `state.sheetReturnView` controlla dove torna il tasto "indietro" dalla scheda (combat o home)
- `_sheetBound` flag su elementi DOM per evitare listener duplicati su re-render
- `home.js` comunica con `app.js` tramite custom event `dnd:rejoin` per evitare dipendenza circolare
- `setupSheetListener` usa `prevAc`/`prevHpMax` per evitare scritture Firebase inutili a ogni snapshot scheda
- **Accessibilità (tappa 3)**: un nuovo velo va aggiunto a `VEILS` in `veilFocus.js` (id → bottone di chiusura) o non ha fuoco, Tab ciclico, Esc né `inert`. `inert` solo via `holdInert` (`utils/inertHold.js`), mai `el.inert`/`setAttribute('inert')` diretti. Ciò che deve restare raggiungibile sotto le finestre (notifiche, sussurri, dadi, annunciatore) va in `KEEP_REACHABLE` (`dialogs.js`). Gli annunci per lo screen reader passano da `UI.announce`. Il contorno di fuoco solo-tastiera sta sotto `html[data-kbd]`. Ordine di Esc: `holdFocus` (capture + stop) → bestiario/libro (capture) → CombatChrome/scena/dock/editor Trame (bubble); il primo Esc in un campo di testo non vuoto di un velo esce solo dal campo. I bersagli da 44px stanno sotto `@media (pointer: coarse)`. Politica browser: solo funzioni Baseline "widely available" (già indicata sopra: restare coerenti).
- **Selettore dell'azione** (`src/ui/ActionPicker.js`, stili in `combat.css`): niente `<datalist>` né attributi `list=`. Un solo pannello `#action-picker` figlio di `<body>` (`position: fixed`, ancorato al rettangolo dell'input, sopra se sotto manca spazio; z-index 80: sopra `.veil`, sotto `.sheet-dialog`). L'input resta testo libero dentro `.ap-wrap` con la freccia `.ap-toggle`; il pannello non si apre al solo focus (freccia, digitazione, ArrowDown). **`mousedown` su pannello e freccia fa `preventDefault`**: l'input non perde il focus, quindi nessun blur che salva a metà. Clic fuori con `composedPath`. Esc chiude il pannello senza toccare la finestra; Invio sceglie solo se c'è una voce attiva (altrimenti fa ciò che faceva). **Dopo il rebuild della card** `renderCombatantList` chiama `ActionPicker.reattach('card:<id>', nuovoInput)`: stesso pannello, filtro e voce attiva, nessun ridisegno (se l'input non c'è più chiude); il callback `onPick(nome, input)` riceve l'input corrente, mai quello catturato dalla closure. `attach` va richiamata a ogni ridisegno (card) o apertura (dock) e registra i suoi listener prima di quelli di Invio/blur della card. `exitToHome` e la chiusura della finestra del dock chiamano `close()`; il listener di scheda chiama `refresh()`
- **Banco di misura (`?perf`)**: `_onSessionData(data)` in `app.js` è il corpo del listener di sessione e deve restare tale (la misura lo chiama senza Firebase). `?perf` (`_PERF`, attivo solo su localhost/127.0.0.1) salta ogni listener Firebase: un nuovo listener aggiunto a `_startListening` va saltato con `_PERF` (come `startWhispers` e `applyMyRests`). `window.__perf.renderSnapshot(data)` ridisegna e ritorna i ms; `?perf=player` mostra il primo giocatore con una scheda finta (`makeSheet`) e la barra azioni; `perf.mjs` misura cinque scenari (hp, move, log, identical, mixed) per master e giocatore. `test/perf-snapshot.js` si carica solo con `import()` dinamico. Il grafo statico all'avvio conta 70 moduli (`test/lazy.html`)
