import base64,json,os,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from oxint import _history

class Vault:
 def __init__(self):self.values={}
 def get_password(self,service,key):return self.values.get((service,key))
 def set_password(self,service,key,value):self.values[(service,key)]=value

class HistoryTest(unittest.TestCase):
 def test_encryption_isolation_and_delete(self):
  with tempfile.TemporaryDirectory() as tmp,patch.dict(os.environ,{'XDG_DATA_HOME':tmp}):
   vault=Vault();query='fixture-private-query@example.org';result={'results':[{'password':'fixture-private-value'}]}
   _history.save('https://example.org','account-one',vault,query,result)
   path=next(Path(tmp).rglob('*.json'));raw=path.read_bytes()
   self.assertNotIn(query.encode(),raw);self.assertNotIn(b'fixture-private-value',raw)
   self.assertEqual(os.stat(path).st_mode & 0o777,0o600)
   rows=_history.entries('https://example.org','account-one',vault)
   self.assertEqual(rows[0]['query'],query);self.assertEqual(rows[0]['result'],result)
   self.assertEqual(_history.entries('https://example.org','account-two',vault),[])
   self.assertEqual(_history.entries('https://different.example','account-one',vault),[])
   with self.assertRaises(RuntimeError):_history.delete('https://example.org','account-one','../evil')
   _history.delete('https://example.org','account-one',rows[0]['_file']);self.assertEqual(_history.entries('https://example.org','account-one',vault),[])
 def test_corruption_and_lost_key_are_reported_without_deleting_data(self):
  with tempfile.TemporaryDirectory() as tmp,patch.dict(os.environ,{'XDG_DATA_HOME':tmp}):
   vault=Vault();_history.save('https://example.org','account',vault,'fixture',{'ok':True});path=next(Path(tmp).rglob('*.json'));box=json.loads(path.read_text());raw=bytearray(base64.b64decode(box['data']));raw[0]^=1;box['data']=base64.b64encode(raw).decode();path.write_text(json.dumps(box))
   with self.assertRaisesRegex(RuntimeError,'decrypt'):_history.entries('https://example.org','account',vault)
   vault.values.clear()
   with self.assertRaisesRegex(RuntimeError,'missing'):_history.save('https://example.org','account',vault,'fixture',{'ok':True})
   self.assertTrue(path.exists())
