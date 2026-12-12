// `inert` con conteggio per elemento: più titolari (finestre a velo, fogli, editor Trame) possono chiederlo
// sullo stesso elemento; resta inert finché ne rimane uno e torna come era (se era già inert, resta) solo al rilascio dell'ultimo.
const _holds = new WeakMap();   // elemento → { n, was }

export function holdInert(el) {
  let h = _holds.get(el);
  if (!h) { h = { n: 0, was: el.inert }; _holds.set(el, h); }
  h.n++;
  el.inert = true;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--h.n === 0) { el.inert = h.was; _holds.delete(el); }
  };
}
