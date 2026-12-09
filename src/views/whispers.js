// Messaggi effimeri in partita: collega WhisperStore e WhisperUI alla sessione.
import { state } from '../utils/state.js';
import { openSheet } from '../ui/dialogs.js';
import { showNotification } from '../ui/UI.js';
import * as WhisperUI from '../ui/WhisperUI.js';
import { WhisperStore, RULE_MSG_WHISPERS, isPermissionError } from '../data/WhisperStore.js';
import { WHISPER_LIMITS, groupBySender, senderName, recipients, buildWhisper, quoteOf } from '../logic/whispers.js';
import { diceColorMap } from '../logic/dice.js';

let _store = null;
let _list = [];

const myUid = () => state.session?.currentUid ?? null;
const combatants = () => state.snapshot?.combatants || {};
const masterUid = () => state.snapshot?.masterUid ?? null;

function myName() {
  const uid = myUid();
  const n = senderName(uid, '', combatants(), masterUid());
  return n === 'Qualcuno' ? 'Giocatore' : n;
}

function fail(e) {
  showNotification(isPermissionError(e) ? RULE_MSG_WHISPERS : 'Messaggio non inviato', 'error');
}

export function refreshWhispers() {
  const colors = diceColorMap(state.snapshot?.diceColors);
  WhisperUI.render(groupBySender(_list), {
    nameOf: (uid, fromName) => senderName(uid, fromName, combatants(), masterUid()),
    colorOf: (uid) => colors[uid] || null,
    onReply: reply,
    onClose: close,
  });
}

export function startWhispers() {
  WhisperUI.clear();
  _list = [];
  _store = new WhisperStore(state.db, state.session.code, myUid());
  state._sessionUnsubs.push(_store.listen(
    (list) => { _list = list; refreshWhispers(); },
    (e) => showNotification(isPermissionError(e) ? RULE_MSG_WHISPERS : 'Messaggi non disponibili', 'error'),
  ));
}

async function close(group) {
  const ids = group.items.map(m => m.id);
  WhisperUI.closeGroupNow(group.fromUid);
  try { await _store.remove(ids); } catch (e) { fail(e); }   // il prossimo snapshot rimostra il riquadro
}

async function reply(group) {
  const ids = group.items.map(m => m.id);
  const quote = quoteOf(group.items[group.items.length - 1].text);
  const ok = await openComposer({ toUid: group.fromUid, toName: senderName(group.fromUid, group.items[0].fromName, combatants(), masterUid()), quote });
  if (!ok) return;
  const cur = groupBySender(_list).find(g => g.fromUid === group.fromUid);
  if (!cur || cur.items.every(m => ids.includes(m.id))) WhisperUI.closeGroupNow(group.fromUid);   // se è arrivato altro, il riquadro resta
  try { await _store.remove(ids); } catch (e) { fail(e); }
}

// Ritorna true se il messaggio è stato inviato
export async function openComposer({ toUid, toName, quote = '' }) {
  let ta = null;
  const res = await openSheet({
    title: `Messaggio a ${toName}`,
    content: () => {
      const wrap = document.createElement('div');
      if (quote) { const q = document.createElement('blockquote'); q.className = 'wh-quote'; q.textContent = quote; wrap.append(q); }
      ta = document.createElement('textarea');
      ta.className = 'input'; ta.rows = 4; ta.maxLength = WHISPER_LIMITS.text;
      ta.setAttribute('aria-label', 'Testo del messaggio');
      const count = document.createElement('div'); count.className = 'wh-count';
      const sync = () => {
        count.textContent = `${ta.value.length}/${WHISPER_LIMITS.text}`;
        const ok = ta.closest('.sheet-dialog-frame')?.querySelector('.btn--primary');
        if (ok) ok.disabled = !ta.value.trim();
      };
      ta.addEventListener('input', sync);
      wrap.append(ta, count);
      setTimeout(() => { sync(); ta.focus(); }, 0);
      return wrap;
    },
    buttons: [{ id: 'ok', label: 'Invia', kind: 'primary' }, { id: 'no', label: 'Annulla', kind: 'plain' }],
  });
  if (res?.id !== 'ok') return false;
  const rec = buildWhisper({ fromUid: myUid(), fromName: myName(), text: ta.value, quote });
  if (!rec) return false;
  try { await _store.send(toUid, rec); return true; } catch (e) { fail(e); return false; }
}

export async function openWhisperPicker() {
  const seen = new Set();
  const list = recipients(combatants(), masterUid(), myUid()).filter(r => !seen.has(r.uid) && seen.add(r.uid));
  if (!list.length) { await openSheet({ title: 'Messaggio', text: 'Nessun altro in sessione', buttons: [{ id: 'no', label: 'Chiudi', kind: 'plain' }] }); return; }
  const res = await openSheet({
    title: 'Messaggio a…',
    buttons: [...list.map(r => ({ id: r.uid, label: r.name, kind: 'plain-action' })), { id: 'no', label: 'Annulla', kind: 'plain' }],
    cancelId: 'no',
  });
  const to = res && list.find(r => r.uid === res.id);
  if (to) await openComposer({ toUid: to.uid, toName: to.name });
}

document.addEventListener('dnd:whisper', (e) => {
  const toUid = e.detail?.toUid;
  if (!toUid || !_store) return;
  openComposer({ toUid, toName: senderName(toUid, '', combatants(), masterUid()) });
});
