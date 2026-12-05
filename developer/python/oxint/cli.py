"""Account-based OXINT command line interface."""
import argparse
import getpass
import json
import os
import sys
import webbrowser
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler

ATTRIBUTION = 'https://t.me/thatonearyan'
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl): return None

def site_url():
    base = os.environ.get('OXINT_SITE_URL', 'https://oxint.vercel.app').rstrip('/')
    p = urlsplit(base)
    if not p.hostname or p.username or p.password or p.query or p.fragment or p.path not in ('', '/') or not (p.scheme == 'https' or (p.scheme == 'http' and p.hostname in ('localhost', '127.0.0.1', '::1'))):
        raise ValueError('OXINT_SITE_URL must be an HTTPS site origin (HTTP is allowed for local tests).')
    return base

def request(base, path, token=None, payload=None, method=None):
    data = json.dumps(payload).encode() if payload is not None else None
    headers = {'Accept':'application/json'}
    if data is not None: headers['Content-Type'] = 'application/json'
    if token: headers['Authorization'] = 'Bearer ' + token
    req = Request(base + path, data=data, headers=headers, method=method)
    try:
        with build_opener(NoRedirect).open(req, timeout=65) as r: return json.loads(r.read())
    except HTTPError as e:
        try: result = json.loads(e.read())
        except (ValueError, UnicodeDecodeError): result = {}
        raise RuntimeError(result.get('error', 'OXINT could not complete the request.')) from None
    except (URLError, TimeoutError, OSError, ValueError): raise RuntimeError('Could not reach OXINT. Check your connection and site URL.') from None

def store():
    try:
        import keyring
        backend = keyring.get_keyring()
        if backend.priority <= 0 or backend.__class__.__module__ not in ('keyring.backends.Windows', 'keyring.backends.macOS', 'keyring.backends.SecretService', 'keyring.backends.libsecret'):
            raise RuntimeError()
        return keyring
    except Exception: raise RuntimeError('A secure system credential store is unavailable. Set up your OS keyring and try again; no session was saved.') from None

def run(argv=None):
    parser=argparse.ArgumentParser(prog='oxint',description='OXINT account access and free lookups.',epilog='API keys are separate. Get one at oxint get-key. Created by t.me/thatonearyan.')
    sub=parser.add_subparsers(dest='command',required=True)
    sub.add_parser('login',help='Open OXINT and sign in using your account passcode')
    sub.add_parser('status',help='Show account and remaining free allowance')
    sub.add_parser('logout',help='Sign out and remove the saved session')
    sub.add_parser('get-key',help='Open API-key plans and key management')
    search=sub.add_parser('search',help='Use a free lookup from your account allowance')
    search.add_argument('query',help='The single search query')
    args=parser.parse_args(argv)
    try:
        base=site_url(); service='oxint-cli:'+base
        if args.command=='get-key':
            url=base+'/api-access'; print('Open API-key plans:',url); webbrowser.open(url); return 0
        kr=store()
        if args.command=='login':
            url=base+'/cli-login'; print('Open this page to create an account or sign in:',url); webbrowser.open(url)
            code=getpass.getpass('Paste your account passcode: ').strip()
            if not code: raise RuntimeError('No passcode entered.')
            response=request(base,'/api/cli',payload={'passcode':code}); code=None
            session=response['session']
            try:
                kr.set_password(service,'session',session)
                if kr.get_password(service,'session') != session: raise RuntimeError()
            except Exception:
                try: request(base,'/api/cli',token=session,method='DELETE')
                except RuntimeError: pass
                raise RuntimeError('Could not save your session securely. Configure your system credential store and try again.') from None
            print('Signed in.',response.get('dailyFreeRemaining'),'of',response.get('dailyFreeEffectiveLimit'),'free lookups remain today (UTC).'); return 0
        try: token=kr.get_password(service,'session')
        except Exception: raise RuntimeError('Could not access your secure credential store.') from None
        if not token: raise RuntimeError('Not signed in. Run oxint login.')
        if args.command=='logout':
            warning=None
            try: request(base,'/api/cli',token=token,method='DELETE')
            except RuntimeError as e: warning=str(e)
            try: kr.delete_password(service,'session')
            except Exception: raise RuntimeError('Could not remove the local session from your credential store.') from None
            print('Local session removed.' + (' Could not revoke the remote session; revoke it from your OXINT account.' if warning else ' Signed out.')); return 0
        if args.command=='status':
            result=request(base,'/api/cli',token=token)
            print('Signed in as',result.get('fullName') or result.get('clientId')); print('Free lookups:',result.get('dailyFreeRemaining'),'of',result.get('dailyFreeEffectiveLimit'),'remaining. Resets at midnight UTC.'); return 0
        if args.command=='search':
            result=request(base,'/api/cli/search',token=token,payload={'query':args.query}); result.setdefault('oxintAttribution',ATTRIBUTION)
            print(json.dumps(result,indent=2,ensure_ascii=False))
            if result.get('dailyFreeRemaining') is not None: print('Free lookups remaining today:', result['dailyFreeRemaining'], '(UTC)', file=sys.stderr)
            return 0
    except (RuntimeError, ValueError) as e:
        print('OXINT:',str(e),file=sys.stderr); return 1
    return 0

def main(): sys.exit(run())
if __name__ == '__main__': main()
