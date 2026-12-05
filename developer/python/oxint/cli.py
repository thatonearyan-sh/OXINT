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
from ._help import OVERVIEW
from ._update import latest_release, is_newer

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
    print('Package manager finished. Run oxint --version to check the installed version.')
    return 0

def offer_update():
    # Never prompt or make this background request in scripts or redirected output.
    if not sys.stdin.isatty() or not sys.stdout.isatty() or os.environ.get('OXINT_NO_UPDATE_CHECK') == '1': return 0
    current = installed_version()
    try:
        latest = latest_release()
        newer = is_newer(current, latest)
    except (OSError, ValueError, KeyError, TypeError):
        print('\nCould not check for updates. You can run oxint update later.'); return 0
    if not newer:
        print(f'\nOXINT {current} is up to date.'); return 0
    print(f'\nOXINT {latest} is available (installed: {current}).')
    try: answer=input('Update now? [y/N] ').strip().lower()
    except (EOFError, KeyboardInterrupt):
        print('\nUpdate skipped.'); return 0
    if answer not in ('y','yes'):
        print('Update skipped. Run oxint update whenever you are ready.'); return 0
    try: return update()
    except RuntimeError as e:
        print('OXINT:',str(e),file=sys.stderr); return 1

def _clean(value):
    return ''.join(ch for ch in str(value) if ch.isprintable())

ACCOUNT_FIELDS = ('accountDetailsVersion', 'clientId', 'fullName', 'email', 'planTier', 'planName',
                  'passType', 'passActive', 'passExpiresAt', 'accountExpiresAt', 'creditsUsd',
                  'dailyFreeUsed', 'dailyFreeRemaining', 'dailyFreeEffectiveLimit', 'resetTimezone',
                  'maxSessions', 'maxQueryLimit', 'maxBatchSize', 'freeApiKeySlots', 'allowedOffers', 'modules', 'activeSessions', 'apiKeysCount', 'recentOrders')

def account_details(result, as_json=False):
    if result.get('accountDetailsVersion') != 1:
        raise RuntimeError('This site does not yet provide full CLI account details. Ask the site operator to update it; oxint status still works.')
    # Keep JSON export allowlisted too, even if an older or misconfigured server returns extra fields.
    strings = {'clientId','fullName','email','planTier','planName','passType','passExpiresAt','accountExpiresAt','resetTimezone'}
    numbers = {'creditsUsd','dailyFreeUsed','dailyFreeRemaining','dailyFreeEffectiveLimit','maxSessions','maxQueryLimit','maxBatchSize','freeApiKeySlots','activeSessions','apiKeysCount'}
    details = {name: (result.get(name) if isinstance(result.get(name), str) else None) for name in strings}
    details.update({name: (result.get(name) if isinstance(result.get(name),(int,float)) and not isinstance(result.get(name),bool) else None) for name in numbers})
    details.update(accountDetailsVersion=1, passActive=result.get('passActive') is True)
    modules = result.get('modules')
    details['modules'] = [{k: (m.get(k) if isinstance(m.get(k), str) else None) for k in ('id','label','category')} for m in modules if isinstance(m, dict)] if isinstance(modules, list) else []
    details['allowedOffers'] = [v for v in result.get('allowedOffers', []) if isinstance(v, str)] if isinstance(result.get('allowedOffers'), list) else []
    orders = result.get('recentOrders')
    details['recentOrders'] = [{k:(o.get(k) if isinstance(o.get(k),str) else None) for k in ('orderType','purchaseKind','planId','status','createdAt')} | {'amountUsd':(o.get('amountUsd') if isinstance(o.get('amountUsd'),(int,float)) and not isinstance(o.get('amountUsd'),bool) else None)} for o in orders if isinstance(o,dict)] if isinstance(orders,list) else []
    if as_json:
        print(json.dumps(details, indent=2, ensure_ascii=True)); return
    def show(value): return _clean(value) if value is not None and value != '' else 'Not available'
    def row(label, value): print(f'  {label:<22} {show(value)}')
    print('ACCOUNT'); row('Name',details['fullName']); row('Client ID',details['clientId']); row('Email',details['email'])
    print('\nPLAN & WALLET'); row('Plan',details['planName'])
    pass_type = details['passType']
    if pass_type and pass_type != 'none':
        row('Time pass', f"{_clean(pass_type).title()} ({'active' if details['passActive'] else 'inactive/expired'})")
        row('Pass expires',details['passExpiresAt'] or ('Never (lifetime)' if pass_type == 'lifetime' else 'Not available'))
    else: row('Time pass','None')
    row('Account expires',details['accountExpiresAt'] or 'Not set')
    balance=details['creditsUsd']
    row('Account wallet', ('Unlimited' if 'creditsUsd' in result and result['creditsUsd'] is None else 'Not available') if balance is None else f'${balance:.4f} USD')
    print('\nDAILY ALLOWANCE'); row('Remaining',f"{show(details['dailyFreeRemaining'])} of {show(details['dailyFreeEffectiveLimit'])}")
    row('Used today',details['dailyFreeUsed']); row('Resets','Midnight UTC')
    print('\nACCOUNT LIMITS (website/API may differ from the CLI)')
    row('Active sessions',details['activeSessions']); row('Session limit',details['maxSessions']); row('API keys (all statuses)',details['apiKeysCount']); row('Max results/query',details['maxQueryLimit']); row('Batch size',details['maxBatchSize']); row('Free API key slots',details['freeApiKeySlots'])
    print('\nENABLED ACCOUNT MODULES')
    for module in details['modules']: print('  - ' + show(module.get('label')) + ' (' + show(module.get('id')) + ')')
    if not details['modules']: print('  None reported')
    print('\nRECENT PURCHASES (up to 5, linked to this account)')
    if not details['recentOrders']: print('  None reported')
    for order in details['recentOrders']:
        amount=order['amountUsd']
        print('  - ' + ' | '.join(show(v) for v in (order['createdAt'],order['planId'] or order['purchaseKind'],order['status'],f'${amount:.2f} USD' if isinstance(amount,(int,float)) else None)))
    print('\nCLI search: one query, up to 100 results, daily allowance only. API-key limits and billing modes vary; some keys share the account wallet.')

def run(argv=None):
    parser=argparse.ArgumentParser(prog='oxint',description='OXINT account CLI. Run oxint --help for the complete guide.',epilog=OVERVIEW,formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--version', action='version', version='oxint '+installed_version())
    sub=parser.add_subparsers(dest='command',required=True)
    sub.add_parser('update',help='Update the CLI', description='Update this CLI using the Python environment that installed it. Does not sign in or change your saved session.', epilog='Example: oxint update')
    sub.add_parser('login',help='Sign in to your account',description='Open the website and paste your account passcode. It is visible in the terminal. Your CLI session is saved in your OS credential store; the passcode itself is not saved by OXINT CLI.',epilog='Example: oxint login')
    sub.add_parser('status',help='Show your daily allowance',description='Show your account name and remaining shared daily allowance. Resets at midnight UTC.',epilog='Example: oxint status\nFor plan, wallet, limits and modules: oxint account')
    account=sub.add_parser('account',help='Show full account details',description='Show your own account profile, plan, time pass, account wallet, daily allowance, account limits and enabled modules. No passcodes, API keys, session tokens or payment links are shown.',epilog='Examples: oxint account  |  oxint account --json\nRequires a site version supporting CLI account details. API-key limits and billing modes vary; some keys share the account wallet.')
    account.add_argument('--json',action='store_true',help='Output allowlisted account details as JSON; keep it private')
    sub.add_parser('logout',help='Sign out of this CLI',description='Revoke this CLI session and remove the locally saved token. Does not delete the account or sign out other sessions.',epilog='Example: oxint logout')
    sub.add_parser('get-key',help='Open API-key plans in a browser',description='Open the API-key plans page. API keys are separate from the account passcode; API calls may incur charges.',epilog='Example: oxint get-key')
    search=sub.add_parser('search',help='Search one query using the daily allowance',description='Search one query in smart mode (up to 100 results). Uses your shared daily allowance only, never paid wallet fallback. Results are JSON and may contain sensitive information.',epilog='Examples: oxint search "person@example.org"  |  oxint search "Example Name"\nQuote queries with spaces. Shell history may retain the query.')
    search.add_argument('query',help='One search query (quote queries containing spaces)')
    if argv is None: argv=sys.argv[1:]
    if not argv:
        print(OVERVIEW)
        return offer_update()
    if argv[0] == 'help': argv = ([argv[1], '--help'] if len(argv) == 2 else ['--help'])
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
        if args.command=='account':
            account_details(request(base,'/api/cli?details=1',token=token),args.json); return 0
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
