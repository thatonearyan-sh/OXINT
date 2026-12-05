import io
import json
import os
import sys
import types
import unittest
from contextlib import redirect_stdout, redirect_stderr
from unittest.mock import patch
import socket
import ssl
from urllib.error import HTTPError, URLError
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from oxint import cli

class Backend: pass
Backend.__module__ = 'keyring.backends.SecretService'
class CliTest(unittest.TestCase):
    def test_login_status_search_logout_and_help(self):
        storage={}; calls=[]
        fake=types.SimpleNamespace(get_keyring=lambda:Backend(),set_password=lambda s,k,v:storage.update({(s,k):v}),get_password=lambda s,k:storage.get((s,k)),delete_password=lambda s,k:storage.pop((s,k)))
        Backend.priority=1
        def request(base,path,token=None,payload=None,method=None):
            calls.append((path,token,payload,method))
            if path=='/api/cli' and payload:return {'session':'test-session','dailyFreeRemaining':5,'dailyFreeEffectiveLimit':5}
            if path=='/api/cli/lookup-v2':return {'ok':True,'results':[{'username':'unchanged'}],'cliOperationId':'a'*64+'.'+'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'}
            return {'ok':True,'fullName':'Test User','dailyFreeRemaining':4,'dailyFreeEffectiveLimit':5}
        output=io.StringIO()
        with patch.dict(sys.modules,{'keyring':fake}), patch.dict(os.environ,{'OXINT_SITE_URL':'http://127.0.0.1:3000'}),patch.object(cli,'request',side_effect=request),patch.object(cli.webbrowser,'open'),patch('builtins.input',return_value='fixture-secret-value'),redirect_stdout(output),redirect_stderr(output):
            self.assertEqual(cli.run(['login']),0);self.assertEqual(cli.run(['status']),0);self.assertEqual(cli.run(['search','test@example.org']),0);self.assertEqual(cli.run(['get-key']),0);self.assertEqual(cli.run(['logout']),0)
            self.assertEqual(cli.run(['status']),1)
        value=output.getvalue();self.assertIn('t.me/thatonearyan',value);self.assertIn('unchanged',value);self.assertNotIn('test-session',value);self.assertNotIn('fixture-secret-value',value)
        self.assertEqual(calls[-1][3],'DELETE');self.assertFalse(storage)
    def test_help_without_command(self):
        output=io.StringIO()
        with redirect_stdout(output): self.assertEqual(cli.run([]),0)
        self.assertIn('login',output.getvalue())

    def test_network_diagnostics_do_not_expose_credentials(self):
        opener=types.SimpleNamespace(open=lambda *a, **k: None)
        for error, expected in [(URLError(ssl.SSLCertVerificationError('fixture-secret-value')), 'TLS certificate'),
                                (URLError(socket.gaierror('fixture-secret-value')), 'resolve'),
                                (URLError(TimeoutError('fixture-secret-value')), 'timed out'),
                                (URLError(OSError('fixture-secret-value')), 'connect')]:
            with patch.object(cli, 'build_opener') as build:
                build.return_value.open.side_effect=error
                with self.assertRaises(RuntimeError) as caught:
                    cli.request('https://example.org','/api/cli',payload={'passcode':'fixture-secret-value'})
                self.assertIn(expected,str(caught.exception))
                self.assertNotIn('fixture-secret-value',str(caught.exception))

    def test_bad_json_and_redirect_are_not_misreported_as_network_errors(self):
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args): pass
            def do_POST(self):
                self.send_response(302 if self.path == '/redirect' else 200)
                self.send_header('Location', '/stolen')
                self.end_headers(); self.wfile.write(b'not json')
        server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
        Thread(target=server.serve_forever,daemon=True).start()
        try:
            base=f'http://127.0.0.1:{server.server_port}'
            with self.assertRaisesRegex(RuntimeError,'invalid response'): cli.request(base,'/invalid',payload={'passcode':'test'})
            with self.assertRaisesRegex(RuntimeError,'redirected'): cli.request(base,'/redirect',payload={'passcode':'test'})
        finally: server.shutdown(); server.server_close()

    def test_tls_verification_is_enabled(self):
        from oxint._transport import verified_https_handler
        handler=verified_https_handler()
        self.assertEqual(handler._context.verify_mode,ssl.CERT_REQUIRED)
        self.assertTrue(handler._context.check_hostname)
        self.assertTrue(handler._context.get_ca_certs())

    def test_update_uses_running_python_without_account_or_keyring(self):
        with patch.object(cli, 'store', side_effect=AssertionError('keyring not needed')), \
             patch.object(cli, 'site_url', side_effect=AssertionError('site not needed')), \
             patch.object(cli.Path, 'is_file', return_value=False), \
             patch.object(cli.subprocess, 'run', return_value=types.SimpleNamespace(returncode=0)) as run, \
             redirect_stdout(io.StringIO()):
            self.assertEqual(cli.run(['update']),0)
            run.assert_called_once_with([sys.executable,'-m','pip','install','--upgrade','oxint'],check=False)

    def test_pipx_update_and_failure(self):
        with patch.object(cli.Path, 'is_file', return_value=True), patch.object(cli.shutil,'which',return_value='/test/pipx'), \
             patch.object(cli.subprocess,'run',return_value=types.SimpleNamespace(returncode=0)) as run, redirect_stdout(io.StringIO()):
            self.assertEqual(cli.run(['update']),0)
            run.assert_called_once_with(['/test/pipx','upgrade','oxint'],check=False)
        output=io.StringIO()
        with patch.object(cli.Path, 'is_file', return_value=False), \
             patch.object(cli.subprocess,'run',return_value=types.SimpleNamespace(returncode=1)), \
             redirect_stdout(output),redirect_stderr(output):
            self.assertEqual(cli.run(['update']),1)
        self.assertIn('Update failed',output.getvalue())
        self.assertNotIn('Update complete',output.getvalue())

    def test_version_flag(self):
        output=io.StringIO()
        with patch.object(cli,'installed_version',return_value='1.2.3'), redirect_stdout(output):
            with self.assertRaises(SystemExit) as done: cli.run(['--version'])
        self.assertEqual(done.exception.code,0)
        self.assertEqual(output.getvalue().strip(),'oxint 1.2.3')

    def test_full_account_and_json_allowlist(self):
        fixture={'accountDetailsVersion':1,'fullName':'A\x1b[31m','clientId':'CL-123','email':'a@example.org',
                 'planName':'Agency Power','passType':'none','passActive':False,'creditsUsd':12.5,
                 'dailyFreeRemaining':59,'dailyFreeEffectiveLimit':60,'dailyFreeUsed':1,'maxSessions':4,
                 'activeSessions':2,'apiKeysCount':1,'maxQueryLimit':10000,'maxBatchSize':25,'freeApiKeySlots':0,
                 'allowedOffers':['email'], 'modules':[{'id':'email','label':'Email','category':'search','secret':'DO_NOT_LEAK'}],
                 'recentOrders':[{'planId':'agency_59','status':'paid','amountUsd':59,'createdAt':'2026-01-01','payLink':'DO_NOT_LEAK'}],
                 'session':'DO_NOT_LEAK','codeDigest':'DO_NOT_LEAK'}
        text=io.StringIO()
        with redirect_stdout(text): cli.account_details(fixture)
        self.assertIn('Agency Power',text.getvalue());self.assertIn('59 of 60',text.getvalue());self.assertIn('$12.5000',text.getvalue());self.assertNotIn('DO_NOT_LEAK',text.getvalue());self.assertNotIn('\x1b',text.getvalue())
        output=io.StringIO()
        with redirect_stdout(output): cli.account_details(fixture,True)
        data=json.loads(output.getvalue());self.assertEqual(data['planName'],'Agency Power');self.assertEqual(data['recentOrders'][0]['amountUsd'],59);self.assertNotIn('DO_NOT_LEAK',output.getvalue())
        with self.assertRaisesRegex(RuntimeError,'site does not yet'):cli.account_details({'dailyFreeRemaining':5})
        fixture.update(creditsUsd=0,passType='monthly',passActive=False,passExpiresAt='2026-01-01')
        output=io.StringIO()
        with redirect_stdout(output): cli.account_details(fixture)
        self.assertIn('$0.0000',output.getvalue());self.assertIn('inactive/expired',output.getvalue())
        fixture['creditsUsd']=None
        output=io.StringIO()
        with redirect_stdout(output): cli.account_details(fixture)
        self.assertIn('Unlimited',output.getvalue())

    def test_help_contains_modules_cost_boundaries_and_examples(self):
        output=io.StringIO()
        with redirect_stdout(output), self.assertRaises(SystemExit): cli.run(['--help'])
        for expected in ('oxint account --json','batch','SSL','cache hits','daily free allowance'):
            self.assertIn(expected.lower(),output.getvalue().lower())
        output=io.StringIO()
        with redirect_stdout(output), self.assertRaises(SystemExit): cli.run(['help','search'])
        self.assertIn('one-time account approval',output.getvalue())

    def test_update_prompt_yes_no_offline_and_noninteractive(self):
        def attempt(latest, answer, interactive=True, error=None):
            output=io.StringIO();output.isatty=lambda:interactive
            with patch.object(cli.sys.stdin,'isatty',return_value=interactive), redirect_stdout(output), \
                 patch.dict(os.environ, {'OXINT_NO_UPDATE_CHECK':'0'}), \
                 patch.object(cli,'installed_version',return_value='1.2.0'), \
                 patch.object(cli,'latest_release',side_effect=error,return_value=latest) as check, \
                 patch.object(cli,'update',return_value=0) as update, \
                 patch('builtins.input',return_value=answer) as prompt:
                rc=cli.offer_update()
            return rc, output.getvalue(), check, update, prompt
        for answer in ('n','','no'):
            rc,text,check,update,prompt=attempt('1.2.1',answer)
            self.assertEqual(rc,0);self.assertIn('Update skipped',text);update.assert_not_called();prompt.assert_called_once()
        rc,text,check,update,prompt=attempt('1.2.1','YES');update.assert_called_once();self.assertIn('1.2.1',text)
        rc,text,check,update,prompt=attempt('1.2.0','y');self.assertIn('up to date',text);prompt.assert_not_called();update.assert_not_called()
        rc,text,check,update,prompt=attempt(None,'y',error=OSError('offline'));self.assertIn('Could not check',text);prompt.assert_not_called();update.assert_not_called()
        rc,text,check,update,prompt=attempt('1.2.1','y',interactive=False);check.assert_not_called();prompt.assert_not_called();update.assert_not_called()
        rc,text,check,update,prompt=attempt('1.2.1\x1b','y');self.assertIn('Could not check',text);prompt.assert_not_called()

    def test_update_check_version_comparison_and_registry_request(self):
        from oxint import _update
        self.assertTrue(_update.is_newer('1.2.9','1.10.0'))
        self.assertFalse(_update.is_newer('1.2.0','1.2.0'))
        self.assertFalse(_update.is_newer('2.0.0','1.99.0'))
        for x in ('1.2.3rc1','1.2.3\x1b','4.2','1.2.3;bad'):
            with self.assertRaises(ValueError): _update.version_tuple(x)
        mock_response=types.SimpleNamespace(__enter__=lambda x:x, __exit__=lambda *a:None)
        class Response:
            def __enter__(self):return self
            def __exit__(self,*a):pass
            def read(self,size):return b'{"info":{"version":"1.2.3"}}'
        with patch.object(_update,'build_opener') as opener:
            opener.return_value.open.return_value=Response()
            self.assertEqual(_update.latest_release(),'1.2.3')
            req=opener.return_value.open.call_args.args[0]
            self.assertEqual(req.full_url,'https://pypi.org/pypi/oxint/json')
            self.assertIsNone(req.get_header('Authorization'))
            self.assertEqual(opener.return_value.open.call_args.kwargs['timeout'],3)
        output=io.StringIO()
        with patch.object(cli,'latest_release',side_effect=AssertionError('no network for --help')), redirect_stdout(output), self.assertRaises(SystemExit): cli.run(['--help'])

    def test_refuses_unsafe_site_or_plaintext_backend(self):
        output=io.StringIO()
        with patch.dict(os.environ,{'OXINT_SITE_URL':'http://example.org'}),redirect_stderr(output):self.assertEqual(cli.run(['status']),1)
        fake=types.SimpleNamespace(get_keyring=lambda:types.SimpleNamespace(priority=1))
        with patch.dict(sys.modules,{'keyring':fake}), self.assertRaises(RuntimeError):cli.store()

class NewFeaturesTest(unittest.TestCase):
    def setUp(self):
        import tempfile
        self.tmp=tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.requests=[]
        self.backend=types.SimpleNamespace(get_password=lambda s,k:'session',set_password=lambda *a:None,delete_password=lambda *a:None)
        self.fixture={'results':[{'query':'x','totalResults':1,'totalDatabases':1,'databases':[{'database':'test\x1b[31m','records':[{'password':'DO_NOT_PRINT','nested':{'token':'DO_NOT_PRINT'},'email':'test@example.org'}]}]}], 'dailyFreeRemaining':3,'cliOperationId':'a'*64+'.'+'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'}
    def run_cli(self,args,capability=True):
        def request(base,path,token=None,payload=None,method=None):
            self.requests.append((path,payload))
            if path=='/api/cli':return {'cliSearchOptionsVersion':1} if capability else {}
            return self.fixture.copy()
        stdout=io.StringIO();stderr=io.StringIO()
        with patch.object(cli,'store',return_value=self.backend),patch.object(cli,'request',side_effect=request),redirect_stdout(stdout),redirect_stderr(stderr):
            code=cli.run(args)
        return code,stdout.getvalue(),stderr.getvalue()
    def test_supplied_title_frames_and_plain_fallback(self):
        import re
        from oxint import _ui
        self.assertEqual([len(row) for row in _ui.TITLE], [39]*6)
        for elapsed in (0, .5, .8, 1.2, 1.5, 1.8):
            for columns in (40, 59, 80):
                frame=_ui.title_frame(elapsed,columns)
                self.assertEqual(len(frame),6)
                self.assertTrue(all(len(re.sub(r'\x1b\[[0-9;]*m','',row)) <= columns-1 for row in frame))
        output=io.StringIO()
        with patch('shutil.get_terminal_size',return_value=os.terminal_size((80,24))),patch.dict(os.environ,{'NO_COLOR':'1'}),redirect_stdout(output): _ui.show_title()
        self.assertIn(_ui.TITLE[0],output.getvalue());self.assertNotIn('\x1b',output.getvalue())
        output=io.StringIO()
        with patch('shutil.get_terminal_size',return_value=os.terminal_size((30,24))),redirect_stdout(output): _ui.show_title()
        self.assertEqual(output.getvalue(),'OXINT\n')
    def test_workspace_header_and_menu_layout(self):
        import re
        from oxint import _workspace as ws
        for elapsed in (0, 1, 2.5, 4, 6, 8, 10):
            rows=ws.header_rows(elapsed,66)
            self.assertEqual(len(rows),6)
            self.assertTrue(all(len(re.sub(r'\x1b\[[0-9;]*m','',row))==66 for row in rows))
        box=ws.menu_box(ws.MatrixRain(17,8),'6')
        self.assertIn('MATRIX STREAM',box);self.assertIn('[6] Help',box);self.assertIn('\x1b[7;36m[6] Help',box)

    def test_wide_terminal_text_and_literal_pipe_cursor(self):
        from oxint import _workspace as ws
        self.assertEqual(ws._fit_cells('a界z',3),'a界')
        lines,cursor=ws._editor_lines('a|界',2,2)
        self.assertEqual(lines,['a|','|','界']);self.assertEqual(cursor,1)
        self.assertEqual(ws._editor_layout('a|界',2,2),(['a|','界'],1,0))
        import re
        for width in (66,100):
            plain=lambda t:re.sub(r'\x1b\[[0-9;]*m','',ws.header_rows(t,width)[0])
            self.assertEqual(plain(1.25).index('█')-plain(0).index('█'),6)

    def test_json_and_summary_do_not_repeat_search(self):
        code,out,err=self.run_cli(['search','x']);self.assertEqual(code,0);self.assertEqual(json.loads(out)['results'][0]['query'],'x');self.assertEqual([p for p,_ in self.requests],['/api/cli/lookup-v2','/api/cli/lookup-ack'])
        self.requests.clear();code,out,err=self.run_cli(['search','x','--hrs']);self.assertEqual(code,0);self.assertIn('test@example.org',out);self.assertNotIn('DO_NOT_PRINT',out);self.assertNotIn('\x1b',out);self.assertEqual([p for p,_ in self.requests],['/api/cli/lookup-v2','/api/cli/lookup-ack'])
    def test_limit_and_no_overwrite_are_fail_safe(self):
        from pathlib import Path
        target=Path(self.tmp.name)/'out.json';target.write_text('existing')
        code,out,err=self.run_cli(['search','x','--output',str(target)]);self.assertEqual(code,1);self.assertEqual(target.read_text(),'existing');self.assertEqual(self.requests,[])
        code,out,err=self.run_cli(['search','x','--limit','5'],False);self.assertEqual(code,1);self.assertEqual([x[0] for x in self.requests],['/api/cli'])
        self.requests.clear();target.unlink();code,out,err=self.run_cli(['search','x','--limit','5','--output',str(target)]);self.assertEqual(code,0);self.assertEqual(self.requests[-2][1]['limit'],5);self.assertEqual(json.loads(target.read_text())['dailyFreeRemaining'],3)
        if os.name!='nt': self.assertEqual(target.stat().st_mode & 0o777,0o600)
    def test_api_workspace_is_read_only_and_uses_separate_store(self):
        saved={}; calls=[]
        vault=types.SimpleNamespace(set_password=lambda s,k,v:saved.update({(s,k):v}),get_password=lambda s,k:saved.get((s,k)),delete_password=lambda s,k:saved.pop((s,k)))
        class Client:
            def __init__(self,key,base_url=None): self.key=key;self.base_url=base_url or 'https://example.org/api/v1'
            def account(self): calls.append(('account',self.key));return {'ok':True}
            def estimate(self,payload): calls.append(('estimate',payload));return {'estimatedCostUsd':0.1}
        output=io.StringIO()
        with patch.object(cli,'store',return_value=vault),patch.object(cli,'Oxint',Client),patch.object(cli.getpass,'getpass',return_value='private-key'),patch.object(sys.stdin,'isatty',return_value=True),redirect_stdout(output),redirect_stderr(output):
            self.assertEqual(cli.run(['api','login']),0);self.assertEqual(cli.run(['api','estimate','example']),0);self.assertEqual(cli.run(['api','logout']),0)
        self.assertEqual(calls,[('account','private-key'),('estimate',{'query':'example'})]);self.assertFalse(saved);self.assertNotIn('private-key',output.getvalue())

if __name__ == '__main__': unittest.main()
