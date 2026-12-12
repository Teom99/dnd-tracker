// Finestre a velo di index.html (condizioni, cronache, level-up, carica scena, XP, compagno, creatura):
// aprirle e chiuderle significa togliere/mettere `hidden`, da punti sparsi (app.js, core.js, UI.js…).
// Un solo osservatore sulla classe applica a tutte fuoco, Tab ciclico, Esc e `inert` (holdFocus), qualunque sia chi le apre.
import { holdFocus } from './dialogs.js';

// id → bottone che le chiude (Esc fa lo stesso clic); null = Esc nasconde il velo
export const VEILS = {
  'condition-modal': '#btn-close-modal',
  'notes-archive-modal': '#btn-notes-archive-close',
  'levelup-modal': '#btn-levelup-cancel',
  'scene-upload-modal': '#btn-scene-cancel',
  'xp-award-modal': null,
  'add-pet-modal': '#btn-add-pet-cancel',
  'add-creature-modal': '#btn-add-creature-cancel',
};

// Aperti col fuoco sul riquadro, non sul primo campo: con il mouse non compaiono anello né cursore
const FRAME_FIRST = new Set(['xp-award-modal', 'add-pet-modal']);

// Esc dentro un campo di testo con qualcosa scritto: esce solo dal campo (il secondo Esc chiude)
function _typing(frame) {
  const a = document.activeElement;
  if (!a || !frame.contains(a) || !a.matches('input, textarea')) return false;
  if (/^(checkbox|radio|button|submit|file|color|range)$/.test(a.type)) return false;
  if (!a.value) return false;
  a.blur();
  frame.tabIndex = -1;
  frame.focus();
  return true;
}

export function initVeilFocus(veils = VEILS) {
  for (const [id, closeSel] of Object.entries(veils)) {
    const veil = document.getElementById(id);
    if (!veil) continue;
    let release = null;
    const sync = () => {
      const open = !veil.classList.contains('hidden');
      if (open && !release) {
        const frame = veil.querySelector('.modal-frame') ?? veil;
        if (FRAME_FIRST.has(id)) frame.tabIndex = -1;
        release = holdFocus(frame, {
          initial: FRAME_FIRST.has(id) ? frame : null,
          onEscape: () => _typing(frame) || (closeSel ? veil.querySelector(closeSel)?.click() : veil.classList.add('hidden')),
        });
      } else if (!open && release) { release(); release = null; }
    };
    new MutationObserver(sync).observe(veil, { attributes: true, attributeFilter: ['class'] });
    sync();
  }
}
