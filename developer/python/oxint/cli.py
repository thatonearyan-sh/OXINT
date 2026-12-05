"""Account-based OXINT command line interface."""
import argparse
import getpass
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
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler
from . import Oxint, OxintError
from ._transport import verified_https_handler
from ._help import OVERVIEW
from ._ui import show_title, creator_link, paint, clean, render_search
from ._update import latest_release, is_newer
from . import _workspace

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

def update(capture=False):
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
    try:
        result = subprocess.run(command, check=False, capture_output=True, text=True) if capture else subprocess.run(command, check=False)
        if capture:
            if result.stdout: print(result.stdout, end='')
            if result.stderr: print(result.stderr, end='', file=sys.stderr)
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

def account_details(result, as_json=False, section=None):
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
    if not section:
        print(paint('ACCOUNT', '1;36')); row('Name',details['fullName']); row('Client ID',details['clientId']); row('Email',details['email'])
    if section in (None,'plan','balance'):
        print(paint('\nPLAN & WALLET', '1;36')); row('Plan',details['planName'])
        pass_type = details['passType']
        if pass_type and pass_type != 'none':
            row('Time pass', f"{_clean(pass_type).title()} ({'active' if details['passActive'] else 'inactive/expired'})")
            row('Pass expires',details['passExpiresAt'] or ('Never (lifetime)' if pass_type == 'lifetime' else 'Not available'))
        else: row('Time pass','None')
        row('Account expires',details['accountExpiresAt'] or 'Not set')
        balance=details['creditsUsd']
        row('Account wallet', ('Unlimited' if 'creditsUsd' in result and result['creditsUsd'] is None else 'Not available') if balance is None else f'${balance:.4f} USD')
    if section in (None,'balance'):
        print(paint('\nDAILY FREE USAGE', '1;36')); row('Remaining',f"{show(details['dailyFreeRemaining'])} of {show(details['dailyFreeEffectiveLimit'])}")
        row('Used today',details['dailyFreeUsed']); row('Resets','Midnight UTC')
        if details['passActive']: print('  An active time pass may set its own daily fair-use allowance.')
        print('  CLI search uses this allowance only; other usage depends on your plan and wallet.')
    if section is None:
        print(paint('\nACCOUNT LIMITS', '1;36')); row('Active sessions',details['activeSessions']); row('Session limit',details['maxSessions']); row('API keys (all statuses)',details['apiKeysCount']); row('Max results/query',details['maxQueryLimit']); row('Batch size',details['maxBatchSize']); row('Free API key slots',details['freeApiKeySlots'])
    if section in (None,'modules'):
        print(paint('\nENABLED ACCOUNT MODULES', '1;36'))
        for module in details['modules']: print('  - ' + show(module.get('label')) + ' (' + show(module.get('id')) + ')')
        if not details['modules']: print('  None reported')
    if section in (None,'orders'):
        print(paint('\nRECENT PURCHASES (up to 5, linked to this account)', '1;36'))
        if not details['recentOrders']: print('  None reported')
        for order in details['recentOrders']:
            amount=order['amountUsd']
            print('  - ' + ' | '.join(show(v) for v in (order['createdAt'],order['planId'] or order['purchaseKind'],order['status'],f'${amount:.2f} USD' if isinstance(amount,(int,float)) else None)))
    if section is None: print('\nCLI search: one query, up to 100 results; daily free allowance only. Some API keys share the account wallet.')


def doctor(base):
    print(paint('OXINT DIAGNOSTICS', '1;36')); print('  CLI version       ', installed_version())
    print('  Site              ', clean(base))
    started=time.perf_counter()
    try:
        req=Request(base+'/api/cli',headers={'Accept':'application/json'})
        try:
            with build_opener(NoRedirect, verified_https_handler()).open(req,timeout=5) as r: status=r.status
        except HTTPError as e: status=e.code
        print(f'  Site response      HTTP {status} ({(time.perf_counter()-started)*1000:.0f} ms)')
        if 300 <= status < 400: print('  Warning            Site redirected; credentials are never forwarded.')
    except (URLError, OSError, ValueError): print('  Site response      Unavailable (check network, certificates or site URL)')
    try:
        kr=store(); print('  Credential store   Available')
        token=kr.get_password('oxint-cli:'+base,'session')
        if not token: print('  CLI session        Not signed in'); return 0
        try:
            info=request(base,'/api/cli',token=token)
            print('  CLI session        Valid')
            print('  Account details    '+('Supported' if info.get('accountDetailsVersion')==1 else 'Server update needed'))
        except RuntimeError: print('  CLI session        Could not verify (sign in again or check the site)')
    except Exception: print('  Credential store   Unavailable')
    print('  No paid searches were made.'); return 0


def api_command(args):
    # API credentials and account sessions are stored separately and never passed as arguments.
    try:
        probe=Oxint('validation-only')
        service='oxint-api:'+probe.base_url
        kr=store()
        if args.api_command=='login':
            if not sys.stdin.isatty(): raise RuntimeError('API login requires an interactive terminal.')
            key=getpass.getpass('Paste your API key (hidden): ').strip()
            if not key: raise RuntimeError('No API key entered.')
            try: Oxint(key,base_url=probe.base_url).account()  # Free read-only verification, no paid lookups.
            except OxintError as e: raise RuntimeError(str(e).replace(key,'[redacted]')) from None
            try:
                kr.set_password(service,'api-key',key)
                if kr.get_password(service,'api-key')!=key: raise RuntimeError()
            except Exception: raise RuntimeError('Could not save the API key in your secure credential store.') from None
            print('API key saved securely. Run oxint api status.'); return 0
        try: key=kr.get_password(service,'api-key')
        except Exception: raise RuntimeError('Could not access the secure credential store.') from None
        if not key: raise RuntimeError('No API key saved. Run oxint api login.')
        if args.api_command=='logout':
            try: kr.delete_password(service,'api-key')
            except Exception: raise RuntimeError('Could not remove the local API key.') from None
            print('API key removed from this device. It was not revoked on the server.'); return 0
        client=Oxint(key,base_url=probe.base_url)
        try:
            if args.api_command=='status': result=client.account()
            elif args.api_command=='health': result=client.health()
            elif args.api_command=='usage': result=client.usage()
            elif args.api_command=='estimate': result=client.estimate({'query':args.query})
            else: raise RuntimeError('Choose an API command. Run oxint api --help.')
        except OxintError as e: raise RuntimeError(str(e).replace(key,'[redacted]')) from None
        print(json.dumps(result,indent=2,ensure_ascii=False).replace(key,'[redacted]')); return 0
    except (ValueError, RuntimeError) as e:
        print('OXINT:',clean(str(e),1000),file=sys.stderr); return 1

def workspace_action(choice):
    """Run an action without leaving the full-screen workspace."""
    import io
    from contextlib import redirect_stdout, redirect_stderr
    from unittest.mock import patch
    args={'2':['account'],'3':['status'],'5':['doctor'],'6':['help'],'7':['update'],'8':['logout'],'9':['login']}.get(choice)
    title={'1':'Search','2':'Account','3':'Daily free usage','4':'API workspace','5':'Diagnostics','6':'Help','7':'Update','8':'Log out','9':'Sign in'}[choice]
    secret=None;patches=[]
    if choice=='1':
        query=_workspace.field(title,['One account lookup. Uses daily free usage only.','Your paid wallet is never used as a fallback.'],'Search query')
        if query is None or not query.strip():return
        answer=_workspace.field('Search format',['Choose how to display this one search.','JSON is complete; HRS is a redacted preview.'],'[J] JSON (default)   /   [H] human summary')
        if answer is None:return
        if answer.strip().lower() not in ('','j','json','h','hrs'):
            _workspace.show_output(title,'Choose J for JSON or H for a human summary. No search was sent.');return
        args=['search',query.strip()]+(['--hrs'] if answer.strip().lower() in ('h','hrs') else [])
    elif choice=='4':
        answer=_workspace.field(title,['1  Connect API key     2  API account','3  API health          4  Usage','5  Free estimate       6  Key plans','0  Back'], 'Choose 0–6')
        if answer is None or answer.strip() in ('','0'):return
        action=answer.strip();mapping={'1':['api','login'],'2':['api','status'],'3':['api','health'],'4':['api','usage'],'6':['get-key']}
        if action=='5':
            query=_workspace.field('API estimate',['Free estimate only; it does not run a paid search.'],'Search query')
            if query is None or not query.strip():return
            args=['api','estimate',query.strip()]
        else:args=mapping.get(action)
        if args is None:_workspace.show_output(title,'Choose a number from 0 to 6.');return
        if action=='1':
            secret=_workspace.field('Connect API key',['Your API key is stored in your OS credential store.','Input is hidden; the account passcode is separate.'],'API key',hidden=True)
            if secret is None or not secret.strip():return
            patches.append(patch.object(getpass,'getpass',return_value=secret.strip()))
    elif choice=='9':
        try:
            url=site_url()+'/cli-login';webbrowser.open(url)
        except (ValueError,OSError):
            _workspace.show_output(title,'Could not open the sign-in page. Check OXINT_SITE_URL.');return
        secret=_workspace.field(title,['Open: '+url,'Your account passcode is visible here. Keep your screen private.'],'Account passcode')
        if secret is None or not secret.strip():return
        patches.extend([patch('builtins.input',return_value=secret.strip()),patch.object(webbrowser,'open')])
    elif choice in ('7','8'):
        action='update the installed CLI' if choice=='7' else 'log out and revoke this CLI session'
        answer=_workspace.field(title,['This will '+action+'.'],'Type YES to continue')
        if answer is None or answer.strip().lower()!='yes':return
    _workspace.draw_panel(title,['Working…','Please wait.'], 'Working')
    out=io.StringIO();err=io.StringIO()
    from contextlib import ExitStack
    try:
        with ExitStack() as stack:
            for p in patches:stack.enter_context(p)
            with redirect_stdout(out),redirect_stderr(err):
                try: rc=run(args,panel=True)
                except SystemExit as e:rc=e.code or 0
        text=out.getvalue()+('\n'+err.getvalue() if err.getvalue() else '')
        if secret:text=text.replace(secret.strip(),'[redacted]')
        if not text.strip():text='Done.' if rc==0 else 'The operation could not be completed.'
        _workspace.show_output(title,text)
    except (RuntimeError,ValueError,OSError) as exc:
        message=str(exc)
        if secret:message=message.replace(secret.strip(),'[redacted]')
        _workspace.show_output(title,'OXINT: '+message)


def interactive_home():
    fullscreen=_workspace.available()
    if not fullscreen:
        try: show_title()
        except KeyboardInterrupt: print('\n  Goodbye.'); return 0
        print(paint('  ACCOUNT  /  FIELD TERMINAL','2')); print('  Created by '+creator_link()+'\n')
    if offer_update(): return 1
    choices={'1':('search',), '2':('account',), '3':('status',), '4':('api',), '5':('doctor',), '6':('help',), '7':('update',), '8':('logout',), '9':('login',)}
    show_menu=True; previous=''
    while True:
        if fullscreen:
            choice=_workspace.select_action(previous)
            if choice is None: print('  Goodbye.'); return 0
            if choice=='fallback':
                fullscreen=False;show_menu=True;print('  Terminal too small for the animated workspace; using the compact menu.');continue
            previous=choice
            import signal
            handlers={}
            def interrupt(_sig,_frame): raise SystemExit(0)
            try:
                for name in ('SIGTERM','SIGHUP','SIGTSTP'):
                    sig=getattr(signal,name,None)
                    if sig is not None:
                        try:handlers[sig]=signal.signal(sig,interrupt)
                        except (ValueError,OSError):pass
                workspace_action(choice)
            except KeyboardInterrupt: pass
            finally:
                for sig,old_handler in handlers.items():signal.signal(sig,old_handler)
                _workspace.close_screen()
            continue
        else:
            if show_menu:
                if shutil.get_terminal_size((80,24)).columns < 50:
                    print('  YOUR WORKSPACE')
                    for key,label in _workspace.MENU: print(f'  [{key}] {label}')
                else:
                    print(paint('  ┌─ YOUR WORKSPACE ─────────────────────────┐','36'))
                    print('  │  1  Search              2  Account       │')
                    print('  │  3  Daily free usage    4  API workspace │')
                    print('  │  5  Diagnostics         6  Help          │')
                    print('  │  7  Update              8  Log out       │')
                    print('  │  9  Sign in             0  Exit          │')
                    print(paint('  └──────────────────────────────────────────┘','36'))
                show_menu=False
            try: choice=input('  Choose 0–9: ').strip().lower()
            except (EOFError,KeyboardInterrupt): print('\n  Goodbye.'); return 0
            if not choice: continue
            if choice in ('0','q','quit','exit'): print('  Goodbye.'); return 0
            if choice not in choices: print('  Please choose a number from 0 to 9.'); continue
        args=list(choices[choice])
        if choice=='4':
            print('  API: 1 Connect   2 Status   3 Health   4 Usage   5 Estimate   6 Key plans   0 Back')
            try: action=input('  Choose: ').strip()
            except (EOFError,KeyboardInterrupt): print('\n  Cancelled.'); continue
            if action=='0': continue
            mapping={'1':['api','login'],'2':['api','status'],'3':['api','health'],'4':['api','usage'],'6':['get-key']}
            if action=='5':
                try: query=input('  Estimate query (blank to cancel): ').strip()
                except (EOFError,KeyboardInterrupt): print('\n  Cancelled.'); continue
                if not query: continue
                args=['api','estimate',query]
            else: args=mapping.get(action)
            if not args: print('  Choose an available option.\n'); continue
        if choice=='1':
            try:
                query=input('  Search query (blank to cancel): ').strip()
                if not query: continue
                answer=input('  Output: [J]SON or [H]uman-readable summary? ').strip().lower()
            except (EOFError,KeyboardInterrupt): print('\n  Cancelled.'); continue
            if answer not in ('','j','json','h','hrs'): print('  Choose J or H.\n'); continue
            args += [query] + (['--hrs'] if answer in ('h','hrs') else [])
        try: run(args)
        except SystemExit: pass
        print();show_menu=True


def run(argv=None, *, panel=False):
    parser=argparse.ArgumentParser(prog='oxint',description='OXINT account CLI. Run oxint --help for the complete guide.',epilog=OVERVIEW,formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--version', action='version', version='oxint '+installed_version())
    parser.add_argument('--no-color',action='store_true',help='Disable terminal colors')
    sub=parser.add_subparsers(dest='command',required=True)
    sub.add_parser('update',help='Update the CLI', description='Update this CLI using the Python environment that installed it. Does not sign in or change your saved session.', epilog='Example: oxint update')
    sub.add_parser('login',help='Sign in to your account',description='Open the website and paste your account passcode. It is visible in the terminal. Your CLI session is saved in your OS credential store; the passcode itself is not saved by OXINT CLI.',epilog='Example: oxint login')
    sub.add_parser('status',help='Show your daily free usage',description='Show your account name and remaining daily free allowance. Resets at midnight UTC.',epilog='Example: oxint status\nFor plan, wallet, limits and modules: oxint account')
    account=sub.add_parser('account',help='Show full account details',description='Show your own account profile, plan, time pass, account wallet, daily free allowance, account limits and enabled modules. No passcodes, API keys, session tokens or payment links are shown.',epilog='Examples: oxint account  |  oxint account --json\nRequires a site version supporting CLI account details. API-key limits and billing modes vary; some keys share the account wallet.')
    account.add_argument('section',nargs='?',choices=['plan','balance','modules','orders'],help='Show one section of your account')
    account.add_argument('--json',action='store_true',help='Output allowlisted account details as JSON; keep it private')
    sub.add_parser('doctor',help='Check connection and CLI setup',description='Run non-billable connectivity and session diagnostics without printing credentials.')
    api=sub.add_parser('api',help='API key access and free diagnostics',description='Manage a separate API key and run free read-only API requests. Paid API search and tools are not available as CLI commands.')
    api_sub=api.add_subparsers(dest='api_command',required=True)
    for name,description in [('login','Verify and securely store an API key'),('logout','Remove the local API key without revoking it'),('status','Show API-key account and billing mode'),('health','Run an authenticated free health check'),('usage','Show API-key usage history')]: api_sub.add_parser(name,help=description,description=description)
    estimate=api_sub.add_parser('estimate',help='Get a free search estimate');estimate.add_argument('query',help='One search query')
    sub.add_parser('logout',help='Sign out of this CLI',description='Revoke this CLI session and remove the locally saved token. Does not delete the account or sign out other sessions.',epilog='Example: oxint logout')
    sub.add_parser('get-key',help='Open API-key plans in a browser',description='Open the API-key plans page. API keys are separate from the account passcode; API calls may incur charges.',epilog='Example: oxint get-key')
    search=sub.add_parser('search',help='Search one query using the daily free allowance',description='Search one query in smart mode (up to 100 results). Uses your daily free allowance only, never paid wallet fallback. Results are JSON and may contain sensitive information.',epilog='Examples: oxint search "person@example.org"  |  oxint search "Example Name"\nQuote queries with spaces. Shell history may retain the query.')
    search.add_argument('query',nargs='?',help='One search query (quote queries containing spaces)')
    search.add_argument('--interactive',action='store_true',help='Prompt for a query without putting it in shell history')
    format_group=search.add_mutually_exclusive_group()
    format_group.add_argument('--hrs',action='store_true',help='Human-readable preview; default output is full JSON')
    format_group.add_argument('--json',action='store_true',help='Output full JSON (the default)')
    search.add_argument('--limit',type=int,help='Request up to this many results (1–100; requires updated site)')
    search.add_argument('--output',metavar='FILE',help='Save full JSON to a new file with restrictive permissions where supported; never overwrites')
    if argv is None: argv=sys.argv[1:]
    if '--no-color' in argv:
        os.environ['NO_COLOR']='1'; argv=[v for v in argv if v!='--no-color']
    if not argv:
        if sys.stdin.isatty() and sys.stdout.isatty(): return interactive_home()
        print(OVERVIEW); return 0
    if argv[0] == 'help': argv = ([argv[1], '--help'] if len(argv) == 2 else ['--help'])
    args=parser.parse_args(argv)
    try:
        if args.command=='update': return update(capture=True) if panel else update()
        if args.command=='api': return api_command(args)
        if args.command=='doctor': return doctor(site_url())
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
            print('Signed in. Daily free searches:',response.get('dailyFreeRemaining'),'of',response.get('dailyFreeEffectiveLimit'),'remaining (resets midnight UTC).'); return 0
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
            print('Signed in as',clean(result.get('fullName') or result.get('clientId') or 'Account')); print('Daily free searches:',result.get('dailyFreeRemaining'),'of',result.get('dailyFreeEffectiveLimit'),'remaining. Resets at midnight UTC.');
            if result.get('passActive'): print("An active time pass may set its own daily fair-use allowance.")
            print('Other usage depends on your plan and wallet; CLI search uses this allowance only.'); return 0
        if args.command=='account':
            if args.json and args.section: raise RuntimeError('Use --json for the full account, or choose a section without --json.')
            account_details(request(base,'/api/cli?details=1',token=token),args.json,args.section); return 0
        if args.command=='search':
            if args.interactive and args.query: raise RuntimeError('Use a query or --interactive, not both.')
            query=args.query
            if args.interactive:
                if not sys.stdin.isatty(): raise RuntimeError('--interactive requires a terminal.')
                try: query=input('Search query: ').strip()
                except EOFError: raise RuntimeError('No search query entered.') from None
            if not query or not query.strip(): raise RuntimeError('Enter a search query. Run oxint search --help.')
            if args.limit is not None and not 1<=args.limit<=100: raise RuntimeError('Limit must be between 1 and 100.')
            if args.limit is not None:
                info=request(base,'/api/cli',token=token)
                if info.get('cliSearchOptionsVersion')!=1: raise RuntimeError('This site needs an update before it can use --limit; no search was sent.')
            output_file=None
            if args.output:
                try:
                    fd=os.open(args.output,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
                    output_file=os.fdopen(fd,'w',encoding='utf-8')
                except OSError: raise RuntimeError('Cannot create output file. It must not already exist and its directory must be writable; no search was sent.') from None
            try:
                payload={'query':query}
                if args.limit is not None: payload['limit']=args.limit
                result=request(base,'/api/cli/search',token=token,payload=payload); result.setdefault('oxintAttribution',ATTRIBUTION)
                json_text=json.dumps(result,indent=2,ensure_ascii=False)
                if output_file:
                    output_file.write(json_text+'\n'); output_file.close(); output_file=None
                    print('Full JSON saved to a new file. Protect it as sensitive data.',file=sys.stderr)
                print(render_search(result) if args.hrs else json_text)
                if not args.hrs and result.get('dailyFreeRemaining') is not None: print('Daily free searches remaining:', result['dailyFreeRemaining'], '(resets midnight UTC)', file=sys.stderr)
                return 0
            except Exception:
                if output_file:
                    st=os.fstat(output_file.fileno());output_file.close()
                    try:
                        current=os.lstat(args.output)
                        if current.st_ino==st.st_ino and current.st_dev==st.st_dev: os.unlink(args.output)
                    except OSError: pass
                raise
    except (RuntimeError, ValueError, OSError) as e:
        print('OXINT:',clean(str(e),1000) if not isinstance(e,OSError) else 'Could not write the output file.',file=sys.stderr); return 1
    return 0

def main(): sys.exit(run())
if __name__ == '__main__': main()
