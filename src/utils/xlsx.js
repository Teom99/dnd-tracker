// Lettore minimo di .xlsx nel browser, senza librerie: un .xlsx è uno zip di XML.
// Legge l'indice centrale dello zip (le dimensioni nelle intestazioni locali possono essere 0 quando il
// file usa i "data descriptor", come quelli esportati da Google Fogli), decomprime con
// DecompressionStream('deflate-raw') e restituisce per ogni foglio le celle con il loro VALORE
// (per le formule si usa il risultato salvato nel file, mai la formula).
//
// readXlsx(arrayBuffer) → { sheets: [{ name, cells: { 'B5': valore, … }, merges: ['D15:E15', …] }] }
// Valori: number, string o boolean. Celle vuote assenti.

const MAX_ENTRY_BYTES = 20 * 1024 * 1024;   // un foglio di scheda è di poche decine di KB

function u16(v, o) { return v.getUint16(o, true); }
function u32(v, o) { return v.getUint32(o, true); }

function zipEntries(buf) {
  const v = new DataView(buf);
  // Fine dell'indice centrale: firma 0x06054b50 negli ultimi 64 KB + 22 byte
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
    if (u32(v, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Il file non è un .xlsx valido');
  const count = u16(v, eocd + 10);
  let p = u32(v, eocd + 16);
  const out = new Map();
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.byteLength || u32(v, p) !== 0x02014b50) throw new Error('Indice dello zip rovinato');
    const method = u16(v, p + 10);
    const csize  = u32(v, p + 20);
    const usize  = u32(v, p + 24);
    const nlen = u16(v, p + 28), xlen = u16(v, p + 30), clen = u16(v, p + 32);
    const local = u32(v, p + 42);
    const name = dec.decode(new Uint8Array(buf, p + 46, nlen));
    out.set(name, { method, csize, usize, local });
    p += 46 + nlen + xlen + clen;
  }
  return out;
}

async function readEntry(buf, e) {
  if (!e) return null;
  if (e.usize > MAX_ENTRY_BYTES || e.csize > MAX_ENTRY_BYTES) throw new Error('File troppo grande');
  const v = new DataView(buf);
  if (u32(v, e.local) !== 0x04034b50) throw new Error('Zip rovinato');
  const start = e.local + 30 + u16(v, e.local + 26) + u16(v, e.local + 28);
  const raw = new Uint8Array(buf, start, e.csize);
  if (e.method === 0) return new TextDecoder().decode(raw);
  if (e.method !== 8) throw new Error('Compressione dello zip non supportata');
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return await new Response(stream).text();
}

function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('XML del foglio non leggibile');
  return doc;
}

// Figli diretti per nome locale (ignora il prefisso del namespace)
const kids = (el, name) => [...el.children].filter(c => c.localName === name);
const all  = (el, name) => [...el.getElementsByTagNameNS('*', name)];

function sharedStrings(doc) {
  if (!doc) return [];
  // Testo ricco: <si><r><t>a</t></r><r><t>b</t></r></si> → "ab"; le note fonetiche (<rPh>) si saltano
  return all(doc, 'si').map(si =>
    all(si, 't').filter(t => t.parentElement?.localName !== 'rPh').map(t => t.textContent).join(''));
}

function resolvePath(base, target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

function cellValue(c, strings) {
  const t = c.getAttribute('t') ?? 'n';
  if (t === 'inlineStr') return all(c, 't').map(x => x.textContent).join('');
  const vEl = kids(c, 'v')[0];
  if (!vEl) return null;
  const raw = vEl.textContent;
  if (t === 's')   return strings[parseInt(raw, 10)] ?? null;
  if (t === 'b')   return raw === '1';
  if (t === 'str' || t === 'e') return t === 'e' ? null : raw;
  const n = Number(raw);
  return Number.isFinite(n) ? n : raw;
}

export async function readXlsx(buf) {
  if (typeof DecompressionStream === 'undefined') throw new Error('Questo browser non sa aprire i file .xlsx');
  const entries = zipEntries(buf);
  const text = async (path) => readEntry(buf, entries.get(path));

  const wbText = await text('xl/workbook.xml');
  if (!wbText) throw new Error('Il file non è un foglio Excel');
  const wb = parseXml(wbText);
  const relsText = await text('xl/_rels/workbook.xml.rels');
  const rels = new Map();
  if (relsText) for (const r of all(parseXml(relsText), 'Relationship')) rels.set(r.getAttribute('Id'), r.getAttribute('Target'));

  const ssText = await text('xl/sharedStrings.xml');
  const strings = sharedStrings(ssText ? parseXml(ssText) : null);

  const sheets = [];
  let i = 0;
  for (const s of all(wb, 'sheet')) {
    i++;
    const rid = s.getAttribute('r:id') ?? [...s.attributes].find(a => a.localName === 'id')?.value;
    const target = rels.get(rid);
    const path = target ? resolvePath('xl/workbook.xml', target) : `xl/worksheets/sheet${i}.xml`;
    const xml = await text(path);
    if (!xml) continue;
    const doc = parseXml(xml);
    const cells = {};
    for (const c of all(doc, 'c')) {
      const ref = c.getAttribute('r');
      if (!ref) continue;
      const val = cellValue(c, strings);
      if (val === null || val === '') continue;
      cells[ref] = val;
    }
    const merges = all(doc, 'mergeCell').map(m => m.getAttribute('ref')).filter(Boolean);
    sheets.push({ name: s.getAttribute('name') ?? `Foglio ${i}`, cells, merges });
  }
  if (!sheets.length) throw new Error('Il file non ha fogli leggibili');
  return { sheets };
}
