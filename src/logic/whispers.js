// Messaggi effimeri (logica pura): whispers/{code}/{uid destinatario}/{pushId}. Dati non fidati in lettura.
export const WHISPER_LIMITS = { text: 500, quote: 140, name: 60 };

const str = (v) => (typeof v === 'string' ? v : '');

export function quoteOf(text) {
  const t = str(text).replace(/\s+/g, ' ').trim();
  return t.length > WHISPER_LIMITS.quote ? t.slice(0, WHISPER_LIMITS.quote - 1) + '…' : t;
}

export function sanitizeWhisper(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.fromUid !== 'string' || !raw.fromUid) return null;
  const text = str(raw.text).trim().slice(0, WHISPER_LIMITS.text);
  if (!text) return null;
  const q = raw.replyTo && typeof raw.replyTo === 'object' ? quoteOf(raw.replyTo.text) : '';
  return {
    fromUid: raw.fromUid,
    fromName: str(raw.fromName).trim().slice(0, WHISPER_LIMITS.name),
    text,
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : null,
    replyTo: q || null,
  };
}

export function listWhispers(raw) {
  if (!raw || typeof raw !== 'object') return [];
  const out = [];
  for (const [id, v] of Object.entries(raw)) {
    if (id === '__proto__') continue;
    const w = sanitizeWhisper(v);
    if (w) out.push({ id, ...w });
  }
  const key = (w) => (w.createdAt === null ? Infinity : w.createdAt);
  return out.sort((a, b) => (key(a) === key(b) ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : key(a) < key(b) ? -1 : 1));
}

// Un gruppo per mittente, nell'ordine del primo messaggio di ciascuno
export function groupBySender(list) {
  const groups = new Map();
  for (const w of list) {
    if (!groups.has(w.fromUid)) groups.set(w.fromUid, { fromUid: w.fromUid, items: [] });
    groups.get(w.fromUid).items.push(w);
  }
  return [...groups.values()];
}

export const splitVisible = (groups, max) => ({ shown: groups.slice(0, max), hidden: groups.slice(max) });

// Primo personaggio di un uid: iniziativa più alta tra i suoi combattenti `player`
function firstCharacter(combatants, uid) {
  let best = null;
  for (const c of Object.values(combatants || {})) {
    if (c?.type !== 'player' || c.ownerUid !== uid) continue;
    if (!best || (c.initiative ?? -Infinity) > (best.initiative ?? -Infinity)) best = c;
  }
  return best;
}

export function senderName(fromUid, fromName, combatants, masterUid) {
  const pc = firstCharacter(combatants, fromUid);
  if (pc?.name) return pc.name;
  if (masterUid && fromUid === masterUid) return 'Master';
  return str(fromName).trim() || 'Qualcuno';
}

export function recipients(combatants, masterUid, myUid) {
  const uids = new Set();
  for (const c of Object.values(combatants || {})) {
    if (c?.type === 'player' && c.ownerUid && c.ownerUid !== myUid) uids.add(c.ownerUid);
  }
  const players = [...uids].map((uid) => ({ uid, name: firstCharacter(combatants, uid).name || 'Giocatore' }))
    .sort((a, b) => a.name.localeCompare(b.name, 'it'));
  return masterUid && masterUid !== myUid ? [{ uid: masterUid, name: 'Master' }, ...players] : players;
}

export function buildWhisper({ fromUid, fromName, text, quote }) {
  const t = str(text).trim().slice(0, WHISPER_LIMITS.text);
  if (!t || !fromUid) return null;
  const rec = { fromUid, fromName: str(fromName).trim().slice(0, WHISPER_LIMITS.name), text: t };
  const q = quoteOf(quote);
  if (q) rec.replyTo = { text: q };
  return rec;
}
