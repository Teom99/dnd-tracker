#!/usr/bin/env python3
"""Genera data/spells-2024.json: incantesimi SRD 5.2.1 bilingui (IT/EN).

Uso:  python scripts/build-spells.py <pdf-it> [<pdf-en>] > report
(se <pdf-en> manca, lo scarica da dndbeyond in una cartella temporanea)
Dipendenze: pypdf (pip install pypdf). Compatibile con Python 3.8+.

Fonti
- EN: open5e v2 (document srd-2024), 339 incantesimi. open5e ha qualche buco
  (descrizione vuota, paragrafi o "higher" mancanti, tabelle e elenchi schiacciati
  su una riga, tre trattini persi): si completa col PDF inglese ufficiale
  (SRD_CC_v5.2.1.pdf), solo dove serve (vedi merge_en_pdf).
- IT: PDF "IT_SRD_CC_v5.2.1.pdf" (capitolo "Descrizioni degli incantesimi"),
  estratto per colonna con le posizioni dei caratteri (pypdf visitor_text):
  l'ordine di lettura di pypdf da solo mescola le due colonne.
  URL: https://media.dndbeyond.com/compendium-images/srd/5.2/IT_SRD_CC_v5.2.1.pdf

Il codice di uscita e' diverso da 0 se gli abbinati non sono esattamente 339
o se qualche incantesimo italiano resta senza coppia.
"""
import collections
import json
import os
import re
import sys
import tempfile
import urllib.request

from pypdf import PdfReader

EXPECTED = 339
COL_SPLIT = 297.0                          # meta' pagina (larghezza 594)
COL_LEFT = (63.0, 313.5)                   # x del margine sinistro delle due colonne
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OVERRIDES_PATH = os.path.join(HERE, 'spell-names-it-en.json')
OUT_PATH = os.path.join(ROOT, 'data', 'spells-2024.json')
EN_PDF_URL = 'https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf'
EN_URL = ('https://api.open5e.com/v2/spells/?document__key=srd-2024'
          '&format=json&limit=100')

# Le scuole italiane sono "incrociate" rispetto alle inglesi (Evocazione = conjuration).
SCHOOLS_IT = {
    'abiurazione': 'abjuration', 'evocazione': 'conjuration', 'divinazione': 'divination',
    'ammaliamento': 'enchantment', 'invocazione': 'evocation', 'illusione': 'illusion',
    'necromanzia': 'necromancy', 'trasmutazione': 'transmutation',
}
CLASSES_IT = {
    'bardo': 'bard', 'chierico': 'cleric', 'druido': 'druid', 'paladino': 'paladin',
    'ranger': 'ranger', 'stregone': 'sorcerer', 'warlock': 'warlock', 'mago': 'wizard',
}
CAST_TYPES = {
    'action': 'action', 'bonus-action': 'bonus', 'reaction': 'reaction',
    '1minute': 'minute', '10minutes': 'minute', '1hour': 'hour',
}
CAST_LABEL_EN = {
    'action': 'Action', 'bonus-action': 'Bonus Action', 'reaction': 'Reaction',
    '1minute': '1 minute', '10minutes': '10 minutes', '1hour': '1 hour',
}
SAVES = {'strength': 'str', 'dexterity': 'dex', 'constitution': 'con',
         'intelligence': 'int', 'wisdom': 'wis', 'charisma': 'cha'}
TABLE_KINDS = {'sb', 'reg', 'regi'}
# open5e ha perso il trattino dei composti che nel PDF vanno a capo ("long-/dead"):
# confronto parola per parola col PDF inglese, solo questi quattro casi.
EN_TEXT_FIXES = (
    ('longdead', 'long-dead'), ('40-foothigh', '40-foot-high'),
    ('10-footby-20-foot', '10-foot-by-20-foot'), ('ninecourse', 'nine-course'),
)
EN_SCHOOLS = dict((k, k) for k in SCHOOLS_IT.values())
EN_CLASSES = dict((k, k) for k in CLASSES_IT.values())

# Il capitolo incantesimi dei due PDF ha la stessa impaginazione (due colonne,
# gli stessi font); cambiano etichette, sottotitolo e titoli di capitolo.
PROFILES = {
    'it': {
        'heading': 'Descrizioni degli incantesimi', 'end': 'Glossario delle',
        'subtitle': re.compile(
            r'^(?:(?P<school>[A-Za-zÀ-ú]+) di (?P<level>\d+)º livello'
            r'|Trucchetto di (?P<cschool>[A-Za-zÀ-ú]+))\s*\((?P<classes>.*)\)\s*$'),
        'labels': ('Tempo di lancio:', 'Gittata:', 'Componenti:', 'Durata:'),
        'typos': {'Componente:': 'Componenti:'},
        'schools': SCHOOLS_IT, 'classes': CLASSES_IT,
        'ritual': r'\s*\bo rituale\b', 'conc': 'concentrazione',
        'higher': ('Utilizzo di uno slot incantesimo di livello superiore.',
                   'Trucchetto potenziato.'),
        'keep_hyphen': None,
        # "dell' oggetto" -> "dell'oggetto" (spazio dopo l'apostrofo lasciato dal grassetto)
        'fixes': [(re.compile(r"(\b[A-Za-zÀ-ú]{1,6}')\s+(?=[A-Za-zÀ-ú])"), r'\1')],
    },
    'en': {
        'heading': 'Spell Descriptions', 'end': 'Rules Glossary',
        'subtitle': re.compile(
            r'^(?:Level (?P<level>\d+) (?P<school>[A-Za-z]+)'
            r'|(?P<cschool>[A-Za-z]+) Cantrip)\s*\((?P<classes>.*)\)\s*$'),
        'labels': ('Casting Time:', 'Range:', 'Components:', 'Duration:'),
        'typos': {'Component:': 'Components:'},
        'schools': EN_SCHOOLS, 'classes': EN_CLASSES,
        'ritual': r'\s*\bor Ritual\b', 'conc': 'concentration',
        'higher': ('Using a Higher-Level Spell Slot.', 'Cantrip Upgrade.'),
        # "10-foot-radius", "long-dead", "nine-course": il trattino a fine riga e' vero
        'keep_hyphen': re.compile(r'(\d|foot|long|nine)$', re.I),
        'fixes': [],
    },
}


def die(msg):
    sys.stderr.write('ERRORE: %s\n' % msg)
    sys.exit(2)


# ---------------------------------------------------------------- EN ---------

def fetch_en():
    url, out = EN_URL, []
    while url:
        req = urllib.request.Request(url, headers={'User-Agent': 'dnd-tracker-build/1.0'})
        with urllib.request.urlopen(req, timeout=60) as r:
            data = json.load(r)
        out += data['results']
        url = data.get('next')
    return out


def build_en(raw):
    spells = {}
    for x in raw:
        ct = x['casting_time']
        if ct not in CAST_TYPES:
            die('casting_time non mappato: %r (%s)' % (ct, x['key']))
        cast_label = CAST_LABEL_EN[ct]
        if x.get('reaction_condition'):
            cast_label += ', ' + x['reaction_condition']
        dur = x['duration'] or ''
        dur = dur[:1].upper() + dur[1:]
        if x['concentration']:
            dur = 'Concentration, up to ' + x['duration']
        desc = (x['desc'] or '').strip()
        spells[x['key']] = {
            'key': x['key'],
            'level': x['level'],
            'school': x['school']['key'],
            'classes': sorted(c['key'].split('_', 1)[-1] for c in x['classes']),
            'castType': CAST_TYPES[ct],
            'ritual': bool(x['ritual']),
            'concentration': bool(x['concentration']),
            'components': {'v': bool(x['verbal']), 's': bool(x['somatic']),
                           'm': bool(x['material'])},
            'attack': bool(x['attack_roll']),
            'save': SAVES.get(x['saving_throw_ability']) if x['saving_throw_ability'] else None,
            'damageTypes': list(x['damage_types'] or []),
            'en': {
                'name': x['name'],
                'castingTime': cast_label,
                'range': x['range_text'],
                'duration': dur,
                'material': (x.get('material_specified') or '').strip(),
                'desc': desc,
                'higher': (x.get('higher_level') or '').strip(),
            },
        }
    return spells


# ---------------------------------------------------------------- IT: righe --

def font_kind(base):
    """Classifica un font del PDF."""
    if not base:
        return None
    n = base.split('+')[-1]
    if n.startswith('Optima') or n.endswith('SC700'):
        return 'stat'
    if n == 'GillSans-SemiBold':
        return 'sb'
    if n == 'GillSans-Italic':
        return 'regi'
    if n.startswith('GillSans'):
        return 'reg'
    if n == 'Cambria-BoldItalic':
        return 'bi'
    if n == 'Cambria-Bold':
        return 'b'
    if n == 'Cambria-Italic':
        return 'it'
    if n == 'Cambria':
        return 'body'
    return 'other'


Item = collections.namedtuple('Item', 'x y kind text seq')   # x=None: continua la riga precedente


class Line(object):
    def __init__(self, page, col, y):
        self.page, self.col, self.y = page, col, y
        self.items = []     # Item, in ordine di flusso
        self.x = None       # x minima (primo carattere)

    def text(self):
        return ''.join(it.text for it in self.items)

    def kinds(self):
        return set(it.kind for it in self.items if it.text.strip())

    def first_kind(self):
        for it in self.items:
            if it.text.strip():
                return it.kind
        return None


def find_pages(reader, prof):
    """Pagine (1-based) del capitolo incantesimi: dal titolo (non dell'indice)
    alla pagina prima del glossario."""
    first = last = None
    for i, page in enumerate(reader.pages):
        if i < 40:
            continue
        head = [l.strip() for l in (page.extract_text() or '').split('\n')[:8]]
        text = [l.strip() for l in (page.extract_text() or '').split('\n')]
        if first is None and prof['heading'] in text:
            first = i + 1
        elif first is not None and any(l.startswith(prof['end']) for l in head):
            last = i
            break
    if first is None or last is None:
        die('capitolo incantesimi non trovato nel PDF')
    return first, last


def extract_lines(pdf_path, prof):
    reader = PdfReader(pdf_path)
    first, last = find_pages(reader, prof)
    lines = []
    for pn in range(first, last + 1):
        page = reader.pages[pn - 1]
        groups = collections.OrderedDict()
        state = {'key': None, 'y': 0.0, 'seq': 0}

        def visit(text, cm, tm, fd, fs):
            kind = font_kind(fd.get('/BaseFont') if fd else None)
            t = text.replace('\n', '')
            if kind is None or t == '':
                return
            x, yf = round(tm[4], 1), round(tm[5], 1)
            y = int(round(tm[5]))
            explicit = not (tm[4] == 0 and tm[5] == 0)
            state['seq'] += 1
            if explicit:
                if y < 40:                       # piè di pagina / numero di pagina
                    state['key'] = None
                    return
                key = (0 if x < COL_SPLIT else 1, y)
                state['key'] = key
                state['y'] = yf
                groups.setdefault(key, []).append(Item(x, yf, kind, t, state['seq']))
            else:
                if state['key'] is None:
                    return
                groups[state['key']].append(Item(None, state['y'], kind, t, state['seq']))

        page.extract_text(visitor_text=visit)
        for col in (0, 1):
            for (c, y), items in sorted(((k, v) for k, v in groups.items() if k[0] == col),
                                        key=lambda kv: -kv[0][1]):
                ln = Line(pn, c, y)
                ln.items = items
                xs = [it.x for it in items if it.x is not None]
                ln.x = min(xs) if xs else COL_LEFT[col]
                if ln.text().strip():
                    lines.append(ln)
    return lines


# ---------------------------------------------------------------- IT: testo --

def segment_spells(lines, prof):
    """Divide le righe in incantesimi: [(name, subtitle_lines, body_lines)]."""
    # salta il preambolo fino al titolo del capitolo
    start = None
    for i, ln in enumerate(lines):
        if ln.text().strip() == prof['heading']:
            start = i + 1
    if start is None:
        die('titolo "%s" non trovato' % prof['heading'])
    lines = lines[start:]
    heads = []
    i = 0
    while i < len(lines) - 1:
        ln = lines[i]
        if ln.kinds() in ({'sb'}, {'stat'}) and lines[i + 1].first_kind() == 'it':
            # il sottotitolo puo' andare a capo
            j, sub = i + 1, ''
            while j < len(lines) and lines[j].first_kind() == 'it':
                sub += ' ' + lines[j].text().strip()
                j += 1
            if prof['subtitle'].match(sub.strip()):
                heads.append((i, j, ln.text().strip(), sub.strip()))
                i = j
                continue
        i += 1
    out = []
    for n, (i, j, name, sub) in enumerate(heads):
        end = heads[n + 1][0] if n + 1 < len(heads) else len(lines)
        out.append((name, sub, lines[j:end]))
    return out


def _continues(label, value, ln, labels):
    """Una riga subito sotto un campo ne e' la continuazione? Il testo della
    descrizione ha lo stesso passo, quindi per 'Durata:' (ultimo campo) serve
    un indizio: parentesi aperta, o il font dei valori (GillSans)."""
    if value.count('(') > value.count(')'):
        return True
    if label == labels[3]:
        return ln.first_kind() == 'reg'
    return True


def split_header(body, labels, typos):
    """Estrae i quattro campi; restituisce (campi, righe del testo).

    I campi sono righe consecutive (passo ~11.5 pt) che iniziano con l'etichetta;
    un valore che va a capo continua sulla riga successiva. Il testo inizia dopo
    uno stacco piu' largo. I font delle etichette variano da pagina a pagina.
    """
    fields, cur, idx, prev_y = {}, None, 0, None
    for idx, ln in enumerate(body):
        t = ln.text().strip()
        for wrong, right in typos.items():       # refusi nei PDF (etichetta al singolare)
            if t.startswith(wrong):
                t = right + t[len(wrong):]
        lab = next((l for l in labels if t.startswith(l)), None)
        gap = (prev_y - ln.y) if prev_y is not None else 0
        if lab and cur is None or (lab and gap < 14):
            cur = lab
            fields[cur] = t[len(lab):].strip()
        elif cur and gap < 14 and _continues(cur, fields[cur], ln, labels):
            fields[cur] = _cat(fields[cur], t)
        else:
            break
        prev_y = ln.y
    else:
        idx += 1
    for l in labels:
        if l not in fields:
            die('campo mancante %s' % l)
    return {k: re.sub(r'\s+', ' ', v).strip() for k, v in fields.items()}, body[idx:]


def cap(s):
    return s[:1].upper() + s[1:]


def parse_components(s):
    m = re.match(r'^([VSM ,]+?)\s*(?:\((.*)\))?\s*$', s, re.S)
    if not m:
        die('componenti non riconosciute: %r' % s)
    letters = [c.strip() for c in m.group(1).split(',') if c.strip()]
    if any(c not in ('V', 'S', 'M') for c in letters):
        die('componenti non riconosciute: %r' % s)
    material = (m.group(2) or '').strip()
    while material.startswith('(') and material.count('(') > material.count(')'):
        material = material[1:].strip()          # refuso nel PDF: "((un frammento..."
    return ('V' in letters, 'S' in letters, 'M' in letters), material


# righe -> blocchi (paragrafi, elenchi, tabelle) --------------------------------

class Span(object):
    def __init__(self, kind, text):
        self.kind, self.text = kind, text


def line_spans(ln):
    """Span (kind,text) di una riga; tutto cio' che non e' grassetto/titoletto diventa 'body'."""
    out = []
    for it in ln.items:
        k, t = it.kind, it.text
        if k in ('it', 'other', 'reg', 'regi'):
            k = 'body'
        if out and out[-1].kind == k:
            out[-1].text += t
        else:
            out.append(Span(k, t))
    return out


HYPHEN_KEEP = None      # parole che, a fine riga, finiscono davvero con un trattino (impostato per lingua)


def join_spans(spans_per_line):
    """Unisce le righe di un paragrafo gestendo la sillabazione a fine riga."""
    flat = []
    for n, spans in enumerate(spans_per_line):
        spans = [Span(s.kind, s.text) for s in spans]
        if n:
            prev = flat[-1] if flat else None
            first = next((s for s in spans if s.text.strip()), None)
            if (prev is not None and re.search(r'\s?-\s*$', prev.text)
                    and first is not None and re.match(r'\s*[a-zà-ú]', first.text)):
                if HYPHEN_KEEP is not None and HYPHEN_KEEP.search(re.sub(r'\s?-\s*$', '', prev.text)):
                    prev.text = prev.text.rstrip()                        # composto: "10-foot"
                else:
                    prev.text = re.sub(r'\s?-\s*$', '', prev.text)       # sillabazione
            else:
                if prev is not None:
                    prev.text = prev.text.rstrip() + ' '
        flat.extend(spans)
    merged = []
    for sp in flat:
        if merged and merged[-1].kind == sp.kind:
            merged[-1].text += sp.text
        else:
            merged.append(Span(sp.kind, sp.text))
    return merged


def render_spans(spans):
    merged = []
    for s in spans:
        if merged and merged[-1].kind == s.kind:
            merged[-1].text += s.text
        else:
            merged.append(Span(s.kind, s.text))
    out = ''
    first = next((n for n, sp in enumerate(merged) if sp.text.strip()), None)
    for n, s in enumerate(merged):
        t = s.text
        # il grassetto vale solo come titoletto a inizio paragrafo: a meta' riga e' il
        # nome di una scheda di statistiche ("oggetto animato"), che l'inglese scrive in tondo
        if s.kind in ('b', 'bi', 'i') and t.strip() and n == first:
            lead = t[:len(t) - len(t.lstrip())]
            trail = t[len(t.rstrip()):]
            mark = '*' if s.kind == 'i' else '**'
            t = lead + mark + t.strip() + mark + trail
        out += t
    out = re.sub(r'(\*)? +([.,;:)])(?=\s|$)', r'\1\2', out)
    return re.sub(r'[ \t]+', ' ', out).strip()


def _cat(prev, t):
    """Accoda il frammento t alla cella prev (sillabazione compresa)."""
    if re.search(r'-\s*$', prev) and re.match(r'\s*[a-zà-ú]', t):
        return re.sub(r'\s*-\s*$', '', prev) + t.lstrip()
    return prev.rstrip() + ' ' + t.lstrip()


def table_markdown(tlines):
    """Righe di una tabella (font GillSans) -> markdown.

    Si leggono gli elementi nell'ordine del flusso PDF. Una cella che va a
    capo riprende una riga piu' in basso (y minore di una riga, ~12 pt) sotto
    la stessa x (le intestazioni sono centrate: tolleranza 16); le celle senza
    posizione seguono nel flusso la cella precedente. Una riga nuova comincia
    con un elemento che sta sotto l'inizio della riga corrente e non e' un
    "a capo" di nessuna cella.
    """
    items = sorted((it for ln in tlines for it in ln.items if it.text.strip()),
                   key=lambda it: it.seq)
    rows, cur, top = [], [], None
    last = None

    def new_cell(it):
        cell = {'x': it.x, 'y': it.y, 't': it.text}
        cur.append(cell)
        return cell

    for it in items:
        if it.text.strip() == '-' and last is not None:             # trattino di sillabazione
            last['t'] = last['t'].rstrip() + '-'
            continue
        if it.x is None:                                            # cella senza posizione
            last = new_cell(it)
            continue
        wrap = None
        for c in cur:
            dy = c['y'] - it.y
            if 1 < dy <= 13.5 and (c['x'] is None or abs(c['x'] - it.x) <= 16):
                wrap = c
        if wrap is not None:
            wrap['t'] = _cat(wrap['t'], it.text)
            wrap['y'] = it.y
            last = wrap
        elif cur and top is not None and it.y < top - 3:            # riga nuova
            rows.append(cur)
            cur, top = [], it.y
            last = new_cell(it)
        else:
            if top is None:
                top = it.y
            last = new_cell(it)
    if cur:
        rows.append(cur)
    rows = [[re.sub(r'\s+', ' ', c['t']).strip() for c in r] for r in rows]
    rows = [r for r in rows if any(r)]
    if not rows:
        return ''
    width = max(len(r) for r in rows)
    md = []
    for n, r in enumerate(rows):
        r = r + [''] * (width - len(r))
        md.append('| ' + ' | '.join(c.replace('|', '/') for c in r) + ' |')
        if n == 0:
            md.append('|' + '---|' * width)
    return '\n'.join(md)


def split_tables(tl):
    """Piu' tabelle di fila: una nuova comincia con una riga solo-'sb' dopo dei dati."""
    groups, cur, seen_data = [], [], False
    for ln in tl:
        header = ln.kinds() == {'sb'}
        if header and seen_data:
            groups.append(cur)
            cur, seen_data = [], False
        cur.append(ln)
        if not header:
            seen_data = True
    groups.append(cur)
    out = []
    for g in groups:
        out.extend(explode_side_by_side(g))
    return out


def explode_side_by_side(group):
    """Due tabelle affiancate (titoli 'sb' sulla stessa riga, lontani): le separa per x."""
    head = group[0]
    xs = [it.x for it in head.items if it.x is not None and it.text.strip()]
    if len(xs) < 2 or head.kinds() != {'sb'} or xs[1] - xs[0] < 60 or len(group) < 2:
        return [group]
    # affiancate solo se la testata sotto ripete due volte le stesse colonne
    words = [it.text.strip() for it in group[1].items if it.text.strip()]
    half = len(words) // 2
    if len(words) % 2 or words[:half] != words[half:]:
        return [group]
    cut = (xs[0] + xs[1]) / 2.0
    sides = ([], [])
    for ln in group:
        parts = ([], [])
        side = 0
        for it in ln.items:
            if it.x is not None:
                side = 0 if it.x < cut else 1
            parts[side].append(it)
        for n in (0, 1):
            if parts[n]:
                nl = Line(ln.page, ln.col, ln.y)
                nl.items, nl.x = parts[n], min([i.x for i in parts[n] if i.x is not None] or [ln.x])
                sides[n].append(nl)
    return [sides[0], sides[1]]


def rich_table_markdown(tl):
    """Tabella a due colonne con celle ricche (grassetto/corsivo, piu' righe):
    la riga comincia dove la prima voce e' un numero."""
    head, rows, cur = [], [], None
    for ln in tl:
        first = next((it for it in ln.items if it.text.strip()), None)
        if first.kind == 'reg' and re.match(r'^\s*\d+\s*$', first.text) and first.x is not None:
            cur = [first.text.strip(), []]
            rows.append(cur)
            rest = [it for it in ln.items if it is not first]
            if rest:
                cur[1].append(rest)
        elif cur is None:
            head += [it.text.strip() for it in ln.items if it.text.strip()]
        else:
            cur[1].append(ln.items)
    out = ['| ' + ' | '.join(head) + ' |', '|' + '---|' * len(head)]
    for num, parts in rows:
        spans_per_line = []
        for items in parts:
            sp = []
            for it in items:
                kind = {'sb': 'b'}.get(it.kind, 'body')
                if sp and sp[-1].kind == kind:
                    sp[-1].text += it.text
                else:
                    sp.append(Span(kind, it.text))
            spans_per_line.append(sp)
        out.append('| %s | %s |' % (num, render_spans(join_spans(spans_per_line)).replace('|', '/')))
    return '\n'.join(out)


def cur_last_kind(cur):
    spans = [sp for sp in cur['lines'][-1] if sp.text.strip()]
    return spans[-1].kind if spans else None


def cur_text(cur):
    return ''.join(sp.text for sp in cur['lines'][-1])


def rel_x(ln):
    """x rispetto al margine della propria colonna (cosi' il cambio colonna non conta)."""
    return ln.x - COL_LEFT[ln.col]


def starts_paragraph(cur, ln):
    """Una riga di testo apre un nuovo paragrafo?

    - le voci di elenco ('li') continuano finche' le righe restano rientrate;
    - un paragrafo normale ha il rientro di prima riga: nuovo paragrafo se la
      riga e' piu' rientrata della precedente (salvo il rientro "appeso" dopo
      un'intestazione in grassetto sulla stessa riga);
    - una riga che inizia in grassetto apre un paragrafo, salvo che prosegua lo
      stesso grassetto (etichetta a capo) o la riga prima finisca con un trattino.
    """
    if cur is None:
        return True
    starts_bold = ln.first_kind() in ('b', 'bi')
    if cur['type'] == 'li':
        if starts_bold and cur_last_kind(cur) != ln.first_kind():
            return True
        return rel_x(ln) < cur['tx'] - 1.5
    if not re.search(r'[.:;?!)"\u201d\u00bb\]]\s*$', cur_text(cur)):
        return False        # la riga prima finisce a meta' frase: e' un rientro/grassetto spurio
    if starts_bold and cur_last_kind(cur) != ln.first_kind():
        return True
    hanging = len(cur['lines']) == 1 and cur['bold_first']
    return (rel_x(ln) - cur['prev_x']) >= 4 and not hanging


def lines_to_blocks(lines):
    """Righe di testo -> lista di blocchi ('p'|'li', spans) / ('table', md)."""
    blocks = []
    i = 0
    cur = None

    def flush():
        nonlocal cur
        if cur:
            blocks.append((cur['type'], join_spans(cur['lines'])))
        cur = None

    while i < len(lines):
        ln = lines[i]
        if ln.kinds() and ln.kinds() <= TABLE_KINDS:
            flush()
            j = i
            while j < len(lines) and lines[j].kinds() and lines[j].kinds() <= TABLE_KINDS:
                j += 1
            for tl in split_tables(lines[i:j]):
                caption = None
                # titolo della tabella: una sola voce 'sb' staccata dalla testata
                if len(tl) > 1 and len(tl[0].items) == 1 and tl[0].first_kind() == 'sb' \
                        and tl[1].kinds() == {'sb'}:
                    caption, tl = tl[0].text().strip(), tl[1:]
                rich = any('regi' in l.kinds() for l in tl)
                md = rich_table_markdown(tl) if rich else table_markdown(tl)
                if caption and blocks and blocks[-1][0] == 'table':
                    # tabelle una dopo l'altra: il titolo serve a distinguerle
                    blocks.append(('p', [Span('b', caption)]))
                elif blocks and blocks[-1][0] == 'table' and not caption \
                        and blocks[-1][1].split('\n')[0] == md.split('\n')[0]:
                    # la stessa tabella che continua nella colonna/pagina dopo
                    blocks[-1] = ('table', blocks[-1][1] + '\n' + '\n'.join(md.split('\n')[2:]))
                    continue
                blocks.append(('table', md))
            i = j
            continue
        spans = line_spans(ln)
        text = ln.text().strip()
        if text.startswith('\u2022'):
            flush()
            for sp in spans:
                sp.text = sp.text.replace('\u2022', '', 1)
            xs = [it.x for it in ln.items if it.x is not None]
            tx = (xs[1] - COL_LEFT[ln.col]) if len(xs) > 1 else 11.0     # dove comincia il testo dopo il pallino
            cur = {'type': 'li', 'lines': [spans], 'x0': rel_x(ln), 'prev_x': rel_x(ln),
                   'bold_first': False, 'tx': tx}
        elif starts_paragraph(cur, ln):
            flush()
            cur = {'type': 'p', 'lines': [spans], 'x0': rel_x(ln), 'prev_x': rel_x(ln),
                   'bold_first': ln.first_kind() in ('b', 'bi')}
        else:
            cur['lines'].append(spans)
            cur['prev_x'] = rel_x(ln)
        i += 1
    flush()
    return blocks


def strip_statblocks(lines):
    """Toglie i blocchi di statistiche (font Optima): nell'EN di open5e non ci sono."""
    out, i = [], 0
    while i < len(lines):
        ln = lines[i]
        nxt = lines[i + 1] if i + 1 < len(lines) else None
        is_name = (ln.kinds() == {'sb'} and nxt is not None and 'stat' in nxt.kinds())
        if is_name or 'stat' in ln.kinds():
            i += 1
            while i < len(lines) and (lines[i].kinds() & {'stat'} or lines[i].kinds() <= TABLE_KINDS):
                i += 1
            continue
        out.append(ln)
        i += 1
    return out


def blocks_to_markdown(blocks):
    parts, prev = [], None
    for typ, data in blocks:
        txt = data if typ == 'table' else render_spans(data)
        if not txt:
            continue
        if typ == 'li':
            txt = '- ' + txt
        sep = '\n' if (typ == 'li' and prev == 'li') else '\n\n'
        parts.append((sep, txt))
        prev = typ
    return ''.join((s if n else '') + t for n, (s, t) in enumerate(parts))


def apply_fixes(prof, text):
    for rx, repl in prof['fixes']:
        text = rx.sub(repl, text)
    return text


def parse_spell(prof, name, sub, body):
    m = prof['subtitle'].match(sub)
    if m.group('school'):
        school_raw, level = m.group('school'), int(m.group('level'))
    else:
        school_raw, level = m.group('cschool'), 0
    school = prof['schools'].get(school_raw.lower())
    if not school:
        die('scuola sconosciuta %r (%s)' % (school_raw, name))
    classes = []
    for c in re.split(r'\s*,\s*', m.group('classes').strip()):
        c = c.strip().lower()
        if c not in prof['classes']:
            die('classe sconosciuta %r (%s)' % (c, name))
        classes.append(prof['classes'][c])
    f_cast, f_range, f_comp, f_dur = prof['labels']
    fields, text_lines = split_header(body, prof['labels'], prof['typos'])
    (v, s, mat), material = parse_components(fields[f_comp])
    cast = fields[f_cast]
    ritual = bool(re.search(prof['ritual'], cast))
    cast = re.sub(prof['ritual'], '', cast).strip()
    dur = fields[f_dur]
    conc = dur.lower().startswith(prof['conc'])
    blocks = lines_to_blocks(strip_statblocks(text_lines))
    desc_blocks, higher_blocks, in_higher = [], [], False
    for typ, data in blocks:
        lead = next((n for n, sp in enumerate(data) if sp.text.strip()), None) if typ == 'p' else None
        if lead is not None and data[lead].kind == 'bi' \
                and render_spans([data[lead]]).strip('*').strip() in prof['higher']:
            in_higher = True
            data = data[lead + 1:]
            if not any(sp.text.strip() for sp in data):
                continue
        (higher_blocks if in_higher else desc_blocks).append((typ, data))
    return {
        'level': level, 'school': school, 'classes': sorted(classes),
        'v': v, 's': s, 'm': mat, 'ritual': ritual, 'concentration': conc,
        'name': name,
        'castingTime': cap(cast),
        'range': cap(fields[f_range]),
        'duration': cap(dur),
        'material': material,
        'desc': apply_fixes(prof, blocks_to_markdown(desc_blocks)),
        # refuso del PDF italiano (Nube mortale, Evoca elementale): "slot di livello superiore al 4º" per un incantesimo di 5º
        'higher': re.sub(r'(per ogni slot (?:incantesimo )?di livello superiore al )\d(?=º)', r'\g<1>%d' % level,
                         apply_fixes(prof, blocks_to_markdown(higher_blocks))),
    }


def read_pdf(path, lang):
    global HYPHEN_KEEP
    prof = PROFILES[lang]
    HYPHEN_KEEP = prof['keep_hyphen']
    return [parse_spell(prof, *seg) for seg in segment_spells(extract_lines(path, prof), prof)]


# ---------------------------------------------------------------- abbinamento -

AREA_RE = re.compile(
    r'(\d+)-foot(?:-radius|-long)?,?(?: \d+-foot-(?:wide|high))? ?(?:radius )?'
    r'(Sphere|Cube|Cone|Line|Emanation|Cylinder)', re.I)


# Rimedi alla regex: falsi positivi (area incidentale) a None, falsi negativi scritti a mano.
def _a(shape, feet):
    return {'shape': shape, 'feet': feet}


AREA_OVERRIDES = {
    'druidcraft': None, 'elementalism': None, 'minor-illusion': None, 'alarm': None,
    'create-or-destroy-water': None, 'silent-image': None, 'phantasmal-force': None,
    'major-image': None, 'glyph-of-warding': None, 'plant-growth': None, 'fabricate': None,
    'hallucinatory-terrain': None, 'creation': None, 'heroes-feast': None,
    'programmed-illusion': None, 'fire-storm': None, 'magnificent-mansion': None,
    'symbol': None, 'conjure-minor-elementals': None, 'conjure-woodland-beings': None,
    'entangle': _a('cube', 20), 'grease': _a('cube', 10), 'black-tentacles': _a('cube', 20),
    'gust-of-wind': _a('line', 60), 'call-lightning': _a('cylinder', 60),
    'magic-circle': _a('cylinder', 10), 'globe-of-invulnerability': _a('emanation', 10),
    'reverse-gravity': _a('cylinder', 50), 'control-water': _a('cube', 100),
}


def spell_area(desc_en, key=''):
    k = key.replace('srd-2024_', '')
    if k in AREA_OVERRIDES:
        return AREA_OVERRIDES[k]
    m = AREA_RE.search(desc_en or '')
    return _a(m.group(2).lower(), int(m.group(1))) if m else None


def sig_of(level, school, classes, v, s, m, ritual, conc):
    return (level, school, tuple(sorted(classes)), v, s, m, ritual, conc)


def dice_of(*texts):
    return tuple(sorted(re.findall(r'\d+d\d+', ' '.join(texts))))


def match(it_list, en):
    overrides = {}
    if os.path.exists(OVERRIDES_PATH):
        with open(OVERRIDES_PATH, encoding='utf-8') as f:
            overrides = json.load(f)
    by_it = {v: k for k, v in overrides.items()}      # nome it -> chiave en
    en_sig = collections.defaultdict(list)
    for k, e in en.items():
        c = e['components']
        en_sig[sig_of(e['level'], e['school'], e['classes'], c['v'], c['s'], c['m'],
                      e['ritual'], e['concentration'])].append(k)
    taken, pairs, unmatched = set(), {}, []
    pending = []
    for it in it_list:
        nm = it['it']['name']
        if nm in by_it:
            key = by_it[nm]
            if key not in en or key in taken:
                unmatched.append((nm, 'override non valido: %s' % key))
                continue
            pairs[key] = it
            taken.add(key)
        else:
            pending.append(it)
    # firma unica
    groups = collections.defaultdict(list)
    for it in pending:
        groups[sig_of(it['level'], it['school'], it['classes'], it['v'], it['s'], it['m'],
                      it['ritual'], it['concentration'])].append(it)
    for sg, its in groups.items():
        cands = [k for k in en_sig.get(sg, []) if k not in taken]
        if len(its) == 1 and len(cands) == 1:
            pairs[cands[0]] = its[0]
            taken.add(cands[0])
            continue
        # a parità di firma: multiinsieme dei dadi
        by_dice = collections.defaultdict(list)
        for k in cands:
            by_dice[dice_of(en[k]['en']['desc'], en[k]['en']['higher'])].append(k)
        left = []
        for it in its:
            d = dice_of(it['it']['desc'], it['it']['higher'])
            ks = [k for k in by_dice.get(d, []) if k not in taken]
            ids = [x for x in its if dice_of(x['it']['desc'], x['it']['higher']) == d]
            if len(ks) == 1 and len(ids) == 1:
                pairs[ks[0]] = it
                taken.add(ks[0])
            else:
                left.append(it)
        for it in left:
            cands2 = ['%s (dadi %s)' % (k, ' '.join(dice_of(en[k]['en']['desc'], en[k]['en']['higher'])) or '-')
                      for k in cands if k not in taken]
            unmatched.append((it['it']['name'], 'firma %s dadi %s candidati: %s' % (
                sg, ' '.join(dice_of(it['it']['desc'], it['it']['higher'])) or '-',
                '; '.join(cands2) or 'nessuno')))
    return pairs, unmatched


# ---------------------------------------------------------------- sospetti ----

DURATION_START = re.compile(r'^(fino a \d+|\d+ (ore|ora|minuti|minuto|giorni|round)|ore\b|minuti\b)', re.I)


def no_tables(text):
    return '\n'.join(l for l in text.split('\n') if not l.startswith('|'))


def lead_number(text):
    m = re.match(r'\s*(\d+)', text or '')
    return m.group(1) if m else None


def suspects(spells):
    out = []
    for s in spells:
        for lang in ('en', 'it'):
            d = s[lang]
            tag = '%s [%s]' % (s['key'], lang)
            if not d['desc'].strip():
                out.append('%s: desc vuota' % tag)
            if DURATION_START.match(d['desc'].strip()):
                out.append('%s: desc inizia con una durata' % tag)
            for fld in ('desc', 'higher', 'material', 'castingTime', 'range', 'duration'):
                v = d[fld]
                if v.count('(') != v.count(')'):
                    out.append('%s: parentesi sbilanciate in %s' % (tag, fld))
                if 'System Reference' in v or 'Reference Document' in v:
                    out.append('%s: residuo "System Reference Document" in %s' % (tag, fld))
                if re.search(r'\w- ?\n?\w', v) and lang == 'it' and fld in ('desc', 'higher') and re.search(r'[a-zà-ú]- [a-zà-ú]', v):
                    out.append('%s: possibile sillabazione residua in %s' % (tag, fld))
                if '  ' in v or '­' in v:
                    out.append('%s: spazi doppi o trattino morbido in %s' % (tag, fld))
            if d['desc'] and d['higher'] and d['desc'].strip().endswith(d['higher'].strip()):
                out.append('%s: higher duplicato in desc' % tag)
        if s['it']['desc'].count('|') != s['en']['desc'].count('|') and \
                (s['it']['desc'].count('\n|') == 0) != (s['en']['desc'].count('\n|') == 0):
            out.append('%s: tabella presente in una sola lingua' % s['key'])
        for lang in ('en', 'it'):
            if s['components']['m'] != bool(s[lang]['material']):
                out.append('%s [%s]: componente M e testo del materiale non coerenti' % (s['key'], lang))
        if lead_number(s['it']['castingTime']) != lead_number(s['en']['castingTime']):
            out.append('%s: tempo di lancio diverso tra IT (%s) e EN (%s)'
                       % (s['key'], s['it']['castingTime'], s['en']['castingTime']))
        if bool(s['it']['higher']) != bool(s['en']['higher']):
            out.append('%s: higher presente in una sola lingua' % s['key'])
        if dice_of(no_tables(s['it']['desc']), s['it']['higher']) != \
                dice_of(no_tables(s['en']['desc']), s['en']['higher']):
            out.append('%s: espressioni di dadi diverse tra IT e EN' % s['key'])
    return out


# ---------------------------------------------------------------- main --------

def norm_name(n):
    return re.sub(r'[^a-z0-9]+', '', n.lower())


def parse_pipes(s):
    """Tabella markdown "schiacciata" su una riga: '| a | b | |---|---| | 1 | 2 | testo'.
    Restituisce (tabella markdown, testo che segue)."""
    toks = s.split('|')
    i, header = 1, []
    while i < len(toks) and toks[i].strip():
        header.append(toks[i].strip())
        i += 1
    n = len(header)
    rows, i = [header], i + 1
    trailing = ''
    while i < len(toks):
        row = toks[i:i + n]
        if len(row) < n or any(not t.strip() for t in row):
            trailing = '|'.join(toks[i:])
            break
        if not all(re.fullmatch(r'\s*:?-{2,}:?\s*', t) for t in row):
            rows.append([t.strip() for t in row])
        nxt = toks[i + n] if i + n < len(toks) else None
        if nxt is not None and not nxt.strip():
            i += n + 1
        else:
            trailing = '|'.join(toks[i + n:])
            break
    md = ['| ' + ' | '.join(rows[0]) + ' |', '|' + '---|' * n]
    md += ['| ' + ' | '.join(r) + ' |' for r in rows[1:]]
    return '\n'.join(md), trailing.strip()


def fix_inline_tables(desc):
    """open5e a volte scrive le tabelle su una riga ("Table: Titolo | a | b | ...").
    Le riporta a tabelle markdown; il titolo resta (in grassetto) solo tra due
    tabelle di fila, dove serve a distinguerle."""
    out, rest, prev_table = [], desc, False
    while True:
        m = re.search(r'Table:\s*([^|\n]*?)\s*\|', rest)
        if not m:
            break
        before = rest[:m.start()].strip()
        if before:
            out.append(before)
            prev_table = False
        if m.group(1).strip() and prev_table:
            out.append('**%s**' % m.group(1).strip())
        table, rest = parse_pipes(rest[m.end() - 1:])
        out.append(table)
        prev_table = True
    if rest:
        out.append(rest)
    return '\n\n'.join(out)


def plain_markdown(text):
    """Solo grassetto: gli stili grassetto-corsivo di open5e (***x***, **_x_**) diventano
    **x**, il corsivo semplice cade."""
    text = re.sub(r'\*\*\*_?(.+?)_?\*\*\*', r'**\1**', text)
    text = re.sub(r'\*\*_(.+?)_\*\*', r'**\1**', text)
    text = re.sub(r'(?<![*\w])\*(?!\*)([^*\n]+?)\*(?!\*)', r'\1', text)
    text = re.sub(r'(?<![\w])_([^_\n]+?)_(?![\w])', r'\1', text)
    text = text.replace('\u2019', "'").replace('\u201c', '"').replace('\u201d', '"')
    text = re.sub(r'\s*#{1,6}\s+[^\n]*$', '', text)              # titolo di sezione rimasto in coda
    text = re.sub(r'\*\*([^*\n]+?)\*\*([.:])', r'**\1\2**', text)  # "**Titolo**." -> "**Titolo.**"
    return re.sub(r'(?<=\S) {2,}', ' ', text)


def has_flat_list(desc):
    """Elenco schiacciato su una riga (" - Voce - Voce"), difetto di open5e."""
    return any(len(re.findall(r'\S - [A-Z"\u201c*(]', l)) >= 2 for l in desc.split('\n')
               if not l.lstrip().startswith('|'))


def word_bag(text):
    t = text.lower().replace('\u2019', "'")
    return collections.Counter(re.findall(r"[a-z0-9]+", re.sub(r'[*_|]|-{3,}', ' ', t)))


def fill_holes(desc, pdf_desc):
    """open5e ha dei buchi (paragrafi mancanti). Se il PDF non ha tabelle (le sue
    tabelle non hanno celle leggibili) si prende il suo testo; altrimenti si
    inseriscono i paragrafi mancanti prima del blocco open5e che segue."""
    if '|' not in pdf_desc:
        return pdf_desc
    blocks = desc.split('\n\n')
    have = word_bag(desc)
    pdf_blocks = [b for b in pdf_desc.split('\n\n') if not b.lstrip().startswith('|')]
    for n, pb in enumerate(pdf_blocks):
        pw = word_bag(pb)
        if sum((pw - have).values()) <= 2:
            continue
        for later in pdf_blocks[n + 1:]:
            lw = word_bag(later)
            pos = next((k for k, ob in enumerate(blocks)
                        if sum((lw - word_bag(ob)).values()) <= 2), None)
            if pos is not None:
                blocks.insert(pos, pb)
                break
        else:
            blocks.append(pb)
    return '\n\n'.join(blocks)


def merge_en_pdf(en, en_pdf):
    """open5e ha qualche buco (descrizione vuota, tabelle schiacciate su una
    riga, paragrafi o 'higher' mancanti): si completa col PDF inglese ufficiale."""
    by_name = dict((norm_name(r['name']), r) for r in en_pdf)
    if len(by_name) != len(en_pdf):
        die('nomi inglesi duplicati nel PDF')
    notes = []
    for key, e in en.items():
        r = by_name.get(norm_name(e['en']['name']))
        if r is None:
            die('incantesimo %s non trovato nel PDF inglese' % e['en']['name'])
        d = e['en']
        if r['castingTime']:
            # open5e codifica i 10 minuti come '1minute' e 8/12/24 ore come '1hour':
            # il tempo del PDF inglese vince sempre (e porta il testo dell'innesco, come l'italiano)
            d['castingTime'] = r['castingTime']
        if not e['en']['material'] and e['components']['m'] and r['material']:
            e['en']['material'] = r['material'].replace('\u2019', "'")          # open5e lo lascia vuoto (es. Jump)
            notes.append('%s: material dal PDF inglese' % key)
        if 'Table:' in d['desc']:
            d['desc'] = fix_inline_tables(d['desc'])
            notes.append('%s: tabelle su una riga riscritte' % key)
        if not d['higher'] and r['higher']:
            notes.append('%s: higher dal PDF inglese' % key)
            d['higher'] = r['higher']
        missing = word_bag(r['desc'] + ' ' + r['higher']) - word_bag(d['desc'] + ' ' + d['higher'])
        if has_flat_list(d['desc']) and '|' not in r['desc']:
            notes.append('%s: elenco su una riga, testo dal PDF inglese' % key)
            d['desc'] = r['desc']
        elif sum(missing.values()) > 3:
            notes.append('%s: %d parole mancanti in open5e, testo dal PDF inglese'
                         % (key, sum(missing.values())))
            d['desc'] = fill_holes(d['desc'], r['desc']) if d['desc'] else r['desc']
        d['desc'], d['higher'] = plain_markdown(d['desc']), plain_markdown(d['higher'])
        for wrong, right in EN_TEXT_FIXES:
            if wrong in d['desc']:
                d['desc'] = d['desc'].replace(wrong, right)
                notes.append('%s: trattino ripristinato (%s)' % (key, right))
    return notes


def download(url, dest):
    req = urllib.request.Request(url, headers={'User-Agent': 'dnd-tracker-build/1.0'})
    with urllib.request.urlopen(req, timeout=120) as r, open(dest, 'wb') as f:
        f.write(r.read())


def as_it(rec):
    out = dict((k, v) for k, v in rec.items()
               if k in ('level', 'school', 'classes', 'v', 's', 'm', 'ritual', 'concentration'))
    out['it'] = dict((k, rec[k]) for k in
                     ('name', 'castingTime', 'range', 'duration', 'material', 'desc', 'higher'))
    return out


def main():
    if len(sys.argv) not in (2, 3):
        die('uso: build-spells.py <pdf-it> [<pdf-en>]')
    en_pdf_path = sys.argv[2] if len(sys.argv) == 3 else None
    if en_pdf_path is None:
        en_pdf_path = os.path.join(tempfile.mkdtemp(prefix='srd-en-'), 'EN_SRD.pdf')
        download(EN_PDF_URL, en_pdf_path)
    en_raw = fetch_en()
    if len(en_raw) != EXPECTED:
        die('open5e restituisce %d incantesimi invece di %d' % (len(en_raw), EXPECTED))
    en = build_en(en_raw)
    en_pdf = read_pdf(en_pdf_path, 'en')
    it_pdf = read_pdf(sys.argv[1], 'it')
    print('IT: %d incantesimi letti dal PDF, EN: %d da open5e, %d dal PDF inglese'
          % (len(it_pdf), len(en), len(en_pdf)))
    for n in merge_en_pdf(en, en_pdf):
        print('  EN: ' + n)
    it_list = [as_it(r) for r in it_pdf]
    pairs, unmatched = match(it_list, en)
    print('%d abbinati, %d non abbinati' % (len(pairs), len(unmatched)))
    for nm, why in unmatched:
        print('  NON ABBINATO: %s -- %s' % (nm, why))
    spells = []
    for key in sorted(pairs, key=lambda k: (en[k]['level'], en[k]['en']['name'])):
        e, it = en[key], pairs[key]
        e = dict(e)
        e['it'] = it['it']
        e['area'] = spell_area(e['en']['desc'], e['key'])
        spells.append(e)
    sus = suspects(spells)
    for key, it in pairs.items():      # gli override saltano il controllo della firma: lo si rifa' qui
        e = en[key]
        c = e['components']
        if sig_of(it['level'], it['school'], it['classes'], it['v'], it['s'], it['m'],
                  it['ritual'], it['concentration']) != \
                sig_of(e['level'], e['school'], e['classes'], c['v'], c['s'], c['m'],
                       e['ritual'], e['concentration']):
            sus.append('%s: firma IT diversa da EN (%s)' % (key, it['it']['name']))
    print('Sospetti: %d' % len(sus))
    for s in sus:
        print('  - ' + s)
    ok = len(pairs) == EXPECTED and not unmatched and len(it_list) == EXPECTED
    if ok:
        os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
        with open(OUT_PATH, 'w', encoding='utf-8') as f:
            json.dump({'source': 'SRD 5.2.1', 'license': 'CC-BY-4.0', 'spells': spells},
                      f, ensure_ascii=False, indent=1)
            f.write('\n')
        print('Scritto %s (%d incantesimi)' % (os.path.relpath(OUT_PATH, ROOT), len(spells)))
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main()
