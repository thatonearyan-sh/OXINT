"""Account-based OXINT command line interface."""
import argparse
import getpass
import hashlib
import socket
import ssl
import json
import shutil
import subprocess
from importlib import metadata
from pathlib import Path
import os
import re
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
PANEL_RESULTS = None
class RequestError(RuntimeError):
    def __init__(self, message, code=None, status=None):
        super().__init__(message); self.code=code; self.status=status

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl): return None

def site_url():
    base = os.environ.get('OXINT_SITE_URL', 'https://oxint.vercel.app').rstrip('/')
    p = urlsplit(base)
    if not p.hostname or p.username or p.password or p.query or p.fragment or p.path not in ('', '/') or not (p.scheme == 'https' or (p.scheme == 'http' and p.hostname in ('localhost', '127.0.0.1', '::1'))):
        raise ValueError('OXINT_SITE_URL must be an HTTPS site origin (HTTP is allowed for local tests).')
    return base

def request(base, path, token=None, payload=None, method=None, timeout=65):
    data = json.dumps(payload).encode() if payload is not None else None
    headers = {'Accept':'application/json'}
    if data is not None: headers['Content-Type'] = 'application/json'
    if token: headers['Authorization'] = 'Bearer ' + token
    req = Request(base + path, data=data, headers=headers, method=method)
    try:
        with build_opener(NoRedirect, verified_https_handler()).open(req, timeout=timeout) as response:
            try: result = json.loads(response.read())
            except (ValueError, UnicodeDecodeError):
                raise RuntimeError('The server returned an invalid response. Check OXINT_SITE_URL and the deployed site version.') from None
            if not isinstance(result, dict):
                raise RuntimeError('The server returned an invalid response. Check OXINT_SITE_URL and the deployed site version.')
            return result
    except HTTPError as e:
        if e.code==404 and path in ('/api/cli/lookup','/api/cli/lookup-v2'): raise RequestError('The lookup endpoint is unavailable. The site may need an update; do not retry until the lookup status is known.') from None
        try: result = json.loads(e.read())
        except (ValueError, UnicodeDecodeError): result = {}
        if not isinstance(result, dict): result = {}
        if 300 <= e.code < 400:
            raise RuntimeError('The site redirected the request. Check OXINT_SITE_URL; credentials were not forwarded.') from None
        raise RequestError(result.get('error') or f'OXINT returned HTTP {e.code}. Check the deployed site and URL.',result.get('code'),e.code) from None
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
    details.update(accountDetailsVersion=1, passActive=result.get('passActive') is True, cliWalletApproved=result.get('cliWalletApproved') if isinstance(result.get('cliWalletApproved'),bool) else None)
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
        row('CLI wallet fallback', 'Approved (oxint wallet-off to revoke)' if details['cliWalletApproved'] is True else 'Not approved' if details['cliWalletApproved'] is False else 'Not available')
    if section in (None,'balance'):
        print(paint('\nDAILY FREE USAGE', '1;36')); row('Remaining',f"{show(details['dailyFreeRemaining'])} of {show(details['dailyFreeEffectiveLimit'])}")
        row('Used today',details['dailyFreeUsed']); row('Resets','Midnight UTC')
        if details['passActive']: print('  An active time pass may set its own daily fair-use allowance.')
        print('  Lookup uses free allowance first, then the wallet after approval.')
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
    if section is None: print('\nLookup: one query, up to 100 results; free first, then approved wallet. Some API keys share the account wallet.')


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

def _menu_field(title, description, label, panel):
    if panel:return _workspace.field(title,description,label)
    print('\n'+title+'\n'+'\n'.join(description))
    try:return input(label+' ')
    except (EOFError,KeyboardInterrupt):return None

def _menu_output(title, text, panel):
    if panel:_workspace.show_output(title,text)
    else:print('\n'+text+'\n')

def history_identity_key(token):
    return 'history-account:'+hashlib.sha256(token.encode('utf8')).hexdigest()

def _session():
    base=site_url();vault=store();token=vault.get_password('oxint-cli:'+base,'session')
    if not token:raise RuntimeError('Not signed in. Run oxint login.')
    return base,vault,token

def menu_history(panel=True):
    try:
        from . import _history
        base,vault,token=_session();service='oxint-cli:'+base
        account=vault.get_password(service,history_identity_key(token))
        if not account:
            info=request(base,'/api/cli',token=token);account=info.get('cliHistoryAccount')
            if isinstance(account,str) and account:vault.set_password(service,history_identity_key(token),account)
        if not isinstance(account,str) or not account:raise RuntimeError('The site must be updated to use local history.')
        while True:
            rows=_history.entries(base,account,vault)
            options=[('clear','Clear local history')]+[(str(i),clean(str(row.get('time','')),40)+'  '+clean(str(row.get('query','')),90)+'  '+('unknown' if row.get('result',{}).get('status')=='failed_or_unknown' else 'saved')) for i,row in enumerate(rows)]
            choice=_choose_menu('History',options,panel=panel,description=('Encrypted on this device. Opening does not run a lookup.',),searchable=True)
            if choice is None:return
            if choice=='clear':
                if not rows:_menu_output('History','No saved lookups on this device.',panel);continue
                yes=_menu_field('Clear history',['Delete all saved lookups for this account on this device?','Other devices and website history are not affected.'],'Confirm [y/N]',panel)
                if yes and yes.strip().lower() in ('y','yes'):
                    for row in rows:_history.delete(base,account,row['_file'])
                continue
            row=rows[int(choice)]
            while True:
                action=_choose_menu('Saved lookup',[('open','Open saved result'),('delete','Delete this entry')],panel=panel,description=('Query: '+clean(str(row.get('query','')),80),'Time (UTC): '+clean(str(row.get('time','')),40)))
                if action is None:break
                if action=='open':_menu_output('Saved lookup','Opened locally — no new lookup was run.\nQuery: '+str(row.get('query',''))+'\nTime (UTC): '+str(row.get('time',''))+'\n\n'+json.dumps(row.get('result'),indent=2,ensure_ascii=False),panel)
                elif action=='delete':
                    yes=_menu_field('Delete history',['Delete this saved lookup from this device?'],'Confirm [y/N]',panel)
                    if yes and yes.strip().lower() in ('y','yes'):_history.delete(base,account,row['_file']);break
    except Exception as e:_menu_output('History','OXINT: '+clean(str(e),500),panel)


def _choose_menu(title, options, *, panel, description=(), searchable=False):
    if panel:return _workspace.choose(title,options,description=description,searchable=searchable)
    query='';page=0;page_size=20
    while True:
        rows=([options[0]]+[item for item in options[1:] if query.casefold() in item[1].casefold()]) if searchable and options else list(options)
        pages=max(1,(len(rows)+page_size-1)//page_size);page=max(0,min(page,pages-1));start=page*page_size;shown=rows[start:start+page_size]
        print('\n  '+title)
        for line in description:print('  '+str(line))
        if searchable:print('  Filter: '+(query or '(none)'))
        for i,(_,label) in enumerate(shown,1):print(f'  {i}. {label}')
        if not shown:print('  No choices available.')
        try:answer=input(f'  Page {page+1}/{pages} · number, n/p'+(', f text' if searchable else '')+', 0 back: ').strip()
        except (EOFError,KeyboardInterrupt):return None
        if not answer or answer=='0':return None
        if answer.lower()=='n':page+=1;continue
        if answer.lower()=='p':page-=1;continue
        if searchable and (answer.lower()=='f' or answer.lower().startswith('f ')):
            query=answer[1:].strip();page=0;continue
        if answer.isdigit():
            i=int(answer)-1
            if 0<=i<len(shown):return shown[i][0]
        print('  Choose a displayed option.')


def _display_format(panel):
    from . import _preferences
    saved=_preferences.get_format()
    if saved:return saved
    choice=_choose_menu('Output format',[('json','Full JSON'),('hrs','Human-readable summary')],panel=panel,description=('Choose an output view.',))
    if choice is None:return None
    save=_choose_menu('Remember output format',[('no','Just this time'),('yes','Save as default')],panel=panel,description=('Change this later in Settings.',))
    if save is None:return None
    if save=='yes':_preferences.set_format(choice)
    return choice


def menu_tools(panel=True):
    import random
    options=[('address','Address generator'),('pan','PAN analyzer'),('gstin','GSTIN analyzer'),('upi','UPI analyzer'),('rc','Vehicle RC analyzer'),('phone','Phone analyzer'),('ip','IP lookup'),('domain','Domain lookup'),('ssl','SSL lookup'),('ifsc','IFSC lookup'),('pincode','Pincode lookup')]
    try:
        action=_choose_menu('Tools',options,panel=panel,description=('Tool access depends on your plan.',))
        if action is None:return
        label=dict(options)[action]
        if action=='address':
            base,_,token=_session()
            catalog=request(base,'/api/cli/locations',token=token).get('countries')
            if not isinstance(catalog,list) or not catalog:raise RuntimeError('The site needs the location catalog update.')
            choice=_choose_menu('Address / Country',[('', 'Any country')]+[(str(i),c['name']) for i,c in enumerate(catalog)],panel=panel,description=('Synthetic fixtures; not delivery addresses.',),searchable=True)
            if choice is None:return
            countries=catalog if choice=='' else [catalog[int(choice)]]
            states=[(c,s) for c in countries for s in c['states']]
            choice=_choose_menu('Address / State',[('', 'Any state or region')]+[(str(i),s['name']+' · '+c['name']) for i,(c,s) in enumerate(states)],panel=panel,searchable=True)
            if choice is None:return
            if choice!='':countries=[states[int(choice)][0]];states=[states[int(choice)]]
            cities=[(c,s,city) for c,s in states for city in s['cities']]
            choice=_choose_menu('Address / City',[('', 'Any city')]+[(str(i),city+' · '+s['name']+' · '+c['name']) for i,(c,s,city) in enumerate(cities)],panel=panel,searchable=True)
            if choice is None:return
            city=None;state=None
            if choice!='':country,state,city=cities[int(choice)]
            else:
                country=random.choice(countries)
                if len(states)==1:state=states[0][1]
            count=_choose_menu('Address / Quantity',[('3','3 addresses (default)'),('1','1 address'),('5','5 addresses'),('10','10 addresses'),('custom','Custom (1–20)')],panel=panel)
            if count is None:return
            if count=='custom':
                count=_menu_field(label,['Choose a whole number from 1 to 20.'],'Count',panel)
                if count is None:return
            if not str(count).isdigit() or not 1<=int(count)<=20:raise RuntimeError('Count must be a whole number from 1 to 20.')
            fmt=_display_format(panel)
            if fmt is None:return
            body={'action':'address','country':country['code'],'count':int(count)}
            if state:body['state']=state['name']
            if city:body['city']=city
            review=_choose_menu('Address / Review',[('generate','Generate addresses'),('change','Change selections')],panel=panel,description=('Country: '+country['name'],'State: '+(state['name'] if state else 'Any'),'City: '+(city or 'Any'),'Quantity: '+str(count),'Synthetic fixtures; not delivery addresses.'))
            if review is None:return
            if review=='change':return menu_tools(panel)
        else:
            hints={'pan':'PAN format, for example ABCDE1234F.','gstin':'Enter a 15-character GSTIN.','upi':'Enter a UPI ID, for example name@bank.','rc':'Enter a vehicle registration number.','phone':'Enter an Indian mobile number.','ip':'Enter a public IPv4 or IPv6 address.','domain':'Enter a public domain, for example example.org.','ssl':'Enter a public domain without a URL or path.','ifsc':'Enter an 11-character IFSC.','pincode':'Enter a six-digit Indian pincode.'}
            analyzers=('pan','gstin','upi','rc','phone')
            value=_workspace.query_editor(label,hints[action]+' One per line, up to 50.') if panel and action in analyzers else _menu_field(label,[hints[action]],'Value',panel)
            if value is None or not value.strip():return
            values=[v.strip() for v in value.splitlines() if v.strip()]
            if len(values)>50:raise RuntimeError('At most 50 values are supported; no tool was run.')
            body={'action':'enrich','type':action,'value':value.strip()} if action in ('ip','domain','ssl','ifsc','pincode') else {'action':action,action:values[0] if len(values)==1 else values}
            fmt=_display_format(panel)
            if fmt is None:return
            base,_,token=_session()
        if panel:_workspace.draw_panel(label,['Working…','Please wait.'],'Working')
        result=request(base,'/api/cli/tools',token=token,payload=body)
        if fmt=='json':text=json.dumps(result,indent=2,ensure_ascii=False)
        else:
            def lines(obj,level=0):
                if isinstance(obj,dict):
                    for k,v in obj.items():
                        if isinstance(v,(dict,list)):yield '  '*level+str(k)+':';yield from lines(v,level+1)
                        else:yield '  '*level+str(k)+': '+str(v)
                elif isinstance(obj,list):
                    for i,v in enumerate(obj,1):yield '  '*level+'#'+str(i);yield from lines(v,level+1)
                else:yield '  '*level+str(obj)
            text='\n'.join(lines(result))
        if action=='address':text='Synthetic fixtures; not verified delivery addresses.\n\n'+text
        _menu_output(label,text,panel)
    except Exception as e:_menu_output('Tools','OXINT: '+clean(str(e),500),panel)

def menu_settings(panel=True):
    from . import _preferences
    while True:
        choice=_choose_menu('Settings', [('2','Account'),('3','Usage & wallet'),('4','API workspace'),('5','Diagnostics'),('6','Help'),('7','Update'),('w','Revoke wallet approval'),('f','Default output format')],panel=panel)
        if choice is None:return
        if choice=='f':
            value=_choose_menu('Default output format',[('ask','Ask each time'),('json','Full JSON'),('hrs','Human-readable summary')],panel=panel,description=('Current: '+str(_preferences.get_format() or 'Ask each time'),))
            if value is not None:_preferences.set_format(None if value=='ask' else value)
        elif choice=='w':
            confirm=_menu_field('Wallet approval',['Disable automatic CLI wallet use for this account on all devices?'],'Confirm [y/N]',panel)
            if confirm and confirm.strip().lower() in ('y','yes'):
                try:
                    base,_,token=_session();request(base,'/api/cli/consent',token=token,payload={'approved':False});_menu_output('Wallet approval','Automatic wallet use disabled.',panel)
                except Exception as e:_menu_output('Wallet approval','OXINT: '+clean(str(e),500),panel)
        elif panel:workspace_action(choice)
        elif choice=='4':
            action=_choose_menu('API workspace',[('login','Connect API key'),('status','API account'),('health','API health'),('usage','API usage'),('estimate','Free estimate'),('get-key','Key plans'),('logout','Disconnect local API key')],panel=False)
            if action:
                args=['get-key'] if action=='get-key' else ['api',action]
                if action=='estimate':
                    value=_menu_field('API estimate',['Free estimate only.'],'Query',False)
                    if not value:continue
                    args.append(value)
                try:run(args)
                except SystemExit:pass
        else:
            try:run(list({'2':('account',),'3':('status',),'4':('api',),'5':('doctor',),'6':('help',),'7':('update',)}[choice]))
            except SystemExit:pass


def workspace_action(choice):
    global PANEL_RESULTS
    """Run an action without leaving the full-screen workspace."""
    if choice=='s':return menu_settings(True)
    if choice=='a':return menu_tools(True)
    if choice=='b':return menu_history(True)
    import io
    from contextlib import redirect_stdout, redirect_stderr
    from unittest.mock import patch
    args={'2':['account'],'3':['status'],'5':['doctor'],'6':['help'],'7':['update'],'8':['logout'],'9':['login']}.get(choice)
    title={'1':'Lookup','2':'Account','3':'Daily free usage','4':'API workspace','5':'Diagnostics','6':'Help','7':'Update','8':'Log out','9':'Sign in'}[choice]
    secret=None;patches=[];queries=None;terminal_out=sys.stdout;loader=None
    if choice=='1':
        query=_workspace.query_editor()
        if query is None or not query.strip():return
        queries=list(dict.fromkeys(line.strip() for line in query.splitlines() if line.strip()))
        if len(queries)>25:
            _workspace.show_output(title,'A maximum of 25 targets is supported. No lookup was sent.');return
        if len(queries)>1:
            try:
                base,_,token=_session();info=request(base,'/api/cli',token=token)
                cap=info.get('maxBatchSize');cap=cap if isinstance(cap,int) and not isinstance(cap,bool) and cap>=0 else 25
                if len(queries)>cap:
                    _workspace.show_output(title,f'Your plan allows {cap} targets per batch. No lookup was sent.');return
            except Exception as e:
                _workspace.show_output(title,'Could not check the plan batch limit; no lookup was sent. '+clean(str(e),300));return
        fmt=_display_format(True)
        if fmt is None:return
        args=['search',queries[0]]+(['--hrs'] if fmt=='hrs' else [])
        terminal_out=sys.stdout
        def approve_prompt(_message):
            if loader:loader.stop()
            try:
                with redirect_stdout(terminal_out):
                    return _workspace.field('Wallet approval',['Free allowance is exhausted. Future CLI lookups may','charge this account wallet on all signed-in devices.'], 'Approve automatic wallet use? [y/N]') or ''
            finally:
                if loader:loader.start()
        patches.append(patch('builtins.input',side_effect=approve_prompt))
    elif choice=='4':
        action=_workspace.choose(title,[('1','Connect API key'),('2','API account'),('3','API health'),('4','API usage'),('5','Free estimate'),('6','Key plans'),('7','Disconnect local API key')])
        if action is None:return
        mapping={'1':['api','login'],'2':['api','status'],'3':['api','health'],'4':['api','usage'],'6':['get-key'],'7':['api','logout']}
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
        answer=_workspace.field(title,['This will '+action+'.'], 'Are you sure? [y/N]' if choice=='8' else 'Type YES to continue')
        if answer is None or answer.strip().lower() not in (('y','yes') if choice=='8' else ('yes',)):return
    _workspace.draw_panel(title,['Working…','Please wait.'], 'Working')
    loader=_workspace.LoadingAnimation(title,terminal_out);loader.start()
    out=io.StringIO();err=io.StringIO();PANEL_RESULTS=[] if choice=='1' else None
    from contextlib import ExitStack
    try:
        with ExitStack() as stack:
            for p in patches:stack.enter_context(p)
            with redirect_stdout(out),redirect_stderr(err):
                try:
                    if queries and len(queries)>1:
                        rc=0
                        for i,target in enumerate(queries,1):
                            print(f'\n--- Lookup {i} of {len(queries)} ---')
                            rc=run(['search',target]+(['--hrs'] if fmt=='hrs' else []),panel=True)
                            if rc:
                                print(f'Stopped after {i} of {len(queries)} targets. Later targets were not sent.')
                                break
                    else:rc=run(args,panel=True)
                except SystemExit as e:rc=e.code or 0
        loader.stop()
        text=out.getvalue()+('\n'+err.getvalue() if err.getvalue() else '')
        if secret:text=text.replace(secret.strip(),'[redacted]')
        if not text.strip():text='Done.' if rc==0 else 'The operation could not be completed.'
        alternate=None;alternate_key=None
        if choice=='1' and PANEL_RESULTS:
            if fmt=='hrs':
                alternate='\n\n'.join('Lookup '+str(i)+' of '+str(len(PANEL_RESULTS))+'\n'+json.dumps(item,indent=2,ensure_ascii=False) for i,item in enumerate(PANEL_RESULTS,1));alternate_key='j'
            else:
                alternate='\n\n'.join('Lookup '+str(i)+' of '+str(len(PANEL_RESULTS))+'\n'+render_search(item)+'\nCharge: '+str(item.get('totalCostUsd','unavailable'))+' USD | Balance: '+str(item.get('remainingCreditsUsd','unavailable')) for i,item in enumerate(PANEL_RESULTS,1));alternate_key='h'
            if err.getvalue():alternate+='\n\n'+err.getvalue()
        _workspace.show_output(title,text,alternate_text=alternate,alternate_key=alternate_key)
    except (RuntimeError,ValueError,OSError) as exc:
        loader.stop()
        message=str(exc)
        if secret:message=message.replace(secret.strip(),'[redacted]')
        _workspace.show_output(title,'OXINT: '+message)
    finally:
        if loader:loader.stop()
        PANEL_RESULTS=None


def interactive_home():
    fullscreen=_workspace.available()
    if not fullscreen:
        try: show_title()
        except KeyboardInterrupt: print('\n  Goodbye.'); return 0
        print(paint('  ACCOUNT  /  FIELD TERMINAL','2')); print('  Created by '+creator_link()+'\n')
    choices={'1':('search',), '2':('account',), '3':('status',), '4':('api',), '5':('doctor',), '6':('help',), '7':('update',), '8':('logout',), '9':('login',)}
    show_menu=True; previous=''; checked_token=None; invalid_token=None; update_checked=False
    while True:
        try:
            base=site_url();vault=store();saved_token=vault.get_password('oxint-cli:'+base,'session')
            if saved_token and saved_token!=checked_token:
                try:request(base,'/api/cli',token=saved_token,timeout=5);invalid_token=None
                except RequestError as err:
                    if err.status==401:invalid_token=saved_token
                except RuntimeError:pass # Offline does not invalidate a saved session.
                checked_token=saved_token
            signed_in=bool(saved_token and saved_token!=invalid_token)
        except Exception as exc:
            print('OXINT: '+clean(str(exc),500));return 1
        if signed_in and not update_checked:
            update_checked=True
            if offer_update():return 1
        items=(('1','Lookup'),('a','Tools'),('b','History'),('s','Settings'),('8','Log out')) if signed_in else (('9','Sign in'),)
        if fullscreen:
            choice=_workspace.select_action(previous,items)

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
                print('  YOUR WORKSPACE')
                for key,label in items:print(f'  [{key}] {label}')
                print('  [q] Exit')
                show_menu=False
            try: choice=input('  Choose 0–9: ').strip().lower()
            except (EOFError,KeyboardInterrupt): print('\n  Goodbye.'); return 0
            if not choice: continue
            if choice in ('0','q','quit','exit'): print('  Goodbye.'); return 0
            if choice not in dict(items): print('  Choose an available option.'); continue
            if choice=='s':menu_settings(False);show_menu=True;continue
            if choice=='a':menu_tools(False);show_menu=True;continue
            if choice=='b':menu_history(False);show_menu=True;continue
            if choice not in choices: print('  Choose 0–9, a (tools), or b (history).'); continue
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
            try:query=input('  Lookup query (blank to cancel): ').strip()
            except (EOFError,KeyboardInterrupt):continue
            if not query:continue
            fmt=_display_format(False)
            if fmt is None:continue
            args += [query]+(['--hrs'] if fmt=='hrs' else [])
        if choice=='8':
            try: confirm=input('  Are you sure you want to log out? [y/N] ').strip().lower()
            except (EOFError,KeyboardInterrupt):continue
            if confirm not in ('y','yes'):continue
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
    sub.add_parser('wallet-off',help='Revoke automatic CLI wallet use across this account',description='Revoke automatic CLI wallet use on all devices signed into this account. This does not affect website or API billing.')
    sub.add_parser('logout',help='Sign out of this CLI',description='Revoke this CLI session and remove the locally saved token. Does not delete the account or sign out other sessions.',epilog='Example: oxint logout')
    sub.add_parser('get-key',help='Open API-key plans in a browser',description='Open the API-key plans page. API keys are separate from the account passcode; API calls may incur charges.',epilog='Example: oxint get-key')
    search=sub.add_parser('search',help='Look up one query, free first then approved wallet',description='Look up one query in smart mode (up to 100 results). Free allowance first; wallet use requires one-time account approval. Results may contain sensitive information.',epilog='Examples: oxint search "person@example.org"  |  oxint search "Example Name"\nQuote queries with spaces. Shell history may retain the query.')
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
            try:
                history_account=response.get('cliHistoryAccount')
                if isinstance(history_account,str) and history_account: kr.set_password(service,history_identity_key(session),history_account)
            except Exception: print('Warning: offline history identity could not be saved.',file=sys.stderr)
            print('Signed in. Daily free searches:',response.get('dailyFreeRemaining'),'of',response.get('dailyFreeEffectiveLimit'),'remaining (resets midnight UTC).'); return 0
        try: token=kr.get_password(service,'session')
        except Exception: raise RuntimeError('Could not access your secure credential store.') from None
        if not token: raise RuntimeError('Not signed in. Run oxint login.')
        if args.command=='wallet-off':
            request(base,'/api/cli/consent',token=token,payload={'approved':False}); print('Automatic CLI wallet use disabled for this account on all devices.'); return 0
        if args.command=='logout':
            warning=None
            try: request(base,'/api/cli',token=token,method='DELETE')
            except RuntimeError as e: warning=str(e)
            try:
                if kr.get_password(service,history_identity_key(token)) is not None:kr.delete_password(service,history_identity_key(token))
            except Exception: pass
            try: kr.delete_password(service,'session')
            except Exception: raise RuntimeError('Could not remove the local session from your credential store.') from None
            print('Local session removed.' + (' Could not revoke the remote session; revoke it from your OXINT account.' if warning else ' Signed out.')); return 0
        if args.command=='status':
            result=request(base,'/api/cli',token=token)
            print('Signed in as',clean(result.get('fullName') or result.get('clientId') or 'Account')); print('Daily free searches:',result.get('dailyFreeRemaining'),'of',result.get('dailyFreeEffectiveLimit'),'remaining. Resets at midnight UTC.');
            if result.get('passActive'): print("An active time pass may set its own daily fair-use allowance.")
            wallet=result.get('creditsUsd','unknown'); print('USD wallet:', ('Unlimited' if wallet is None else ('$%.4f' % wallet if isinstance(wallet,(int,float)) else 'Not available'))); print('Lookup uses free allowance first, then your wallet after approval.'); print('CLI wallet approval:', 'Approved (oxint wallet-off to revoke)' if result.get('cliWalletApproved') is True else 'Not approved' if result.get('cliWalletApproved') is False else 'Not available'); return 0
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
            from datetime import datetime, timezone
            started_at=datetime.now(timezone.utc).isoformat()
            attempted=False;completed=False
            try:
                payload={'query':query}
                if args.limit is not None: payload['limit']=args.limit
                try:
                    attempted=True
                    result=request(base,'/api/cli/lookup-v2',token=token,payload=payload)
                except RequestError as e:
                    if e.code!='CLI_WALLET_APPROVAL_REQUIRED': raise
                    attempted=False
                    if not sys.stdin.isatty() and not panel: raise RuntimeError('Wallet approval is required. Run an interactive lookup to approve it.') from None
                    try: answer=input('Free allowance finished. Allow automatic CLI wallet use across this account’s devices? [y/N] ').strip().lower()
                    except (EOFError,KeyboardInterrupt): answer=''
                    if answer not in ('y','yes'): raise RuntimeError('Wallet use not approved; lookup was not sent.') from None
                    request(base,'/api/cli/consent',token=token,payload={'approved':True})
                    attempted=True
                    result=request(base,'/api/cli/lookup-v2',token=token,payload=payload)
                operation_id=result.get('cliOperationId')
                if not isinstance(operation_id,str) or not re.fullmatch(r'[a-f0-9]{64}\.[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}',operation_id):
                    raise RuntimeError('Lookup receipt was incomplete; its outcome is unknown. Do not repeat it until checked.')
                completed=True
                history_saved=False
                result.setdefault('oxintAttribution',ATTRIBUTION)
                if panel and PANEL_RESULTS is not None:PANEL_RESULTS.append(result.copy())
                account=result.get('cliHistoryAccount')
                if isinstance(account,str) and account:
                    try:
                        kr.set_password(service,history_identity_key(token),account)
                        from . import _history
                        _history.save(base,account,kr,query,result,started_at)
                        history_saved=True
                    except Exception: print('Warning: could not save this lookup to encrypted local history.',file=sys.stderr)
                else: print('Warning: this site does not support local lookup history yet.',file=sys.stderr)
                json_text=json.dumps(result,indent=2,ensure_ascii=False)
                if output_file:
                    output_file.write(json_text+'\n'); output_file.close(); output_file=None
                    print('Full JSON saved to a new file. Protect it as sensitive data.',file=sys.stderr)
                print(render_search(result) if args.hrs else json_text)
                if isinstance(result.get('totalCostUsd'),(int,float)):
                    balance=result.get('remainingCreditsUsd','unknown'); balance='Unlimited' if balance is None else ('$%.4f' % balance if isinstance(balance,(int,float)) else 'Not available')
                    print(('Originally charged' if result.get('cliReplayed') else 'Charged')+': $%.6f  |  USD balance: %s' % (result['totalCostUsd'],balance),file=sys.stderr)
                if not args.hrs and result.get('dailyFreeRemaining') is not None: print('Daily free searches remaining:', result['dailyFreeRemaining'], '(resets midnight UTC)', file=sys.stderr)
                if result.get('cliReplayed'):print('Recovered the previous lookup; no new lookup was charged.',file=sys.stderr)
                if not panel:sys.stdout.flush();sys.stderr.flush()
                try:
                    if history_saved or not panel:request(base,'/api/cli/lookup-ack',token=token,payload={'operationId':operation_id})
                    else:print('Lookup receipt retained for safe recovery; local history could not be saved.',file=sys.stderr)
                except Exception:print('Warning: lookup receipt acknowledgement failed; a repeat may recover this result instead of starting a new lookup.',file=sys.stderr)
                return 0
            except Exception as search_error:
                if attempted and not completed:
                    try:
                        account=kr.get_password(service,history_identity_key(token))
                        if not account: account=request(base,'/api/cli',token=token).get('cliHistoryAccount')
                        if account:
                            from . import _history
                            _history.save(base,account,kr,query,{'ok':False,'status':'failed_or_unknown','error':str(search_error)},started_at)
                        else: print('Warning: could not identify the account for local history.',file=sys.stderr)
                    except Exception: print('Warning: could not save the failed lookup to local history.',file=sys.stderr)
                if output_file:
                    st=os.fstat(output_file.fileno());output_file.close()
                    try:
                        current=os.lstat(args.output)
                        if current.st_ino==st.st_ino and current.st_dev==st.st_dev: os.unlink(args.output)
                    except OSError: pass
                if attempted and not completed and not isinstance(search_error,RequestError):
                    raise RuntimeError('Lookup outcome is unknown. Do not run a new lookup until the previous one is checked; repeating the same target can recover a completed result.') from None
                raise
    except (RuntimeError, ValueError, OSError) as e:
        print('OXINT:',clean(str(e),1000) if not isinstance(e,OSError) else 'Could not write the output file.',file=sys.stderr); return 1
    return 0

def main(): sys.exit(run())
if __name__ == '__main__': main()
