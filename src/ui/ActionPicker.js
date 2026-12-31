// Selettore dell'azione dichiarata (combobox fatto a mano al posto del <datalist> nativo).
//
// Un solo pannello `#action-picker` appeso a <body> (position: fixed), ancorato all'input che lo ha
// aperto: la card propria (`card:<combatantId>`, ricostruita a ogni snapshot) o la finestra del dock
// (`dock`). L'input resta un campo di testo libero; il pannello propone le voci della scheda
// (attacchi, trucchetti, incantesimi) e non si apre mai al solo focus.
//
//   attach(input, { key, isLinked, onPick })  collega (o scollega) un input; va richiamata a ogni ridisegno
//   reattach(key, newInput)                    dopo un rebuild della card: stesso pannello, nuovo input
//   openKey()  refresh()  close()
//
// Invarianti: mousedown sul pannello e sulla freccia fa preventDefault (l'input non perde il focus, quindi
// nessun blur che salva a metà); il clic fuori usa composedPath (il bersaglio può essere già stato ricostruito);
// il listener di sessione non apre né chiude nulla da solo (solo `reattach` dopo il rebuild della card).

import { state } from '../utils/state.js';
import { icon } from './icons.js';
import { actionOptions, matchAction, pickerGroups, slotChoices, ROMAN } from '../logic/actionLink.js';
import { SCHOOLS } from '../logic/spellBook.js';
import { allSpells, preloadSpellData, spellKeyLookup } from '../utils/spellData.js';
import { visibleBand, onViewportChange } from '../utils/viewport.js';

const PLACEHOLDER = 'Scegli dalla scheda o scrivi…';
const LIST_ID = 'action-picker-list';
const MIN_W = 260, MAX_W = 640, MAX_H = 320, FLIP_BELOW = 220, GAP = 4, EDGE = 8;

let _panel = null;
let _list = null;
// Pannello aperto: { input, cfg, key, typed, activeKey, items:[{opt, row}] } oppure null
let _open = null;
let _raf = 0;

const inPath = (e, el) => !!el && e.composedPath().includes(el);
const optKey = (o) => `${o.kind}:${o.id}`;

// ─── Collegamento di un input ────────────────────────────────────────────────

// cfg: { key: 'dock' | 'card:<id>', isLinked: () => bool, onPick: (nome, input) => void }
export function attach(input, cfg) {
  if (!input) return;
  input._ap = cfg;
  const linked = !!cfg?.isLinked?.();
  if (input._apPh === undefined) input._apPh = input.getAttribute('placeholder') ?? '';
  const toggle = _toggleOf(input);
  if (linked) {
    input.setAttribute('placeholder', PLACEHOLDER);
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', LIST_ID);
    input.setAttribute('aria-expanded', _open?.input === input ? 'true' : 'false');
  } else {
    if (input._apPh) input.setAttribute('placeholder', input._apPh); else input.removeAttribute('placeholder');
    ['role', 'aria-autocomplete', 'aria-controls', 'aria-expanded', 'aria-activedescendant'].forEach(a => input.removeAttribute(a));
    if (_open?.input === input) close();
  }
  if (toggle) {
    toggle.hidden = !linked;
    if (!toggle.firstChild) toggle.innerHTML = icon('chevron', { size: 16 });   // icona fissa, nessun dato
  }
  if (!input._apBound) {
    input._apBound = true;
    input.addEventListener('input', () => _onInput(input));
    input.addEventListener('keydown', (e) => _onKey(input, e));
    if (toggle && !toggle._apBound) {
      toggle._apBound = true;
      toggle.addEventListener('mousedown', (e) => e.preventDefault());   // non sposta il focus dall'input
      toggle.addEventListener('click', () => {
        if (_open?.input === input) { close(); return; }
        if (document.activeElement !== input) input.focus();
        _show(input, { typed: false });
      });
    }
  }
}

function _toggleOf(input) {
  const wrap = input.parentElement;
  return wrap?.classList.contains('ap-wrap') ? wrap.querySelector('.ap-toggle') : null;
}

const _linked = (input) => !!input?._ap?.isLinked?.();

// ─── Eventi dell'input ───────────────────────────────────────────────────────

function _onInput(input) {
  if (!_linked(input)) return;
  if (_open?.input === input) { _open.typed = true; _open.activeKey = null; _render(); }
  else _show(input, { typed: true });
}

function _onKey(input, e) {
  if (!_linked(input)) return;
  const isOpen = _open?.input === input;
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (!isOpen) _show(input, { typed: false });
    else _move(1);
  } else if (e.key === 'ArrowUp') {
    if (!isOpen) return;
    e.preventDefault();
    _move(-1);
  } else if (e.key === 'Enter') {
    const it = isOpen && _open.items.find(x => optKey(x.opt) === _open.activeKey);
    if (!it) return;   // niente voce attiva: comportamento di sempre (es. blur sulla card)
    e.preventDefault();
    e.stopImmediatePropagation();
    _pick(it.opt);
  } else if (e.key === 'Escape') {
    if (!isOpen) return;   // chiuso: Esc fa quel che faceva prima
    e.preventDefault();
    e.stopPropagation();
    close();
  } else if (e.key === 'Tab') {
    if (isOpen) close();   // chiude senza scegliere, il focus prosegue
  }
}

function _move(dir) {
  const items = _open?.items;
  if (!items?.length) return;
  const cur = items.findIndex(x => optKey(x.opt) === _open.activeKey);
  const next = cur < 0 ? (dir > 0 ? 0 : items.length - 1) : (cur + dir + items.length) % items.length;
  _setActive(optKey(items[next].opt), true);
}

// ─── Pannello ────────────────────────────────────────────────────────────────

function _ensurePanel() {
  if (_panel) return;
  _panel = document.createElement('div');
  _panel.id = 'action-picker';
  _panel.hidden = true;
  _list = document.createElement('div');
  _list.id = LIST_ID;
  _list.setAttribute('role', 'listbox');
  _list.setAttribute('aria-label', 'Voci della scheda');
  _panel.append(_list);
  document.body.append(_panel);
  // L'input non deve perdere il focus: un blur salverebbe a metà il testo della card
  _panel.addEventListener('mousedown', (e) => e.preventDefault());
  _panel.addEventListener('click', (e) => {
    const row = e.target.closest?.('.ap-row[data-k]');
    if (!row || !_open) return;
    const it = _open.items.find(x => optKey(x.opt) === row.dataset.k);
    if (it) _pick(it.opt);
  });
  _panel.addEventListener('mousemove', (e) => {
    const row = e.target.closest?.('.ap-row[data-k]');
    if (row && _open && row.dataset.k !== _open.activeKey) _setActive(row.dataset.k, false);
  });
  // Clic fuori: composedPath, mai e.target.closest (il bersaglio può essere già stato ricostruito)
  document.addEventListener('pointerdown', (e) => {
    if (!_open) return;
    if (inPath(e, _panel) || inPath(e, _open.input) || inPath(e, _toggleOf(_open.input))) return;
    close();
  }, true);
  window.addEventListener('resize', _schedule);
  onViewportChange(_schedule);   // tastiera del telefono che si apre o si chiude
  window.addEventListener('scroll', (e) => { if (_open && !inPath(e, _panel)) _schedule(); }, true);
  document.addEventListener('dnd:spells-loaded', () => { if (_open) _render(); });
}

function _show(input, { typed }) {
  if (!_linked(input)) return;
  _ensurePanel();
  preloadSpellData();
  const opts = actionOptions(state.sheetData);
  const cur = matchAction(input.value, opts);
  _open = { input, cfg: input._ap, key: input._ap.key, typed, activeKey: cur ? optKey(cur) : null, items: [] };
  input.setAttribute('aria-expanded', 'true');
  _toggleOf(input)?.setAttribute('aria-expanded', 'true');
  _panel.hidden = false;
  _panel.classList.remove('ap-in');
  void _panel.offsetWidth;   // riavvia l'animazione d'apertura
  _panel.classList.add('ap-in');
  _render();
  if (_open.activeKey) _scrollActive();
}

export function close() {
  if (!_open) return;
  const { input } = _open;
  _open = null;
  if (_panel) { _panel.hidden = true; _list.textContent = ''; }
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
  _toggleOf(input)?.setAttribute('aria-expanded', 'false');
}

export const openKey = () => _open?.key ?? null;

// La scheda è cambiata: se il pannello è aperto lo si ridisegna (o lo si chiude se non vale più)
export function refresh() {
  if (!_open) return;
  if (!_open.input.isConnected || !_linked(_open.input)) { close(); return; }
  _render();
}

// Dopo il rebuild della card: stesso pannello, stesso filtro, stessa voce attiva, nuovo input
export function reattach(key, newInput) {
  if (!_open || _open.key !== key) return;
  if (!newInput || !newInput.isConnected || !_linked(newInput)) { close(); return; }
  const old = _open.input;
  if (old !== newInput) {
    old.removeAttribute('aria-expanded');
    _open.input = newInput;
    _open.cfg = newInput._ap;
  }
  newInput.setAttribute('aria-expanded', 'true');
  if (_open.activeKey) newInput.setAttribute('aria-activedescendant', _rowId(_open.activeKey));
  _toggleOf(newInput)?.setAttribute('aria-expanded', 'true');
  _position();   // il contenuto non cambia: nessun ridisegno, nessuno sfarfallio
}

function _rowId(k) {
  return 'ap-opt-' + k.replace(/[^A-Za-z0-9_-]/g, '_');
}

function _pick(opt) {
  if (!_open) return;
  const { input, cfg } = _open;
  close();
  cfg?.onPick?.(opt.name, input);
}

// ─── Disegno ─────────────────────────────────────────────────────────────────

function _setActive(k, scroll) {
  if (!_open) return;
  _open.activeKey = k;
  for (const { opt, row } of _open.items) {
    const on = optKey(opt) === k;
    row.classList.toggle('active', on);
    if (on) _open.input.setAttribute('aria-activedescendant', row.id);
  }
  if (scroll) _scrollActive();
}

function _scrollActive() {
  const it = _open?.items.find(x => optKey(x.opt) === _open.activeKey);
  it?.row.scrollIntoView({ block: 'nearest' });
}

// Dati del libro per l'icona della scuola: chiave del libro → scuola
function _schoolOf(opt, lookup, byKey) {
  const k = lookup(opt.level, opt.id);
  return k ? byKey.get(k)?.school ?? null : null;
}

function _freeSlots(level) {
  const slots = state.sheetData?.spellSlots;
  const free = slotChoices(slots, level).reduce((n, c) => n + c.free, 0);
  let max = 0;
  for (let lv = Math.max(1, level); lv <= 9; lv++) max += Math.max(0, Math.floor(Number(slots?.[lv]?.max) || 0));
  return { free, max };
}

function _metaText(opt) {
  if (opt.kind === 'attack') return [opt.hit, opt.dmg].filter(Boolean).join(' · ');
  if (opt.kind === 'cantrip') return 'a volontà';
  // Al giocatore serve sapere se ha uno slot di QUEL livello, o quale più alto dovrà usare
  const choices = slotChoices(state.sheetData?.spellSlots, opt.level);
  if (!choices.length) return 'nessuno slot';
  const own = choices.find(c => c.level === opt.level);
  if (own) return own.free === 1 ? '1 libero' : `${own.free} liberi`;
  return `solo slot ${choices.map(c => ROMAN[c.level - 1]).join(', ')}`;
}

function _nameNode(name, match) {
  const span = document.createElement('span');
  span.className = 'ap-name';
  if (!match) { span.textContent = name; return span; }
  span.append(name.slice(0, match[0]));
  const m = document.createElement('mark');
  m.className = 'ap-mark';
  m.textContent = name.slice(match[0], match[1]);
  span.append(m, name.slice(match[1]));
  return span;
}

function _render() {
  if (!_open) return;
  const { input } = _open;
  const opts = actionOptions(state.sheetData);
  const text = input.value;
  const cur = matchAction(text, opts);
  // Aperto con la freccia: mostra tutto finché il testo è vuoto o coincide con una voce; filtra solo dopo aver digitato
  const filter = _open.typed || (!!text.trim() && !cur);
  const groups = pickerGroups(opts, text, { filter });

  const all = allSpells();
  const byKey = new Map((all || []).map(r => [r.key, r]));
  const lookup = spellKeyLookup(state.sheetData);

  const frag = document.createDocumentFragment();
  const items = [];
  for (const g of groups) {
    const grp = document.createElement('div');
    grp.className = 'ap-group';
    grp.setAttribute('role', 'group');
    grp.setAttribute('aria-label', g.title);
    const head = document.createElement('div');
    head.className = 'ap-head t-label';
    head.setAttribute('aria-hidden', 'true');
    head.textContent = g.title;
    grp.append(head);
    for (const { opt, match } of g.items) {
      const k = optKey(opt);
      const row = document.createElement('div');
      row.className = 'ap-row';
      row.id = _rowId(k);
      row.dataset.k = k;
      row.setAttribute('role', 'option');
      const isCur = cur === opt;
      row.setAttribute('aria-selected', isCur ? 'true' : 'false');

      const ico = document.createElement('span');
      ico.className = 'ap-ico';
      if (opt.kind === 'attack') {
        ico.innerHTML = icon('sword', { size: 18 });
      } else {
        const school = all ? _schoolOf(opt, lookup, byKey) : null;
        const sc = school && SCHOOLS[school];
        ico.innerHTML = icon(sc ? 'sch-' + school : 'spellbook', { size: 18 });
        if (sc) ico.style.setProperty('--school', sc.color);
        else ico.classList.add('neutral');
      }
      const meta = document.createElement('span');
      meta.className = 'ap-meta';
      meta.textContent = _metaText(opt);
      const chk = document.createElement('span');
      chk.className = 'ap-check';
      if (isCur) chk.innerHTML = icon('check', { size: 14 });

      if (opt.kind === 'spell' && _freeSlots(opt.level).free === 0) row.classList.add('ap-dim');   // ancora selezionabile
      row.append(ico, _nameNode(opt.name, match), meta, chk);
      grp.append(row);
      items.push({ opt, row });
    }
    frag.append(grp);
  }
  if (!items.length) {
    const none = document.createElement('div');
    none.className = 'ap-empty';
    none.textContent = `Nessuna voce della scheda: resterà «${text.trim()}» come testo libero`;
    frag.append(none);
  }
  const scrollTop = _panel.scrollTop;
  _list.textContent = '';
  _list.append(frag);
  _panel.scrollTop = scrollTop;
  _open.items = items;
  if (_open.activeKey && !items.some(x => optKey(x.opt) === _open.activeKey)) _open.activeKey = null;
  if (_open.activeKey) _setActive(_open.activeKey, false); else input.removeAttribute('aria-activedescendant');
  _position();
}

// ─── Posizione ───────────────────────────────────────────────────────────────

function _schedule() {
  if (!_open || _raf) return;
  _raf = requestAnimationFrame(() => { _raf = 0; _position(); });
}

function _position() {
  if (!_open) return;
  const input = _open.input;
  const r = input.getBoundingClientRect();
  // Input sparito o fuori vista (finestra chiusa, card scorsa via): niente pannello orfano
  const seen = visibleBand();   // con la tastiera aperta "sotto il campo" finisce dove cominciano i tasti
  if (!input.isConnected || !input.getClientRects().length || r.bottom < 0 || r.top > seen.full) { close(); return; }
  const vw = document.documentElement.clientWidth;
  const narrow = vw <= 480;
  const width = narrow ? vw - 2 * EDGE : Math.min(MAX_W, Math.max(MIN_W, r.width));
  const left = narrow ? EDGE : Math.max(EDGE, Math.min(r.left, vw - width - EDGE));
  const below = seen.bottom - r.bottom - EDGE - GAP;
  const above = r.top - seen.top - EDGE - GAP;
  const up = below < FLIP_BELOW && above > below;
  const s = _panel.style;
  s.left = `${left}px`;
  s.width = `${width}px`;
  s.maxHeight = `${Math.max(120, Math.min(MAX_H, up ? above : below))}px`;
  if (up) { s.top = 'auto'; s.bottom = `${seen.full - r.top + GAP}px`; }
  else { s.bottom = 'auto'; s.top = `${r.bottom + GAP}px`; }
  _panel.classList.toggle('ap-up', up);
}
