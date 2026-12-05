"""Account-based OXINT command line interface."""
import argparse
import socket
import ssl
import json
import shutil
import subprocess
from importlib import metadata
from pathlib import Path
import os
import sys
import webbrowser
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler
from ._transport import verified_https_handler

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
        with build_opener(NoRedirect, verified_https_handler()).open(req, timeout=65) as response:
            try: result = json.loads(response.read())
            except (ValueError, UnicodeDecodeError):
                raise RuntimeError('The server returned an invalid response. Check OXINT_SITE_URL and the deployed site version.') from None
            if not isinstance(result, dict):
                raise RuntimeError('The server returned an invalid response. Check OXINT_SITE_URL and the deployed site version.')
            return result
    except HTTPError as e:
        try: result = json.loads(e.read())
        except (ValueError, UnicodeDecodeError): result = {}
        if not isinstance(result, dict): result = {}
        if 300 <= e.code < 400:
            raise RuntimeError('The site redirected the request. Check OXINT_SITE_URL; credentials were not forwarded.') from None
        raise RuntimeError(result.get('error') or f'OXINT returned HTTP {e.code}. Check the deployed site and URL.') from None
    except URLError as e:
        reason = e.reason
        if isinstance(reason, ssl.SSLCertVerificationError):
            raise RuntimeError('TLS certificate verification failed. Check your Mac Python certificates, network proxy and site URL; verification was not disabled.') from None
        if isinstance(reason, (TimeoutError, socket.timeout)):
            raise RuntimeError('The connection timed out. Check your network and site URL.') from None
        if isinstance(reason, socket.gaierror):
            raise RuntimeError('Could not resolve the site hostname. Check your network and OXINT_SITE_URL.') from None
        raise RuntimeError('Could not connect to OXINT. Check your network, proxy and OXINT_SITE_URL.') from None
    except (TimeoutError, socket.timeout):
        raise RuntimeError('The connection timed out. Check your network and site URL.') from None
    except ssl.SSLCertVerificationError:
        raise RuntimeError('TLS certificate verification failed. Check your Mac Python certificates, network proxy and site URL; verification was not disabled.') from None
    except OSError:
        raise RuntimeError('Could not connect to OXINT. Check your network, proxy and OXINT_SITE_URL.') from None

def store():
    try:
        import keyring
        backend = keyring.get_keyring()
        if backend.priority <= 0 or backend.__class__.__module__ not in ('keyring.backends.Windows', 'keyring.backends.macOS', 'keyring.backends.SecretService', 'keyring.backends.libsecret'):
            raise RuntimeError()
        return keyring
    except Exception: raise RuntimeError('A secure system credential store is unavailable. Set up your OS keyring and try again; no session was saved.') from None

def installed_version():
    try: return metadata.version('oxint')
    except metadata.PackageNotFoundError: return 'development'

def update():
    # Use the same interpreter that runs this CLI; never require a keyring or login.
    # pipx owns its environments, so let pipx update those rather than bypassing it.
    if (Path(sys.prefix) / 'pipx_metadata.json').is_file():
        executable = shutil.which('pipx')
        if not executable:
            raise RuntimeError('This looks like a pipx installation, but pipx is not on PATH. Run pipx upgrade oxint.')
        command = [executable, 'upgrade', 'oxint']
    else:
        command = [sys.executable, '-m', 'pip', 'install', '--upgrade', 'oxint']
    print('Updating OXINT using your existing Python environment…', flush=True)
    try: result = subprocess.run(command, check=False)
    except OSError:
        raise RuntimeError('Could not start the package manager. Check your Python or pipx installation.') from None
    if result.returncode:
        raise RuntimeError('Update failed. See the package manager message above; no administrator privileges were requested.')
    print('Update complete. Run oxint --version to check the installed version.')
    return 0

def run(argv=None):
    parser=argparse.ArgumentParser(prog='oxint',description='OXINT account access and free lookups.',epilog='API keys are separate. Get one at oxint get-key. Created by t.me/thatonearyan.')
    parser.add_argument('--version', action='version', version='oxint '+installed_version())
    sub=parser.add_subparsers(dest='command',required=True)
    sub.add_parser('update',help='Update OXINT in its existing Python environment')
    sub.add_parser('login',help='Open OXINT and sign in using your account passcode')
    sub.add_parser('status',help='Show account and remaining free allowance')
    sub.add_parser('logout',help='Sign out and remove the saved session')
    sub.add_parser('get-key',help='Open API-key plans and key management')
    search=sub.add_parser('search',help='Use a free lookup from your account allowance')
    search.add_argument('query',help='The single search query')
    if argv is None: argv=sys.argv[1:]
    if not argv: parser.print_help(); return 0
    args=parser.parse_args(argv)
    try:
        if args.command=='update': return update()
        base=site_url(); service='oxint-cli:'+base
        if args.command=='get-key':
            url=base+'/api-access'; print('Open API-key plans:',url); webbrowser.open(url); return 0
        kr=store()
        if args.command=='login':
            url=base+'/cli-login'; print('Open this page to create an account or sign in:',url); webbrowser.open(url)
            print('Your passcode will be visible on screen. Keep it private.')
            try: code=input('Paste your account passcode: ').strip()
            except EOFError: raise RuntimeError('No passcode entered.') from None
            if not code: raise RuntimeError('No passcode entered.')
            response=request(base,'/api/cli',payload={'passcode':code}); code=None
            session=response.get('session')
            if not isinstance(session, str) or not session: raise RuntimeError('The server did not return a CLI session. Check the deployed site version.')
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
