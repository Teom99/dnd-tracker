// Finestra di sistema per scegliere il file; null se si annulla. Statico apposta: il browser apre la finestra
// solo durante il clic, quindi va chiamata PRIMA di aspettare un modulo caricato al primo uso (src/utils/lazy.js).
export const XLSX_ACCEPT = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function pickFile(accept = XLSX_ACCEPT) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
}
