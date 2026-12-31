// Suggerimenti mentre si scrive il nome di un incantesimo o di un trucchetto sulla scheda. Vengono dal Libro (italiano e
// inglese, più gli incantesimi aggiunti a mano): stesso nome, quindi la voce salvata diventa un collegamento al Libro.
// Il riquadro è fisso sotto il campo, o sopra se sotto non c'è posto (tastiera del telefono).
import { loadSpellData, allSpells } from '../utils/spellData.js';
import { suggestSpells } from '../logic/spellBook.js';
import { visibleBand, onViewportChange } from '../utils/viewport.js';

const HEIGHT = 220;
const FIELDS = '#cantrip-name, form[data-spell-level] input[type="text"]';

export function initSpellSuggest() {
  const box = document.createElement('ul');
  box.id = 'spell-suggestions';
  box.className = 'spell-suggest hidden';
  box.setAttribute('role', 'listbox');
  box.setAttribute('aria-label', 'Incantesimi del Libro');
  document.body.append(box);
  let field = null, at = -1;

  const hide = () => { box.classList.add('hidden'); at = -1; field?.removeAttribute('aria-activedescendant'); };
  const open = () => !box.classList.contains('hidden');
  const place = () => {
    if (!open()) return;
    if (!field?.isConnected) { hide(); return; }
    const r = field.getBoundingClientRect(), band = visibleBand(), below = band.bottom - r.bottom, above = r.top - band.top;
    const up = below < Math.min(HEIGHT, box.scrollHeight) && above > below;
    box.style.left = `${r.left}px`;
    box.style.width = `${r.width}px`;
    box.style.maxHeight = `${Math.max(44, Math.min(HEIGHT, (up ? above : below) - 6))}px`;
    box.style.top = up ? `${r.top - box.offsetHeight}px` : `${r.bottom}px`;
  };
  const mark = (i) => {
    const items = [...box.children];
    at = (i + items.length) % items.length;
    items.forEach((li, k) => li.setAttribute('aria-selected', String(k === at)));
    items[at].scrollIntoView({ block: 'nearest' });
    field.setAttribute('aria-activedescendant', items[at].id);
  };
  const choose = (li) => { if (field) field.value = li.dataset.name; hide(); };

  async function show(input) {
    field = input;
    let list = [];
    try { list = suggestSpells(allSpells(await loadSpellData()), input.value, input.id === 'cantrip-name' ? 0 : Number(input.form?.dataset.spellLevel)); } catch { /* Libro non arrivato: si scrive a mano */ }
    if (field !== input || document.activeElement !== input) return;
    if (!list.length) { hide(); return; }
    box.replaceChildren(...list.map((s, i) => {
      const li = document.createElement('li');
      li.id = `spell-suggestion-${i}`;
      li.setAttribute('role', 'option');
      li.dataset.name = li.textContent = s.name;
      if (s.other) { const o = document.createElement('small'); o.textContent = s.other; li.append(' ', o); }
      return li;
    }));
    at = -1;
    box.classList.remove('hidden');
    place();
  }

  document.addEventListener('input', (e) => { if (e.target.matches?.(FIELDS)) show(e.target); });
  document.addEventListener('focusout', (e) => { if (e.target === field) hide(); });
  document.addEventListener('scroll', (e) => { if (open() && !box.contains(e.target)) place(); }, true);
  onViewportChange(place);
  box.addEventListener('mousedown', (e) => e.preventDefault());   // il campo tiene il fuoco (e la tastiera del telefono resta aperta)
  box.addEventListener('click', (e) => { const li = e.target.closest('li'); if (li) choose(li); });
  // In cattura: Invio sceglie il suggerimento invece di inviare il modulo, Esc chiude il riquadro e non la scheda
  document.addEventListener('keydown', (e) => {
    if (e.target !== field || !open()) return;
    if (e.key === 'ArrowDown') mark(at + 1);
    else if (e.key === 'ArrowUp') mark(at < 0 ? -1 : at - 1);
    else if (e.key === 'Enter' && at >= 0) choose(box.children[at]);
    else if (e.key === 'Escape') hide();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }, true);
}
