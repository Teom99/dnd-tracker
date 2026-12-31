// Barra azioni a icone del giocatore (stile BG3): ritratto, segnalini del turno, slot, gruppi di
// riquadri da buildBar, comandi di servizio. Un solo riquadro descrittivo #ab-tip su <body>.
// La barra non ha campi di testo: il rebuild via innerHTML conserva solo il focus da tastiera.
import { icon } from './icons.js';
import { dockXp, dockFrame, hpBarInner } from './UI.js';
import { attr, num } from '../utils/sanitize.js';
import { ROMAN } from '../logic/actionLink.js';
import { SCHOOLS } from '../logic/spellBook.js';
import { actionIconSvg, actionIconExists, preloadActionIcons } from '../utils/actionIcons.js';
import { preloadSpellData } from '../utils/spellData.js';

export const TABS = [
  { id: 'all', label: 'Tutto', icon: 'menu', groups: null },
  { id: 'base', label: 'Azioni base', icon: 'footprints', groups: ['base'] },
  { id: 'weapons', label: 'Armi e classe', icon: 'sword', groups: ['weapons', 'class'] },
  { id: 'reactions', label: 'Reazioni', icon: 'shield', groups: ['reactions'] },
  { id: 'spells', label: 'Incantesimi', icon: 'spellbook', groups: ['spells'] },
  { id: 'items', label: 'Oggetti', icon: 'potion', groups: ['items'] },
];
// Barra del master per una creatura (gruppi di buildMonsterBar)
export const MONSTER_TABS = [
  TABS[0], TABS[1],
  { id: 'attacks', label: 'Attacchi', icon: 'sword', groups: ['attacks', 'other'] },
  { id: 'reactions', label: 'Bonus e reazioni', icon: 'shield', groups: ['bonus', 'reactions', 'legendary'] },
];
const TAB_OF = Object.fromEntries([...TABS, ...MONSTER_TABS].flatMap(t => (t.groups || []).map(g => [g, t.id])));
const COST_LABEL = { action: 'Azione', bonus: 'Azione bonus', reaction: 'Reazione' };
const FALLBACK = { base: 'sword', weapon: 'sword', spell: 'scroll', item: 'potion', feature: 'star' };
const TIP_DELAY = 60, LONG_PRESS = 400;
// Il riquadro si raggiunge col mouse: tempo per arrivarci dall'icona, e per attraversare quelle in mezzo senza cambiarlo
const TIP_LEAVE = 300, TIP_SWITCH = 200;

let _items = new Map();     // data-key → Item dell'ultimo render
let _cbs = {};
let _lastHtml = '';
let _bound = null;          // contenitore con i listener già legati
let _preloaded = false;
let _tipKey = null, _tipTimer = 0, _hideTimer = 0, _press = null, _swallowClick = false;
let _used = null;   // riquadro appena usato: finché il puntatore non va altrove la sua descrizione non torna, o coprirebbe la finestra aperta
let _rebuilding = false;   // il nostro innerHTML toglie il riquadro col focus: quel focusout non chiude il riquadro

const tipEl = () => document.getElementById('ab-tip');

function colorOf(c) {
  if (typeof c === 'string' && c.startsWith('school:')) return SCHOOLS[c.slice(7)]?.color ?? 'var(--c-text)';
  return { gold: 'var(--c-gold)', pc: 'var(--c-pc)' }[c] || 'var(--c-text)';
}

function cell(it) {
  const name = actionIconExists(it.icon) || it.icon.startsWith('sch-') ? it.icon : (FALLBACK[it.kind] || 'star');
  const svg = actionIconSvg(name) || icon(FALLBACK[it.kind] || 'star', { size: 32 });
  const fb = it.initials || name !== it.icon;
  return `<button type="button" class="ab-ic${it.off ? ' off' : ''}${fb ? ' fb' : ''}" data-key="${attr(it.key)}" style="color:${colorOf(it.color)}" aria-label="${attr(it.name)}${it.off ? ` (${attr(it.offReason || 'non disponibile')})` : ''}" aria-describedby="ab-tip">${svg}`
    + (it.cost ? `<i class="ab-cost ab-cost--${it.cost}"></i>` : '')
    + (it.level > 0 ? `<span class="ab-lv">${ROMAN[it.level - 1]}</span>` : '')
    + (it.uses != null ? `<span class="ab-n">${num(it.uses)}</span>` : '')
    + (it.initials ? `<span class="ab-ini">${attr(it.initials)}</span>` : '')
    + '</button>';
}

function pips(turn, attacksMax) {
  const t = turn || { action: 'full', attacksLeft: 1, bonus: true, reaction: true };
  const one = (which, used, label, extra = '') => {
    const state = used ? 'usata' : 'disponibile';
    return `<button type="button" class="ab-pip ab-pip--${which}${used ? ' used' : ''}" data-turn="${which}" aria-pressed="${used}" aria-label="${label}: ${state}" data-tip="${label}: ${state} (clic per cambiare)"><i></i>${extra}</button>`;
  };
  return `<div class="ab-pips">`
    + one('action', t.action === 'spent', 'Azione', t.action === 'partial' ? `<small>${t.attacksLeft} di ${Math.max(num(attacksMax), t.attacksLeft + 1)}</small>` : '')
    + one('bonus', !t.bonus, 'Azione bonus')
    + one('reaction', !t.reaction, 'Reazione')
    + `</div>`;
}

function slotRows(slots) {
  const rows = [];
  for (let lv = 1; lv <= 9; lv++) {
    const max = Math.max(0, Math.floor(num(slots?.[lv]?.max)));
    if (!max) continue;
    const free = max - Math.min(max, Math.max(0, Math.floor(num(slots[lv].used))));
    rows.push(`<div class="ab-slot" data-tip="Slot di livello ${lv}: ${free} su ${max}"><span>${ROMAN[lv - 1]}</span>${Array.from({ length: max }, (_, k) => `<button type="button" class="ab-dia${k < free ? ' full' : ''}" data-slot="${lv}-${k}" aria-label="${k < free ? 'Usa' : 'Recupera'} uno slot di livello ${lv}"></button>`).join('')}</div>`);
  }
  return rows.length ? `<div class="ab-slots">${rows.join('')}</div>` : '';
}

// cls: ab-svc--desk solo su schermo largo, ab-svc--phone solo su telefono (dove Condizioni, Scheda, Note e Libro stanno in "Altro")
const svc = (action, ic, label, { id = '', cls = '', size = 20 } = {}) =>
  `<button type="button" class="btn btn--ghost btn--icon ab-svc ${cls}" ${id ? `id="${id}" ` : ''}data-action="${action}" aria-label="${label}" data-tip="${label}">${icon(ic, { size })}</button>`;

function markup(groups, turn, o) {
  const c = o.combatant;
  const tabs = o.monsterKey ? MONSTER_TABS : TABS;
  const tab = tabs.some(t => t.id === o.tab) ? o.tab : 'all';
  const head = c ? `<div class="ab-portrait">${dockFrame(c, dockXp(c, o.progressionData))}
      <div class="hpbar hpbar--ally ab-hp">${hpBarInner(c)}</div>
      <span class="ab-hpn">${num(c.hpCurrent)} / ${num(c.hpMax)}${num(c.tempHp) > 0 ? ` <b>+${num(c.tempHp)}</b>` : ''}</span></div>` : '';
  return `<div class="ab" data-tab="${tab}">${head}
    <div class="ab-res">${pips(turn, o.attacksMax)}${slotRows(o.slots)}</div>
    <div class="ab-tabs" role="toolbar" aria-label="Filtra le azioni">${tabs.map(t => {
      const dis = t.groups && !groups.some(g => t.groups.includes(g.id));
      return `<button type="button" class="ab-tab" data-tab="${t.id}" aria-pressed="${t.id === tab}" aria-label="${t.label}" data-tip="${t.label}"${dis ? ' disabled' : ''}>${icon(t.icon, { size: 20 })}</button>`;
    }).join('')}</div>
    <div class="ab-groups">${groups.map(g => `<div class="ab-group" data-tabid="${TAB_OF[g.id] || 'all'}">
      <span class="ab-gl">${attr(g.label)}</span><div class="ab-grid">${g.items.map(cell).join('')}</div></div>`).join('')}</div>
    <div class="ab-service">
      <div class="ab-svc-grid">
        ${o.isActive ? svc('dock-attack', 'sword', 'Attacca') + svc('dock-heal', 'heal', 'Cura') : ''}
        ${svc('dock-conditions', 'condition', 'Condizioni', { cls: 'ab-svc--desk' })}${o.monsterKey
          ? `<button type="button" class="btn btn--ghost btn--icon ab-svc" data-action="view-stat-block" data-monster-key="${attr(o.monsterKey)}" aria-label="Scheda mostro" data-tip="Scheda mostro">${icon('monster', { size: 20 })}</button>`
          : svc('dock-sheet', 'scroll', 'Scheda', { cls: 'ab-svc--desk' })}
        ${svc('ab-dice', 'd20', 'Dadi', { id: 'btn-ab-dice' })}${svc('dock-notes', 'edit', 'Note', { id: 'btn-ab-notes', cls: 'ab-svc--desk' })}
        ${svc('dock-spellbook', 'spellbook', 'Libro degli incantesimi', { cls: 'ab-svc--big ab-svc--desk', size: 60 })}
        ${svc('dock-more', 'plus', 'Altro', { cls: 'ab-svc--phone' })}
      </div>
      ${o.isActive ? `<button type="button" class="btn btn--primary ab-end" data-action="dock-end-turn">Fine turno</button>` : ''}
    </div>
  </div>`;
}

// ─── Riquadro descrittivo ────────────────────────────────────────────────────
export function hideTip() {
  clearTimeout(_tipTimer);
  clearTimeout(_hideTimer);
  _tipKey = null;
  const t = tipEl();
  if (t) t.hidden = true;
}

function _cellFor(key, root) {
  return [...(root || document).querySelectorAll('.ab-ic[data-key]')].find(b => b.dataset.key === key) || null;
}

const tipText = () => tipEl()?.querySelector('p');

// Fa scorrere il testo del riquadro; false se ci sta tutto
function scrollTip(dy) {
  const p = !tipEl()?.hidden && tipText();
  if (!p || p.scrollHeight <= p.clientHeight) return false;
  p.scrollTop += dy;
  return true;
}

function openBook(it) {
  hideTip();
  document.dispatchEvent(new CustomEvent('dnd:open-spell', { detail: { key: it.spellKey, from: 'combat' } }));
}

function showTip(btn) {
  // un timer può reggere un riquadro staccato da un ridisegno: si ritrova quello nuovo con la stessa chiave
  if (btn && !btn.isConnected) btn = _cellFor(btn.dataset.key, _bound);
  const t = tipEl();
  if (t && btn?.dataset.tip) {   // comandi e segnalini: solo il nome, subito (il title del browser tarda un secondo)
    _tipKey = null;
    t.textContent = btn.dataset.tip;
    t.classList.add('ab-tip--plain');
    t.hidden = false;
    place(btn);
    return;
  }
  const it = _items.get(btn?.dataset.key);
  if (!t || !it) return;
  const scroll = _tipKey === it.key ? tipText()?.scrollTop ?? 0 : 0;   // ridisegno dello stesso riquadro: la lettura resta dov'era
  _tipKey = it.key;
  t.classList.remove('ab-tip--plain');
  const tip = it.tip || {};
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; n.textContent = text; return n; };
  t.replaceChildren();
  t.append(el('h4', '', tip.title || it.name));
  const ty = el('div', 'ab-tip-ty', tip.type || '');
  if (it.cost) ty.prepend(el('i', `ab-cost ab-cost--${it.cost}`, ''));
  t.append(ty);
  if (tip.big) t.append(el('div', 'ab-tip-big', tip.big));
  if (tip.row) t.append(el('div', 'ab-tip-row', tip.row));
  if (tip.text) t.append(el('p', '', tip.text));
  const foot = [it.cost ? `Costo: ${COST_LABEL[it.cost]}` : null, it.uses != null ? `Rimasti: ${num(it.uses)}` : null].filter(Boolean);
  if (foot.length || it.off) {
    const f = el('div', 'ab-tip-foot', '');
    foot.forEach(s => f.append(el('span', '', s)));
    if (it.off) f.append(el('span', 'ab-tip-off', it.offReason || 'Non disponibile ora'));
    t.append(f);
  }
  if (it.spellKey) {
    const b = el('button', 'btn btn--ghost btn--sm ab-tip-book', '');
    b.type = 'button';
    b.title = 'Apri la pagina dell\'incantesimo (Maiusc+Invio dalla barra)';
    b.innerHTML = icon('spellbook', { size: 16 });
    b.append(' Apri nel libro');
    b.addEventListener('click', () => openBook(it));
    t.append(b);
  }
  t.hidden = false;
  if (tipText()) tipText().scrollTop = scroll;
  place(btn);
}

function place(btn) {
  const t = tipEl();
  if (!t || t.hidden || !btn) return;
  const r = btn.getBoundingClientRect();
  const w = t.offsetWidth, h = t.offsetHeight;
  t.style.left = Math.round(Math.min(innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2))) + 'px';
  const above = r.top - h - 10;
  t.style.top = Math.round(above >= 8 ? above : Math.max(8, Math.min(r.bottom + 10, innerHeight - h - 8))) + 'px';
}

// ─── Eventi (legati una volta al contenitore) ────────────────────────────────
function bind(container) {
  if (_bound === container) return;
  _bound = container;
  const cellOf = (e) => e.target.closest?.('.ab-ic[data-key]');
  const hoverOf = (e) => e.target.closest?.('.ab-ic[data-key], [data-tip]');
  container.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const b = hoverOf(e);
    if (!b) return;
    if (_used && b.dataset.key === _used) return;
    _used = null;
    clearTimeout(_tipTimer);
    clearTimeout(_hideTimer);
    if (b.dataset.key && b.dataset.key === _tipKey) return;
    _tipTimer = setTimeout(() => showTip(b), _tipKey ? TIP_SWITCH : TIP_DELAY);
  });
  container.addEventListener('pointerout', (e) => {
    if (e.pointerType === 'touch') return;
    const b = hoverOf(e);
    if (!b || b.contains(e.relatedTarget)) return;
    if (b.dataset.key && document.activeElement === b && b.matches(':focus-visible')) return;   // con la tastiera resta, finché resta il fuoco
    if (!_tipKey) { hideTip(); return; }
    clearTimeout(_tipTimer);
    clearTimeout(_hideTimer);
    _hideTimer = setTimeout(hideTip, TIP_LEAVE);
  });
  container.addEventListener('pointerleave', () => { _used = null; });
  // Sopra il riquadro resta aperto; uscendone si chiude (col tocco lo chiude un tocco altrove)
  const t = tipEl();
  t?.addEventListener('pointerenter', () => { clearTimeout(_tipTimer); clearTimeout(_hideTimer); });
  t?.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'touch') return;
    clearTimeout(_hideTimer);
    _hideTimer = setTimeout(hideTip, TIP_LEAVE);
  });
  t?.addEventListener('mousedown', (e) => e.preventDefault());   // l'icona non perde il focus: il suo focusout chiuderebbe il riquadro prima del clic
  // Rotella sull'icona: scorre il riquadro senza doverci andare sopra
  container.addEventListener('wheel', (e) => {
    if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || cellOf(e)?.dataset.key !== _tipKey || !_tipKey) return;
    if (scrollTip(e.deltaY * (e.deltaMode === 1 ? 16 : 1))) e.preventDefault();
  }, { passive: false });
  container.addEventListener('keydown', (e) => {
    const key = cellOf(e)?.dataset.key;
    if (!key) return;
    const it = _items.get(key);
    if (e.key === 'Enter' && e.shiftKey && it?.spellKey) { e.preventDefault(); openBook(it); }
    else if (key === _tipKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && scrollTip(e.key === 'ArrowDown' ? 40 : -40)) e.preventDefault();
  });
  container.addEventListener('focusin', (e) => {
    if (_rebuilding) return;
    const b = cellOf(e);
    if (b && b.matches(':focus-visible')) showTip(b);
  });
  container.addEventListener('focusout', (e) => {
    if (_rebuilding) return;
    if (hoverOf(e)?.dataset.tip || !container.contains(e.relatedTarget)) hideTip();
  });
  // Tocco prolungato (400 ms) = riquadro; tocco breve = clic
  container.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    const b = cellOf(e);
    if (!b) return;
    _swallowClick = false;
    hideTip();   // un tocco nuovo chiude il riquadro aperto da quello di prima, o coprirebbe la finestra che si apre
    _press = { x: e.clientX, y: e.clientY, timer: setTimeout(() => { _swallowClick = true; showTip(b); }, LONG_PRESS) };
  });
  const endPress = () => { if (_press) clearTimeout(_press.timer); _press = null; };
  container.addEventListener('pointermove', (e) => {
    if (_press && Math.hypot(e.clientX - _press.x, e.clientY - _press.y) > 8) endPress();
  });
  container.addEventListener('pointerup', endPress);
  container.addEventListener('pointercancel', endPress);
  container.addEventListener('contextmenu', (e) => { if (cellOf(e)) e.preventDefault(); });
  // Premere altrove chiude il riquadro o l'etichetta (aperti col tocco prolungato, o col mouse rimasto fermo sulla barra)
  document.addEventListener('pointerdown', (e) => {
    if (!e.composedPath().some(n => n.matches?.('.ab-ic, #ab-tip'))) hideTip();
  });
  container.addEventListener('click', (e) => {
    const path = e.composedPath();
    const hit = (sel) => path.find(n => n.matches?.(sel));
    const b = hit('.ab-ic[data-key]');
    if (b) {
      if (_swallowClick) { _swallowClick = false; return; }
      const it = _items.get(b.dataset.key);
      hideTip();
      _used = b.dataset.key;
      if (it) _cbs.onActivate?.(it);
      return;
    }
    if (hit('[data-tip]')) hideTip();
    const pip = hit('[data-turn]');
    if (pip) { _cbs.onToggleTurn?.(pip.dataset.turn); return; }
    const dia = hit('[data-slot]');   // pieno = libero → si usa; vuoto → si recupera
    if (dia) { _cbs.onSlot?.(parseInt(dia.dataset.slot), dia.classList.contains('full') ? 1 : -1); return; }
    const tab = hit('.ab-tab[data-tab]');
    if (tab) _cbs.onTab?.(tab.dataset.tab);
  });
}

// Selettore del controllo col focus, per ritrovarlo dopo il rebuild
function focusSelector(container) {
  const a = document.activeElement;
  if (!a || !container.contains(a)) return null;
  for (const k of ['key', 'turn', 'slot', 'tab', 'action']) {
    if (a.dataset?.[k] != null) return [k, a.dataset[k], a.matches(':focus-visible')];
  }
  return null;
}

/**
 * groups: buildBar(...); turn: readTurn(...).
 * o: { onActivate(item), onToggleTurn(which), onSlot(livello, delta), tab, onTab(tab), combatant, progressionData, slots, attacksMax, isActive,
 *      monsterKey (barra del master: linguette dei gruppi del mostro e "Scheda mostro" al posto di Scheda) }
 */
export function render(container, groups, turn, o = {}) {
  if (!container) return;
  if (!_preloaded) { _preloaded = true; preloadActionIcons(); preloadSpellData(); }
  bind(container);
  _cbs = o;
  _items = new Map(groups.flatMap(g => g.items.map(it => [it.key, it])));
  const html = markup(groups, turn, o);
  if (html === _lastHtml && container.firstElementChild) {
    if (_tipKey && !_items.has(_tipKey)) hideTip();
    return;
  }
  const keep = focusSelector(container);
  const tipKey = _tipKey;
  // azioni e slot scorrono di lato: a ogni colpo ricevuto la barra si ridisegna, e tornavano all'inizio
  const was = container.querySelector('.ab')?.dataset.tab;
  const side = ['.ab-res', '.ab-groups'].map(s => [s, container.querySelector(s)?.scrollLeft || 0]);
  _rebuilding = true;
  try {
    container.innerHTML = html;
    _lastHtml = html;
    const tab = container.querySelector('.ab')?.dataset.tab;
    for (const [s, x] of side) if (x && (tab === was || s === '.ab-res')) { const el = container.querySelector(s); if (el) el.scrollLeft = x; }
    if (keep) {
      const [k, v, visible] = keep;
      // solo i bottoni: anche la radice .ab ha data-tab
      const el = [...container.querySelectorAll(`button[data-${k}]`)].find(n => n.dataset[k] === v);
      if (el) el.focus({ preventScroll: true, focusVisible: visible });
    }
  } finally {
    _rebuilding = false;
  }
  // il riquadro aperto resta, ancorato al riquadro nuovo con la stessa chiave
  if (tipKey) {
    const b = _cellFor(tipKey, container);
    if (b) showTip(b); else hideTip();
  } else if (tipEl()) {
    tipEl().hidden = true;   // nome di un comando: il suo bottone non c'è più
  }
}

// La barra non è più in vista (spenta, master, scheda non collegata): via contenuto e riquadro
export function clear(container) {
  hideTip();
  _lastHtml = '';
  _items = new Map();
  if (container) container.replaceChildren();
}
