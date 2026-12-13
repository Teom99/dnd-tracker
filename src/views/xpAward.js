// Finestra "Assegna XP" del master (#xp-award-modal): caricata al primo uso (lazy.js); i gestori si legano alla prima apertura.
import { state } from '../utils/state.js';
import { num, attr } from '../utils/sanitize.js';
import { esc } from './core.js';

function _renderXpAwardNote() {
  const amount = parseInt(document.getElementById('input-xp-amount')?.value) || 0;
  const count  = document.querySelectorAll('#xp-award-targets .xp-target.sel').length;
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
    return `<div class="xp-target sel" data-id="${attr(c.id)}">
      <span class="box"></span>
      <span class="grow">${esc(c.name)} <span class="t-mono" style="color:var(--c-mute);font-size:11px;">Lv.${lvl}</span></span>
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

  document.getElementById('xp-award-targets').addEventListener('click', (e) => {
    const row = e.target.closest('.xp-target');
    if (!row) return;
    row.classList.toggle('sel');
    _renderXpAwardNote();
  });

  document.getElementById('input-xp-amount').addEventListener('input', _renderXpAwardNote);

  document.getElementById('xp-award-modal').addEventListener('click', (e) => {
    if (e.target === document.getElementById('xp-award-modal'))
      document.getElementById('xp-award-modal').classList.add('hidden');
  });

  document.getElementById('btn-award-xp').addEventListener('click', async () => {
    const amount = parseInt(document.getElementById('input-xp-amount')?.value) || 0;
    if (!amount || !state.session) return;
    const selected = [...document.querySelectorAll('#xp-award-targets .xp-target.sel')];
    for (const row of selected) await state.session.addXp(row.dataset.id, amount);
    document.getElementById('xp-award-modal').classList.add('hidden');
  });
}
