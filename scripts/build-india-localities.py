#!/usr/bin/env python3
"""Build conservative Indian postal-area fixtures from GeoNames' CC BY 4.0 IN.zip.

Usage: python scripts/build-india-localities.py /path/to/IN.zip
A city must match a GeoNames district exactly within the same state. Each chosen
postal-area name and PIN comes from the same input row. Not a delivery directory.
"""
import collections,csv,hashlib,json,re,sys,unicodedata,zipfile
from pathlib import Path
root=Path(__file__).resolve().parent.parent;archive=Path(sys.argv[1]);source=(root/'src/data/locations.ts').read_text();locations,_=json.JSONDecoder().raw_decode(source.split('=',1)[1].lstrip())
india=locations['IN'];postal_text=(root/'src/data/india-postal.ts').read_text();postal,_=json.JSONDecoder().raw_decode(postal_text.split('=',1)[1].lstrip());codes={r['state']:r['stateCode'] for r in india};codes.update({'Andaman & Nicobar Islands':'AN','Jammu & Kashmir':'JK','Pondicherry':'PY','Dadra and Nagar Haveli and Daman and Diu':'DH'})
def norm(s):return re.sub(r'[^a-z0-9]','',unicodedata.normalize('NFKD',s).encode('ascii','ignore').decode().lower())
rows=collections.defaultdict(set)
with zipfile.ZipFile(archive) as z:
 for r in csv.reader(z.read('IN.txt').decode('utf8').splitlines(),delimiter='\t'):
  if len(r)<7 or not re.fullmatch(r'\d{6}',r[1]):continue
  state=codes.get(r[3]);district=norm(r[5]);place=r[2].strip()
  if state=='JK' and district in ('kargil','leh'):state='LA'
  if not state or not district or not place or re.search(r'\b(?:G\.?P\.?O\.?|H\.?O\.?|S\.?O\.?)\s*$',place,re.I):continue
  rows[(state,district)].add((place,r[1]))
out={}
for region in india:
 for city,pin in region['cities']:
  pin=pin or postal.get(region['stateCode'],{}).get(city.lower(),'')
  if not re.fullmatch(r'\d{6}',pin):continue
  matches=sorted((place,code) for place,code in rows.get((region['stateCode'],norm(city)),set()) if code==pin)
  if matches:out.setdefault(region['stateCode'],{})[city.lower()]=matches
sha=hashlib.sha256(archive.read_bytes()).hexdigest()
content='// GeoNames postal areas, CC BY 4.0; https://www.geonames.org/\n// Input IN.zip SHA-256: '+sha+'\n// State/district exact-name joins; postal areas are examples, not delivery addresses.\nconst indiaLocalities: Record<string, Record<string, [string, string][]>> = '+json.dumps(out,ensure_ascii=False,separators=(',',':'))+';\nexport default indiaLocalities;\n'
(root/'src/data/india-localities.ts').write_text(content)
print('Indian cities with matched postal areas:',sum(map(len,out.values())))
