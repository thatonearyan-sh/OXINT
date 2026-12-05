import io
import os
import sys
import types
import unittest
from contextlib import redirect_stdout, redirect_stderr
from unittest.mock import patch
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
        with patch.dict(sys.modules,{'keyring':fake}), patch.dict(os.environ,{'OXINT_SITE_URL':'http://127.0.0.1:3000'}),patch.object(cli,'request',side_effect=request),patch.object(cli.webbrowser,'open'),patch.object(cli.getpass,'getpass',return_value='passcode'),redirect_stdout(output),redirect_stderr(output):
            self.assertEqual(cli.run(['login']),0);self.assertEqual(cli.run(['status']),0);self.assertEqual(cli.run(['search','test@example.org']),0);self.assertEqual(cli.run(['get-key']),0);self.assertEqual(cli.run(['logout']),0)
            self.assertEqual(cli.run(['status']),1)
        value=output.getvalue();self.assertIn('t.me/thatonearyan',value);self.assertIn('unchanged',value);self.assertNotIn('test-session',value);self.assertNotIn('passcode',value.lower().replace('account passcode',''))
        self.assertEqual(calls[-1][3],'DELETE');self.assertFalse(storage)
    def test_refuses_unsafe_site_or_plaintext_backend(self):
        output=io.StringIO()
        with patch.dict(os.environ,{'OXINT_SITE_URL':'http://example.org'}),redirect_stderr(output):self.assertEqual(cli.run(['status']),1)
        fake=types.SimpleNamespace(get_keyring=lambda:types.SimpleNamespace(priority=1))
        with patch.dict(sys.modules,{'keyring':fake}), self.assertRaises(RuntimeError):cli.store()
if __name__ == '__main__': unittest.main()
