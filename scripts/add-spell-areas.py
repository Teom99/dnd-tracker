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


if __name__ == '__main__':
    with open(PATH, encoding='utf-8') as f:
        data = json.load(f)
    for s in data['spells']:
        s['area'] = spell_area(s['en']['desc'], s['key'])
    with open(PATH, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write('\n')
    c = collections.Counter(s['area']['shape'] if s['area'] else None for s in data['spells'])
    print(dict(c))
    for s in data['spells']:
        if s['area']:
            print(s['key'], s['area'])
