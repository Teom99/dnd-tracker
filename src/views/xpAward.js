// Finestra "Assegna XP" del master (#xp-award-modal): caricata al primo uso (lazy.js); i gestori si legano alla prima apertura.
import { state } from '../utils/state.js';
import { num, attr } from '../utils/sanitize.js';
import { esc } from './core.js';
import { showNotification } from '../ui/UI.js';

function _renderXpAwardNote() {
  const amount = parseInt(document.getElementById('input-xp-amount')?.value) || 0;
  const count  = document.querySelectorAll('#xp-award-targets .xp-target[aria-checked="true"]').length;
  const note   = document.getElementById('xp-award-note');
  if (!note) return;
  if (!amount || !count) { note.textContent = ''; return; }
  note.textContent = `${amount.toLocaleString('it')} xp a ciascuno · ${count} selezionat${count === 1 ? 'o' : 'i'} · modalità: XP`;
}

export function openXpAward() {
  _bind();
  const snap = state.snapshot;
  if (!snap) return;
  const players = Object.entries(snap.combatants ?? {})
    .map(([id, c]) => ({ id, ...c }))
    .filter(c => c.type === 'player');
  const targetsEl = document.getElementById('xp-award-targets');
  targetsEl.innerHTML = players.map(c => {
    const xp  = num(snap.xp?.[c.id]);
    const lvl = num(c.level, 1);
    return `<div class="xp-target sel" role="checkbox" aria-checked="true" tabindex="0" data-id="${attr(c.id)}">
      <span class="box"></span>
      <span class="grow" style="overflow-wrap:anywhere;">${esc(c.name)} <span class="t-mono" style="color:var(--c-mute);font-size:11px;">Lv.${lvl}</span></span>
      <span class="t-mono">${xp.toLocaleString('it')} xp</span>
    </div>`;
  }).join('');
  document.getElementById('input-xp-amount').value = '';
  _renderXpAwardNote();
  document.getElementById('xp-award-modal').classList.remove('hidden');
}

let _bound = false;
function _bind() {
  if (_bound) return;
  _bound = true;

  const targets = document.getElementById('xp-award-targets');
  const toggle = (row) => {
    row.setAttribute('aria-checked', String(row.classList.toggle('sel')));
    _renderXpAwardNote();
  };
  targets.addEventListener('click', (e) => { const row = e.target.closest('.xp-target'); if (row) toggle(row); });
  targets.addEventListener('keydown', (e) => {
    const row = e.target.closest('.xp-target');
    if (row && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); toggle(row); }
  });

  document.getElementById('input-xp-amount').addEventListener('input', _renderXpAwardNote);
  document.getElementById('input-xp-amount').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();   // la finestra si chiude e il fuoco torna su "Menu": lo stesso Invio lo premerebbe
    document.getElementById('btn-award-xp').click();
  });

  document.getElementById('xp-award-modal').addEventListener('click', (e) => {
    if (e.target === document.getElementById('xp-award-modal'))
      document.getElementById('xp-award-modal').classList.add('hidden');
  });

  document.getElementById('btn-award-xp').addEventListener('click', async () => {
    const amount = parseInt(document.getElementById('input-xp-amount')?.value) || 0;
    if (!amount || !state.session) return;
    const modal = document.getElementById('xp-award-modal');
    if (modal.classList.contains('hidden')) return;
    const selected = [...document.querySelectorAll('#xp-award-targets .xp-target[aria-checked="true"]')].map((row) => row.dataset.id);
    if (!selected.length) return;
    modal.classList.add('hidden');   // prima di scrivere: un secondo tocco assegnerebbe l'esperienza due volte
    try {
      for (const id of selected) await state.session.addXp(id, amount);
    } catch (err) { showNotification('Esperienza non assegnata a tutti: ' + err.message, 'error'); }
  });
}
