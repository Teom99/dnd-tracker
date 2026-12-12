// Segna <html data-kbd> mentre si naviga da tastiera, così i contorni "solo tastiera" non compaiono dopo un clic.
export function initKbdModality(root = document.documentElement) {
  const nav = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);
  document.addEventListener('keydown', e => { if (nav.has(e.key)) root.dataset.kbd = ''; }, true);
  document.addEventListener('pointerdown', () => { delete root.dataset.kbd; }, true);
}
