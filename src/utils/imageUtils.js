// Immagini ridotte nel browser prima di salvarle nel database: ritratti (quadrati) e scene (intere).
function _decode(file) {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload  = () => { URL.revokeObjectURL(url); img.naturalWidth ? resolve(img) : reject(new Error('Immagine non leggibile')); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Immagine non leggibile')); };
    img.src = url;
  });
}

// Fondo bianco: il JPEG non ha trasparenza e un PNG trasparente diventerebbe nero
function _jpeg(img, sx, sy, sw, sh, w, h, quality) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

export async function resizeToBase64(file, size) {
  const img = await _decode(file), min = Math.min(img.naturalWidth, img.naturalHeight);
  return _jpeg(img, (img.naturalWidth - min) / 2, (img.naturalHeight - min) / 2, min, min, size, size, 0.82);
}

// Immagine intera, col lato lungo entro 1600 px. Una foto pesa 200–500 KB; se una mappa molto fitta supera maxChars si riduce ancora.
const STEPS = [[1600, 0.82], [1600, 0.68], [1280, 0.68], [960, 0.6]];
export async function fitToBase64(file, maxChars = 1_000_000) {
  const img = await _decode(file), w = img.naturalWidth, h = img.naturalHeight;
  let out = '';
  for (const [side, quality] of STEPS) {
    const k = Math.min(1, side / Math.max(w, h));
    out = _jpeg(img, 0, 0, w, h, Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)), quality);
    if (out.length <= maxChars) break;
  }
  return out;
}

// Da data:image a Blob, per un indirizzo blob: apribile in un'altra scheda (null se non è un'immagine). Non con fetch(data:…): la CSP lo vieta.
export function dataUrlToBlob(url) {
  const m = /^data:(image\/[a-z]+);base64,([a-z0-9+/=]+)$/i.exec(url || '');
  return m ? new Blob([Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0))], { type: m[1] }) : null;
}
