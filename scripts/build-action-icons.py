#!/usr/bin/env python3
"""Genera data/action-icons.json e la sezione icone di CREDITS.md da scripts/action-icons-src.json.
Solo libreria standard. Esce con codice != 0 se un'icona non si scarica o una chiave non è nel libro."""
import json, re, sys, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / 'scripts' / '.icon-cache'
URL = 'https://raw.githubusercontent.com/game-icons/icons/master/%s.svg'
AUTHORS = {'lorc': 'Lorc', 'delapouite': 'Delapouite', 'skoll': 'Skoll', 'sbed': 'Sbed', 'zeromancer': 'Zeromancer', 'cathelineau': 'Cathelineau',
           'lord-berandas': 'Lord Berandas', 'darkzaitzev': 'DarkZaitzev', 'felbrigg': 'Felbrigg', 'carl-olsen': 'Carl Olsen',
           'caro-asercion': 'Caro Asercion', 'willdabeast': 'Willdabeast', 'faithtoken': 'Faithtoken', 'badges': 'Badges'}
BG = 'M0 0h512v512H0z'

def fetch(path):
    f = CACHE / (path.replace('/', '__') + '.svg')
    if not f.exists():
        CACHE.mkdir(exist_ok=True)
        f.write_bytes(urllib.request.urlopen(URL % path, timeout=30).read())
    return f.read_text()

def paths(svg):
    return [d for d in re.findall(r'<path[^>]*?\sd="([^"]+)"', svg) if d != BG]

src = json.loads((ROOT / 'scripts' / 'action-icons-src.json').read_text())
book = {s['key'] for s in json.loads((ROOT / 'data' / 'spells-2024.json').read_text())['spells']}
bad = [k for k in src['spells'] if k not in book]
if bad:
    sys.exit('chiavi non nel libro: %s' % bad)

out, credits = {}, []
for group in ('spells', 'icons'):
    for key, path in src[group].items():
        try:
            d = paths(fetch(path))
        except Exception as e:
            sys.exit('%s non scaricata: %s' % (path, e))
        if not d:
            sys.exit('%s senza tracciati' % path)
        out[key] = d
        a, n = path.split('/')
        credits.append((key if group == 'icons' else None, n, AUTHORS.get(a, a)))

(ROOT / 'data' / 'action-icons.json').write_text(
    json.dumps(dict(sorted(out.items())), separators=(',', ':'), ensure_ascii=False))

rows = ['| Nome nel sito | Nome originale | Autore |', '|---|---|---|']
rows += ['| `%s` | %s | %s |' % (k, n, a) for k, n, a in credits if k]
spell_rows = sorted({(n, a) for k, n, a in credits if not k})
sec = ('## Icone della barra azioni\n\nIcone da [game-icons.net](https://game-icons.net), licenza '
       '[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Gli incantesimi usano %d icone '
       '(nome originale e autore sotto); le altre hanno un nome nel sito.\n\n' % len(spell_rows) + '\n'.join(rows) +
       '\n\nIcone degli incantesimi: ' + ', '.join('%s (%s)' % s for s in spell_rows) + '.\n')
c = ROOT / 'CREDITS.md'
t = c.read_text()
if '## Icone della barra azioni' in t:
    t = re.sub(r'## Icone della barra azioni\n.*?(?=\n## |\Z)', lambda m: sec, t, flags=re.S)
else:
    t = t.rstrip('\n') + '\n\n' + sec
c.write_text(t)
print('ok', len(out))
