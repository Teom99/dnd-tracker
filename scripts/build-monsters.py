#!/usr/bin/env python3
"""Genera data/monsters-2024.json: i 331 mostri SRD 5.2.1 (solo inglese).

Uso:  python3 scripts/build-monsters.py
Dipendenze: nessuna (solo standard library). Serve la rete.

Fonte
- open5e v2, documento `srd-2024`: /v2/creatures/?document__key=srd-2024,
  paginato (si segue `next`). I testi non sono modificati.

Controlli (codice di uscita diverso da 0 se falliscono)
- i mostri devono essere esattamente 331;
- ogni azione deve avere un `action_type` tra ACTION, BONUS_ACTION, REACTION,
  LEGENDARY_ACTION.

Formato di uscita: vedi il piano del bestiario (docs/superpowers). Campi vuoti:
stringa "", oggetto {} o lista [], mai null.
"""
import json
import os
import sys
import urllib.request

EXPECTED = 331
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT_PATH = os.path.join(ROOT, 'data', 'monsters-2024.json')
URL = 'https://api.open5e.com/v2/creatures/?document__key=srd-2024&limit=100'

ABIL = {'strength': 'str', 'dexterity': 'dex', 'constitution': 'con',
        'intelligence': 'int', 'wisdom': 'wis', 'charisma': 'cha'}
KINDS = {'ACTION': 'actions', 'BONUS_ACTION': 'bonusActions',
         'REACTION': 'reactions', 'LEGENDARY_ACTION': 'legendaryActions'}


def fetch_all():
    out, url = [], URL
    while url:
        req = urllib.request.Request(url, headers={'User-Agent': 'build-monsters'})
        with urllib.request.urlopen(req, timeout=60) as r:
            page = json.load(r)
        out.extend(page['results'])
        url = page.get('next')
    return out


def entry(x):
    return {'name': x.get('name') or '', 'desc': x.get('desc') or ''}


def convert(c, errors):
    cr = c['challenge_rating']
    cr = int(cr) if cr == int(cr) else cr
    speed = {k: v for k, v in (c.get('speed') or {}).items() if k != 'unit'}
    if (c.get('speed_all') or {}).get('hover'):
        speed['hover'] = True
    senses = {}
    for k in ('blindsight', 'darkvision', 'tremorsense', 'truesight'):
        v = c.get(k + '_range')
        if v and v > 0:
            senses[k] = v
    ri = c.get('resistances_and_immunities') or {}
    lists = {v: [] for v in KINDS.values()}
    acts = sorted(c.get('actions') or [], key=lambda a: a.get('order_in_statblock') or 0)
    for a in acts:
        t = a.get('action_type')
        if t not in KINDS:
            errors.append('%s: action_type %r' % (c['key'], t))
            continue
        lists[KINDS[t]].append(entry(a))
    pb = c.get('proficiency_bonus')
    if pb is None:
        pb = 2 + max(0, int((cr - 1) // 4)) if cr >= 1 else 2
    sub = c.get('subcategory')
    return {
        'key': c['key'].replace('srd-2024_', '', 1),
        'name': c['name'],
        'size': c['size']['key'],
        'type': c['type']['key'],
        'subcategory': sub or '',
        'alignment': c.get('alignment') or '',
        'cr': cr,
        'xp': c.get('experience_points') or 0,
        'pb': pb,
        'ac': c.get('armor_class') or 0,
        'acDetail': c.get('armor_detail') or '',
        'hp': c.get('hit_points') or 0,
        'hitDice': c.get('hit_dice') or '',
        'initBonus': c.get('initiative_bonus') or 0,
        'speed': speed,
        'abilities': {ABIL[k]: v for k, v in (c.get('ability_scores') or {}).items()},
        'saves': {ABIL[k]: v for k, v in (c.get('saving_throws') or {}).items()},
        'skills': dict(c.get('skill_bonuses') or {}),
        'senses': senses,
        'passive': c.get('passive_perception') or 0,
        'languages': (c.get('languages') or {}).get('as_string') or '',
        'immunities': ri.get('damage_immunities_display') or '',
        'resistances': ri.get('damage_resistances_display') or '',
        'vulnerabilities': ri.get('damage_vulnerabilities_display') or '',
        'conditionImmunities': ri.get('condition_immunities_display') or '',
        'traits': [entry(t) for t in (c.get('traits') or [])],
        **lists,
    }


def main():
    raw = fetch_all()
    errors = []
    monsters = [convert(c, errors) for c in raw]
    monsters.sort(key=lambda m: m['name'])
    if len(monsters) != EXPECTED:
        errors.append('mostri: %d invece di %d' % (len(monsters), EXPECTED))
    if errors:
        print('\n'.join(errors), file=sys.stderr)
        sys.exit(1)
    data = {'source': 'open5e v2 srd-2024', 'license': 'CC-BY-4.0',
            'count': len(monsters), 'monsters': monsters}
    with open(OUT_PATH, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=None, separators=(',', ':'))
    print('%d mostri' % len(monsters))


if __name__ == '__main__':
    main()
