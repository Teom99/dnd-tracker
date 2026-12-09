// Riquadri dei messaggi effimeri: uno per mittente, nodi riusati tra un render e l'altro.
import { splitVisible } from '../logic/whispers.js';
import { inkFor } from '../logic/dice.js';
import { icon } from './icons.js';

let _stack = null;
const _boxes = new Map();   // fromUid -> { el, ids:Set }
let _expanded = false;
let _last = null;           // ultimo render, per rifarlo al cambio di larghezza
let _mq = null;

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

function stack() {
  if (_stack && _stack.isConnected) return _stack;
  _stack = el('div'); _stack.id = 'whisper-stack';
  _stack.setAttribute('role', 'status'); _stack.setAttribute('aria-live', 'polite');
  document.body.append(_stack);
  if (!_mq && window.matchMedia) {
    _mq = window.matchMedia('(max-width: 760px)');
    _mq.addEventListener('change', () => { if (_last) render(_last.groups, _last.opts); });
  }
  return _stack;
}

function makeBox(g) {
  const box = el('div', 'wh-box'); box.dataset.from = g.fromUid;
  const head = el('div', 'wh-head');
  head.append(el('span', 'wh-name'));
  const x = el('button', 'wh-x'); x.type = 'button'; x.innerHTML = icon('close', { size: 14 });
  head.append(x);
  box.append(head, el('div', 'wh-list'));
  const reply = el('button', 'btn btn--ghost wh-reply', 'Rispondi'); reply.type = 'button';
  box.append(reply);
  return box;
}

export function render(groups, opts = {}) {
  _last = { groups, opts };
  const st = stack();
  const max = opts.max ?? (window.matchMedia && window.matchMedia('(max-width: 760px)').matches ? 1 : 3);
  const { shown, hidden } = splitVisible(groups, max);
  const shownSet = new Set(shown.map(g => g.fromUid));
  const live = new Set(groups.map(g => g.fromUid));
  for (const [uid, b] of _boxes) if (!live.has(uid)) { b.el.remove(); _boxes.delete(uid); }

  groups.forEach((g, i) => {
    let b = _boxes.get(g.fromUid);
    const isNew = !b;
    if (isNew) { b = { el: makeBox(g), ids: new Set() }; _boxes.set(g.fromUid, b); }
    const box = b.el;
    const name = opts.nameOf ? opts.nameOf(g.fromUid, g.items[0]?.fromName) : (g.items[0]?.fromName || 'Qualcuno');
    box.querySelector('.wh-name').textContent = name;
    const x = box.querySelector('.wh-x');
    x.setAttribute('aria-label', `Chiudi i messaggi di ${name}`); x.title = `Chiudi i messaggi di ${name}`;
    x.onclick = () => opts.onClose && opts.onClose(g);
    box.querySelector('.wh-reply').onclick = () => opts.onReply && opts.onReply(g);
    const color = opts.colorOf ? opts.colorOf(g.fromUid) : null;
    if (color) { box.style.setProperty('--wh-color', color); box.style.setProperty('--wh-ink', inkFor(color)); box.dataset.colored = ''; }
    else { box.style.removeProperty('--wh-color'); box.style.removeProperty('--wh-ink'); delete box.dataset.colored; }

    const list = box.querySelector('.wh-list');
    const want = new Set(g.items.map(m => m.id));
    for (const n of [...list.children]) if (!want.has(n.dataset.id)) n.remove();
    g.items.forEach(m => {
      if (b.ids.has(m.id)) return;
      const msg = el('div', 'wh-msg'); msg.dataset.id = m.id;
      if (m.replyTo) msg.append(el('div', 'wh-quote', `In risposta a: ${m.replyTo}`));
      msg.append(el('div', 'wh-text', m.text));
      list.append(msg);
      if (!isNew) { box.classList.add('wh-flash'); clearTimeout(b.t); b.t = setTimeout(() => box.classList.remove('wh-flash'), 700); }
    });
    b.ids = want;
    box.hidden = !(_expanded || shownSet.has(g.fromUid));
    if (st.children[i] !== box) st.insertBefore(box, st.children[i] || null);
  });

  let more = st.querySelector('.wh-more');
  const n = hidden.reduce((s, g) => s + g.items.length, 0);
  if (!n) { more?.remove(); _expanded = false; st.removeAttribute('data-expanded'); return; }
  if (!more) {
    more = el('button', 'wh-more'); more.type = 'button';
    more.onclick = () => { _expanded = !_expanded; _expanded ? st.setAttribute('data-expanded', '') : st.removeAttribute('data-expanded'); if (_last) render(_last.groups, _last.opts); };
  }
  more.textContent = _expanded ? 'Mostra meno' : (n === 1 ? '+ 1 altro messaggio' : `+ altri ${n} messaggi`);
  st.append(more);
}

export function closeGroupNow(fromUid) {
  const b = _boxes.get(fromUid);
  if (b) { b.el.remove(); _boxes.delete(fromUid); }
}

export function clear() {
  _stack?.remove(); _stack = null; _boxes.clear(); _expanded = false; _last = null;
}
