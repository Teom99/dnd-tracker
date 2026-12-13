// Caricamento della scena (finestra #scene-upload-modal, upload su Discord) ed eliminazione: caricato al primo uso (lazy.js).
// Scelta del file, trascina e incolla restano in app.js: leggono il File durante l'evento e poi chiamano handleSceneFile.
import { DISCORD_WEBHOOK_URL } from '../../config.js';
import { state } from '../utils/state.js';
import { askConfirm } from '../ui/dialogs.js';

// ─── SCENA: Upload immagine via Discord Webhook ───────────────────────────────

async function _uploadToDiscord(file) {
  if (!DISCORD_WEBHOOK_URL) throw new Error('DISCORD_WEBHOOK_URL non configurato in config.js');
  const formData = new FormData();
  formData.append('file', file, file.name);
  const res = await fetch(DISCORD_WEBHOOK_URL + '?wait=true', { method: 'POST', body: formData });
  if (!res.ok) throw new Error(`Discord upload error: ${res.status}`);
  const data = await res.json();
  if (!data.attachments?.length) throw new Error('Nessun allegato nella risposta Discord');
  return data.attachments[0].url;
}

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

export async function handleSceneFile(file, name) {
  if (!state.session) return;
  const _sceneDropZone = document.getElementById('scene-drop-zone');
  const _sceneDropText = document.getElementById('scene-drop-text');
  _sceneDropZone.classList.add('uploading');
  _sceneDropText.textContent = 'Caricamento…';
  try {
    const url = await _uploadToDiscord(file);
    await state.session.setSceneImage(url, name ?? file.name);
    _closeSceneModal();
  } catch (err) {
    console.error(err);
    const banner = document.getElementById('error-message-combat');
    banner.textContent = `Errore upload: ${err.message}`;
    banner.classList.remove('hidden');
    setTimeout(() => banner.classList.add('hidden'), 5000);
  } finally {
    _sceneDropZone.classList.remove('uploading');
    _sceneDropText.textContent = 'Trascina un\'immagine qui';
  }
}

// Scena in finestra: chiunque può eliminarla (per tutta la compagnia), con conferma
export async function deleteScene() {
  if (!state.session) return;
  if (!await askConfirm({ title: 'Eliminare la scena?', text: 'La scena sparirà per tutta la compagnia.', confirmLabel: 'Elimina', danger: true })) return;
  await state.session.clearSceneImage();
}
