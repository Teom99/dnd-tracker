// Moduli usati solo da azioni esplicite (libro, bestiario, trame, Excel, level-up, nave, icone,
// ingresso in sessione, creature, caricamento scena, XP, incontri preparati, vista 3D, pittore del suolo):
// si caricano con import() al primo uso, così all'avvio partono meno richieste.
// x() → Promise del modulo (sempre la stessa istanza: stesso URL); x.loaded() → il modulo se già arrivato, altrimenti null
// (per close/refresh: un modulo mai caricato non ha niente di aperto da chiudere né da ridisegnare).
import { state } from './state.js';

function lazy(load) {
  let p = null, mod = null;
  // Se il caricamento fallisce: un solo avviso e una Promise che non si risolve mai, così chi aspetta si ferma
  // senza "Uncaught (in promise)" né un secondo avviso dal proprio catch; la Promise si azzera (innocuo), ma il browser può tenere il fallimento nella mappa dei moduli: se persiste serve ricaricare.
  const get = () => (p ??= load().then((m) => (mod = m), (err) => {
    p = null;
    console.warn('modulo non caricato', err);
    import('../ui/UI.js').then((UI) => UI.showError('Non riesco a caricare questa parte: controlla la connessione e ricarica la pagina.'));
    return new Promise(() => {});
  }));
  get.loaded = () => mod;
  return get;
}

// Contesto di chi ha cliccato: se sessione o scheda sono cambiate quando il modulo arriva (uscita, altra scheda), non si apre nulla.
// whenStill(fn) → (m) => fn(m) solo se il contesto è lo stesso di quando è stata chiamata.
const _ctx = () => [state.snapshot ? state.session?.code : null, state.sheet];
export const whenStill = (fn) => { const a = _ctx(); return (m) => { const b = _ctx(); if (a[0] === b[0] && a[1] === b[1]) return fn(m); }; };

export const spellBookUI     = lazy(() => import('../ui/SpellBookUI.js'));
export const bestiaryUI      = lazy(() => import('../ui/BestiaryUI.js'));
export const plotGraphUI     = lazy(() => import('../ui/PlotGraphUI.js'));
export const sheetImportView = lazy(() => import('../views/sheetImport.js'));
export const shipView        = lazy(() => import('../views/ship.js'));
export const joinView        = lazy(() => import('../views/join.js'));
export const creaturesView   = lazy(() => import('../views/creatures.js'));
export const sceneUploadView = lazy(() => import('../views/sceneUpload.js'));
export const encountersView = lazy(() => import('../views/encounters.js'));
// se three.js non si carica, app.js libera il bottone e non ritenta a ogni ingresso
export const map3dUI         = lazy(() => import('../views/map3d.js').catch((err) => {
  document.dispatchEvent(new CustomEvent('dnd:map3d-failed'));
  throw err;
}));
export const terrainPainter  = lazy(() => import('../ui/terrainPainter.js'));
export const xpAwardView     = lazy(() => import('../views/xpAward.js'));
export const iconPicker      = lazy(() => import('../ui/IconPicker.js'));
export const levelUpUI       = lazy(() => import('../ui/LevelUpUI.js').then((m) => {
  m.LevelUpUI.bindConfirm(); m.LevelUpUI.bindCancel();   // bottoni del modal: prima erano legati all'avvio
  return m;
}));
