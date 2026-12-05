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
            if path=='/api/cli/search':return {'ok':True,'results':[{'username':'unchanged'}]}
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
        for expected in ('oxint account --json','batch','SSL','cache hits','daily allowance'):
            self.assertIn(expected.lower(),output.getvalue().lower())
        output=io.StringIO()
        with redirect_stdout(output), self.assertRaises(SystemExit): cli.run(['help','search'])
        self.assertIn('never paid wallet fallback',output.getvalue())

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
if __name__ == '__main__': unittest.main()
