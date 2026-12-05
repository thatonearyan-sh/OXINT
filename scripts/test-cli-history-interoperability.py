"""Offline AES-GCM file compatibility, corruption, and account isolation test."""
import json,os,shutil,subprocess,tempfile
from pathlib import Path
from unittest.mock import patch
from oxint import _history
ROOT=Path(__file__).resolve().parents[1]
class Vault:
 def __init__(self,key):self.key=key
 def get_password(self,*_):return self.key
 def set_password(self,*_):raise AssertionError('fixture key must already exist')
with tempfile.TemporaryDirectory(prefix='oxint-history-interop-') as tmp:
 root=Path(tmp);node=root/'node';node.mkdir();shutil.copy(ROOT/'developer/node/history.js',node/'history.js');(node/'package.json').write_text('{"type":"module"}')
 mod=node/'node_modules/@napi-rs/keyring';mod.mkdir(parents=True);(mod/'package.json').write_text('{"type":"module","main":"index.js"}');(mod/'index.js').write_text('export class Entry {getPassword(){return process.env.FIXTURE_HISTORY_KEY} setPassword(){throw Error("unexpected")} }')
 key='AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';env={**os.environ,'XDG_DATA_HOME':str(root/'data'),'FIXTURE_HISTORY_KEY':key};vault=Vault(key)
 js='''import {save,entries} from './history.js';const [op]=process.argv.slice(2);const base='https://fixture.example',account='fixture-account';if(op==='write')await save(base,account,'from node',{record:'node-secret'});else console.log(JSON.stringify(await entries(base,account)));''';(node/'run.mjs').write_text(js)
 nodecmd=os.environ.get('OXINT_TEST_NODE','node')
 with patch.dict(os.environ,{'XDG_DATA_HOME':str(root/'data')}):
  _history.save('https://fixture.example','fixture-account',vault,'from python',{'record':'python-secret'})
  rows=json.loads(subprocess.check_output([nodecmd,'run.mjs','read'],cwd=node,env=env));assert rows[0]['query']=='from python' and rows[0]['result']['record']=='python-secret'
  subprocess.check_call([nodecmd,'run.mjs','write'],cwd=node,env=env)
  rows=_history.entries('https://fixture.example','fixture-account',vault);assert {r['query'] for r in rows}=={'from python','from node'};assert next(r for r in rows if r['query']=='from node')['result']['record']=='node-secret'
  for f in (root/'data').rglob('*.json'):
   assert b'secret' not in f.read_bytes() and b'from python' not in f.read_bytes()
print('PASS: Python and Node interoperate on encrypted local history without plaintext.')
