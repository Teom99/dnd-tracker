// Caricamento della scena (finestra #scene-upload-modal) ed eliminazione: caricato al primo uso (lazy.js).
// Scelta del file, trascina e incolla restano in app.js: leggono il File durante l'evento e poi chiamano handleSceneFile.
// L'immagine si riduce qui e si salva nel database (Session.setSceneImage): nessun servizio esterno, nessun link che scade.
import { state } from '../utils/state.js';
import { askConfirm } from '../ui/dialogs.js';
import { showError } from '../ui/UI.js';
import { fitToBase64 } from '../utils/imageUtils.js';

const _sceneUploadModal  = () => document.getElementById('scene-upload-modal');

function _openSceneModal()  { _sceneUploadModal().classList.remove('hidden'); }
function _closeSceneModal() { _sceneUploadModal().classList.add('hidden'); }

let _bound = false;
export function openSceneUpload() {
  if (!_bound) {
    _bound = true;
    document.getElementById('btn-scene-cancel').addEventListener('click', _closeSceneModal);
    _sceneUploadModal().addEventListener('click', (e) => { if (e.target === _sceneUploadModal()) _closeSceneModal(); });
  }
  _openSceneModal();
}

let _busy = false;
export async function handleSceneFile(file, name) {
  const code = state.session?.code;
  if (!code || !file || _busy) return;
  _busy = true;
  const zone = document.getElementById('scene-drop-zone'), text = document.getElementById('scene-drop-text'), idle = text.textContent;
  zone.classList.add('uploading');
  text.textContent = 'Caricamento…';
  try {
    const image = await fitToBase64(file);
    if (state.session.code !== code) return;   // uscito, o entrato in un'altra sessione, mentre si riduceva
    await state.session.setSceneImage(image, name ?? file.name);
    _closeSceneModal();
  } catch (err) {
    console.error(err);
    showError('Scena non caricata: ' + err.message, 'error-message-combat', 6000);
  } finally {
    _busy = false;
    zone.classList.remove('uploading');
    text.textContent = idle;
  }
}

// Scena in finestra: chiunque può eliminarla (per tutta la compagnia), con conferma
export async function deleteScene() {
  if (!state.session) return;
  if (!await askConfirm({ title: 'Eliminare la scena?', text: 'La scena sparirà per tutta la compagnia.', confirmLabel: 'Elimina', danger: true })) return;
  try { await state.session.clearSceneImage(); }
  catch (err) { showError('Scena non eliminata: ' + err.message, 'error-message-combat', 6000); }
}
