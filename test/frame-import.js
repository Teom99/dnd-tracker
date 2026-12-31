// Per le prove che aprono l'app in un riquadro: importa un modulo dalla pagina dell'app (stessa istanza che usa lei).
// È un file perché la Content-Security-Policy di index.html vieta eval e script in linea.
window.__import = (path) => import(path);
