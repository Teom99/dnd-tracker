// Selettore di icone per la barra azioni: foglio con ricerca e griglia di riquadri.
// Niente testo libero: si salva solo il nome di un'icona che esiste (catalogo senza incantesimi + sch-*).
import { openSheet } from './dialogs.js';
import { ICON_NAMES } from './icons.js';
import { loadActionIcons, actionIconSvg } from '../utils/actionIcons.js';

const label = (n) => n.replace(/^sch-/, 'scuola ').replace(/-/g, ' ');

export async function pickIcon({ current = null } = {}) {
  const icons = await loadActionIcons().catch(() => ({}));
  const names = [...Object.keys(icons).filter(n => !n.startsWith('srd-')), ...ICON_NAMES.filter(n => n.startsWith('sch-'))].sort();
  const r = await openSheet({
    title: 'Scegli l\'icona',
    content: (done) => {
      const wrap = document.createElement('div');
      const q = document.createElement('input');
      q.type = 'search'; q.className = 'input'; q.placeholder = 'Cerca…'; q.setAttribute('aria-label', 'Cerca un\'icona');
      const grid = document.createElement('div');
      grid.className = 'ip-grid';
      const tiles = names.map((n) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'ip-tile'; b.title = label(n); b.setAttribute('aria-label', label(n));
        b.setAttribute('aria-pressed', String(n === current));
        b.innerHTML = actionIconSvg(n, { size: 28 });   // tracciati già filtrati da actionIconSvg
        b.addEventListener('click', () => done('pick', n));
        grid.append(b);
        return [n, b];
      });
      q.addEventListener('input', () => {
        const t = q.value.trim().toLowerCase();
        for (const [n, b] of tiles) b.hidden = !!t && !label(n).includes(t);
      });
      wrap.append(q, grid);
      return wrap;
    },
    buttons: [{ id: 'cancel', label: 'Annulla', kind: 'plain' }],
    cancelId: 'cancel',
  });
  return r?.id === 'pick' ? r.value : null;
}
