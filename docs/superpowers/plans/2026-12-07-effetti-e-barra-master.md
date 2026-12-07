# Effetti attivi + barra del master (barra azioni, tappe 2 e 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Effetti di incantesimi/capacità visibili sui segnalini con scadenza e concentrazione (tappa 2); barra a icone del master per le creature del bestiario con danno medio precompilato (tappa 3).

**Architecture:** Logica pura nuova in `src/logic/effects.js` e `src/logic/monsterBar.js` (testate in pagina), dati in `sessions/{code}/effects` scritti solo con transazioni da azioni utente, interfaccia sulle strutture della tappa 1 (`buildBar` Item, `ActionBarUI.render`, `activate`, finestra Attacca docked).

**Tech Stack:** ES modules senza bundler, Firebase Realtime Database (`runTransaction`, `applyLocally: false`), test in pagina `test/*.html` eseguiti da `test/run.sh`.

**Spec:** `docs/superpowers/specs/2026-12-07-effetti-attivi-design.md` (tappa 2, Task 1–5), `docs/superpowers/specs/2026-12-07-barra-master-design.md` (tappa 3, Task 6–8). Base: `docs/superpowers/specs/2026-12-07-barra-azioni-bg3-design.md`.

## Global Constraints

- Nessuna scrittura Firebase nel listener di sessione o di scheda; scritture solo da azioni utente.
- Letture-e-scritture concorrenti con `runTransaction(..., { applyLocally: false })`; l'updater è una funzione pura che ritorna `undefined` per annullare.
- Tutto ciò che si legge da `sessions/{code}` passa da una funzione di sanificazione (chiunque autenticato ci scrive).
- Testi sempre con escape o `textContent`; nessuna emoji; nessun colore letterale in CSS/JS (eccezione già esistente: `SCHOOLS`); bottoni solo-icona con `aria-label` e `title`.
- Clic dentro popover che si ridisegnano: `composedPath` (`inPath`), mai `e.target.closest` per il "clic fuori".
- Stato UI locale via `CombatChrome.set`; stato di sessione azzerato in `exitToHome`.
- **Solo promemoria**: nessun effetto cambia CA, HP o altri numeri.
- `turnsLeft`: intero 1–1000 o `null`; scende di 1 all'inizio di ogni turno del `casterId`; a 0 l'effetto si cancella.
- Durate: N round → N; N minuti → N×10; ore/giorni/"Finché non viene dissolto"/"Speciale"/non riconosciuto → `null`; "Istantanea"/"Instantaneous" → nessun effetto.
- Danno medio dei mostri = somma delle parti `N (XdY ± Z) Tipo damage` non condizionali (una parte preceduta da "if"/"when" nella stessa frase non conta).
- Ogni task aggiorna `CLAUDE.md` per ciò che tocca (tabella file, modello dati, invarianti) e lascia `bash test/run.sh` tutto verde.

## Review Focus

1. Due client che lanciano concentrazioni dello stesso combattente quasi insieme → alla fine ne resta una sola (test su `addEffect` partendo da un nodo che ne ha già una; Task 1).
2. Un bersaglio rimosso dallo scontro → nessuna icona orfana né riga vuota (`effectsOn` ignora id non vivi; `dropCombatant` toglie target e lanci; Task 1).
3. Nodo `effects` sporco (stringhe, `targets` non oggetto, `turnsLeft` −3, icona `"<svg"`) → la mappa si disegna lo stesso, la voce si scarta (Task 1).
4. Mostri con dati strani (nessuna azione, solo leggendarie, `desc` mancante, Multiattacco senza numero) → nessuna eccezione, ogni azione ha un tipo (giro su tutti i 331 mostri; Task 6).
5. "Annulla" dopo che l'effetto è già scaduto o è stato tolto da altri → nessun errore, nessuna voce rinata (`removeEffect` su id assente annulla; Task 1).

---

### Task 1: Logica pura degli effetti

**Files:**
- Create: `src/logic/effects.js`, `test/effects.html`
- Modify: `src/logic/actionCatalog.js` (campo opzionale `duration` in `F(...)`; almeno Ira = `'10 minuti'`)

**Interfaces:**
- Produces (tutte pure, esportate da `src/logic/effects.js`):
  - `effectDuration(text: string) -> { turnsLeft: number|null } | null` (`null` = istantaneo, nessun effetto). Legge IT ed EN; "Concentrazione, fino a X"/"Concentration, up to X"/"Fino a X" → come X.
  - `EFFECT_NOTES: Record<spellKey, string>` (~15 voci: `srd-2024_shield` "+5 CA", `srd-2024_shield-of-faith` "+2 CA", `srd-2024_bless` "+1d4 a TxC e TS", `srd-2024_mage-armor` "CA 13 + Des", haste, guidance, resistance, bane, aid, barkskin, protection-from-evil-and-good, longstrider, heroism, sanctuary, blur: testi brevi italiani; chiavi verificate esistenti nel JSON)
  - `sanitizeEffect(raw, iconExists?: (n)=>bool) -> Effect|null` con `Effect = { name, icon, school, casterId, casterName, ownerUid, targets: string[], concentration: bool, turnsLeft: number|null, durationText, note, createdAt }` (`targets` convertito da oggetto `{id:true}` ad array; testi tagliati a 60/80 caratteri; icona come in `validBar` o `sch-<scuola>`; scuola solo se in `SCHOOLS`; nessun target → `null`)
  - `listEffects(raw) -> Array<Effect & {id}>` (sanifica, ordina per `createdAt`)
  - `effectsOn(list, combatantId, liveIds: Set<string>) -> Array` (effetti che hanno `combatantId` tra i bersagli; i bersagli non in `liveIds` non contano)
  - `concentrationOf(list, casterId) -> Effect|null`
  - Updater di transazione su tutto il nodo `effects` (input `raw` può essere `null`):
    - `addEffect(raw, id, effectRecord) -> object` — toglie le concentrazioni dello stesso `casterId` se `effectRecord.concentration`; toglie l'effetto dello stesso `casterId` con lo stesso `name`; aggiunge `id`
    - `tickEffects(raw, newTurnId) -> object|undefined` — scala `turnsLeft` degli effetti con `casterId === newTurnId` e `turnsLeft` non null; cancella a 0; `undefined` se nulla cambia
    - `removeEffect(raw, id) -> object|undefined` (`undefined` se assente)
    - `removeEffectTarget(raw, id, targetId) -> object|undefined` (ultimo target → voce cancellata)
    - `dropCombatant(raw, combatantId) -> object|undefined` (toglie dai target, cancella i suoi lanci)
    - `restEffects(raw, kind: 'short'|'long') -> object|undefined` (short: via quelli con `turnsLeft` non null; long: via tutti tranne `durationText` in giorni/days o "dissolto"/"dispelled")
  - `durationLabel(e, casterName) -> string` ("3 turni di Lyra", "8 ore", "finché non viene dissolto")

- [ ] **Step 1: Write the failing tests** in `test/effects.html` (stessa struttura di `test/turnUse.html`):
  - `effectDuration('Istantanea') === null`; `('1 round').turnsLeft === 1`; `('Concentrazione, fino a 1 minuto').turnsLeft === 10`; `('Concentrazione, fino a 10 minuti').turnsLeft === 100`; `('8 ore').turnsLeft === null`; `('Finché non viene dissolto').turnsLeft === null`; `('Concentrazione, fino a 6 round').turnsLeft === 6`; `('Concentration, up to 1 minute').turnsLeft === 10`; testo vuoto → `{turnsLeft:null}`
  - giro su `data/spells-2024.json` (fetch): ogni incantesimo con durata IT "Istantanea" → `null`, tutti gli altri non `null`
  - `addEffect` con una concentrazione esistente di `c1` + nuova concentrazione di `c1` → resta solo la nuova; di `c2` → restano entrambe
  - `addEffect` stesso `casterId` stesso `name` non a concentrazione → sostituito; stesso `name` di altro caster → due voci
  - `tickEffects`: effetto di `c1` con `turnsLeft: 1` + `newTurnId 'c1'` → cancellato; `turnsLeft: 3` → 2; effetto di `c2` invariato; `turnsLeft: null` invariato; nessun cambiamento → `undefined`
  - `removeEffect(raw,'assente') === undefined`; `removeEffectTarget` sull'ultimo target → voce assente
  - `dropCombatant`: toglie `t1` dai target di un'altra voce, cancella le voci con `casterId t1`
  - `restEffects` short/long sui casi della spec ("24 ore" se ne va col lungo, "10 giorni" e "Finché non viene dissolto" restano)
  - sanificazione sporca: `{a:'x', b:{targets:'no'}, c:{name:'X',targets:{t:true},turnsLeft:-3,icon:'<svg'}}` → `listEffects` non lancia; `c` ha `turnsLeft null` e icona di ripiego; `a`, `b` scartati
  - `effectsOn` ignora i bersagli non in `liveIds`
- [ ] **Step 2:** `bash test/run.sh effects.html` → FAIL (modulo mancante)
- [ ] **Step 3:** Implementa `src/logic/effects.js` e `duration` nel catalogo (Ira `'10 minuti'`; altre capacità con durata a giudizio, nessuna senza fonte nella regola 2024)
- [ ] **Step 4:** `bash test/run.sh effects.html actionCatalog.html` → PASS
- [ ] **Step 5:** Commit `feat(effetti): logica pura degli effetti attivi`

### Task 2: Effetto nel piano del clic

**Files:**
- Modify: `src/logic/actionBar.js` (`spellItem`, capacità in `buildBar`, `activatePlan`), `test/actionBar.html`

**Interfaces:**
- Consumes: `effectDuration`, `EFFECT_NOTES` (Task 1).
- Produces:
  - `item.act.effect = { name, icon, school, concentration, durationText, turnsLeft, note, onCaster: bool }` per incantesimi con durata non istantanea (dal JSON o `customSpells`) e capacità del catalogo con `duration`. `onCaster` = gittata "Personale"/"Sé"/"Self" **o** incantesimo con `area` **o** capacità.
  - `activatePlan(item, myId)` ritorna anche `open: 'buff'` per `type 'cast'` con `effect` e `!effect.onCaster`; con `effect.onCaster` e `type 'cast'` resta `'confirm'` con `preset.targets = [myId]`. `preset.effect = act.effect` quando c'è.

- [ ] **Step 1: Failing tests** in `test/actionBar.html` con record veri del JSON: Benedizione (`srd-2024_bless`) → `open 'buff'`, `preset.effect.concentration === true`, `turnsLeft 10`, `note` "+1d4…"; Scudo → `open 'confirm'`, `preset.targets` `[myId]`, `effect.turnsLeft 1`; Palla di fuoco → nessun `effect`; Raggio di luna (`srd-2024_moonbeam`) → `effect.onCaster === true`; Blocca persone → `open 'damage'` con `effect` e `onCaster false`; capacità Ira → `effect.turnsLeft 100`, `onCaster`; incantesimo aggiunto a mano con `it.duration '1 minuto'` → `effect`
- [ ] **Step 2:** run → FAIL
- [ ] **Step 3:** Implementa (nessun altro campo dell'Item cambia)
- [ ] **Step 4:** `bash test/run.sh actionBar.html` → PASS
- [ ] **Step 5:** Commit `feat(effetti): effetto nel piano della barra`

### Task 3: Dati e ciclo di vita degli effetti

**Files:**
- Modify: `src/data/Session.js`, `src/views/core.js` (`advanceTurn`, `takeMyTurn`, `removeCombatant`, `undoLastHpAction`, riposi se passano da lì), `app.js` (reset incontro; listener: `state.effects = listEffects(data.effects)`), `src/utils/state.js` (`effects: []`), `CLAUDE.md`

**Interfaces:**
- Consumes: updater del Task 1.
- Produces (metodi di `Session`, tutti `runTransaction` su `sessions/{code}/effects` con `applyLocally: false`, ritornano `committed`):
  - `addEffect(record) -> Promise<string|null>` (crea l'id con `push(ref).key`, usa `addEffect`; ritorna l'id o null)
  - `tickEffects(newTurnId)`, `removeEffect(id)`, `removeEffectTarget(id, targetId)`, `dropCombatantEffects(combatantId)`, `restEffects(kind)`, `clearEffects()` (quest'ultimo `set(null)`)
- `record` = campi della spec, con `targets` come oggetto `{id: true}`, `ownerUid: state.myUid`, `createdAt: serverTimestamp()`.
- `state.lastHpAction.effectId` (opzionale): `undoLastHpAction` chiama `removeEffect(effectId)`.

- [ ] **Step 1:** In `advanceTurn` e `takeMyTurn`, dentro lo stesso try/catch del reset di `turnUse`, `await state.session.tickEffects(nuovoTurnId)`; in `removeCombatant` `dropCombatantEffects(id)`; "Resetta incontro" `clearEffects()`; riposo breve/lungo `restEffects('short'|'long')` accanto a `restParty`; `undoLastHpAction` rimuove `a.effectId` e lo aggiunge al testo "restituito"; listener: solo `state.effects = listEffects(data.effects)` (nessuna scrittura); `exitToHome` azzera `state.effects`
- [ ] **Step 2:** `bash test/run.sh` → tutto PASS (nessuna regressione); `node --check` sui file toccati
- [ ] **Step 3:** `CLAUDE.md`: nodo `effects/` nel modello dati, invarianti (tick solo da advance/take, mai nel listener; reset/riposi/rimozione)
- [ ] **Step 4:** Commit `feat(effetti): effetti su Firebase, scadenza e pulizia`

### Task 4: Creazione dalla barra e finestra "Lancia"

**Files:**
- Modify: `src/ui/UI.js` (`openDockActionModal` modo `'buff'`), `src/views/actionBar.js` (`activate`, `confirmCast`, `dnd:area-placed`), `src/views/sheet.js` (`onApplyToTargets` accetta `effect`), `src/views/core.js` (`rememberHpAction` conserva `effectId`), `styles/actionbar.css` se serve

**Interfaces:**
- Consumes: `preset.effect`, `open 'buff'` (Task 2); `Session.addEffect` (Task 3).
- Produces: `createEffect(effect, casterId, targetIds) -> Promise<string|null>` in `src/views/actionBar.js` (export): `targetIds` vuoto → `[casterId]`; `effect.onCaster` → `[casterId]`; costruisce il record e chiama `Session.addEffect`.
- `openDockActionModal('buff', myId, combatants, callbacks, preset)`: titolo con icona dell'incantesimo e "Lancia <nome>", campo quantità nascosto, bottone "Lancia"; conferma senza bersagli consentita; alla conferma `callbacks.onCastBuff(myId, [...sel], preset)`. Clic sui segnalini spunta i bersagli come in Attacca (`isDockActionOpen`/`toggleDockTarget` già esistenti).
- `onCastBuff` (in `makeCallbacks`): `spendResources` come `confirmCast`, `createEffect`, voce di diario "`<chi>` lancia `<nome>` su A, B" (o senza "su" se solo su sé), `rememberHpAction({…used, effectId, label})`.
- `onApplyToTargets(..., { …, effect })`: dopo i danni, se `effect` → `createEffect(effect, sourceId, effect.onCaster ? [] : targetIds)`; `effectId` nell'azione ricordata.
- `confirmCast`: se `preset.effect` → `createEffect(preset.effect, myId, [])`.

- [ ] **Step 1:** Implementa; verifica a mano con `python3 -m http.server` non richiesta (Firebase): copri con un test in `test/actionBar.html` per la parte pura se ne nasce (es. testo del diario come funzione pura `castLogText(me, name, targetNames)` in `effects.js`)
- [ ] **Step 2:** `bash test/run.sh` → PASS; `node --check` sui file toccati
- [ ] **Step 3:** Commit `feat(effetti): Lancia con bersagli, effetti creati alla conferma`

### Task 5: Effetti sulla mappa e nella card

**Files:**
- Modify: `src/ui/GridUI.js` (`renderGrid`: nuovo parametro in coda `effects`), `src/logic/grid.js` (passa `state.effects`), `src/ui/UI.js` (`renderCombatantList`: sezione "Effetti"; handler `data-action="remove-effect"` / `remove-effect-target`), `src/views/sheet.js` (`makeCallbacks`: `onRemoveEffect(id)`, `onRemoveEffectTarget(id, targetId)`), `styles/grid.css`, `styles/combat.css`, `CLAUDE.md`

**Interfaces:**
- Consumes: `effectsOn`, `concentrationOf`, `durationLabel` (Task 1); `Session.removeEffect`/`removeEffectTarget` (Task 3); `actionIconSvg` (`src/utils/actionIcons.js`).
- Token: fino a 3 cerchietti con icona sul bordo in alto a destra, colore `SCHOOLS[school].color` o `var(--c-gold)`; quarto posto "+N"; lanciatore con concentrazione: icona `concentration` (da `src/ui/icons.js`). Testi/titoli via escape.
- Card: sezione "Effetti" (solo se ce ne sono): icona, nome, nota, "da <casterName>", `durationLabel`; X se `e.ownerUid === state.myUid` o master. Sulla card del lanciatore "Concentrazione: <nome>" con X che rimuove tutta la voce.

- [ ] **Step 1:** Implementa; il ridisegno della card usa già `captureFocusState`, nessun input nuovo
- [ ] **Step 2:** Prova visiva: in `test/componenti.html` (campionario) aggiungi un segnalino SVG con 4 effetti e una card con 2 righe, apri headless e controlla lo screenshot (chiaro e notte); `bash test/run.sh` → PASS
- [ ] **Step 3:** `CLAUDE.md`: sezione "Effetti attivi" (file, path, invarianti); voce in "Completato"
- [ ] **Step 4:** Commit `feat(effetti): icone sui segnalini e righe nella card`

### Task 6: Logica pura della barra del master

**Files:**
- Create: `src/logic/monsterBar.js`, `test/monsterBar.html`

**Interfaces:**
- Consumes: `BASE_ACTIONS`, `weaponIcon` (`actionCatalog.js`); `sanitizeMonster` (`bestiary.js`); forma dell'Item di `buildBar` (Task 2 di tappa 1: `key, kind, name, icon, color, cost, level, uses, off, offReason, tip, act`).
- Produces:
  - `monsterAction(entry: {name, desc}, group: 'actions'|'bonusActions'|'reactions'|'legendaryActions') -> { type: 'target'|'area'|'declare', cost: 'action'|'bonus'|'reaction'|null, attack: bool, avg: number|null, dice: string, area: {tool:'circle'|'cone'|'line', meters, fromSelf: bool}|null, icon: string }`
  - `multiattackCount(desc) -> number` (parole one…ten e cifre, somma "one Bite and two Claw" = 3; ignoto → 1)
  - `buildMonsterBar(monster, ctx = { iconExists }) -> Group[]` con gruppi `base`, `attacks`, `other`, `bonus`, `reactions`, `legendary` (etichette "Azioni", "Attacchi", "Altre azioni", "Bonus", "Reazioni", "Leggendarie"); Item `kind: 'monster'`, `act: { type, name, attack, avg, area, declare }`; `act.type`: `'target'` → finestra Attacca, `'area'`, `'base'` per dichiarazioni; Multiattacco `act.type 'base'` e `attacksMax` sul gruppo/ritorno
  - `monsterAttacksMax(monster) -> number`
- Piedi → metri al mezzo metro come `feetToMeters` di `bestiary.js`; Emanation → `fromSelf: true`, tool `circle`; Sphere/Cube/Cylinder → `circle`.

- [ ] **Step 1: Failing tests:** Goblin (chiave dal JSON): Scimitarra `avg 5`, `type 'target'`, `attack true`, `cost 'action'`, icona dell'arma; Multiattacco `multiattackCount` 2; Redirect Attack `cost 'reaction'`; un drago adulto rosso: Fire Breath `type 'area'`, cono, metri da 60 ft, `avg` dal testo; un'azione con "plus 7 (2d6) Fire damage" non condizionale → somma; "plus 2 (1d4) … if the attack roll had Advantage" → non sommata; giro su tutti i 331 mostri: `buildMonsterBar` non lancia, ogni Item ha `act.type` in `{'target','area','base'}`; mostro vuoto `{}` → solo gruppo `base`
- [ ] **Step 2:** run → FAIL
- [ ] **Step 3:** Implementa; icone dei nomi secondo Task 7 (nomi decisi qui, con ripiego `generic-weapon`/`generic-feature` se `iconExists` dice di no)
- [ ] **Step 4:** `bash test/run.sh monsterBar.html` → PASS
- [ ] **Step 5:** Commit `feat(master): azioni dei mostri dal bestiario`

### Task 7: Icone dei mostri (+ galleria per l'utente)

**Files:**
- Modify: `scripts/action-icons-src.json`, `data/action-icons.json` (rigenerato), `CREDITS.md` (rigenerato), `test/actionIcons.html` (i nomi usati da `monsterBar.js` esistono)

**Interfaces:**
- Consumes: i nomi di icona esportati da `monsterBar.js` (`monsterIconNames()` da aggiungere lì se serve al test).
- Circa 12 icone: morso, artiglio, coda, schianto/pugno, tentacolo, pungiglione, corno/incornata, soffio, incantesimi del mostro, ala, generico mischia, generico distanza, generico tiro salvezza (game-icons.net, percorso preso dall'albero del repository).

- [ ] **Step 1:** Test: ogni nome di `monsterIconNames()` esiste in `action-icons.json` → FAIL
- [ ] **Step 2:** Aggiungi le voci, `python3 scripts/build-action-icons.py`
- [ ] **Step 3:** `bash test/run.sh actionIcons.html monsterBar.html` → PASS
- [ ] **Step 4:** Commit `feat(master): icone degli attacchi dei mostri`
- [ ] **Step 5: USER GATE** — screenshot della galleria delle sole icone nuove all'utente; Task 8 parte solo dopo l'ok (le correzioni rientrano in questo task)

### Task 8: Barra del master in combattimento

**Files:**
- Modify: `app.js` (`_renderActionBar`), `src/views/actionBar.js` (`activate(item, actorId?)`, area `fromSelf`), `src/views/core.js` (`spendResources` per creature; selezione che segue il turno), `src/ui/UI.js` (`openDockActionModal`: `preset.amount` precompila il campo quantità), `src/ui/ActionBarUI.js` (linguette per i gruppi del mostro; servizio "Scheda mostro"), `src/logic/grid.js` (origine automatica per `fromSelf`), `CLAUDE.md`

**Interfaces:**
- Consumes: `buildMonsterBar`, `monsterAttacksMax` (Task 6); `monsterByKey` (`monsterData.js`); `activatePlan` (tappa 1).
- `_renderActionBar`: per il master, attore = `state.selectedDockId` se è una creatura viva con `monsterKey` caricato e preferenza `on`; gruppi da `buildMonsterBar`, `attacksMax` da `monsterAttacksMax`, `combatant` = la creatura, `slots: null`, `isActive` = turno suo. Altrimenti dock del master come oggi.
- `activate(item, actorId = state.myCombatantId)`: tutte le scritture (azione dichiarata, `turnUse`, finestra, diario) sull'`actorId`. Per `kind 'monster'`: `preset.amount = act.avg` (se c'è), nessuno slot/oggetto/uso.
- `spendResources`: il segnalino si scrive anche per `sourceId` diverso da `myCombatantId` quando chi chiama è il master; `attacksMax` passato dal chiamante (`opts.attacksMax`), non letto dalla scheda per le creature.
- Selezione che segue il turno: nel client del master, quando `advanceTurn`/`takeMyTurn`/`previousTurn` portano il turno a una creatura, `state.selectedDockId = nuovoId` (stato locale, mai nel listener).
- `fromSelf`: area centrata sul segnalino dell'attore senza clic di piazzamento, poi `dnd:area-placed` come oggi.
- `TABS` del telefono: per il master le linguette Tutto, Azioni base (`base`), Attacchi (`attacks`, `other`), Bonus e reazioni (`bonus`, `reactions`, `legendary`).

- [ ] **Step 1:** Implementa
- [ ] **Step 2:** `bash test/run.sh` → PASS; `node --check` sui file toccati; screenshot headless della barra con un Goblin finto in `test/componenti.html` (desktop e 390px)
- [ ] **Step 3:** `CLAUDE.md`: sezione "Barra azioni" estesa al master; voce in "Completato"
- [ ] **Step 4:** Commit `feat(master): barra azioni per le creature del bestiario`
