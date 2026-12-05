import io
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

    def test_refuses_unsafe_site_or_plaintext_backend(self):
        output=io.StringIO()
        with patch.dict(os.environ,{'OXINT_SITE_URL':'http://example.org'}),redirect_stderr(output):self.assertEqual(cli.run(['status']),1)
        fake=types.SimpleNamespace(get_keyring=lambda:types.SimpleNamespace(priority=1))
        with patch.dict(sys.modules,{'keyring':fake}), self.assertRaises(RuntimeError):cli.store()
if __name__ == '__main__': unittest.main()
