// Tema chiaro/notte: <html data-theme="light|night">, scelta salvata in
// localStorage['dnd-theme']. Senza scelta salvata si segue il sistema.
// ATTENZIONE: boot.js (nel <head>) replica resolveTheme e applyTheme per impostare
// il tema prima del primo paint — tenerli allineati (lo prova test/theme.html).

const KEY = 'dnd-theme';

export function resolveTheme(saved, prefersDark) {
  if (saved === 'light' || saved === 'night') return saved;
  return prefersDark ? 'night' : 'light';
}

// localStorage può lanciare (navigazione privata, storage bloccato): il tema
// deve funzionare comunque, per la durata della pagina.
export function readSavedTheme() {
  try { return localStorage.getItem(KEY); } catch { return null; }
}

export function saveTheme(theme) {
  try { localStorage.setItem(KEY, theme); } catch { /* storage non disponibile */ }
}

export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  // <meta name="color-scheme"> vale prima che arrivi il CSS; il theme-color (barra del browser,
  // finestra dell'app installata) segue il tema scelto, non quello di sistema. boot.js fa lo stesso.
  const scheme = theme === 'night' ? 'dark' : 'light';
  const cs = document.querySelector('meta[name="color-scheme"]');
  if (cs) cs.content = scheme;
  for (const m of document.querySelectorAll('meta[name="theme-color"][data-scheme]')) m.media = m.dataset.scheme === scheme ? 'all' : 'not all';
}

export function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'night' ? 'light' : 'night';
  applyTheme(next);
  saveTheme(next);
  return next;
}

export function initTheme() {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  applyTheme(resolveTheme(readSavedTheme(), mq.matches));
  // Finché l'utente non sceglie, si segue il sistema anche a pagina aperta
  mq.addEventListener('change', (e) => {
    if (readSavedTheme() === null) applyTheme(resolveTheme(null, e.matches));
  });
}
