// Icone della barra azioni (data/action-icons.json: nome → tracciati game-icons.net).
// Stesso schema di spellData.js: caricamento pigro, una promise in cache, evento a fine caricamento.
import { iconPath } from '../ui/icons.js';

let _promise = null;
let _icons = null;   // { nome: [d, …] }, null finché il JSON non è arrivato

export function loadActionIcons() {
  if (!_promise) {
    _promise = fetch(new URL('../../data/action-icons.json', import.meta.url))
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((j) => {
        _icons = j && typeof j === 'object' ? j : {};
        document.dispatchEvent(new CustomEvent('dnd:action-icons-loaded'));
        return _icons;
      })
      .catch((e) => { _promise = null; throw e; });
  }
  return _promise;
}

export function preloadActionIcons() {
  if (_icons || _promise) return;
  loadActionIcons().catch(() => { /* restano le icone di riserva */ });
}

export function actionIconExists(name) {
  return !!_icons && Object.prototype.hasOwnProperty.call(_icons, name);
}

// SVG pieno in currentColor; le icone di scuola (sch-*) vengono da icons.js. '' se non c'è.
export function actionIconSvg(name, { size = 32 } = {}) {
  const paths = actionIconExists(name) ? _icons[name] : (iconPath(name) ? [iconPath(name)] : null);
  if (!Array.isArray(paths)) return '';
  const d = paths.filter(p => typeof p === 'string' && /^[MmLlHhVvCcSsQqTtAaZzEe0-9.,\s-]+$/.test(p));
  return `<svg class="ico" viewBox="0 0 512 512" width="${size}" height="${size}" fill="currentColor" aria-hidden="true">${d.map(p => `<path d="${p}"/>`).join('')}</svg>`;
}
