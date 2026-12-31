// Cronache (sessions/{code}/sessionNotes): letture tolleranti, senza Firebase né DOM. Test in test/sessionNotes.html.
// Una nota può arrivare rovinata (senza data, senza titolo): non deve mai fermare il disegno della partita.

const day = (v) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 8.64e15 ? v : null);   // oltre, Date è "Invalid Date"

// Elenco pronto per i renderer, dalla più recente; quelle senza data in fondo
export function listSessionNotes(raw) {
  return Object.entries(raw && typeof raw === 'object' ? raw : {})
    .filter(([, n]) => n && typeof n === 'object')
    .map(([id, n]) => ({ id, title: String(n.title ?? ''), content: String(n.content ?? ''), date: day(n.date) }))
    .sort((a, b) => (b.date ?? -Infinity) - (a.date ?? -Infinity) || 0);
}

// Valore di <input type="date">: giorno locale, '' se manca
export function noteDateValue(ms) {
  if (day(ms) === null) return '';
  const d = new Date(ms), y = d.getFullYear();
  if (y < 1 || y > 9999) return '';
  return `${String(y).padStart(4, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Il contrario: 'AAAA-MM-GG' → mezzogiorno locale di quel giorno (nessun fuso lo sposta al giorno prima); null se non è una data
export function noteDateFrom(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ''));
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], 12);
  return d.getMonth() === +m[2] - 1 && Number.isFinite(d.getTime()) ? d.getTime() : null;
}

export function noteDateLabel(ms) {
  return day(ms) === null ? '' : new Date(ms).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
}
