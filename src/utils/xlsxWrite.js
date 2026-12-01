// Scrittore minimo di .xlsx nel browser, senza librerie: il contrario di xlsx.js.
// Zip senza compressione (metodo 0: serve solo il CRC32), testi inline (niente sharedStrings), pochi stili.
//
// writeXlsx({ name, cells, merges, cols, rowHeights }) → Uint8Array
//   cells:      { 'B5': valore | { v: valore, s: 'title'|'heading'|'bold'|'wrap'|'mute' } }
//   merges:     ['B1:F1', …]
//   cols:       { B: 24, C: 10, … } larghezze in caratteri
//   rowHeights: { 12: 45, … } in punti

const STYLE = { title: 1, heading: 2, bold: 3, wrap: 4, mute: 5 };

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(files) {   // files: [{ name, data: Uint8Array }]
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);             // versione
    local.setUint16(6, 0x0800, true);         // nomi in UTF-8
    local.setUint16(8, 0, true);              // nessuna compressione
    local.setUint16(10, 0, true); local.setUint16(12, 0x21, true);   // ora/data DOS fisse (1980-01-01)
    local.setUint32(14, crc, true);
    local.setUint32(18, f.data.length, true);
    local.setUint32(22, f.data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), name, f.data);

    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true); c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, 0, true); c.setUint16(14, 0x21, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, f.data.length, true); c.setUint32(24, f.data.length, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + f.data.length;
  }
  const cdSize = central.reduce((t, p) => t + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((t, p) => t + p.length, 0));
  let p = 0;
  for (const a of all) { out.set(a, p); p += a.length; }
  return out;
}

// Testo per l'XML: escape e via i caratteri di controllo che l'XML non ammette
const xml = (s) => String(s)
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function colIndex(letters) { let n = 0; for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64); return n; }
function splitRef(ref) { const m = /^([A-Z]+)(\d+)$/.exec(ref); return m ? { col: colIndex(m[1]), row: +m[2] } : null; }

function sheetXml({ cells = {}, merges = [], cols = {}, rowHeights = {} }) {
  const rows = new Map();
  for (const [ref, raw] of Object.entries(cells)) {
    const p = splitRef(ref);
    if (!p) continue;
    const cell = raw && typeof raw === 'object' ? raw : { v: raw };
    if (cell.v === null || cell.v === undefined || cell.v === '') continue;
    if (!rows.has(p.row)) rows.set(p.row, []);
    rows.get(p.row).push({ ref, col: p.col, ...cell });
  }
  const colXml = Object.entries(cols).map(([l, w]) => {
    const i = colIndex(l);
    return `<col min="${i}" max="${i}" width="${w}" customWidth="1"/>`;
  }).join('');
  const rowXml = [...rows.keys()].sort((a, b) => a - b).map(r => {
    const ht = rowHeights[r] ? ` ht="${rowHeights[r]}" customHeight="1"` : '';
    const cs = rows.get(r).sort((a, b) => a.col - b.col).map(c => {
      const s = STYLE[c.s] ? ` s="${STYLE[c.s]}"` : '';
      if (typeof c.v === 'number' && Number.isFinite(c.v)) return `<c r="${c.ref}"${s}><v>${c.v}</v></c>`;
      return `<c r="${c.ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xml(c.v)}</t></is></c>`;
    }).join('');
    return `<row r="${r}"${ht}>${cs}</row>`;
  }).join('');
  const mergeXml = merges.length ? `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews>'
    // Senza un'altezza di riga predefinita Numbers e Quick Look disegnano alte zero le righe senza ht
    + '<sheetFormatPr defaultRowHeight="15"/>'
    + (colXml ? `<cols>${colXml}</cols>` : '')
    + `<sheetData>${rowXml}</sheetData>${mergeXml}</worksheet>`;
}

const STYLES_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
  + '<fonts count="5">'
  + '<font><sz val="11"/><name val="Calibri"/></font>'
  + '<font><b/><sz val="16"/><color rgb="FF7A1F1F"/><name val="Calibri"/></font>'
  + '<font><b/><sz val="11"/><color rgb="FF7A1F1F"/><name val="Calibri"/></font>'
  + '<font><b/><sz val="11"/><name val="Calibri"/></font>'
  + '<font><i/><sz val="10"/><color rgb="FF6B6B6B"/><name val="Calibri"/></font>'
  + '</fonts>'
  + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
  + '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>'
  + '<border><left/><right/><top/><bottom style="thin"><color rgb="FFB08A3E"/></bottom><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="6">'
  + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"><alignment vertical="top"/></xf>'
  + '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
  + '<xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>'
  + '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment vertical="top"/></xf>'
  + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>'
  + '<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>'
  + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

export function writeXlsx(sheet) {
  const enc = new TextEncoder();
  const name = xml(String(sheet.name || 'Scheda').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31).trim() || 'Scheda');
  const files = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      + '</Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
      + '</Relationships>',
    'xl/workbook.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + `<sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
      + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
      + '</Relationships>',
    'xl/styles.xml': STYLES_XML,
    'xl/worksheets/sheet1.xml': sheetXml(sheet),
  };
  return zip(Object.entries(files).map(([n, t]) => ({ name: n, data: enc.encode(t) })));
}
