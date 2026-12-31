// Finestre "Aggiungi creatura" (master, con la ricerca nel bestiario 2024) e "Aggiungi compagno" (giocatore):
// caricate al primo uso (lazy.js). I gestori delle due finestre si legano alla prima apertura (_bind).
import * as UI from '../ui/UI.js';
import { revealFog } from './fog.js';
import { state } from '../utils/state.js';
import { bestiaryUI, whenStill } from '../utils/lazy.js';
import { loadMonsterData, allMonsters } from '../utils/monsterData.js';
import { rollInitiative, crLabel, SIZE_LABELS, feetToMeters, maxSpeedFeet, suggestMonsters } from '../logic/bestiary.js';

// ─── COMBAT: Aggiungi creatura (solo master) ──────────────────────────────────

export function openAddCreature() {
  _bind();
  document.getElementById('add-creature-modal').classList.remove('hidden');
  setTimeout(() => document.getElementById('input-monster-search')?.focus(), 50);
}

function _closeAddCreatureModal() {
  document.getElementById('add-creature-modal').classList.add('hidden');
}

// ─── COMBAT: Aggiungi compagno (player only) ──────────────────────────────────

const _addPetModal = () => document.getElementById('add-pet-modal');
function _closeAddPetModal() { _addPetModal().classList.add('hidden'); }
export function openAddPet() {
  _bind();
  _addPetModal().classList.remove('hidden');
  setTimeout(() => document.getElementById('input-pet-name')?.focus(), 50);
}

// Nome e PF servono: si dice quale manca, invece di un "Aggiungi" che non fa niente
function _missing(prefix, name) {
  UI.showNotification(name ? 'Mancano i punti ferita.' : 'Manca il nome.', 'error');
  document.getElementById(`${prefix}-${name ? 'hp' : 'name'}`)?.focus();
}

let _bound = false;
function _bind() {
  if (_bound) return;
  _bound = true;

  document.getElementById('btn-add-creature-cancel').addEventListener('click', _closeAddCreatureModal);
  document.getElementById('add-creature-modal').addEventListener('click', (e) => {
    if (e.target === document.getElementById('add-creature-modal')) _closeAddCreatureModal();
  });

  document.getElementById('form-add-creature').addEventListener('submit', async (e) => {
    e.preventDefault();

    const name       = document.getElementById('input-creature-name').value.trim();
    const hp         = document.getElementById('input-creature-hp').value;
    const initiative = document.getElementById('input-creature-initiative').value || '0';
    const ac       = document.getElementById('input-creature-ac').value || null;
    const monsterKey = document.getElementById('input-creature-monster-key').value || null;
    const size     = document.getElementById('input-creature-size').value || 'medium';
    const speed    = parseFloat(document.getElementById('input-creature-speed').value) || null;   // con un mostro scelto è la sua più alta

    if (!name || !hp) { _missing('input-creature', name); return; }

    const charId = state.selectedCreatureCharId ?? null;
    const avatar = state.selectedCreatureAvatar ?? null;
    // Letti i campi si chiude subito: un secondo tocco mentre si salva aggiungerebbe un'altra creatura
    document.getElementById('input-creature-monster-key').value = '';
    state.selectedCreatureCharId = null;
    state.selectedCreatureAvatar = null;
    document.querySelectorAll('#creature-library-list .char-pick-btn').forEach(b => b.classList.remove('selected'));
    e.target.reset();
    _closeAddCreatureModal();
    try {
      const newKey = await state.combatantManager.add(name, initiative, hp, 'creature', state.myUid, charId, ac, monsterKey, size, speed);
      revealFog();
      if (avatar && newKey) await state.combatantManager.setAvatarThumb(newKey, avatar);
    } catch (err) { UI.showNotification(`${name} non aggiunta: ${err.message}`, 'error'); }
  });

  document.getElementById('btn-add-pet-cancel').addEventListener('click', _closeAddPetModal);
  _addPetModal().addEventListener('click', (e) => { if (e.target === _addPetModal()) _closeAddPetModal(); });

  document.getElementById('form-add-pet').addEventListener('submit', async (e) => {
    e.preventDefault();

    const name       = document.getElementById('input-pet-name').value.trim();
    const hp         = document.getElementById('input-pet-hp').value;
    const initiative = document.getElementById('input-pet-initiative').value || '0';
    const ac         = document.getElementById('input-pet-ac').value || null;
    const size       = document.getElementById('input-pet-size').value || 'medium';
    const speed      = parseFloat(document.getElementById('input-pet-speed').value) || null;

    if (!name || !hp) { _missing('input-pet', name); return; }

    e.target.reset();
    _closeAddPetModal();
    try {
      await state.combatantManager.add(name, initiative, hp, 'pet', state.myUid, null, ac, null, size, speed);
      revealFog();
    } catch (err) { UI.showNotification(`${name} non aggiunto: ${err.message}`, 'error'); }
  });

  // ─── Aggiungi creatura: ricerca nel bestiario 2024 ────────────────────────────

  document.getElementById('btn-creature-browse').addEventListener('click', () => {
    _closeAddCreatureModal();
    bestiaryUI().then(whenStill((m) => m.open()));
  });

  {
    const searchInput   = document.getElementById('input-monster-search');
    const suggestionBox = document.getElementById('monster-suggestions');
    const keyInput      = document.getElementById('input-creature-monster-key');

    searchInput.addEventListener('focus', () => loadMonsterData().catch(() => {}));

    function pick(m) {
      document.getElementById('input-creature-name').value = m.name;
      document.getElementById('input-creature-hp').value = m.hp;
      document.getElementById('input-creature-ac').value = m.ac;
      document.getElementById('input-creature-initiative').value = rollInitiative(m.initBonus || 0);
      document.getElementById('input-creature-size').value = m.size;
      document.getElementById('input-creature-speed').value = feetToMeters(maxSpeedFeet(m.speed)) || '';
      keyInput.value = m.key;
    }

    let found = [], at = -1;
    const hide = () => { suggestionBox.classList.add('hidden'); searchInput.removeAttribute('aria-activedescendant'); };
    const mark = (i) => {
      at = (i + found.length) % found.length;
      [...suggestionBox.children].forEach((li, k) => li.setAttribute('aria-selected', String(k === at)));
      const li = suggestionBox.children[at], low = li.offsetTop + li.offsetHeight - suggestionBox.clientHeight;
      suggestionBox.scrollTop = Math.max(low, Math.min(suggestionBox.scrollTop, li.offsetTop));   // solo l'elenco, non la finestra
      searchInput.setAttribute('aria-activedescendant', suggestionBox.children[at].id);
    };
    const choose = (m) => { hide(); searchInput.value = m.name; pick(m); };

    searchInput.addEventListener('input', async () => {
      const q = searchInput.value.trim();
      if (!q) keyInput.value = '';   // svuotare la ricerca scollega il mostro
      if (q.length < 2) { hide(); return; }

      await loadMonsterData().catch(() => {});
      if (searchInput.value.trim() !== q) return;   // risposta vecchia
      found = suggestMonsters(allMonsters(), q);
      if (!found.length) { hide(); return; }
      suggestionBox.replaceChildren(...found.map((m, i) => {
        const li       = document.createElement('li');
        li.id          = `monster-suggestion-${i}`;
        li.className   = 'api-suggestion-item';
        li.setAttribute('role', 'option');
        li.textContent = `${m.name} · GS ${crLabel(m.cr)} · ${SIZE_LABELS[m.size] || m.size}`;
        return li;
      }));
      suggestionBox.classList.remove('hidden');
      mark(0);
    });
    suggestionBox.addEventListener('mousedown', (e) => e.preventDefault());   // il campo tiene il fuoco
    suggestionBox.addEventListener('click', (e) => { const li = e.target.closest('li'); if (li) choose(found[[...suggestionBox.children].indexOf(li)]); });
    // Frecce, Invio (il mostro segnato, non ancora il modulo), Esc (l'elenco, non la finestra)
    searchInput.addEventListener('keydown', (e) => {
      if (suggestionBox.classList.contains('hidden') || e.isComposing) return;
      if (e.key === 'ArrowDown') mark(at + 1);
      else if (e.key === 'ArrowUp') mark(at - 1);
      else if (e.key === 'Enter') choose(found[at]);
      else if (e.key === 'Escape') hide();
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
    searchInput.addEventListener('blur', hide);
  }
}
