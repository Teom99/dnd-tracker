// Funzione (dichiarata, quindi utilizzabile sopra): ogni azzeramento vuole un oggetto nuovo
export function defaultBuild() {
  return { type: 'wall', wallMat: 'stone', floor: 'grass', prop: 'barrel', size: 1 };
}

export const state = {
  db:                     null,
  auth:                   null,
  session:                null,
  combatantManager:       null,
  tracker:                null,
  myUid:                  null,
  myCombatantId:          null,
  myCurrentCharId:        null,
  snapshot:               null,
  sheet:                  null,
  sheetData:              null,
  acMap:                  {},
  lastKnownHp:            null,
  lastHpAction:           null, // ultimo danno/cura applicato da QUESTO client: { delta, actorName, entries: [{ id, name, change }] } — per "Annulla", mai su Firebase
  seenLogIds:             null, // Set<string> | null — null finché non è stato processato il primo snapshot di logs
  library:                null,
  selectedJoinCharId:     null,
  libFilter:              'all',   // filtro della libreria in home (solo locale)
  selectedCreatureCharId: null,
  selectedCreatureAvatar: null, // miniatura (data:image) della creatura scelta in libreria
  sheetReturnView:        'view-combat',
  selectedGridTokenId:    null,
  selectedDockId:         null,
  gridEditMode:           false,
  build:                  defaultBuild(),  // strumento Costruisci
  templatePlacingShape:   null,  // 'circle' | 'cone' | 'line' mentre si sta piazzando un template area
  templateOrigin:         null,  // { col, row } una volta fissata l'origine, in attesa della conferma
  templatePreset:         null,  // { meters } misura fissa dell'area (incantesimo dalla barra azioni)
  pendingAreaAction:      null,  // riquadro della barra che aspetta l'area piazzata per aprire Attacca
  fogPreview:             false, // master: "Guarda come i giocatori" (solo locale)
  drawMode:               false, // true quando la modalità "disegna sulla mappa" è attiva
  drawColor:              '#e74c3c', // colore correntemente selezionato per il disegno; null = gomma
  drawTool:               'brush', // 'brush' | 'bucket' | 'rect' | 'square' | 'circle' — strumento di disegno attivo
  drawFill:               'outline', // 'outline' | 'filled' — forme (rect/square/circle): solo contorno o piene
  drawSize:               1, // lato in caselle (1-4) del blocco pennello/gomma, centrato sulla cella sotto il cursore
  drawShape:              'square', // 'square' | 'round' — forma del blocco pennello/gomma
  // Stato di interfaccia della schermata di combattimento: locale al client, mai su Firebase
  ui: { tool: 'move', menuOpen: false, drawer: null, detailId: null, spellsOpen: false, moreOpen: false, initSheet: 'closed', diceOpen: false, spellbookOpen: false, bestiaryOpen: false, notesOpen: false, monsterKey: null, barTab: 'all', barLive: false, plotOpen: false },
  trajectoryFrom:         null,  // id del combattente di partenza mentre si traccia una traiettoria
  ship:                   null,
  shipData:               null,
  shipPanelOpen:          false,
  _selectedShipToken:     null,
  // Unsubscriber Firebase attivi. Prima non venivano conservati da nessuna
  // parte (in tutto il progetto non esisteva un solo off()), quindi ogni
  // ri-ingresso in sessione o riapertura di scheda registrava un listener in
  // più sullo stesso nodo: pipeline eseguita N volte per snapshot, notifiche
  // duplicate, e N listener di scheda che si sovrascrivevano a vicenda i
  // campi del combattente.
  _sessionUnsubs:         [],
  _sheetUnsub:            null,
  effects:                [],   // effetti attivi già sanificati (listEffects); arrivano dal listener di sessione
  customSpells:           {},   // mappa grezza sessions/{code}/customSpells (la UI la sanifica); arriva dal listener di sessione
};

// Come mi vedono gli altri (cursore sulla mappa, «sta scrivendo» nelle cronache): il personaggio in gioco, per il master l'account
export function shownAs() {
  if (state.session?.isMaster) return state.session.displayName || 'Master';
  return state.snapshot?.combatants?.[state.myCombatantId]?.name || state.sheetData?.characterName || state.session?.displayName || 'Giocatore';
}
