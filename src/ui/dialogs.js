// Fogli di dialogo "Manuale": al posto di confirm()/prompt() del browser (che non seguono il tema).
// Tutto è una Promise; un solo foglio alla volta (le chiamate successive aspettano in coda).
// Il testo passa SEMPRE da textContent: nomi di personaggi o creature non diventano HTML.
import { icon } from './icons.js';
import { holdInert } from '../utils/inertHold.js';

let _queue = Promise.resolve();
let _epoch = 0;          // closeAllSheets() lo incrementa: i fogli già in coda si risolvono a null senza aprirsi
let _current = null;     // finish() del foglio aperto, se c'è

// Chiude il foglio aperto e scarta quelli in coda (tutti risolti a null): serve quando la sessione finisce
// sotto un foglio ancora aperto (es. espulsione del giocatore mentre conferma un riposo).
export function closeAllSheets() {
  _epoch++;
  _current?.(null);
}

export function openSheet(opts) {
  const epoch = _epoch;
  const run = () => (epoch === _epoch ? _show(opts) : Promise.resolve(null));
  const p = _queue.then(run, run);
  _queue = p.catch(() => {});
  return p;
}

// Per ~300 ms dopo la chiusura un velo trasparente assorbe i clic: il secondo clic di un doppio clic sul
// bottone di conferma non deve arrivare all'elemento che sta sotto (una cella della griglia, un token…).
function _shield() {
  const s = document.createElement('div');
  s.className = 'sheet-dialog-shield';
  s.style.cssText = 'position:fixed;inset:0;z-index:95;background:transparent;';
  document.body.append(s);
  setTimeout(() => s.remove(), 300);
}

// ── Aiutante del fuoco (fogli e finestre a velo) ─────────────────────────────
// holdFocus(frame, {onEscape, initial}) → release(): porta il fuoco nella finestra, lo fa ciclare con Tab
// (senza i controlli disattivati), chiama onEscape con Esc, rende `inert` tutto il resto della pagina e a
// release() ripristina l'`inert` col conteggio condiviso (utils/inertHold.js: l'editor Trame e altri fogli restano), fuoco al precedente se c'è ancora.
// Con più finestre aperte risponde alla tastiera solo l'ultima.
const _holds = [];
const FOCUSABLE = 'input:not(:disabled):not([type=hidden]), button:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])';
const _focusables = (frame) => [...frame.querySelectorAll(FOCUSABLE)].filter(e => !e.closest('[hidden]'));

// Sempre raggiungibili: notifiche (con "Annulla" e regioni live), sussurri, palco dei dadi
const KEEP_REACHABLE = '.notification-stack, #whisper-stack, #dice-stage, #sr-announcer';

export function holdFocus(frame, { onEscape = null, initial = null } = {}) {
  const previous = document.activeElement;
  const mine = [];
  for (let n = frame; n && n !== document.body; n = n.parentElement) {
    for (const sib of n.parentElement.children) {
      if (sib !== n && !sib.matches(KEEP_REACHABLE)) mine.push(holdInert(sib));
    }
  }
  const hold = {};
  const onKey = (e) => {
    if (_holds.at(-1) !== hold) return;
    if (e.key === 'Escape') { if (onEscape) { e.stopPropagation(); onEscape(); } return; }
    if (e.key !== 'Tab') return;
    const f = _focusables(frame);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (!frame.contains(document.activeElement) || document.activeElement === frame) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  _holds.push(hold);
  document.addEventListener('keydown', onKey, true);
  if (!frame.contains(document.activeElement)) (initial ?? _focusables(frame)[0])?.focus();
  let released = false;
  return function release() {
    if (released) return;
    released = true;
    const i = _holds.indexOf(hold);
    if (i >= 0) _holds.splice(i, 1);
    document.removeEventListener('keydown', onKey, true);
    for (const r of mine) r();
    try { if (previous?.isConnected) previous.focus?.(); } catch { /* l'elemento può non esistere più */ }
  };
}

function _show({ title, text = '', rows = null, notes = null, field = null, content = null, buttons = [], cancelId = null }) {
  return new Promise((resolve) => {
    const uid = 'sd' + Math.random().toString(36).slice(2, 8);

    const veil = document.createElement('div');
    veil.className = 'veil sheet-dialog';
    const frame = document.createElement('div');
    frame.className = 'modal-frame sheet-dialog-frame';
    frame.setAttribute('role', 'dialog');
    frame.setAttribute('aria-modal', 'true');
    frame.setAttribute('aria-labelledby', uid + '-t');
    if (text) frame.setAttribute('aria-describedby', uid + '-d');

    const head = document.createElement('div');
    head.className = 'ds-heading';
    const h = document.createElement('span');
    h.id = uid + '-t';
    h.textContent = title;
    head.append(h);
    frame.append(head);

    if (text) {
      const p = document.createElement('p');
      p.className = 'sheet-dialog-text';
      p.id = uid + '-d';
      p.textContent = text;
      frame.append(p);
    }

    // Riepilogo etichetta → valore (es. anteprima dell'import) e avvisi: sempre textContent
    if (rows?.length) {
      const dl = document.createElement('dl');
      dl.className = 'sheet-dialog-rows';
      for (const r of rows) {
        const dt = document.createElement('dt'); dt.textContent = r.label;
        const dd = document.createElement('dd');
        if (r.before !== undefined && r.before !== r.value) {
          // Cambia: il valore attuale barrato sopra, il nuovo sotto
          dd.className = 'changed';
          const was = document.createElement('s'); was.className = 'was'; was.textContent = r.before;
          const now = document.createElement('span'); now.className = 'now'; now.textContent = r.value;
          dd.append(was, now);
        } else dd.textContent = r.value;
        dl.append(dt, dd);
      }
      frame.append(dl);
    }
    if (notes?.length) {
      const ul = document.createElement('ul');
      ul.className = 'sheet-dialog-notes';
      for (const n of notes) { const li = document.createElement('li'); li.textContent = n; ul.append(li); }
      frame.append(ul);
    }

    let input = null;
    if (field) {
      const wrap = document.createElement('div');
      wrap.className = 'field';
      const lab = document.createElement('label');
      lab.htmlFor = uid + '-f';
      lab.textContent = field.label ?? '';
      input = document.createElement('input');
      input.type = 'text';
      input.id = uid + '-f';
      input.className = 'input';
      input.value = field.value ?? '';
      if (field.placeholder) input.placeholder = field.placeholder;
      input.maxLength = field.maxLength ?? 60;
      wrap.append(lab, input);
      frame.append(wrap);
    }

    const row = document.createElement('div');
    row.className = 'sheet-dialog-actions';
    const all = [...buttons];
    const cancel = all.find(b => b.id === cancelId) ?? all.findLast(b => b.kind === 'plain');
    let done = false, release = () => {};
    const finish = (result) => {
      if (done) return;
      done = true;
      if (_current === finish) _current = null;
      document.removeEventListener('keydown', onKey, true);
      veil.remove();
      _shield();
      release();
      resolve(result);
    };

    const els = all.map((b) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'btn' + (b.kind === 'primary' ? ' btn--primary' : b.kind === 'danger' ? ' btn--danger btn--solid' : '');
      if (b.icon) el.insertAdjacentHTML('afterbegin', icon(b.icon, { size: 16 }));
      el.append(document.createTextNode(b.label));
      el.addEventListener('click', () => {
        if (b === cancel) { finish(null); return; }
        finish({ id: b.id, value: input ? input.value : null });
      });
      row.append(el);
      return el;
    });
    // `content(done)`: nodo costruito da chi chiama (es. selettore di icone); `done(id, value)` chiude il foglio
    if (content) frame.append(content((id, value) => finish({ id, value })));
    frame.append(row);
    veil.append(frame);

    // Esc e Tab (ciclo, fuoco, inert) sono di holdFocus; qui resta solo Invio nel campo
    function onKey(e) {
      if (e.key === 'Enter' && !e.isComposing && input && e.target === input) {
        e.preventDefault();
        const main = all.find(b => b.kind === 'primary') ?? all.find(b => b !== cancel);
        if (main) finish({ id: main.id, value: input.value });
        return;
      }
    }
    _current = finish;
    document.addEventListener('keydown', onKey, true);
    // Un doppio clic su una voce di menu non deve chiudere subito il foglio appena aperto: il secondo clic cade sul velo
    const openedAt = Date.now();
    veil.addEventListener('click', (e) => { if (e.target === veil && Date.now() - openedAt > 350) finish(null); });

    document.body.append(veil);
    // Foco: sul campo; su un'azione distruttiva su Annulla (un Invio distratto non deve cancellare)
    const danger = all.some(b => b.kind === 'danger');
    const main = els[all.findIndex(b => b.kind === 'primary')] ?? els[0];
    release = holdFocus(frame, { onEscape: () => finish(null), initial: input ?? (danger ? els[all.indexOf(cancel)] : main) ?? els[0] });
  });
}

export async function askConfirm({ title, text = '', rows = null, notes = null, confirmLabel = 'Conferma', danger = false, cancelLabel = 'Annulla' }) {
  const r = await openSheet({
    title, text, rows, notes,
    buttons: [{ id: 'ok', label: confirmLabel, kind: danger ? 'danger' : 'primary' }, { id: 'no', label: cancelLabel, kind: 'plain' }],
  });
  return r?.id === 'ok';
}

export async function askText({ title, label, value = '', maxLength = 60, confirmLabel = 'Conferma', cancelLabel = 'Annulla' }) {
  const r = await openSheet({
    title, field: { label, value, maxLength },
    buttons: [{ id: 'ok', label: confirmLabel, kind: 'primary' }, { id: 'no', label: cancelLabel, kind: 'plain' }],
  });
  const v = (r?.value ?? '').trim();
  return r && v ? v : null;
}

export async function askChoice({ title, text = '', primaryLabel, secondaryLabel, cancelLabel = 'Annulla' }) {
  const r = await openSheet({
    title, text,
    buttons: [
      { id: 'primary', label: primaryLabel, kind: 'primary' },
      { id: 'secondary', label: secondaryLabel, kind: 'plain-action' },
      { id: 'no', label: cancelLabel, kind: 'plain' },
    ],
  });
  return r?.id === 'primary' || r?.id === 'secondary' ? r.id : null;
}
