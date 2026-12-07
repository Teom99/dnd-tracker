// Import di una scheda da un foglio Excel (.xlsx): scelta del file, lettura, anteprima, scrittura.
// La lettura del file è in src/utils/xlsx.js, la conversione (pura, testata) in src/logic/sheetImport.js.
// Due ingressi: dalla scheda aperta (sostituisce tutta la scheda) e dalla libreria in home (crea un personaggio).
import { readXlsx } from '../utils/xlsx.js';
import { parseCharacterSheet, importSummary, characterFromSheetData, barLostNotes } from '../logic/sheetImport.js';
import { characterToSheet, exportFileName } from '../logic/sheetExport.js';
import { writeXlsx } from '../utils/xlsxWrite.js';
import { askConfirm, openSheet } from '../ui/dialogs.js';
import * as UI from '../ui/UI.js';
import { state } from '../utils/state.js';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const XLSX_ACCEPT = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// Finestra di sistema per scegliere il file; null se si annulla
function pickFile() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = XLSX_ACCEPT;
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
}

async function readCharacter(file) {
  if (!/\.xlsx$/i.test(file.name)) throw new Error('Serve un file .xlsx (Excel o Google Fogli → Scarica → Microsoft Excel).');
  if (file.size > MAX_FILE_BYTES) throw new Error('Il file è troppo grande per essere una scheda.');
  const book = await readXlsx(await file.arrayBuffer());
  const sheet = book.sheets[0];
  const { data, warnings } = parseCharacterSheet(sheet);
  if (book.sheets.length > 1) warnings.unshift(`Il file ha ${book.sheets.length} fogli: è stato letto il primo, «${sheet.name}».`);
  return { data, warnings };
}

const hasSpells = (d) => !!(d && (Object.keys(d.cantrips || {}).length || Object.keys(d.spells || {}).length
  || Object.values(d.spellSlots || {}).some(s => (s?.max ?? 0) > 0)));

// Dalla scheda aperta: sovrascrive tutto (ritratto, XP, taglia e preferiti restano)
export async function importIntoCurrentSheet() {
  if (!state.sheet) return;
  const file = await pickFile();
  if (!file) return;
  let parsed;
  try { parsed = await readCharacter(file); }
  catch (err) { UI.showError('Import non riuscito: ' + err.message, 'error-message-sheet', 6000); return; }
  const { data, warnings } = parsed;
  const current = state.sheetData?.characterName || 'questo personaggio';
  const lines = [
    `Sostituisce tutta la scheda di ${current}: statistiche, competenze, attacchi, capacità, zaino e note.`,
    'Restano il ritratto, gli XP e la taglia.',
  ];
  const fileHasSpells = data.cantrips.length || Object.keys(data.spells).length || Object.keys(data.spellSlots).length;
  if (hasSpells(state.sheetData) && !fileHasSpells) lines.push('Il foglio non ha incantesimi: quelli della scheda attuale e gli slot verranno tolti.');
  lines.push(...barLostNotes(state.sheetData));
  const rows = importSummary(data, characterFromSheetData(state.sheetData));   // "adesso → diventa" dove cambia
  if (rows.some(r => r.before !== undefined)) lines.push('Barrato com\'è adesso, sotto come diventa.');
  // Conferma esplicita del giocatore; "Scarica prima…" salva una copia e ripropone la conferma
  let ok = false;
  for (;;) {
    const r = await openSheet({
      title: `Importare «${data.characterName || file.name}»?`,
      text: lines.join('\n'),
      rows,
      notes: warnings,
      buttons: [
        { id: 'ok', label: 'Sostituisci la scheda', kind: 'danger' },
        { id: 'backup', label: 'Scarica prima la scheda attuale', kind: 'plain-action', icon: 'copy' },
        { id: 'no', label: 'Annulla', kind: 'plain' },
      ],
      cancelId: 'no',
    });
    if (r?.id === 'backup') { downloadCurrentSheet(); continue; }
    ok = r?.id === 'ok';
    break;
  }
  if (!ok) return;
  try {
    await state.sheet.importData(data);
    UI.showNotification(`Scheda importata: ${data.characterName || 'personaggio'}`, 'info', 'scroll');
  } catch (err) {
    UI.showError('Errore durante il salvataggio: ' + err.message, 'error-message-sheet', 6000);
  }
}

// Scarica la scheda aperta come .xlsx, nello stesso formato che l'import sa rileggere
export function downloadCurrentSheet() {
  if (!state.sheetData) return;
  try {
    const d = characterFromSheetData(state.sheetData);
    const bytes = writeXlsx(characterToSheet(d));
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exportFileName(d);
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    UI.showError('Esportazione non riuscita: ' + err.message, 'error-message-sheet', 6000);
  }
}

// Dalla libreria: un personaggio nuovo. Ritorna il charId creato, o null.
export async function importNewCharacter() {
  if (!state.library) return null;
  const file = await pickFile();
  if (!file) return null;
  let parsed;
  try { parsed = await readCharacter(file); }
  catch (err) { UI.showError('Import non riuscito: ' + err.message, 'error-message', 6000); return null; }
  const { data, warnings } = parsed;
  const ok = await askConfirm({
    title: `Nuovo personaggio: ${data.characterName || 'senza nome'}`,
    text: 'Dal foglio Excel nasce un personaggio nella tua libreria.',
    rows: importSummary(data),
    notes: warnings,
    confirmLabel: 'Crea il personaggio',
  });
  if (!ok) return null;
  try {
    const id = await state.library.createFromImport(data);
    UI.showNotification(`Personaggio creato: ${data.characterName || 'senza nome'}`, 'info', 'scroll');
    return id;
  } catch (err) {
    UI.showError('Errore durante il salvataggio: ' + err.message, 'error-message', 6000);
    return null;
  }
}
