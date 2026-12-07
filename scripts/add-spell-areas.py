#!/usr/bin/env python3
"""Aggiunge `area` ({shape, feet} | None) a ogni incantesimo di data/spells-2024.json,
ricavandola dal testo inglese. Stessa funzione di build-spells.py."""
import json
import os
import re
import collections

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATH = os.path.join(ROOT, 'data', 'spells-2024.json')

AREA_RE = re.compile(
    r'(\d+)-foot(?:-radius|-long)?,?(?: \d+-foot-(?:wide|high))? ?(?:radius )?'
    r'(Sphere|Cube|Cone|Line|Emanation|Cylinder)', re.I)


def spell_area(desc_en):
    m = AREA_RE.search(desc_en or '')
    return {'shape': m.group(2).lower(), 'feet': int(m.group(1))} if m else None


if __name__ == '__main__':
    with open(PATH, encoding='utf-8') as f:
        data = json.load(f)
    for s in data['spells']:
        s['area'] = spell_area(s['en']['desc'])
    with open(PATH, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write('\n')
    c = collections.Counter(s['area']['shape'] if s['area'] else None for s in data['spells'])
    print(dict(c))
    for s in data['spells']:
        if s['area']:
            print(s['key'], s['area'])
