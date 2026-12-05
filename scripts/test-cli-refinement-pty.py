"""Focused PTY smoke checks for the in-progress workspace refinement."""
import fcntl,json,os,pty,select,shutil,signal,struct,subprocess,sys,tempfile,termios,threading,time
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
ROOT=Path(__file__).resolve().parents[1]; calls=[]; state={'requireApproval':False,'approved':False}
class Handler(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):
  calls.append((self.path,None))
  if self.headers.get('Authorization')=='Bearer expired-session':self.reply({'ok':False,'error':'Session expired.'},401);return
  if self.path=='/api/cli/locations':body={'ok':True,'countries':[{'name':'India','code':'IN','states':[{'name':'Jharkhand','code':'JH','cities':['Bokaro','Ranchi']},{'name':'Bihar','code':'BR','cities':['Patna']}]}]}
  else:body={'ok':True,'cliHistoryAccount':'id','dailyFreeRemaining':5,'dailyFreeEffectiveLimit':5}
  self.reply(body)
 def do_DELETE(self):
  calls.append((self.path,{'method':'DELETE'}));self.reply({'ok':True})
 def do_POST(self):
  payload=json.loads(self.rfile.read(int(self.headers['content-length'])));calls.append((self.path,payload))
  if self.path=='/api/cli/consent':state['approved']=payload['approved'];self.reply({'ok':True});return
  if self.path=='/api/cli/lookup-v2' and state['requireApproval'] and not state['approved']:self.reply({'ok':False,'code':'CLI_WALLET_APPROVAL_REQUIRED','error':'Approve wallet use.'},403);return
  if self.path=='/api/cli/lookup-v2':self.reply({'ok':True,'cliHistoryAccount':'test-id','cliOperationId':'a'*64+'.'+'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','totalCostUsd':0,'remainingCreditsUsd':5,'dailyFreeRemaining':3,'results':[{'query':payload['query'],'totalResults':0,'totalDatabases':0,'databases':[]}]})
  elif self.path=='/api/cli/lookup-ack':self.reply({'ok':True})
  else:self.reply({'ok':True,'action':'address','results':[{'city':'Bokaro'}],'chargedUsd':0,'remainingCreditsUsd':5})
 def reply(self,data,status=200):
  raw=json.dumps(data).encode();self.send_response(status);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw)
class Terminal:
 def __init__(self,cmd,env):
  self.m,self.s=pty.openpty();fcntl.ioctl(self.s,termios.TIOCSWINSZ,struct.pack('HHHH',30,100,0,0));self.before=termios.tcgetattr(self.s);self.data=b'';self.p=subprocess.Popen(cmd,stdin=self.s,stdout=self.s,stderr=self.s,env=env,cwd=ROOT)
 def wait(self,text,start=0,timeout=8):
  text=text.encode();end=time.monotonic()+timeout
  while text not in self.data[start:] and time.monotonic()<end:
   if select.select([self.m],[],[],.1)[0]:
    try:self.data+=os.read(self.m,65536)
    except OSError:break
  assert text in self.data[start:],repr(self.data[-2500:])
 def send(self,s):os.write(self.m,s)
 def done(self):
  self.send(b'q');self.p.wait(timeout=5);assert termios.tcgetattr(self.s)==self.before
 def close(self):
  if self.p.poll() is None:self.p.kill();self.p.wait()
  os.close(self.m);os.close(self.s)
server=ThreadingHTTPServer(('127.0.0.1',0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with tempfile.TemporaryDirectory() as t:
  tmp=Path(t);py=tmp/'py';py.mkdir();(py/'keyring.py').write_text("import os\nclass Backend:\n priority=1\nBackend.__module__='keyring.backends.SecretService'\ndef get_keyring():return Backend()\nvalues={}\ndef get_password(s,k):return values.get((s,k),('expired-session' if os.environ.get('TEST_EXPIRED')=='1' else 'test-session') if os.environ.get('TEST_SIGNED_OUT')!='1' else None) if k=='session' else values.get((s,k))\ndef set_password(s,k,v):values[(s,k)]=v\ndef delete_password(s,k):values[(s,k)]=None\n")
  node=tmp/'node';node.mkdir()
  for f in json.loads((ROOT/'developer/node/package.json').read_text())['files']+['package.json']:shutil.copy(ROOT/'developer/node'/f,node/f)
  mod=node/'node_modules/@napi-rs/keyring';mod.mkdir(parents=True);(mod/'package.json').write_text('{"type":"module","main":"index.js"}');(mod/'index.js').write_text("const v=new Map();export class Entry{constructor(s,k){this.k=k;this.id=s+':'+k}getPassword(){return this.k==='session'?(v.has(this.id)?v.get(this.id):(process.env.TEST_SIGNED_OUT!=='1'?(process.env.TEST_EXPIRED==='1'?'expired-session':'test-session'):null)):(v.get(this.id)||null)}setPassword(x){v.set(this.id,x)}deletePassword(){v.set(this.id,null)}}")
  env={**os.environ,'PYTHONPATH':str(py)+os.pathsep+str(ROOT/'developer/python'),'PYTHONDONTWRITEBYTECODE':'1','OXINT_NO_ANIMATION':'1','TERM':'xterm','TERM_PROGRAM':'iTerm.app','OXINT_SITE_URL':f'http://127.0.0.1:{server.server_port}','OXINT_API_BASE_URL':f'http://127.0.0.1:{server.server_port}/api/v1','XDG_CONFIG_HOME':str(tmp/'config')};env.pop('NO_COLOR',None)
  for name,cmd in [('Python',[sys.executable,'-m','oxint.cli']),('Node',['node',str(node/'cli.js')])]:
   signedout=Terminal(cmd,{**env,'TEST_SIGNED_OUT':'1'})
   try:
    signedout.wait('MATRIX STREAM');signedout.wait('Sign in');assert b'Lookup' not in signedout.data and b'Log out' not in signedout.data;signedout.done();print(name,'signed-out home PASS')
   finally:signedout.close()
   expired=Terminal(cmd,{**env,'TEST_EXPIRED':'1'})
   try:expired.wait('Sign in');assert b'Lookup' not in expired.data;expired.done();print(name,'expired session home PASS')
   finally:expired.close()
   offline=Terminal(cmd,{**env,'OXINT_SITE_URL':'http://127.0.0.1:1'})
   try:offline.wait('Lookup');assert b'Sign in' not in offline.data;offline.done();print(name,'offline saved session preserved PASS')
   finally:offline.close()
   term=Terminal(cmd,{**env,'XDG_DATA_HOME':str(tmp/name)})
   try:
    term.wait('MATRIX STREAM');term.wait('Settings');assert b'Sign in' not in term.data
    mark=len(term.data);term.send(b'a\r');term.wait('Address generator',mark);mark=len(term.data);term.send(b'\r');term.wait('Any country',mark)
    mark=len(term.data);term.send(b'\x1b[B\r');term.wait('Any state or region',mark)
    mark=len(term.data);term.send(b'Jhar');term.wait('Filter: Jhar',mark);term.wait('Jharkhand')
    mark=len(term.data);term.send(b'\x1b[B\r');term.wait('Any city',mark)
    mark=len(term.data);term.send(b'Bok');term.wait('Filter: Bok',mark);term.send(b'\x1b[B\r');term.wait('3 addresses (default)',mark)
    mark=len(term.data);term.send(b'\r');term.wait('Full JSON',mark);term.send(b'\r');term.wait('Just this time',mark);term.send(b'\r');term.wait('Generate addresses',mark);mark=len(term.data);term.send(b'\r');term.wait('Synthetic fixtures',mark)
    assert calls[-1][1]=={'action':'address','country':'IN','count':3,'state':'Jharkhand','city':'Bokaro'},calls[-1]
    mark=len(term.data);term.send(b'q');term.wait('MATRIX STREAM',mark)
    mark=len(term.data);term.send(b'1\r');term.wait('Ctrl-J/Shift-Enter: newline',mark);mark=len(term.data);term.send(b'one@example.orgx\x1b[D\x1b[3~\x1b[F\x1b[13;2utwo@example.org\r');term.wait('Full JSON',mark);mark=len(term.data);term.send(b'\r');term.wait('Just this time',mark);mark=len(term.data);term.send(b'\r');term.wait('Enter / q: back',mark)
    targets=[p['query'] for path,p in calls if path=='/api/cli/lookup-v2'];assert targets[-2:]==['one@example.org','two@example.org'],targets
    before=len(calls);mark=len(term.data);term.send(b'h');term.wait('SUMMARY',mark);assert len(calls)==before;mark=len(term.data);term.send(b'h');term.wait('cliOperationId',mark);assert len(calls)==before
    mark=len(term.data);term.send(b'q');term.wait('MATRIX STREAM',mark)
    mark=len(term.data);term.send(b'b\r');term.wait('Encrypted on this device',mark);term.send(b'one@example.org');term.wait('Filter: one@example.org',mark)
    mark=len(term.data);term.send(b'\x1b[B\r');term.wait('Open saved result',mark);mark=len(term.data);before=len(calls);term.send(b'\r');term.wait('Opened locally',mark);assert len(calls)==before
    mark=len(term.data);term.send(b'q');term.wait('Delete this entry',mark);mark=len(term.data);term.send(b'\x1b[B\r');term.wait('Confirm [y/N]',mark);mark=len(term.data);term.send(b'n\r');term.wait('Delete this entry',mark)
    mark=len(term.data);term.send(b'\x1b[B\r');term.wait('Confirm [y/N]',mark);mark=len(term.data);term.send(b'y\r');term.wait('Clear local history',mark)
    files=list((tmp/name/'oxint'/'history').rglob('*.json'));assert len(files)==1,files;assert b'example.org' not in files[0].read_bytes()
    mark=len(term.data);term.send(b'\x1b');term.wait('MATRIX STREAM',mark);term.done();print(name,'address, live filter, multi-line, encrypted history, confirmed delete and restoration PASS')
   finally:term.close()
   cursor_test=Terminal(cmd,{**env,'XDG_DATA_HOME':str(tmp/(name+'-cursor'))})
   try:
    cursor_test.wait('MATRIX STREAM');fcntl.ioctl(cursor_test.s,termios.TIOCSWINSZ,struct.pack('HHHH',23,69,0,0));cursor_test.p.send_signal(signal.SIGWINCH)
    mark=len(cursor_test.data);cursor_test.send(b'1\r');cursor_test.wait('Search types',mark);cursor_test.wait('Tab: more',mark)
    cursor_test.wait('\x1b[5 q',mark);cursor_test.wait('\x1b[?25h',mark)
    for _ in range(6):
     mark=len(cursor_test.data);cursor_test.send(b'\t');cursor_test.wait('Search types',mark)
    assert b'Instagram identifier' in cursor_test.data and b'Passport number' in cursor_test.data and b'SNILS number' in cursor_test.data
    mark=len(cursor_test.data);cursor_test.send(b'a|b\x1b[D');cursor_test.wait('a|b',mark);cursor_test.wait('\x1b[12;7H',mark);
    try:import pyte
    except ImportError:pyte=None
    if pyte:
     screen=pyte.Screen(69,23);stream=pyte.Stream(screen);stream.feed(cursor_test.data[mark:].decode('utf8','replace'));assert (screen.cursor.y,screen.cursor.x)==(11,6),(screen.cursor.y,screen.cursor.x)
    cursor_test.send(b'\x1b');cursor_test.wait('MATRIX STREAM',mark);cursor_test.done();assert b'\x1b[0 q' in cursor_test.data;print(name,'native blinking cursor, lookup types and compact paging PASS')
   finally:cursor_test.close()
   state.update(requireApproval=True,approved=False);before=len(calls);conf=tmp/(name+'-wallet-config')/'oxint';conf.mkdir(parents=True);(conf/'preferences.json').write_text('{"format":"json"}')
   wallet=Terminal(cmd,{**env,'XDG_DATA_HOME':str(tmp/(name+'-wallet')),'XDG_CONFIG_HOME':str(conf.parent)})
   try:
    wallet.wait('MATRIX STREAM');mark=len(wallet.data);wallet.send(b'1\r');wallet.wait('Ctrl-J/Shift-Enter: newline',mark);mark=len(wallet.data);wallet.send(b'paid@example.org\r');wallet.wait('Approve automatic wallet use?',mark)
    mark=len(wallet.data);wallet.send(b'n\r');wallet.wait('Wallet use not approved',mark);assert not state['approved'];assert not any(p=='/api/cli/consent' for p,_ in calls[before:])
    mark=len(wallet.data);wallet.send(b'q');wallet.wait('MATRIX STREAM',mark);mark=len(wallet.data);wallet.send(b'1\r');wallet.wait('Ctrl-J/Shift-Enter: newline',mark);mark=len(wallet.data);wallet.send(b'paid@example.org\r');wallet.wait('Approve automatic wallet use?',mark);mark=len(wallet.data);wallet.send(b'y\r');wallet.wait('Enter / q: back',mark);assert state['approved'];assert len([1 for p,_ in calls[before:] if p=='/api/cli/consent'])==1
    mark=len(wallet.data);wallet.send(b'q');wallet.wait('MATRIX STREAM',mark);wallet.done();print(name,'wallet approval refusal and acceptance PASS')
   finally:wallet.close();state.update(requireApproval=False,approved=False)
   tools=Terminal(cmd,{**env,'XDG_DATA_HOME':str(tmp/(name+'-tools'))})
   try:
    tools.wait('MATRIX STREAM');mark=len(tools.data);tools.send(b'a\r');tools.wait('PAN analyzer',mark);mark=len(tools.data);tools.send(b'2\r');tools.wait('PAN format',mark);mark=len(tools.data);tools.send(b'ABCDE1234F\nPQRSX5678Y\r');tools.wait('Full JSON',mark);mark=len(tools.data);tools.send(b'\r');tools.wait('Just this time',mark);mark=len(tools.data);tools.send(b'\r');tools.wait('Enter / q: back',mark)
    item=[payload for path,payload in calls if path=='/api/cli/tools'][-1];assert item=={'action':'pan','pan':['ABCDE1234F','PQRSX5678Y']},item
    mark=len(tools.data);tools.send(b'q');tools.wait('MATRIX STREAM',mark);tools.done();print(name,'analyzer multi-value entry PASS')
   finally:tools.close()
   settings=Terminal(cmd,{**env,'XDG_DATA_HOME':str(tmp/(name+'-settings')),'XDG_CONFIG_HOME':str(tmp/(name+'-prefs'))})
   try:
    settings.wait('MATRIX STREAM');mark=len(settings.data);settings.send(b's\r');settings.wait('Default output format',mark);mark=len(settings.data);settings.send(b'8\r');settings.wait('Human-readable summary',mark);mark=len(settings.data);settings.send(b'3\r');settings.wait('Default output format',mark)
    mark=len(settings.data);settings.send(b'\x1b');settings.wait('MATRIX STREAM',mark);mark=len(settings.data);settings.send(b'1\r');settings.wait('Ctrl-J/Shift-Enter: newline',mark);mark=len(settings.data);settings.send(b'preference@example.org\r');settings.wait('SEARCH SUMMARY',mark);assert b'Full JSON' not in settings.data[mark:]
    mark=len(settings.data);settings.send(b'q');settings.wait('MATRIX STREAM',mark);settings.done();print(name,'saved default output without extra prompt PASS')
   finally:settings.close()
   if os.environ.get('OXINT_TEST_ANIMATION')=='1':
    animated_env={**env,'XDG_DATA_HOME':str(tmp/(name+'-animated'))};animated_env.pop('OXINT_NO_ANIMATION',None)
    animated=Terminal(cmd,animated_env)
    try:
     animated.wait('MATRIX STREAM');mark=len(animated.data);animated.send(b'1\r');animated.wait('Ctrl-J/Shift-Enter: newline',mark)
     animated.wait('██████╗ ██╗  ██╗██╗███╗',mark,timeout=12);animated.wait('█████╗ ██████╗ ██╗   ██╗',mark,timeout=12)
     mark=len(animated.data);animated.send(b'\x1b');animated.wait('MATRIX STREAM',mark);animated.done();print(name,'looping animated action header PASS')
    finally:animated.close()
   api=Terminal(cmd,{**env,'XDG_DATA_HOME':str(tmp/(name+'-api'))})
   try:
    api.wait('MATRIX STREAM');mark=len(api.data);api.send(b's\r');api.wait('API workspace',mark);mark=len(api.data);api.send(b'3\r');api.wait('Connect API key',mark);mark=len(api.data);api.send(b'\r');api.wait('Input is hidden',mark);mark=len(api.data);api.send(b'API-SECRET-DO-NOT-ECHO');time.sleep(.15);api.send(b'\r');api.wait('API key saved securely',mark);assert b'API-SECRET-DO-NOT-ECHO' not in api.data
    mark=len(api.data);api.send(b'q');api.wait('Default output format',mark);mark=len(api.data);api.send(b'\x1b');api.wait('MATRIX STREAM',mark);api.done();print(name,'API key input hidden PASS')
   finally:api.close()
   logout=Terminal(cmd,{**env,'XDG_DATA_HOME':str(tmp/(name+'-logout'))})
   try:
    logout.wait('MATRIX STREAM');before=len(calls);mark=len(logout.data);logout.send(b'8\r');logout.wait('Are you sure?',mark);mark=len(logout.data);logout.send(b'n\r');logout.wait('MATRIX STREAM',mark);assert not any(p=='/api/cli' and data and data.get('method')=='DELETE' for p,data in calls[before:])
    mark=len(logout.data);logout.send(b'8\r');logout.wait('Are you sure?',mark);mark=len(logout.data);logout.send(b'y\r');logout.wait('Signed out',mark);assert any(p=='/api/cli' and data and data.get('method')=='DELETE' for p,data in calls[before:]);mark=len(logout.data);logout.send(b'q');logout.wait('Sign in',mark);logout.done();print(name,'logout cancellation and confirmation PASS')
   finally:logout.close()
   resize=Terminal(cmd,{**env,'XDG_DATA_HOME':str(tmp/(name+'-resize'))})
   try:
    resize.wait('MATRIX STREAM');fcntl.ioctl(resize.s,termios.TIOCSWINSZ,struct.pack('HHHH',15,40,0,0));resize.p.send_signal(signal.SIGWINCH);resize.wait('compact menu');resize.send(b'q\r');resize.p.wait(timeout=5);assert termios.tcgetattr(resize.s)==resize.before;print(name,'resize fallback PASS')
   finally:resize.close()
   interrupted=Terminal(cmd,{**env,'XDG_DATA_HOME':str(tmp/(name+'-signal'))})
   try:
    interrupted.wait('MATRIX STREAM');mark=len(interrupted.data);interrupted.send(b'1\r');interrupted.wait('Ctrl-J/Shift-Enter: newline',mark);interrupted.p.send_signal(signal.SIGTERM);interrupted.p.wait(timeout=5);assert termios.tcgetattr(interrupted.s)==interrupted.before;print(name,'signal restoration PASS')
   finally:interrupted.close()
finally:server.shutdown();server.server_close()
