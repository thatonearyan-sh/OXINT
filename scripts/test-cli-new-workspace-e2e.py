"""Disposable PTY, keyring and loopback HTTP tests for both interactive CLIs."""
import fcntl,json,os,pty,select,shutil,struct,subprocess,sys,tempfile,termios,threading,time
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]; state={'approved':False,'calls':[]}
class Handler(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def reply(self,payload,status=200):
  body=json.dumps(payload).encode();self.send_response(status);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
 def do_GET(self):
  state['calls'].append(('GET',self.path));self.reply({'ok':True,'fullName':'Fixture','clientId':'fixture','cliHistoryAccount':'fixture-id','dailyFreeRemaining':0,'dailyFreeEffectiveLimit':5,'accountDetailsVersion':1,'cliSearchOptionsVersion':1,'creditsUsd':4.5,'cliWalletApproved':state['approved']})
 def do_DELETE(self):state['calls'].append(('DELETE',self.path));self.reply({'ok':True})
 def do_POST(self):
  body=json.loads(self.rfile.read(int(self.headers.get('Content-Length','0'))));state['calls'].append(('POST',self.path,body))
  if self.path=='/api/cli/lookup':
   if not state['approved']:return self.reply({'ok':False,'code':'CLI_WALLET_APPROVAL_REQUIRED','error':'Approve wallet use.'},403)
   if body['query']=='failed@example.org':return self.reply({'ok':False,'code':'FIXTURE_FAILURE','error':'Test lookup failed'},500)
   return self.reply({'ok':True,'cliHistoryAccount':'fixture-id','totalCostUsd':.01,'remainingCreditsUsd':4.49,'dailyFreeRemaining':0,'results':[{'query':body['query'],'totalResults':1,'totalDatabases':1,'databases':[{'database':'Fixture DB','records':[{'email':'fixture@example.org'}]}]}]})
  if self.path=='/api/cli/consent':state['approved']=body['approved'];return self.reply({'ok':True,'cliWalletApproved':state['approved']})
  if self.path=='/api/cli/tools':return self.reply({'ok':True,'action':body['action'],'results':[{'city':'Synthetic City'}],'chargedUsd':0})
  return self.reply({'ok':True})
server=ThreadingHTTPServer(('127.0.0.1',0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
class Terminal:
 def __init__(self,cmd,env):
  self.m,self.s=pty.openpty();fcntl.ioctl(self.s,termios.TIOCSWINSZ,struct.pack('HHHH',28,90,0,0));self.before=termios.tcgetattr(self.s);self.data=b'';self.p=subprocess.Popen(cmd,stdin=self.s,stdout=self.s,stderr=self.s,cwd=ROOT,env=env)
 def wait(self,needle,start=0,timeout=10):
  end=time.monotonic()+timeout
  while needle not in self.data[start:] and time.monotonic()<end:
   if select.select([self.m],[],[],.1)[0]:
    try:self.data+=os.read(self.m,65536)
    except OSError:break
  assert needle in self.data[start:],repr(self.data[-3500:])
 def send(self,x):os.write(self.m,x)
 def close(self):
  if self.p.poll() is None:self.p.kill();self.p.wait()
  os.close(self.m);os.close(self.s)
try:
 with tempfile.TemporaryDirectory(prefix='oxint-cli-new-e2e-') as tmp:
  tmp=Path(tmp);py=tmp/'py';py.mkdir();(py/'keyring.py').write_text("""class Backend:\n priority=1\nBackend.__module__='keyring.backends.SecretService'\nvalues={}\ndef get_keyring():return Backend()\ndef get_password(s,k):return values.get((s,k),'test-session' if k=='session' else None)\ndef set_password(s,k,v):values[(s,k)]=v\ndef delete_password(s,k):values.pop((s,k),None)\n""")
  node=tmp/'node';node.mkdir()
  for f in ['cli.js','help-text.js','account.js','update-check.js','ui.js','workspace.js','history.js','index.js','package.json']:shutil.copy(ROOT/'developer/node'/f,node/f)
  mod=node/'node_modules/@napi-rs/keyring';mod.mkdir(parents=True);(mod/'package.json').write_text('{"type":"module","main":"index.js"}');(mod/'index.js').write_text("const values=new Map(); export class Entry { constructor(s,k){this.key=s+':'+k} getPassword(){return values.get(this.key)||(this.key.endsWith(':session')?'test-session':null)} setPassword(v){values.set(this.key,v)} deletePassword(){values.delete(this.key)} }")
  base={**os.environ,'PYTHONPATH':str(py)+os.pathsep+str(ROOT/'developer/python'),'PYTHONDONTWRITEBYTECODE':'1','OXINT_NO_UPDATE_CHECK':'1','OXINT_NO_ANIMATION':'1','TERM':'xterm','TERM_PROGRAM':'iTerm.app','OXINT_SITE_URL':f'http://127.0.0.1:{server.server_port}'};base.pop('NO_COLOR',None)
  for name,cmd in [('Python',[sys.executable,'-m','oxint.cli']),('Node',[os.environ.get('OXINT_TEST_NODE','node'),str(node/'cli.js')])]:
   state.update(approved=False,calls=[]);env={**base,'XDG_DATA_HOME':str(tmp/name)};t=Terminal(cmd,env)
   try:
    t.wait(b'MATRIX STREAM');mark=len(t.data);t.send(b'1\r');t.wait(b'Lookup query',mark);mark=len(t.data);t.send(b'fixture@example.org\r');t.wait(b'LOOKUP FORMAT',mark);mark=len(t.data);t.send(b'\r');t.wait(b'Approve automatic wallet use?',mark)
    assert not any(c[1]=='/api/cli/consent' for c in state['calls']);mark=len(t.data);t.send(b'n\r');t.wait(b'Wallet use not approved',mark);assert not state['approved'];assert len([c for c in state['calls'] if c[1]=='/api/cli/lookup'])==1
    mark=len(t.data);t.send(b'q');t.wait(b'MATRIX STREAM',mark);mark=len(t.data);t.send(b'1\r');t.wait(b'Lookup query',mark);mark=len(t.data);t.send(b'fixture@example.org\r');t.wait(b'LOOKUP FORMAT',mark);mark=len(t.data);t.send(b'\r');t.wait(b'Approve automatic wallet use?',mark);mark=len(t.data);t.send(b'y\r');t.wait(b'Enter / q: back',mark)
    assert state['approved'];assert len([c for c in state['calls'] if c[1]=='/api/cli/lookup'])==3;assert len([c for c in state['calls'] if c[1]=='/api/cli/consent'])==1
    assert b'\x1b[?1049l' not in t.data[mark:];mark=len(t.data);t.send(b'q');t.wait(b'MATRIX STREAM',mark)
    calls_before=len(state['calls']);mark=len(t.data);t.send(b'b\r');t.wait(b'fixture@example.org',mark);assert len(state['calls'])==calls_before, 'local history should not require a network request';mark=len(t.data);t.send(b'1\r');t.wait(b'SAVED LOOKUP',mark);t.wait(b'Fixture DB',mark);mark=len(t.data);t.send(b'q');t.wait(b'Local encrypted history',mark);mark=len(t.data);t.send(b'0\r');t.wait(b'MATRIX STREAM',mark)
    mark=len(t.data);t.send(b'a\r');t.wait(b'Choose tool',mark);mark=len(t.data);t.send(b'1\r');t.wait(b'Country code',mark);mark=len(t.data);t.send(b'IN\r');t.wait(b'State',mark);mark=len(t.data);t.send(b'\r');t.wait(b'City',mark);mark=len(t.data);t.send(b'\r');t.wait(b'Count',mark);mark=len(t.data);t.send(b'2\r');t.wait(b'Synthetic City',mark)
    assert any(c[1]=='/api/cli/tools' and c[2].get('count')==2 for c in state['calls']);mark=len(t.data);t.send(b'q');t.wait(b'MATRIX STREAM',mark)
    before=len([c for c in state['calls'] if c[1]=='/api/cli/lookup']);mark=len(t.data);t.send(b'1\r');t.wait(b'Lookup query',mark);mark=len(t.data);t.send(b'failed@example.org\r');t.wait(b'LOOKUP FORMAT',mark);mark=len(t.data);t.send(b'\r');t.wait(b'Test lookup failed',mark);assert len([c for c in state['calls'] if c[1]=='/api/cli/lookup'])==before+1
    mark=len(t.data);t.send(b'q');t.wait(b'MATRIX STREAM',mark);mark=len(t.data);t.send(b'b\r');t.wait(b'failed@example.org',mark);mark=len(t.data);t.send(b'1\r');t.wait(b'failed_or_unknown',mark);mark=len(t.data);t.send(b'q');t.wait(b'Local encrypted history',mark);mark=len(t.data);t.send(b'0\r');t.wait(b'MATRIX STREAM',mark)
    mark=len(t.data);t.send(b'8\r');t.wait(b'Are you sure?',mark);mark=len(t.data);t.send(b'n\r');t.wait(b'MATRIX STREAM',mark);assert not any(c[0]=='DELETE' for c in state['calls'])
    mark=len(t.data);t.send(b'8\r');t.wait(b'Are you sure?',mark);mark=len(t.data);t.send(b'y\r');t.wait(b'Signed out.',mark);assert any(c[0]=='DELETE' for c in state['calls']);mark=len(t.data);t.send(b'q');t.wait(b'MATRIX STREAM',mark)
    t.send(b'0');t.p.wait(timeout=5);assert t.p.returncode==0;assert termios.tcgetattr(t.s)==t.before
    files=list((tmp/name/'oxint'/'history').rglob('*.json'));assert len(files)==2
    for saved in files:
     raw=saved.read_bytes();assert b'fixture@example.org' not in raw and b'Fixture DB' not in raw and b'failed@example.org' not in raw
    print(name,'approval, paid receipt, encrypted local history, address menu, cancel logout and terminal restoration: PASS')
   finally:t.close()
finally:server.shutdown();server.server_close()
