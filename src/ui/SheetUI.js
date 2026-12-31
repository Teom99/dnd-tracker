import { findFeature, findItem } from '../logic/actionCatalog.js';
import { validBar, featureCost } from '../logic/actionBar.js';
import { statUses, restRule, REST_LABELS } from '../logic/resources.js';
import { captureFocusState, restoreFocusState, captureEdits, restoreEdits } from '../utils/domPreserve.js';
import { num, attr, safeImageUrl } from '../utils/sanitize.js';
import { icon } from './icons.js';
import { spellKeyLookup, preloadSpellData } from '../utils/spellData.js';
import { attackNumbers, profBonus, proficiencyAt } from '../logic/actionLink.js';
import { hitDie } from '../logic/classes.js';

// ─── Calculation helpers ───────────────────────────────────────────────────

const SKILL_ABILITY = {
  acrobatics: 'dex', animalHandling: 'wis', arcana: 'int', athletics: 'str',
  deception: 'cha', history: 'int', insight: 'wis', intimidation: 'cha',
  investigation: 'int', medicine: 'wis', nature: 'int', perception: 'wis',
  performance: 'cha', persuasion: 'cha', religion: 'int', sleightOfHand: 'dex',
  stealth: 'dex', survival: 'wis',
};

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const SPELL_LEVELS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];
const ABILITY_LABELS = { str: 'FOR', dex: 'DES', con: 'COS', int: 'INT', wis: 'SAG', cha: 'CAR' };
import { xpProgress, levelUpReady, sheetSubtitle, effectiveXp, skillPipLabel, unarmoredAc } from '../logic/sheetView.js';

function abilityScore(data, ab) { return data?.abilities?.[ab] ?? 10; }
function mod(score)              { return Math.floor((score - 10) / 2); }
function signed(n)               { return n >= 0 ? `+${n}` : `${n}`; }

function abilityMod(data, ab)    { return mod(abilityScore(data, ab)); }

function skillTotal(data, skillKey) {
  const ab   = SKILL_ABILITY[skillKey];
  const base = abilityMod(data, ab);
  const prof = data?.skills?.[skillKey] ?? 0;
  const pb   = profBonus(data);
  return base + (prof === 1 ? pb : prof === 2 ? pb * 2 : 0);
}

function saveTotal(data, ab) {
  const base = abilityMod(data, ab);
  const prof = data?.savingThrows?.[ab] ? profBonus(data) : 0;
  return base + prof;
}

function spellcastingMod(data) {
  const ab = data?.spellcastingAbility;
  if (!ab) return null;
  return abilityMod(data, ab);
}

// ─── Populate all static inputs from Firebase data ────────────────────────

let _populating = false;
export function isPopulating() { return _populating; }

export function populateSheet(data) {
  _populating = true;
  try { _populate(data); } finally { _populating = false; }   // rimasta accesa, nessun campo si salverebbe più
}

// Il campo mostra già quel valore? (uscirne senza toccarlo non deve scrivere)
export function isFieldSaved(data, path, shown, value) {
  const cur = getNestedValue(data, path);
  return shown === String(cur ?? '') || (value !== '' && value === cur);
}

function _populate(data) {
  const d = data || {};

  // Fill all [data-path] inputs / textareas / selects — mai sul campo che si sta
  // editando ora, altrimenti un update Firebase non correlato (es. avatar
  // caricato dal master) cancellerebbe quello che si sta scrivendo.
  document.querySelectorAll('#view-character [data-path]').forEach(el => {
    if (el === document.activeElement) return;
    const path  = el.dataset.path;
    const value = getNestedValue(d, path);
    el.value = value ?? '';
  });

  // Aggiorna il ritratto solo se l'avatar è cambiato
  const portraitEl = document.querySelector('#view-character .portrait');
  if (portraitEl) {
    const src = safeImageUrl(d.avatarFull);
    if (portraitEl.dataset.avatarSrc !== (src || '')) {
      portraitEl.dataset.avatarSrc = src || '';
      portraitEl.innerHTML = src
        ? `<img src="${src}" class="portrait-img" alt="Ritratto">`
        : '<span>ritratto<br>1:1</span>';
    }
  }

  updateComputedValues(data);
  renderSaveChecks(d.savingThrows);
  renderSkillProfs(d.skills);
}

// ─── Update only computed/derived display elements ─────────────────────────

export function updateComputedValues(data) {
  const d = data || {};

  // Ability modifiers
  ABILITIES.forEach(ab => {
    const el = document.getElementById(`mod-${ab}`);
    if (el) el.textContent = signed(abilityMod(d, ab));
  });

  // Saving throws
  ABILITIES.forEach(ab => {
    const el = document.getElementById(`save-${ab}`);
    if (el) el.textContent = signed(saveTotal(d, ab));
  });

  // Skills
  Object.keys(SKILL_ABILITY).forEach(sk => {
    const el = document.getElementById(`skill-${sk}`);
    if (el) el.textContent = signed(skillTotal(d, sk));
  });

  // Passive perception
  const pp = document.getElementById('passive-perception');
  if (pp) pp.textContent = String(10 + skillTotal(d, 'perception'));

  // Campi vuoti: in grigio quanto valgono da regole (CA senza armatura, iniziativa = Destrezza, competenza dal livello)
  const hint = (path, v) => { const el = document.querySelector(`#view-character [data-path="${path}"]`); if (el) el.placeholder = v; };
  hint('armorClass', String(unarmoredAc(d)));
  hint('initiativeMod', signed(abilityMod(d, 'dex')));
  hint('proficiencyBonus', String(proficiencyAt(d.level)));
  const die = document.getElementById('f-hitDiceType');
  if (die && !d.hitDiceType && die !== document.activeElement) die.value = hitDie(d.class) ?? '';

  // Spell stats
  const castMod  = spellcastingMod(d);
  const extraMod = d.spellBonusModifier ?? 0;
  const dcEl     = document.getElementById('spell-save-dc');
  const abEl     = document.getElementById('spell-attack-bonus');
  if (dcEl) dcEl.textContent = castMod !== null ? String(8 + profBonus(d) + castMod + extraMod) : '—';
  if (abEl) abEl.textContent = castMod !== null ? signed(profBonus(d) + castMod + extraMod)     : '—';

  // Testata scheda: sottotitolo + barra XP
  const subEl = document.getElementById('sheet-sub');
  if (subEl) subEl.textContent = sheetSubtitle(d);
  const lvlEl  = document.getElementById('sheet-level-label');
  const fillEl = document.getElementById('sheet-xp-fill');
  const xpEl   = document.getElementById('sheet-xp-text');
  const level  = d.level ?? 1;
  if (lvlEl) lvlEl.textContent = `Liv ${level}`;
  if (fillEl && xpEl) {
    const xp = currentXp(d);
    const prog = xpProgress(level, xp);
    fillEl.style.transform = `scaleX(${prog.pct})`;
    xpEl.textContent = prog.max
      ? `${xp.toLocaleString('it')} xp · liv. max`
      : `${xp.toLocaleString('it')} / ${prog.hi.toLocaleString('it')} xp`;
    // Anello XP intorno al ritratto: --xp 0..1; oro pieno e pulsante quando il livello è pronto
    const frame = document.querySelector('#view-character .pframe');
    if (frame) {
      const ready = isLevelUpReady(d);
      frame.style.setProperty('--xp', String(ready ? 1 : prog.pct));
      frame.classList.toggle('lvlup', ready);
    }
  }
}

// Fascia vitale: la vita ATTUALE e l'ispirazione sono del combattente (non della scheda): si
// mostrano, in sola lettura, solo in sessione; si cambiano in combattimento (danno/cura, stella).
// Fuori sessione (scheda aperta dalla libreria della home) restano nascoste. Non lancia mai.
export function updateVitals(combatant, { inSession = false } = {}) {
  const show = !!(inSession && combatant && typeof combatant === 'object');
  const $ = (id) => document.getElementById(id);
  $('sheet-hp-current')?.classList.toggle('hidden', !show);
  $('sheet-hp-of')?.classList.toggle('hidden', !show);
  $('sheet-hp-bar')?.classList.toggle('hidden', !show);
  const insp = $('sheet-insp-wrap');
  insp?.classList.toggle('hidden', !show);
  insp?.classList.toggle('on', show && combatant.inspiration === true);
  if (!show) return;
  const cur = Math.max(0, num(combatant.hpCurrent));
  const max = Math.max(0, num(combatant.hpMax));
  const el = $('sheet-hp-current');
  if (el) el.textContent = String(cur);
  const fill = $('sheet-hp-bar')?.querySelector('i');
  if (fill) fill.style.width = `${max > 0 ? Math.min(100, (cur / max) * 100) : 0}%`;
}

// Contesto XP: UN SOLO XP corrente per scheda e combattimento. In sessione è quello assegnato
// dal master (sessions/{code}/xp/{combatantId}); fuori sessione quello salvato sulla scheda.
// Lo imposta src/views/sheet.js a ogni snapshot di sessione.
let _xpCtx = { inSession: false, sessionXp: undefined, mode: 'xp', granted: false };
export function setXpContext(ctx) { _xpCtx = { ..._xpCtx, ...ctx }; }
export function getEffectiveXp(d) { return currentXp(d); }
function currentXp(d) { return effectiveXp({ inSession: _xpCtx.inSession, sessionXp: _xpCtx.sessionXp, sheetXp: d?.xp }); }
export function isLevelUpReady(d) {
  return levelUpReady({ level: d?.level ?? 1, xp: currentXp(d), mode: _xpCtx.mode, granted: _xpCtx.granted });
}

// ─── Death saves ────────────────────────────────────────────────────────────

// enabled: in sessione si toccano solo a 0 PF; note: 'Stabile', 'Morto', o perché sono spenti
export function renderDeathSaves(deathSaves, { enabled = true, note = '' } = {}) {
  for (const type of ['successes', 'failures']) {
    const count = num(deathSaves?.[type]);
    document.querySelectorAll(`#view-character .death-pip[data-type="${type}"]`).forEach((btn, i) => {
      btn.classList.toggle('filled', i < count);
      btn.setAttribute('aria-pressed', String(i < count));
      btn.disabled = !enabled;
    });
  }
  const el = document.getElementById('death-note');
  if (el) el.textContent = note;
}

// ─── Saving throw checkmarks ────────────────────────────────────────────────

export function renderSaveChecks(savingThrows) {
  document.querySelectorAll('.save-check').forEach(btn => {
    const ab      = btn.dataset.ability;
    const active  = !!(savingThrows?.[ab]);
    btn.dataset.level = active ? '1' : '0';
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}

// ─── Skill proficiency icons ────────────────────────────────────────────────

export function renderSkillProfs(skills) {
  document.querySelectorAll('.skill-prof').forEach(btn => {
    const level = skills?.[btn.dataset.skill] ?? 0;
    btn.dataset.level = level;
    btn.classList.toggle('active',     level >= 1);
    btn.classList.toggle('expertise',  level === 2);
    btn.setAttribute('aria-pressed', String(level >= 1));
    const name = btn.closest('.skill-row')?.querySelector('.sk-name')?.textContent;
    if (name) btn.setAttribute('aria-label', skillPipLabel(name, level));
  });
}

// ─── Attacks ────────────────────────────────────────────────────────────────

export function renderAttacks(attacks, data, onRemove) {
  const container = document.getElementById('attacks-list');
  if (!container) return;
  const entries = Object.entries(attacks || {});
  if (entries.length === 0) {
    container.innerHTML = '<p class="empty-hint">Nessun attacco configurato.</p>';
    return;
  }
  container.innerHTML = entries.map(([id, atk]) => {
    const nums = attackNumbers(atk, data);
    const atkBonus = attr(nums.hit || '—');
    const dmgStr   = attr(nums.dmg || '—');
    const meta = [
      atk.damageType,
      atk.ability === 'manual' ? 'manuale' : ABILITY_LABELS[atk.ability],
      atk.proficient ? 'competenza' : null,
    ].filter(Boolean).map(attr).join(' · ');
    return `
      <div class="atk-row" data-id="${id}">
        <div><b>${attr(atk.name)}</b>${meta ? `<br><span class="t-mono">${meta}</span>` : ''}${atk.notes ? `<br><small class="atk-notes">${attr(atk.notes)}</small>` : ''}</div>
        <span class="atk-pill">${atkBonus} colpire</span>
        <span class="atk-pill">${dmgStr}</span>
        <button class="btn btn--ghost btn--sm btn--icon" data-action="remove-attack" data-id="${id}" aria-label="Rimuovi">${icon('close', { size: 16 })}</button>
      </div>`;
  }).join('');

  container.onclick = (e) => {
    const btn = e.target.closest('[data-action="remove-attack"]');
    if (btn) onRemove(btn.dataset.id);
  };
}

// ─── Spell Slots ─────────────────────────────────────────────────────────────

export function renderSpellSlots(slots, onSetUsed, onSetMax) {
  const container = document.getElementById('spell-slots-list');
  if (!container) return;
  const focusSnap = captureFocusState(container);
  // I rombi sono <button> ricreati a ogni snapshot: si ricorda quale aveva il focus (livello, posizione)
  const fd = document.activeElement?.closest?.('.dia');
  const dia = fd && container.contains(fd)
    ? { lvl: fd.dataset.slotLevel, i: [...fd.parentElement.children].indexOf(fd) } : null;
  // Un rombo per slot: pieno = libero (clic → usato), vuoto = usato (clic → recuperato); come nel
  // popover del dock. Il massimo per livello resta un campo accanto.
  container.innerHTML = SPELL_LEVELS.map(lvl => {
    const s    = slots?.[lvl] || {};
    const max  = Math.min(9, Math.max(0, Math.floor(num(s.max))));
    const used = Math.min(max, Math.max(0, Math.floor(num(s.used))));
    const free = Math.max(0, max - used);
    const dias = Array.from({ length: max }, (_, i) =>
      `<button type="button" class="dia ${i < free ? 'free' : 'used'}" data-slot-level="${lvl}" aria-label="${i < free ? 'Usa uno slot' : 'Recupera uno slot'} di livello ${ROMAN[lvl - 1]}"></button>`).join('');
    return `
      <div class="slot-row${max === 0 ? ' is-zero' : ''}" data-level="${lvl}" data-used="${used}">
        <span class="slot-lv">Livello ${ROMAN[lvl - 1]}</span>
        <span class="slot-dias">${dias}</span>
        <span class="slot-count">${max > 0 ? `${free} su ${max}` : ''}</span>
        <input type="number" class="slot-max-input" data-level="${lvl}" min="0" max="9" value="${max}" title="Slot massimi" aria-label="Slot massimi di livello ${ROMAN[lvl - 1]}">
      </div>`;
  }).join('');
  restoreFocusState(container, focusSnap);
  if (dia) container.querySelector(`.slot-row[data-level="${dia.lvl}"] .slot-dias`)?.children[dia.i]?.focus();

  container.onclick = (e) => {
    const dia = e.target.closest('.dia');
    if (!dia) return;
    const lvl  = dia.dataset.slotLevel;
    const row  = container.querySelector(`.slot-row[data-level="${lvl}"]`);
    const used = parseInt(row.dataset.used) || 0;
    const max  = parseInt(row.querySelector('.slot-max-input').value) || 0;
    onSetUsed(lvl, Math.max(0, Math.min(max, dia.classList.contains('free') ? used + 1 : used - 1)));
  };

  container.querySelectorAll('.slot-max-input').forEach(input => {
    input.addEventListener('change', () => {
      const val = Math.max(0, Math.min(9, parseInt(input.value) || 0));
      input.value = val;
      onSetMax(input.dataset.level, val);
    });
  });
}

// Nome di un incantesimo: bottone-link al libro se il libro lo riconosce, testo altrimenti
// (anche finché il JSON non è caricato: spellKeyLookup risponde null).
function spellNameHtml(name, key) {
  return key
    ? `<button type="button" class="spell-link" data-spell-key="${attr(key)}">${attr(name)}</button>`
    : attr(name);
}
function openSpellFrom(e) {
  const link = e.target.closest('[data-spell-key]');
  if (!link) return false;
  document.dispatchEvent(new CustomEvent('dnd:open-spell', { detail: { key: link.dataset.spellKey, from: 'sheet' } }));
  return true;
}

// Il JSON degli incantesimi serve solo a chi vede la scheda (body.sheet-only): in combattimento la scheda
// nascosta si ridisegna a ogni snapshot ma non deve scaricarlo. All'apertura precarica sheet.js.
const preloadIfVisible = () => { if (document.body.classList.contains('sheet-only')) preloadSpellData(); };

// ─── Cantrips ────────────────────────────────────────────────────────────────

export function renderCantrips(cantrips, onRemove) {
  const container = document.getElementById('cantrips-list');
  if (!container) return;
  const entries = Object.entries(cantrips || {});
  preloadIfVisible();
  const keyOf = spellKeyLookup({ cantrips });
  if (entries.length === 0) {
    container.innerHTML = '<p class="empty-hint">Nessun trucchetto.</p>';
    return;
  }
  container.innerHTML = entries.map(([id, name]) => `
    <div class="spell-row">
      <span class="nm">${spellNameHtml(name, keyOf(0, id))}</span>
      <span class="lv">truc</span>
      <button class="btn btn--ghost btn--sm btn--icon" data-action="remove-cantrip" data-id="${id}" aria-label="Rimuovi">${icon('close', { size: 16 })}</button>
    </div>`).join('');

  container.onclick = (e) => {
    if (openSpellFrom(e)) return;
    const btn = e.target.closest('[data-action="remove-cantrip"]');
    if (btn) onRemove(btn.dataset.id);
  };
}

// ─── Spells by level ─────────────────────────────────────────────────────────

export function renderSpellsByLevel(spells, onRemove, onTogglePrepared, onAddSpell) {
  const container = document.getElementById('spells-by-level');
  if (!container) return;
  const focusSnap = captureFocusState(container);   // il form "Aggiungi" si ricrea a ogni snapshot della scheda
  const edits = captureEdits(container, '[data-spell-input]');
  preloadIfVisible();
  const keyOf = spellKeyLookup({ spells });
  container.innerHTML = SPELL_LEVELS.map(lvl => {
    const levelSpells = spells?.[lvl] || {};
    const entries = Object.entries(levelSpells);
    const spellItems = entries.length === 0
      ? '<p class="empty-hint">Nessun incantesimo.</p>'
      : entries.map(([id, sp]) => `
          <div class="spell-row">
            <button class="prep ${sp.prepared ? 'on' : ''}" data-action="toggle-prepared" data-level="${lvl}" data-id="${id}" aria-pressed="${!!sp.prepared}" title="${sp.prepared ? 'Preparato' : 'Non preparato'}"></button>
            <span class="nm">${spellNameHtml(sp.name, keyOf(lvl, id))}</span>
            <button class="btn btn--ghost btn--sm btn--icon" data-action="remove-spell" data-level="${lvl}" data-id="${id}" aria-label="Rimuovi">${icon('close', { size: 16 })}</button>
          </div>`).join('');
    return `
      <div class="spell-level-block">
        <span class="t-label">Livello ${ROMAN[lvl - 1]}</span>
        <div class="spell-level-entries" id="spell-level-${lvl}">${spellItems}</div>
        <form class="add-form-inline" data-spell-level="${lvl}" novalidate>
          <input class="input" type="text" data-spell-input="${lvl}" placeholder="Nome incantesimo" maxlength="60">
          <button type="submit" class="btn btn--sm">+ Aggiungi</button>
        </form>
      </div>`;
  }).join('');

  container.onclick = (e) => {
    if (openSpellFrom(e)) return;
    const toggle = e.target.closest('[data-action="toggle-prepared"]');
    if (toggle) { onTogglePrepared(toggle.dataset.level, toggle.dataset.id); return; }
    const remove = e.target.closest('[data-action="remove-spell"]');
    if (remove) { onRemove(remove.dataset.level, remove.dataset.id); return; }
  };

  container.querySelectorAll('form[data-spell-level]').forEach(form => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = form.querySelector('input[type="text"]');
      const name = input?.value.trim();
      if (name) { onAddSpell(form.dataset.spellLevel, name); input.value = ''; }
    });
  });
  restoreEdits(container, edits);
  restoreFocusState(container, focusSnap);
}

// Comando "nella barra": riconosciuto dal catalogo → segno in sola lettura; altrimenti bottone a interruttore
function barControl(action, id, name, known, bar) {
  if (known) return `<span class="bar-mark" title="Nella barra azioni" aria-label="Nella barra azioni">${icon('check', { size: 14 })}</span>`;
  const on = !!validBar(bar);
  return `<button class="btn btn--ghost btn--sm btn--icon bar-btn" data-action="${action}" data-id="${id}" aria-pressed="${on}" aria-label="Nella barra azioni: ${attr(name)}" title="Nella barra azioni">${icon('star', { size: 16 })}</button>`;
}

// ─── Inventory ───────────────────────────────────────────────────────────────

export function renderInventory(inventory, editingId, callbacks = {}) {
  const container = document.getElementById('inventory-list');
  if (!container) return;
  const entries = Object.entries(inventory || {});
  if (entries.length === 0) {
    container.innerHTML = '<p class="empty-hint">Inventario vuoto.</p>';
    return;
  }

  const focusSnap = captureFocusState(container);
  const edits = captureEdits(container, '.editing .input');
  container.innerHTML = entries.map(([id, item]) => {
    if (id === editingId) {
      return `
        <div class="inv-row inventory-entry editing" data-id="${id}">
          <div class="edit-fields">
            <input class="input edit-name" type="text" value="${attr(item.name)}" placeholder="Nome">
            <input class="input edit-notes" type="text" value="${attr(item.notes || '')}" placeholder="Note (opz.)">
          </div>
          <input class="input edit-qty" type="number" inputmode="numeric" value="${num(item.quantity, 1)}" min="0" aria-label="Quantità">
          <span class="inv-actions">
            <button class="btn btn--sm btn--icon" data-action="save-item" data-id="${id}" title="Salva" aria-label="Salva">${icon('check', { size: 16 })}</button>
            <button class="btn btn--ghost btn--sm btn--icon" data-action="cancel-item" data-id="${id}" title="Annulla" aria-label="Annulla">${icon('close', { size: 16 })}</button>
          </span>
        </div>`;
    }

    return `
      <div class="inv-row inventory-entry" data-id="${id}">
        <div>
          <span class="item-name">${attr(item.name)}</span>
          ${item.notes ? `<small>${attr(item.notes)}</small>` : ''}
        </div>
        <span class="qty" data-action="edit-qty" data-id="${id}" title="Modifica quantità">${num(item.quantity, 1)}</span>
        <span class="inv-actions">
          ${barControl('bar-item', id, item.name, !!findItem(item.name), item.bar)}
          <button class="btn btn--ghost btn--sm btn--icon" data-action="edit-item" data-id="${id}" aria-label="Modifica" title="Modifica">${icon('edit', { size: 16 })}</button>
          <button class="btn btn--ghost btn--sm btn--icon" data-action="remove-item" data-id="${id}" aria-label="Rimuovi">${icon('close', { size: 16 })}</button>
        </span>
      </div>`;
  }).join('');
  restoreEdits(container, edits);
  restoreFocusState(container, focusSnap);

  if (!container._bound) {
    container._bound = true;
    container.addEventListener('click', (e) => {
      const target = e.target.closest('[data-action]');
      if (!target) return;
      const action = target.dataset.action;
      const id = target.dataset.id;

      if (action === 'remove-item') {
        callbacks.onRemove?.(id);
      } else if (action === 'edit-item' || action === 'edit-qty') {
        callbacks.onEdit?.(id);
        container.querySelector(`.editing .${action === 'edit-qty' ? 'edit-qty' : 'edit-name'}`)?.select();
      } else if (action === 'bar-item') {
        callbacks.onBar?.(id);
      } else if (action === 'cancel-item') {
        callbacks.onCancel?.();
      } else if (action === 'save-item') {
        const row = target.closest('.inventory-entry');
        const name = row.querySelector('.edit-name').value.trim();
        const quantity = row.querySelector('.edit-qty').value;   // 0 = finito, ma resta nello zaino
        const notes = row.querySelector('.edit-notes').value.trim();
        callbacks.onSave?.(id, { name, quantity, notes });
      }
    });
    // Riga in modifica: Invio salva, Esc annulla
    container.addEventListener('keydown', (e) => {
      const row = e.target.closest('.inventory-entry.editing');
      const press = (action) => { e.preventDefault(); e.stopPropagation(); row.querySelector(`[data-action="${action}"]`).click(); };
      if (!row || e.isComposing) return;
      if (e.key === 'Enter' && e.target.matches('input')) press('save-item');
      else if (e.key === 'Escape') press('cancel-item');
    });
  }
}

// ─── Death save interaction ───────────────────────────────────────────────────

export function bindDeathSaves(onSet) {
  document.querySelectorAll('.death-pip').forEach(btn => {
    if (btn._sheetBound) return;
    btn._sheetBound = true;
    btn.addEventListener('click', () => {
      const type  = btn.dataset.type;
      const index = parseInt(btn.dataset.index);
      const filled = btn.classList.contains('filled');
      onSet(type, filled ? index : index + 1);
    });
  });
}

// ─── Risorse (Ira, Punti concentrazione…): quante ne restano, − e +, quando tornano ───────────────────

export function renderResources(stats, level, { onStep, onEdit, onRemove } = {}) {
  const box = document.getElementById('resources-list');
  if (!box) return;
  const rows = Object.entries(stats || {}).filter(([, s]) => s && typeof s === 'object');
  const focused = document.activeElement?.closest?.('#resources-list [data-res]');
  const back = focused ? `[data-res="${CSS.escape(focused.dataset.res)}"][data-id="${CSS.escape(focused.dataset.id)}"]` : null;
  const btn = (id, act, label, body, cls = 'btn--ghost', off = false) =>
    `<button type="button" class="btn ${cls} btn--sm btn--icon" data-res="${act}" data-id="${attr(id)}" aria-label="${attr(label)}" title="${attr(label)}"${off ? ' disabled' : ''}>${body}</button>`;
  box.innerHTML = rows.length ? rows.map(([id, s]) => {
    const { left, max } = statUses(s), name = String(s.label ?? '');
    const count = left == null ? attr(s.value ?? '') : max ? `${left}<small>/${max}</small>` : String(left);
    return `<div class="res-row">
      <div class="res-name"><b>${attr(name)}</b>${left == null ? '' : `<small>${REST_LABELS[restRule(s, level)]}</small>`}</div>
      <span class="res-count">
        ${left == null ? '' : btn(id, 'less', `Usa: ${name}`, icon('minus', { size: 16 }), '', left <= 0)}
        <b aria-live="polite">${count}</b>
        ${left == null ? '' : btn(id, 'more', `Restituisci: ${name}`, icon('plus', { size: 16 }), '', max != null && left >= max)}
      </span>
      <span class="res-acts">${btn(id, 'edit', `Modifica: ${name}`, icon('edit', { size: 16 }))}${btn(id, 'remove', `Rimuovi: ${name}`, icon('close', { size: 16 }))}</span>
    </div>`;
  }).join('') : '<p class="empty-hint">Nessuna risorsa. Aggiungi quelle che si consumano: Ira, Punti concentrazione, Incanalare divinità…</p>';
  if (back) box.querySelector(back)?.focus();
  box.onclick = (e) => {
    const b = e.target.closest('[data-res]');
    if (!b) return;
    const { res, id } = b.dataset;
    if (res === 'less') onStep?.(id, -1);
    else if (res === 'more') onStep?.(id, +1);
    else if (res === 'edit') onEdit?.(id);
    else onRemove?.(id);
  };
}

// ─── Class Features ──────────────────────────────────────────────────────────

export function renderClassFeatures(classFeatures, onRemoveFeature, onEditFeature, onBar) {
  const container = document.getElementById('class-features-list');
  if (!container) return;

  const featureEntries = Object.entries(classFeatures || {});
  let html = featureEntries.length ? '' : '<p class="empty-hint">Nessuna capacità di classe.</p>';

  const card = ([id, f]) => `
    <details class="class-feature-card" data-id="${id}">
      <summary class="class-feature-summary">
        <span class="class-feature-name">${attr(f.name)}</span>
        ${num(f.level) ? `<span class="class-feature-level-badge">Lv.${num(f.level)}</span>` : ''}
        <div class="class-feature-actions">
          ${barControl('bar-feature', id, f.name, !!findFeature(f.name), f.bar)}
          <button class="btn btn--ghost btn--sm btn--icon" data-action="remove-feature" data-id="${id}" aria-label="Rimuovi">${icon('close', { size: 16 })}</button>
        </div>
      </summary>
      <div class="class-feature-body">
        <input class="input cf-name-input" type="text" data-id="${id}" value="${attr(f.name)}" placeholder="Nome">
        <textarea class="input cf-desc-input" data-id="${id}" rows="4" placeholder="Descrizione">${attr(f.description ?? '')}</textarea>
        <button class="btn btn--sm cf-save-btn" data-id="${id}">Salva</button>
      </div>
    </details>`;

  const isReaction = ([, f]) => featureCost(f) === 'reaction';
  html += featureEntries.filter(e => !isReaction(e)).map(card).join('');
  const reactions = featureEntries.filter(isReaction).map(card).join('');

  const callbacks = { onRemoveFeature, onEditFeature, onBar };
  _fillFeatures(container, html, callbacks);
  _fillFeatures(document.getElementById('reactions-list'),
    reactions || '<p class="empty-hint">Nessuna reazione.</p>', callbacks);
}

function _fillFeatures(container, html, { onRemoveFeature, onEditFeature, onBar }) {
  if (!container) return;
  const focusSnap = captureFocusState(container);
  const edits = captureEdits(container, '.cf-name-input, .cf-desc-input');   // aperte e scritte a metà restano com'erano
  container.innerHTML = html;
  restoreEdits(container, edits);
  restoreFocusState(container, focusSnap);

  if (!container._bound) {
    container._bound = true;
    container.addEventListener('click', (e) => {
      const removeFeature = e.target.closest('[data-action="remove-feature"]');
      if (removeFeature) { onRemoveFeature?.(removeFeature.dataset.id); return; }
      const barBtn = e.target.closest('[data-action="bar-feature"]');
      if (barBtn) { e.preventDefault(); onBar?.(barBtn.dataset.id); return; }   // dentro <summary>: niente apri/chiudi
      const saveBtn = e.target.closest('.cf-save-btn');
      if (saveBtn) {
        const card = saveBtn.closest('.class-feature-card');
        const name = card?.querySelector('.cf-name-input'), desc = card?.querySelector('.cf-desc-input');
        for (const f of [name, desc]) if (f) f.defaultValue = f.value;   // salvato: d'ora in poi vale quello del database
        onEditFeature?.(saveBtn.dataset.id, name?.value.trim() ?? '', desc?.value.trim() ?? '');
        return;
      }
    });
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function getNestedValue(obj, path) {
  return path.split('/').reduce((acc, key) => acc?.[key], obj);
}
