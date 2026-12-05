#!/usr/bin/env python3
"""Join missing Indian city PINs to GeoNames postal data, conservatively.

Usage: python scripts/build-india-postal.py /path/to/IN.zip
Download https://download.geonames.org/export/zip/IN.zip and review its readme/license.
Only unambiguous exact place matches (after postal-office suffix normalization)
are used; this deliberately leaves unknown cities blank rather than inventing PINs.
"""
import collections
import csv
import hashlib
import json
from pathlib import Path
import re
import sys
import unicodedata
import zipfile

root = Path(__file__).resolve().parent.parent
archive = Path(sys.argv[1])
source = (root / 'src/data/locations.ts').read_text()
locations, _ = json.JSONDecoder().raw_decode(source.split('=', 1)[1].lstrip())
india = locations['IN']
state_codes = {entry['state']: entry['stateCode'] for entry in india}
aliases = {'Andaman & Nicobar Islands': 'AN', 'Jammu & Kashmir': 'JK',
           'Pondicherry': 'PY', 'Dadra and Nagar Haveli and Daman and Diu': 'DH'}

def normalize(value):
    value = unicodedata.normalize('NFKD', value).encode('ascii', 'ignore').decode().lower()
    value = re.sub(r'\s+(?:g\.?p\.?o\.?|h\.?o\.?|s\.?o\.?)\s*$', '', value)
    return re.sub(r'[^a-z0-9]', '', value)

rows = collections.defaultdict(list)
with zipfile.ZipFile(archive) as z:
    for row in csv.reader(z.read('IN.txt').decode('utf-8').splitlines(), delimiter='\t'):
        if len(row) < 7 or not re.fullmatch(r'\d{6}', row[1]):
            continue
        state = aliases.get(row[3], state_codes.get(row[3]))
        if state == 'JK' and row[5] in ('Kargil', 'Leh'):
            state = 'LA'
        if state:
            rows[(state, normalize(row[2]))].append(row)

out = {}
for region in india:
    for city, pin in region['cities']:
        if pin:
            continue
        matches = rows[(region['stateCode'], normalize(city))]
        # An identical name can occur in different areas. Do not guess across PIN zones.
        if not matches or len({r[1][:3] for r in matches}) != 1:
            continue
        def rank(row):
            office = row[2].lower()
            return (not bool(re.search(r'\b(?:g\.?p\.?o\.?|h\.?o\.?)\s*$', office)), row[1], office)
        out.setdefault(region['stateCode'], {})[city.lower()] = min(matches, key=rank)[1]

sha = hashlib.sha256(archive.read_bytes()).hexdigest()
content = ('// GeoNames IN postal codes, CC BY 4.0; https://www.geonames.org/\n'
           f'// Input IN.zip SHA-256: {sha}\n'
           '// Conservative exact-name joins only; codes are approximate for synthetic addresses.\n'
           'const indiaPostal: Record<string, Record<string, string>> = '
           + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';\nexport default indiaPostal;\n')
(root / 'src/data/india-postal.ts').write_text(content)
print('Added', sum(map(len, out.values())), 'previously missing city PINs.')
