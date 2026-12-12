// Moduli usati solo da azioni esplicite (libro, bestiario, trame, Excel, level-up, nave, icone):
// si caricano con import() al primo uso, così all'avvio partono meno richieste.
// x() → Promise del modulo (sempre la stessa istanza: stesso URL); x.loaded() → il modulo se già arrivato, altrimenti null
// (per close/refresh: un modulo mai caricato non ha niente di aperto da chiudere né da ridisegnare).
function lazy(load) {
  let p = null, mod = null;
  const get = () => (p ??= load().then((m) => (mod = m), (err) => {
    p = null;   // offline o file mancante: il prossimo clic riprova
    import('../ui/UI.js').then((UI) => UI.showError('Impossibile caricare questa funzione: controlla la connessione.'));
    throw err;
  }));
  get.loaded = () => mod;
  return get;
}

export const spellBookUI     = lazy(() => import('../ui/SpellBookUI.js'));
export const bestiaryUI      = lazy(() => import('../ui/BestiaryUI.js'));
export const plotGraphUI     = lazy(() => import('../ui/PlotGraphUI.js'));
export const sheetImportView = lazy(() => import('../views/sheetImport.js'));
export const shipUI          = lazy(() => import('../ui/ShipUI.js'));
export const iconPicker      = lazy(() => import('../ui/IconPicker.js'));
export const levelUpUI       = lazy(() => import('../ui/LevelUpUI.js').then((m) => {
  m.LevelUpUI.bindConfirm(); m.LevelUpUI.bindCancel();   // bottoni del modal: prima erano legati all'avvio
  return m;
}));
