// Barra azioni (#action-bar, statica in index.html, fuori da #my-dock): risorse del turno, slot, riquadri.
// Il dock si ricostruisce a ogni snapshot, la barra no: si riscrive solo se la firma del modello cambia,
// conservando lo scroll della fila e il focus. Nessuna scrittura dal listener: solo i clic scrivono.
import { state } from '../utils/state.js';
import { attr } from '../utils/sanitize.js';
import { icon } from './icons.js';
import { withPreservedFocus } from '../utils/domPreserve.js';
import { sheetMatchesCombatant } from '../logic/sheetView.js';
import { playerTiles, monsterTiles, barModel, barSignature, filterTiles, COSTS } from '../logic/actionBar.js';
import { ROMAN } from '../logic/actionLink.js';
import { legacyMonsterKey } from '../logic/bestiary.js';
import { monsterByKey, monsterKeys } from '../utils/monsterData.js';
import { allSpells, spellKeyLookup, preloadSpellData } from '../utils/spellData.js';
import * as CombatChrome from './CombatChrome.js';

const FOLD_KEY = 'dnd-bar-collapsed';
const COST_LABEL = { action: 'Azione', bonus: 'Azione bonus', reaction: 'Reazione' };
const TABS = [['all', 'Tutto'], ['attacks', 'Attacchi'], ['spells', 'Incantesimi'], ['common', 'Comuni']];
const KIND_ICON = { attack: 'sword', cantrip: 'spellbook', spell: 'spellbook', common: 'footprints', monster: 'monster' };
// Forme diverse oltre al colore: cerchio, triangolo, stella
const SHAPES = {
  action:   '<circle cx="12" cy="12" r="9"/>',
  bonus:    '<polygon points="12,3 22,20 2,20"/>',
  reaction: '<polygon points="12.0,2.5 14.5,9.1 21.5,9.4 16.0,13.8 17.9,20.6 12.0,16.7 6.1,20.6 8.0,13.8 2.5,9.4 9.5,9.1"/>',
};
const shape = (cost, size) => `<svg class="shp" viewBox="0 0 24 24" width="${size}" height="${size}" stroke-linejoin="round" aria-hidden="true">${SHAPES[cost]}</svg>`;

let _cb = {};
let _sig = null;
let _subject = null;

const folded = () => { try { return localStorage.getItem(FOLD_KEY) === '1'; } catch { return false; } };

// Le tre risorse; `extra` = attributi in più (il dock del telefono usa data-action)
export function resourcesHtml(economy, extra = 'data-bar-res') {   // extra: attributo di aggancio del clic
  return COSTS.map((c) => {
    const spent = economy?.[c] === true;
    const label = `${COST_LABEL[c]}: ${spent ? 'usata' : 'disponibile'}`;
    return `<button type="button" class="res${spent ? ' spent' : ''}" data-cost="${c}" ${extra} aria-pressed="${spent}" aria-label="${label}" title="${label}">${shape(c, 20)}</button>`;
  }).join('');
}

// Chi ha la barra: il proprio personaggio in piedi; il master solo la creatura selezionata in piedi
function _context() {
  const master = !!state.session?.isMaster;
  const id = master ? state.selectedDockId : state.myCombatantId;
  const raw = id ? state.snapshot?.combatants?.[id] : null;
  if (!raw || raw.hpCurrent === 0 || (master && raw.type !== 'creature')) return null;
  const c = { ...raw, id };
  if (master) {
    const key = legacyMonsterKey(c, monsterKeys());
    return { c, tiles: monsterTiles(key ? monsterByKey(key) : null), slots: null };
  }
  const linked = !!state.sheetData && sheetMatchesCombatant({ combatantCharId: c.charId, sheetCharId: state.myCurrentCharId });
  if (!linked) return { c, tiles: playerTiles(null), slots: null };
  preloadSpellData();
  const all = allSpells(), keyOf = spellKeyLookup(state.sheetData);
  const byKey = new Map((all || []).map(s => [s.key, s]));
  return { c, tiles: playerTiles(state.sheetData, (o) => byKey.get(keyOf(o.level, o.id))), slots: state.sheetData.spellSlots || {} };
}

function _html(m, c, isFolded) {
  const dias = m.slots.map(s => `<span class="bar-lv"><span class="bar-lv-n">${ROMAN[s.level - 1]}</span>${
    Array.from({ length: s.max }, (_, k) => `<button type="button" class="dia ${k < s.free ? 'free' : 'used'}" data-slot-level="${s.level}" aria-label="${k < s.free ? 'Usa uno slot' : 'Recupera uno slot'} di livello ${s.level}"></button>`).join('')
  }</span>`).join('');
  const tabs = TABS.map(([k, label]) => `<button type="button" class="bar-tab${m.tab === k ? ' on' : ''}" data-bar-tab="${k}" aria-pressed="${m.tab === k}">${label}</button>`).join('');
  const tiles = filterTiles(m.tiles, m.tab).map((t) => `<button type="button" class="tile${t.spent ? ' spent' : ''}${t.active ? ' active' : ''}" data-tile-name="${attr(t.name)}" data-cost="${t.cost ?? ''}" aria-pressed="${t.active}" title="${attr(t.detail ? `${t.name} — ${t.detail}` : t.name)}">
      ${icon(KIND_ICON[t.kind], { size: 20 })}<span class="tile-name">${attr(t.name)}</span>
      ${t.cost ? `<span class="tile-cost" data-cost="${t.cost}">${shape(t.cost, 12)}</span>` : (t.legendary ? '<span class="tile-lg">Leggendaria</span>' : '')}${t.level ? `<span class="tile-lv">${ROMAN[t.level - 1]}</span>` : ''}</button>`).join('');
  const fold = isFolded ? 'Apri la barra delle azioni' : 'Ripiega la barra delle azioni';
  return `<div class="bar-head">
      <div class="bar-res">${resourcesHtml(c.economy)}</div>
      <div class="bar-slots">${dias}</div>
      <div class="bar-tabs">${tabs}</div>
      <button type="button" class="btn btn--ghost btn--sm btn--icon bar-fold" data-bar-fold aria-expanded="${!isFolded}" aria-label="${fold}" title="${fold}">${icon('chevron', { size: 16 })}</button>
    </div>
    <div class="bar-tiles">${tiles}</div>`;
}

export function render() {
  const bar = document.getElementById('action-bar');
  if (!bar) return;
  const ctx = _context();
  if (!ctx) { bar.hidden = true; return; }
  bar.hidden = false;
  const isFolded = folded();
  bar.classList.toggle('is-collapsed', isFolded);
  const m = barModel({ tiles: ctx.tiles, economy: ctx.c.economy, spellSlots: ctx.slots, currentAction: ctx.c.currentAction, tab: state.ui.barTab });
  const sig = barSignature({ id: ctx.c.id, isFolded, ...m });
  if (sig === _sig) return;
  _sig = sig;
  withPreservedFocus(bar, () => {
    const left = _subject === ctx.c.id ? (bar.querySelector('.bar-tiles')?.scrollLeft ?? 0) : 0;
    _subject = ctx.c.id;
    bar.innerHTML = _html(m, ctx.c, isFolded);
    bar.querySelector('.bar-tiles').scrollLeft = left;
  });
}

export function reset() {
  _sig = null; _subject = null;
  const bar = document.getElementById('action-bar');
  if (bar) { bar.hidden = true; bar.innerHTML = ''; }
}

// onToggleEconomy(id, key), onSetAction(id, text), onToggleSlot(diaButton)
export function init(cb) {
  _cb = cb;
  document.getElementById('action-bar')?.addEventListener('click', (e) => {
    // composedPath: il clic può ridisegnare la barra prima che questo gestore giri
    const bar = e.currentTarget;
    const hit = (sel) => { for (const n of e.composedPath()) { if (n === bar) break; if (n.matches?.(sel)) return n; } return null; };
    const id = state.session?.isMaster ? state.selectedDockId : state.myCombatantId;
    let b;
    if ((b = hit('[data-bar-res]'))) { if (id) _cb.onToggleEconomy?.(id, b.dataset.cost); }
    else if ((b = hit('[data-slot-level]'))) _cb.onToggleSlot?.(b);
    else if ((b = hit('[data-bar-tab]'))) { CombatChrome.set({ barTab: b.dataset.barTab }); render(); }
    else if (hit('[data-bar-fold]')) { try { localStorage.setItem(FOLD_KEY, folded() ? '0' : '1'); } catch { /* storage non disponibile */ } render(); }
    else if ((b = hit('[data-tile-name]'))) {
      if (id) _cb.onSetAction?.(id, b.dataset.tileName);
      if (state.ui.barOpen) CombatChrome.set({ barOpen: false });   // telefono: dichiarata, il popover si chiude
    }
  });
}
