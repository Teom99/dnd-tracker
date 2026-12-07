// Segnalini del turno (pura). `raw` = combatants/{id}/turnUse: {attacksUsed, actionSpent, bonus, reaction};
// null = tutto pieno; bonus/reaction assenti = disponibili.
const num = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
const maxOf = (m) => Math.max(1, num(m));

export function readTurn(raw, attacksMax) {
  const max = maxOf(attacksMax);
  const used = Math.min(num(raw?.attacksUsed), max);
  const spent = !!raw?.actionSpent || used >= max;
  return {
    action: spent ? 'spent' : used > 0 ? 'partial' : 'full',
    attacksLeft: spent ? 0 : max - used,
    bonus: raw?.bonus !== false,
    reaction: raw?.reaction !== false,
  };
}

const base = (raw) => ({ attacksUsed: num(raw?.attacksUsed), actionSpent: !!raw?.actionSpent, bonus: raw?.bonus !== false, reaction: raw?.reaction !== false });

// cost: 'action' | 'bonus' | 'reaction' | null
export function spendTurn(raw, cost, { attack = false, attacksMax = 1 } = {}) {
  if (!cost) return raw ?? null;
  const t = base(raw);
  if (cost === 'bonus') t.bonus = false;
  else if (cost === 'reaction') t.reaction = false;
  else if (cost === 'action') {
    if (attack) {
      t.attacksUsed = Math.min(t.attacksUsed + 1, maxOf(attacksMax));
      if (t.attacksUsed >= maxOf(attacksMax)) t.actionSpent = true;
    } else t.actionSpent = true;
  }
  return t;
}

export function undoTurn(raw, spent) {
  if (!spent?.cost) return raw ?? null;
  const t = base(raw);
  if (spent.cost === 'bonus') t.bonus = true;
  else if (spent.cost === 'reaction') t.reaction = true;
  else if (spent.cost === 'action') {
    t.actionSpent = false;
    if (spent.attack) t.attacksUsed = Math.max(0, t.attacksUsed - 1);
  }
  return t;
}

// Clic manuale sul segnalino: spento torna pieno, altrimenti si spegne.
export function toggleTurn(raw, which, attacksMax) {
  const t = base(raw);
  if (which === 'bonus') t.bonus = !t.bonus;
  else if (which === 'reaction') t.reaction = !t.reaction;
  else if (which === 'action') {
    if (readTurn(raw, attacksMax).action === 'spent') { t.actionSpent = false; t.attacksUsed = 0; }
    else t.actionSpent = true;
  }
  return t;
}

// true se il segnalino visibile è cambiato: solo così l'azione lo ha davvero speso (e Annulla lo restituisce)
export function turnChanged(before, after, attacksMax) {
  return JSON.stringify(readTurn(before, attacksMax)) !== JSON.stringify(readTurn(after, attacksMax));
}
