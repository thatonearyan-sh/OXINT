"""Offline, disposable PTY + HTTP tests for the real in-workspace CLI actions."""
import fcntl,json,os,pty,select,shutil,struct,subprocess,sys,tempfile,termios,threading,time
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
seen=[]
class Handler(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):
  seen.append(('GET',self.path,None));self.reply({'ok':True,'fullName':'Fixture','dailyFreeRemaining':4,'dailyFreeEffectiveLimit':5,'accountDetailsVersion':1,'cliSearchOptionsVersion':1})
 def do_POST(self):
  body=json.loads(self.rfile.read(int(self.headers.get('Content-Length','0'))));seen.append(('POST',self.path,body))
  if self.path=='/api/cli/lookup':self.reply({'ok':True,'results':[{'query':body['query'],'totalResults':1,'totalDatabases':1,'databases':[{'database':'Fixture DB','records':[{'email':'fixture@example.org'}]}]}],'dailyFreeRemaining':4})
  elif self.path=='/api/cli':self.reply({'ok':True,'session':'test-session','dailyFreeRemaining':5,'dailyFreeEffectiveLimit':5})
  else:self.reply({'ok':True})
 def reply(self,payload):
  body=json.dumps(payload).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
server=ThreadingHTTPServer(('127.0.0.1',0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
class Terminal:
 def __init__(self,cmd,env):
  self.m,self.s=pty.openpty();fcntl.ioctl(self.s,termios.TIOCSWINSZ,struct.pack('HHHH',28,90,0,0));self.before=termios.tcgetattr(self.s);self.data=b''
  self.p=subprocess.Popen(cmd,stdin=self.s,stdout=self.s,stderr=self.s,cwd=ROOT,env=env)
 def wait(self,needle,start=0,timeout=7):
  deadline=time.monotonic()+timeout
  while needle not in self.data[start:] and time.monotonic()<deadline:
   if select.select([self.m],[],[],.1)[0]:
    try:self.data+=os.read(self.m,65536)
    except OSError:break
  assert needle in self.data[start:],repr(self.data[-1500:])
 def send(self,data):os.write(self.m,data)
 def close(self):
  if self.p.poll() is None:self.p.kill();self.p.wait()
  os.close(self.m);os.close(self.s)
try:
 with tempfile.TemporaryDirectory(prefix='oxint-workspace-e2e-') as tmp:
  tmp=Path(tmp);shim=tmp/'python';shim.mkdir();(shim/'keyring.py').write_text("""class Backend:\n priority=1\nBackend.__module__='keyring.backends.SecretService'\nvalues={}\ndef get_keyring(): return Backend()\ndef get_password(s,k): return values.get((s,k),'test-session')\ndef set_password(s,k,v): values[(s,k)]=v\ndef delete_password(s,k): values.pop((s,k),None)\n""")
  node=tmp/'node';node.mkdir()
  for f in ['cli.js','help-text.js','account.js','update-check.js','ui.js','workspace.js','history.js','index.js','package.json']:shutil.copy(ROOT/'developer/node'/f,node/f)
  mod=node/'node_modules/@napi-rs/keyring';mod.mkdir(parents=True);(mod/'package.json').write_text('{"type":"module","main":"index.js"}');(mod/'index.js').write_text("export class Entry { constructor(){this.value='test-session'} getPassword(){return this.value} setPassword(v){this.value=v} deletePassword(){this.value=null} }")
  fakebin=tmp/'bin';fakebin.mkdir();(fakebin/'xdg-open').write_text('#!/bin/sh\nexit 0\n');(fakebin/'xdg-open').chmod(0o755)
  env={**os.environ,'PATH':str(fakebin)+os.pathsep+os.environ['PATH'],'PYTHONPATH':str(shim)+os.pathsep+str(ROOT/'developer/python'),'PYTHONDONTWRITEBYTECODE':'1','OXINT_NO_UPDATE_CHECK':'1','OXINT_NO_ANIMATION':'1','TERM':'xterm','TERM_PROGRAM':'iTerm.app','BROWSER':'/bin/true','OXINT_SITE_URL':f'http://127.0.0.1:{server.server_port}','OXINT_API_BASE_URL':f'http://127.0.0.1:{server.server_port}/api/v1'};env.pop('NO_COLOR',None)
  commands=[[sys.executable,'-m','oxint.cli'],[os.environ.get('OXINT_TEST_NODE','node'),str(node/'cli.js')]]
  for cmd in commands:
   seen.clear();t=Terminal(cmd,env)
   try:
    t.wait(b'MATRIX STREAM');start=len(t.data);t.send(b'1\r');t.wait(b'Lookup query',start)
    assert b'\x1b[?1049l' not in t.data[start:]
    start=len(t.data);t.send(b'fixture@example.org\r');t.wait(b'LOOKUP FORMAT',start)
    start=len(t.data);t.send(b'\r');t.wait(b'Enter / q: back',start)
    assert b'\x1b[?1049l' not in t.data[start:]
    searches=[x for x in seen if x[1]=='/api/cli/lookup'];assert len(searches)==1 and searches[0][2]['query']=='fixture@example.org',seen
    mark=len(t.data);t.send(b'\x1b');time.sleep(.01);t.send(b'[B');time.sleep(.15);assert len([x for x in seen if x[1]=='/api/cli/lookup'])==1
    t.send(b'q');t.wait(b'MATRIX STREAM',mark)
    mark=len(t.data);t.send(b'1\r');t.wait(b'Lookup query',mark);mark=len(t.data);t.send(b'fixture@example.org\r');t.wait(b'LOOKUP FORMAT',mark);mark=len(t.data);t.send(b'h\r');t.wait(b'SEARCH SUMMARY',mark)
    assert len([x for x in seen if x[1]=='/api/cli/lookup'])==2
    mark=len(t.data);t.send(b'q');t.wait(b'MATRIX STREAM',mark)
    # Login input remains visibly echoed in the styled screen, per user request.
    mark=len(t.data);t.send(b'9\r');t.wait(b'Account passcode',mark);mark=len(t.data);t.send(b'pass-demo');t.wait(b'pass-demo',mark);t.send(b'\r');t.wait(b'Enter / q: back',mark)
    assert any(x[1]=='/api/cli' and x[2] and x[2].get('passcode')=='pass-demo' for x in seen)
    mark=len(t.data);t.send(b'q');t.wait(b'MATRIX STREAM',mark)
    # Account, status and diagnostics render as panels, not naked terminal output.
    for key in (b'2',b'3',b'5'):
     mark=len(t.data);t.send(key+b'\r');t.wait(b'Enter / q: back',mark);assert b'\x1b[?1049l' not in t.data[mark:]
     mark=len(t.data);t.send(b'q');t.wait(b'MATRIX STREAM',mark)
    # Sensitive actions require an explicit YES; cancelling must not send anything.
    count=len(seen);mark=len(t.data);t.send(b'8\r');t.wait(b'Are you sure?',mark);mark=len(t.data);t.send(b'no\r');t.wait(b'MATRIX STREAM',mark);assert len(seen)==count
    count=len(seen);mark=len(t.data);t.send(b'7\r');t.wait(b'Type YES to continue',mark);mark=len(t.data);t.send(b'no\r');t.wait(b'MATRIX STREAM',mark);assert len(seen)==count
    # API workspace login key is masked and its verification is read-only.
    mark=len(t.data);t.send(b'4\r');t.wait(b'Choose 0',mark);mark=len(t.data);t.send(b'1\r');t.wait(b'API key',mark);mark=len(t.data);t.send(b'api-secret');time.sleep(.15)
    while select.select([t.m],[],[],0)[0]:t.data+=os.read(t.m,65536)
    assert b'api-secret' not in t.data[mark:];t.send(b'\r');t.wait(b'Enter / q: back',mark);assert any(x[0]=='GET' and x[1]=='/api/v1/account' for x in seen)
    mark=len(t.data);t.send(b'q');t.wait(b'MATRIX STREAM',mark)
    # Estimate is an API estimate only and never runs a paid search.
    before=len([x for x in seen if x[1]=='/api/cli/lookup']);mark=len(t.data);t.send(b'4\r');t.wait(b'Choose 0',mark);mark=len(t.data);t.send(b'5\r');t.wait(b'Search query',mark);mark=len(t.data);t.send(b'fixture@example.org\r');t.wait(b'Enter / q: back',mark)
    assert len([x for x in seen if x[1]=='/api/v1/estimate'])==1 and len([x for x in seen if x[1]=='/api/cli/lookup'])==before
    mark=len(t.data);t.send(b'q');t.wait(b'MATRIX STREAM',mark)
    t.send(b'0');t.p.wait(timeout=5);assert t.p.returncode==0;assert termios.tcgetattr(t.s)==t.before
    print(Path(cmd[0]).name,'search, views, confirmations, credentials, and return: passed')
   finally:t.close()
   # Direct API login (including the compact terminal mode) never echoes the key.
   t=Terminal(cmd+['api','login'],{**env,'NO_COLOR':'1'})
   try:
    t.wait(b'hidden');mark=len(t.data);t.send(b'direct-secret');time.sleep(.1)
    while select.select([t.m],[],[],0)[0]:t.data+=os.read(t.m,65536)
    assert b'direct-secret' not in t.data[mark:];t.send(b'\r');t.wait(b'API key saved securely',mark);t.p.wait(timeout=5);assert t.p.returncode==0;assert termios.tcgetattr(t.s)==t.before
   finally:t.close()
finally:server.shutdown();server.server_close()
