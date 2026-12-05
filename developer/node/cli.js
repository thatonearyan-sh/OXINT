#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, openSync, writeFileSync, closeSync, fstatSync, lstatSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { format as formatLog } from 'node:util';
import { Oxint } from './index.js';
import { overview } from './help-text.js';
import { showAccount } from './account.js';
import { offerUpdate } from './update-check.js';
import { showTitle, paint, creatorLink, clean, renderSearch } from './ui.js';
import { workspaceAvailable, selectAction, closeScreen, drawPanel, field, showOutput, menu } from './workspace.js';
const attribution='https://t.me/thatonearyan';
const version=()=>JSON.parse(readFileSync(new URL('./package.json',import.meta.url),'utf8')).version;
const commandHelp={
 update:'oxint update — Update a global CLI installation via npm. Does not sign in or alter your session.',
 login:'oxint login — Open the site and paste your account passcode visibly. Your session is stored in the OS credential store. Keep your screen private.',
 status:'oxint status — Show your account name and daily free usage. Resets at midnight UTC. Use oxint account for full details.',
 account:'oxint account [plan|balance|modules|orders] [--json] — Show account details. JSON is available for the full account only. API-key billing modes vary. Requires an updated site.',
 search:'oxint search "person@example.org" [--hrs|--json] [--limit 1-100] [--output FILE]\n  Default output is full JSON. --hrs shows a human-readable preview. --output saves full JSON in a new file with restrictive permissions where supported. --interactive prompts for a query. Limit requires an updated site. Lookup uses the daily free allowance first, then the USD wallet after one-time account approval.',
 doctor:'oxint doctor — Check site connectivity, secure credential store and session without paid searches or displaying credentials.',
 api:'oxint api login|logout|status|health|usage|estimate [query] — Manage a separate API key and run read-only API requests. Estimate does not run a paid search.',
 'wallet-off':'oxint wallet-off — Disable automatic CLI wallet use for this account on all devices.',
 logout:'oxint logout — Revoke this CLI session and remove its locally stored token, without deleting your account.',
 'get-key':'oxint get-key — Open API-key plans and management. API keys are separate and API calls may be billable.'
};
function site(){const raw=(process.env.OXINT_SITE_URL||'https://oxint.vercel.app').replace(/\/+$/,'');const u=new URL(raw);if(u.username||u.password||u.search||u.hash||u.pathname!=='/'||!(u.protocol==='https:'||(u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname))))throw Error('OXINT_SITE_URL must be an HTTPS site origin (HTTP is allowed for local tests).');return u.origin}
function open(url){try{const cmd=process.platform==='darwin'?'open':process.platform==='win32'?'rundll32':'xdg-open';const a=process.platform==='win32'?['url.dll,FileProtocolHandler',url]:[url];const p=spawn(cmd,a,{detached:true,stdio:'ignore'});p.on('error',()=>{});p.unref()}catch{}}
async function call(base,path,{token,body,method}={}){let r;try{r=await fetch(base+path,{method:method||(body?'POST':'GET'),redirect:'error',signal:AbortSignal.timeout(65000),headers:{accept:'application/json',...(body?{'content-type':'application/json'}:{}),...(token?{authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})})}catch{throw Error('Could not reach OXINT. Check your connection and site URL.')};if(r.status===404&&path==='/api/cli/lookup')throw Error('The lookup endpoint is unavailable. The site may need an update; do not retry until the lookup status is known.');let data;try{data=await r.json()}catch{throw Error('Could not read the OXINT response.')};if(!r.ok){const e=Error(data.error||'OXINT could not complete the request.');e.code=data.code;throw e}return data}
async function entry(base,key='session'){try{const {Entry}=await import('@napi-rs/keyring');return new Entry('oxint-cli:'+base,key,{linux:{store:'secret-service'}})}catch{throw Error('A secure system credential store is unavailable. Set up your OS keyring and try again; no session was saved.')}}
const historyIdentityKey=token=>'history-account:'+createHash('sha256').update(token).digest('hex');
let panelPrompt=null;
async function prompt(text){
 if(panelPrompt)return await panelPrompt(text);
 if(!process.stdin.isTTY)throw Error('This action requires an interactive terminal.');
 const rl=createInterface({input:process.stdin,output:process.stdout,terminal:!('NO_COLOR' in process.env)&&process.env.TERM!=='dumb'});
 return new Promise(resolve=>{let done=false;const finish=v=>{if(done)return;done=true;rl.close();resolve(v)};rl.on('close',()=>finish(null));rl.on('SIGINT',()=>finish(null));rl.question(text).then(finish,()=>finish(null))});
}
let panelSecret=null;
async function secretPrompt(text){
 if(panelSecret!==null)return panelSecret;
 if(!process.stdin.isTTY||typeof process.stdin.setRawMode!=='function')throw Error('API login requires an interactive terminal with secure input.');
 return new Promise((resolve,reject)=>{const input=process.stdin,oldRaw=Boolean(input.isRaw);let value='',done=false;
  function finish(v,e){if(done)return;done=true;input.off('data',onData);input.off('end',onEnd);for(const sig of ['SIGINT','SIGTERM','SIGHUP'])process.off(sig,onSignal);try{input.setRawMode(oldRaw);input.pause()}catch{}process.stdout.write('\n');if(e)reject(e);else resolve(v)}
  function onSignal(){finish(null)}function onEnd(){finish(null)}
  function onData(chunk){for(const c of chunk.toString('utf8')){if(['\x03','\x04','\x1a','\x1b'].includes(c))return finish(null);if(c==='\r'||c==='\n')return finish(value);if(c==='\x7f'||c==='\b')value=[...value].slice(0,-1).join('');else if(!/\p{C}/u.test(c)&&value.length<2048)value+=c}}
  try{input.setRawMode(true);input.on('data',onData);input.on('end',onEnd);for(const sig of ['SIGINT','SIGTERM','SIGHUP'])process.on(sig,onSignal);input.resume();process.stdout.write(text)}catch(e){finish(null,e)}
 });
}
async function apiCommand(args){
 const [action,...rest]=args;if(!['login','logout','status','health','usage','estimate'].includes(action)||((action!=='estimate'&&rest.length)||(action==='estimate'&&(!rest.length||rest.some(x=>x.startsWith('--'))))))throw Error('Use oxint api login|logout|status|health|usage|estimate "query".');
 const probe=new Oxint({apiKey:'validation-only'});let vault;
 try{const {Entry}=await import('@napi-rs/keyring');vault=new Entry('oxint-api:'+probe.baseUrl,'api-key',{linux:{store:'secret-service'}})}catch{throw Error('A secure system credential store is unavailable. No API key was saved.')}
 if(action==='login'){
  const key=(await secretPrompt('Paste your API key (hidden): '))?.trim();if(!key)throw Error('No API key entered.');
  try{await new Oxint({apiKey:key,baseUrl:probe.baseUrl}).account()}catch(e){throw Error(String(e.message||'API key verification failed.').split(key).join('[redacted]'))}
  try{vault.setPassword(key);if(vault.getPassword()!==key)throw Error()}catch{throw Error('Could not save the API key in your secure credential store.')}
  console.log('API key saved securely. Run oxint api status.');return 0;
 }
 let key;try{key=vault.getPassword()}catch{throw Error('Could not access the secure credential store.')};if(!key)throw Error('No API key saved. Run oxint api login.');
 if(action==='logout'){try{vault.deletePassword()}catch{throw Error('Could not remove the local API key.')}console.log('API key removed from this device. It was not revoked on the server.');return 0}
 const client=new Oxint({apiKey:key,baseUrl:probe.baseUrl});let result;
 try{if(action==='status')result=await client.account();else if(action==='health')result=await client.health();else if(action==='usage')result=await client.usage();else result=await client.estimate({query:rest.join(' ')});}catch(e){throw Error(String(e.message||'API request failed.').split(key).join('[redacted]'))}
 console.log(JSON.stringify(result,null,2).split(key).join('[redacted]'));return 0;
}

function update(capture=false){
 const npm=process.platform==='win32'?'npm.cmd':'npm';const opts={encoding:'utf8',...(process.platform==='win32'?{shell:true}:{})};const root=spawnSync(npm,['root','-g'],opts);
 if(root.error||root.status!==0)throw Error('Could not find npm. Check your Node.js installation.');let globalDir;
 try{globalDir=realpathSync(join(root.stdout.trim(),'@thatonearyan','oxint'))}catch{throw Error('This is not a global install. Update it from your project with npm update @thatonearyan/oxint.')}
 if(realpathSync(dirname(fileURLToPath(import.meta.url)))!==globalDir)throw Error('This is not a global install. Update it from your project with npm update @thatonearyan/oxint.');
 console.log('Updating OXINT using your global npm installation…');const result=spawnSync(npm,['install','-g','@thatonearyan/oxint'],{...(capture?{encoding:'utf8'}:{stdio:'inherit'}),...(process.platform==='win32'?{shell:true}:{})});if(capture&&result.stdout)console.log(result.stdout);if(capture&&result.stderr)console.error(result.stderr);if(result.error||result.status!==0)throw Error('Update failed. See the npm message above.');console.log('Package manager finished. Run oxint --version to check the installed version.');
}
async function doctor(base){
 console.log(paint('OXINT DIAGNOSTICS','1;36'));console.log('  CLI version        '+version());console.log('  Site               '+clean(base));const start=performance.now();
 try{const r=await fetch(base+'/api/cli',{headers:{accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(5000)});console.log(`  Site response      HTTP ${r.status} (${Math.round(performance.now()-start)} ms)`);if(r.status>=300&&r.status<400)console.log('  Warning            Site redirected; credentials are never forwarded.')}catch{console.log('  Site response      Unavailable (check network, certificates or site URL)')}
 try{const vault=await entry(base);console.log('  Credential store   Available');const token=vault.getPassword();if(!token){console.log('  CLI session        Not signed in');return 0}try{const d=await call(base,'/api/cli',{token});console.log('  CLI session        Valid');console.log('  Account details    '+(d.accountDetailsVersion===1?'Supported':'Server update needed'))}catch{console.log('  CLI session        Could not verify (sign in again or check the site)')}}catch{console.log('  Credential store   Unavailable')}
 console.log('  No paid searches were made.');return 0;
}
function searchOptions(args){let hrs=false,json=false,interactive=false,limit=null,output=null,query=[];
 for(let i=0;i<args.length;i++){const a=args[i];if(a==='--hrs')hrs=true;else if(a==='--json')json=true;else if(a==='--interactive')interactive=true;else if(a==='--limit'||a==='--output'){if(i+1===args.length)throw Error(`${a} requires a value.`);if(a==='--limit')limit=args[++i];else output=args[++i]}else if(a.startsWith('--limit='))limit=a.slice(8);else if(a.startsWith('--output='))output=a.slice(9);else if(a.startsWith('--'))throw Error('Unknown search option. Run oxint search --help.');else query.push(a)}
 if(hrs&&json)throw Error('Choose either --hrs or --json.');if(interactive&&query.length)throw Error('Use a query or --interactive, not both.');if(limit!==null&&(!/^\d+$/.test(limit)||Number(limit)<1||Number(limit)>100))throw Error('Limit must be between 1 and 100.');return {hrs,interactive,limit:limit===null?null:Number(limit),output,query:query.join(' ').trim()};
}
async function runSearch(base,token,args){
 const opts=searchOptions(args);let query=opts.query;if(opts.interactive)query=(await prompt('Search query: '))?.trim()||'';if(!query)throw Error('Enter a search query. Run oxint search --help.');
 if(opts.limit!==null){const info=await call(base,'/api/cli',{token});if(info.cliSearchOptionsVersion!==1)throw Error('This site needs an update before it can use --limit; no search was sent.')}
 let fd=null,identity=null,attempted=false,completed=false;const startedAt=new Date().toISOString();
 if(opts.output!==null){try{fd=openSync(opts.output,'wx',0o600);identity=fstatSync(fd)}catch{throw Error('Cannot create output file. It must not already exist and its directory must be writable; no search was sent.')}}
 try{
  const body={query,...(opts.limit!==null?{limit:opts.limit}:{})};let d;
  try{attempted=true;d=await call(base,'/api/cli/lookup',{token,body})}catch(e){
   if(e.code!=='CLI_WALLET_APPROVAL_REQUIRED')throw e;attempted=false;
   if(!process.stdin.isTTY&&!panelPrompt)throw Error('Wallet approval is required. Run an interactive lookup to approve it.');
   const answer=(await prompt('Free allowance finished. Allow automatic CLI wallet use across this account’s devices? [y/N] '))?.trim().toLowerCase();
   if(!['y','yes'].includes(answer))throw Error('Wallet use not approved; lookup was not sent.');
   await call(base,'/api/cli/consent',{token,body:{approved:true}});attempted=true;d=await call(base,'/api/cli/lookup',{token,body});
  }
  completed=true;if(typeof d.cliHistoryAccount==='string'&&d.cliHistoryAccount){try{(await entry(base,historyIdentityKey(token))).setPassword(d.cliHistoryAccount);const h=await import('./history.js');await h.save(base,d.cliHistoryAccount,query,d,startedAt)}catch{console.error('Warning: could not save this lookup to encrypted local history.')}}else console.error('Warning: this site does not support local lookup history yet.');
  if(!Object.hasOwn(d,'oxintAttribution'))d.oxintAttribution=attribution;const json=JSON.stringify(d,null,2);
  if(fd!==null){writeFileSync(fd,json+'\n');closeSync(fd);fd=null;console.error('Full JSON saved to a new file. Protect it as sensitive data.')}
  console.log(opts.hrs?renderSearch(d):json);if(typeof d.totalCostUsd==='number'){const balance=d.remainingCreditsUsd===null?'Unlimited':typeof d.remainingCreditsUsd==='number'?'$'+d.remainingCreditsUsd.toFixed(4):'Not available';console.error(`Charged: $${d.totalCostUsd.toFixed(6)}  |  USD balance: ${balance}`)}if(!opts.hrs&&d.dailyFreeRemaining!=null)console.error(`Daily free searches remaining: ${d.dailyFreeRemaining} (resets midnight UTC)`);return 0;
 }catch(error){if(attempted&&!completed){try{let account=(await entry(base,historyIdentityKey(token))).getPassword();if(!account)account=(await call(base,'/api/cli',{token})).cliHistoryAccount;if(account){const h=await import('./history.js');await h.save(base,account,query,{ok:false,status:'failed_or_unknown',error:String(error.message||'Lookup failed.')},startedAt)}else console.error('Warning: could not identify the account for local history.')}catch{console.error('Warning: could not save the failed lookup to local history.')}}if(fd!==null){try{closeSync(fd)}catch{}try{const current=lstatSync(opts.output);if(current.ino===identity.ino&&current.dev===identity.dev)unlinkSync(opts.output)}catch{}}throw error}
}
async function menuField(title,desc,label,panel){if(panel)return field(title,desc,label);console.log('\n'+title+'\n'+desc.join('\n'));return prompt(label+' ')}
async function menuOutput(title,text,panel){if(panel)return showOutput(title,text);console.log('\n'+text+'\n')}
async function session(){const base=site(),vault=await entry(base),token=vault.getPassword();if(!token)throw Error('Not signed in. Run oxint login.');return {base,token}}
async function menuHistory(panel=true){
 try{const {base,token}=await session();let account=(await entry(base,historyIdentityKey(token))).getPassword();if(!account){const info=await call(base,'/api/cli',{token});account=info.cliHistoryAccount;if(account)(await entry(base,historyIdentityKey(token))).setPassword(account)}if(typeof account!=='string'||!account)throw Error('The site must be updated to use local history.');const history=await import('./history.js');let page=0,filterText='';
  while(true){const allRows=await history.entries(base,account),rows=allRows.filter(r=>String(r.query||'').toLowerCase().includes(filterText.toLowerCase()));page=Math.max(0,Math.min(page,Math.max(0,Math.ceil(rows.length/5)-1)));const subset=rows.slice(page*5,page*5+5),desc=['Local encrypted history • newest first',...subset.map((r,i)=>`${i+1}. ${clean(r.time,40)}  ${clean(r.query,70)}`)];if(!subset.length)desc.push('No saved lookups on this device.');desc.push(`Page ${page+1} of ${Math.max(1,Math.ceil(rows.length/5))} | n/p: page | d1–d5: delete`);
   const ans=await menuField('History',desc,'1–5: open   f: filter   c: clear   0: back',panel);if(ans==null||['','0','q'].includes(ans.trim().toLowerCase()))return;const a=ans.trim().toLowerCase();if(a==='n'){page++;continue}if(a==='p'){page--;continue}if(a==='f'){const value=await menuField('Filter history',['Enter text, or leave blank to show all.'],'Filter',panel);if(value!=null){filterText=value;page=0}continue}
   if(a==='c'){const yes=await menuField('Clear history',['Delete all saved lookups for this account on this device?'],'Confirm [y/N]',panel);if(['y','yes'].includes(yes?.trim().toLowerCase()))for(const r of allRows)history.remove(base,account,r._file);continue}
   if(/^d[1-5]$/.test(a)){const r=subset[Number(a[1])-1];if(r)history.remove(base,account,r._file);continue}
   if(/^[1-5]$/.test(a)){const r=subset[Number(a)-1];if(r)await menuOutput('Saved lookup','Query: '+String(r.query||'')+'\nTime (UTC): '+String(r.time||'')+'\n\n'+JSON.stringify(r.result,null,2),panel)}
  }
 }catch(e){await menuOutput('History','OXINT: '+clean(e.message||'History failed.',500),panel)}
}
async function menuTools(panel=true){
 const options=[['address','Address generator'],['pan','PAN analyzer'],['gstin','GSTIN analyzer'],['upi','UPI analyzer'],['rc','Vehicle RC analyzer'],['phone','Phone analyzer'],['ip','IP lookup'],['domain','Domain lookup'],['ssl','SSL lookup'],['ifsc','IFSC lookup'],['pincode','Pincode lookup']];
 try{const ans=await menuField('Tools',['1 Address    2 PAN     3 GSTIN    4 UPI','5 Vehicle RC 6 Phone   7 IP       8 Domain','9 SSL        a IFSC    b Pincode','Account tool access depends on your plan.'],'Choose tool (0 to go back)',panel);if(ans==null)return;const key=ans.trim().toLowerCase(),index='123456789ab'.indexOf(key);if(!key||index<0)return;const [action,label]=options[index];let body;
  if(action==='address'){
   const country=await menuField(label,['Synthetic fixtures; not verified delivery addresses.','Countries: IN US UK DE CA AU AE'],'Country code [IN]',panel);if(country==null)return;
   const state=await menuField(label,['Optional: leave blank for any state.'],'State',panel);if(state==null)return;
   const city=await menuField(label,['Optional: leave blank for any city.'],'City',panel);if(city==null)return;
   const count=await menuField(label,['Choose 1–20 addresses.'],'Count [3]',panel);if(count==null)return;const n=count.trim()||'3';if(!/^\d+$/.test(n))throw Error('Count must be a whole number.');body={action:'address',country:country.trim()||'IN',count:Number(n),...(state.trim()?{state:state.trim()}:{}),...(city.trim()?{city:city.trim()}:{})};
  }else{const value=await menuField(label,['Enter one value to run this tool.'],'Value',panel);if(!value?.trim())return;body=['ip','domain','ssl','ifsc','pincode'].includes(action)?{action:'enrich',type:action,value:value.trim()}:{action,[action]:value.trim()}}
  const {base,token}=await session();if(panel)drawPanel(label,['Working…','Please wait.'],'Working');const result=await call(base,'/api/cli/tools',{token,body});await menuOutput(label,JSON.stringify(result,null,2),panel);
 }catch(e){await menuOutput('Tools','OXINT: '+clean(e.message||'Tool failed.',500),panel)}
}
async function workspaceAction(choice){
 if(choice==='a')return menuTools(true);if(choice==='b')return menuHistory(true);
 const titles={'1':'Lookup','2':'Account','3':'Daily free usage','4':'API workspace','5':'Diagnostics','6':'Help','7':'Update','8':'Log out','9':'Sign in'},title=titles[choice];
 let args={'2':['account'],'3':['status'],'5':['doctor'],'6':['help'],'7':['update'],'8':['logout'],'9':['login']}[choice],secret=null;
 if(choice==='1'){
  const query=await field(title,['Enter an email, phone number, name or other target.','Free allowance first; approved wallet use follows.'],'Lookup query');if(!query?.trim())return;
  const answer=await field('Lookup format',['Choose how to display this one search.','JSON is complete; HRS is a redacted preview.'],'[J] JSON (default)   /   [H] human summary');if(answer==null)return;
  const format=answer.trim().toLowerCase();if(!['','j','json','h','hrs'].includes(format)){await showOutput(title,'Choose J for JSON or H for a human summary. No search was sent.');return}
  args=['search',query.trim(),...(['h','hrs'].includes(format)?['--hrs']:[])];
 }else if(choice==='4'){
  const answer=await field(title,['1  Connect API key     2  API account','3  API health          4  Usage','5  Free estimate       6  Key plans','0  Back'],'Choose 0–6');if(answer==null||['','0'].includes(answer.trim()))return;
  const action=answer.trim(),mapping={'1':['api','login'],'2':['api','status'],'3':['api','health'],'4':['api','usage'],'6':['get-key']};
  if(action==='5'){const query=await field('API estimate',['Free estimate only; it does not run a paid search.'],'Search query');if(!query?.trim())return;args=['api','estimate',query.trim()]}else args=mapping[action];
  if(!args){await showOutput(title,'Choose a number from 0 to 6.');return}
  if(action==='1'){secret=await field('Connect API key',['Your API key is stored in your OS credential store.','Input is hidden; the account passcode is separate.'],'API key',{hidden:true});if(!secret?.trim())return}
 }else if(choice==='9'){
  let url;try{url=site()+'/cli-login';open(url)}catch{await showOutput(title,'Could not open the sign-in page. Check OXINT_SITE_URL.');return}
  secret=await field(title,['Open: '+url,'Your account passcode is visible here. Keep your screen private.'],'Account passcode');if(!secret?.trim())return;
 }else if(choice==='7'||choice==='8'){
  const action=choice==='7'?'update the installed CLI':'log out and revoke this CLI session';const answer=await field(title,['This will '+action+'.'],choice==='8'?'Are you sure? [y/N]':'Type YES to continue');if(!(choice==='8'?['y','yes']:['yes']).includes(answer?.trim().toLowerCase()))return;
 }
 drawPanel(title,['Working…','Please wait.'],'Working');
 const stdout=[],stderr=[],oldLog=console.log,oldError=console.error;
 try{
  console.log=(...a)=>stdout.push(formatLog(...a));console.error=(...a)=>stderr.push(formatLog(...a));if(secret&&choice==='9')panelPrompt=async()=>secret.trim();if(choice==='1')panelPrompt=async()=>await field('Wallet approval',['Free allowance is exhausted. Future CLI lookups may','charge this account wallet on all signed-in devices.'],'Approve automatic wallet use? [y/N]');if(secret&&choice==='4')panelSecret=secret.trim();
  const rc=await run(args,{panel:true});let text=stdout.join('\n')+(stderr.length?'\n'+stderr.join('\n'):'');if(secret)text=text.split(secret.trim()).join('[redacted]');
  if(!text.trim())text=rc===0?'Done.':'The operation could not be completed.';
  console.log=oldLog;console.error=oldError;panelPrompt=null;panelSecret=null;await showOutput(title,text);
 }finally{console.log=oldLog;console.error=oldError;panelPrompt=null;panelSecret=null}
}

async function home(){
 let fullscreen=workspaceAvailable(),showMenu=true,previous='';
 if(!fullscreen){await showTitle();console.log(paint('  ACCOUNT  /  FIELD TERMINAL','2'));console.log('  Created by '+creatorLink()+'\n')}
 try{await offerUpdate({current:version(),interactive:true,performUpdate:update})}catch(e){console.error('OXINT:',e.message)}
 const choices={'2':['account'],'3':['status'],'4':['api'],'5':['doctor'],'6':['help'],'7':['update'],'8':['logout'],'9':['login']};
 while(true){let choice;
  if(fullscreen){choice=await selectAction(previous);if(choice==null){console.log('  Goodbye.');return 0}if(choice==='fallback'){fullscreen=false;showMenu=true;console.log('  Terminal too small for the animated workspace; using the compact menu.');continue}previous=choice;const onSignal=()=>{try{if(process.stdin.isTTY)process.stdin.setRawMode(false)}catch{}closeScreen();process.exit(0)};for(const sig of ['SIGINT','SIGTERM','SIGHUP'])process.on(sig,onSignal);try{await workspaceAction(choice)}finally{for(const sig of ['SIGINT','SIGTERM','SIGHUP'])process.off(sig,onSignal);closeScreen()}continue}
  else{
   if(showMenu){if((process.stdout.columns||80)<50){console.log('  YOUR WORKSPACE');for(const [key,label] of menu)console.log(`  [${key}] ${label}`)}else{console.log(paint('  ┌─ YOUR WORKSPACE ─────────────────────────┐','36'));console.log('  │  1  Lookup              2  Account       │\n  │  3  Usage & wallet      4  API workspace │\n  │  5  Diagnostics         6  Help          │\n  │  7  Update              8  Log out       │\n  │  9  Sign in             0  Exit          │\n  │  a  Tools               b  History       │');console.log(paint('  └──────────────────────────────────────────┘','36'))}showMenu=false}
   choice=(await prompt('  Choose 0–9, a or b: '))?.trim().toLowerCase();if(choice==null||['0','q','quit','exit'].includes(choice)){console.log('\n  Goodbye.');return 0}if(!choice)continue;
  }
  if(choice==='a'){await menuTools(false);showMenu=true;continue}if(choice==='b'){await menuHistory(false);showMenu=true;continue}
  let args=choices[choice];if(choice==='4'){
   console.log('  API: 1 Connect   2 Status   3 Health   4 Usage   5 Estimate   6 Key plans   0 Back');
   const action=(await prompt('  Choose: '))?.trim();if(!action||action==='0')continue;
   const map={'1':['api','login'],'2':['api','status'],'3':['api','health'],'4':['api','usage'],'6':['get-key']};
   if(action==='5'){const query=(await prompt('  Estimate query (blank to cancel): '))?.trim();if(!query)continue;args=['api','estimate',query]}else args=map[action];
  }
  if(choice==='1'){const query=(await prompt('  Search query (blank to cancel): '))?.trim();if(!query)continue;const format=(await prompt('  Output: [J]SON or [H]uman-readable summary? '))?.trim().toLowerCase();if(format==null)continue;if(!['','j','json','h','hrs'].includes(format)){console.log('  Choose J or H.\n');continue}args=['search',query,...(['h','hrs'].includes(format)?['--hrs']:[])]}
  if(!args){console.log('  Choose 0–9, a (tools), or b (history).');continue}if(choice==='8'){const yes=(await prompt('  Are you sure you want to log out? [y/N] '))?.trim().toLowerCase();if(!['y','yes'].includes(yes))continue}await run(args);
  console.log();showMenu=true
 }
}

async function run(argv,{panel=false}={}){
 try{
  if(argv.includes('--no-color')){process.env.NO_COLOR='1';argv=argv.filter(a=>a!=='--no-color')}
  const [command,...args]=argv;
  if(!command){if(process.stdin.isTTY&&process.stdout.isTTY)return await home();console.log(overview);return 0}
  if(command==='--help'||command==='-h'){console.log(overview);return 0}
  if(command==='help'){console.log(args.length===1?(commandHelp[args[0]]||overview):overview);return 0}
  if(command==='--version'||command==='-v'){console.log('oxint '+version());return 0}
  if(args.includes('--help')||args.includes('-h')){console.log(commandHelp[command]||overview);return 0}
  if(command==='update'){update(panel);return 0}
  if(command==='api')return await apiCommand(args);
  const base=site();
  if(command==='doctor')return await doctor(base);
  if(command==='get-key'){const url=base+'/api-access';console.log('Open API-key plans:',url);open(url);return 0}
  if(!['login','status','account','logout','wallet-off','search'].includes(command))throw Error('Unknown command. Run oxint --help.');const vault=await entry(base);
  if(command==='login'){
   const url=base+'/cli-login';console.log('Open this page to create an account or sign in:',url);if(!panel)open(url);console.log('Your passcode will be visible on screen. Keep it private.');const code=(await prompt('Paste your account passcode: '))?.trim();if(!code)throw Error('No passcode entered.');const result=await call(base,'/api/cli',{body:{passcode:code}});if(typeof result.session!=='string'||!result.session)throw Error('The server did not return a CLI session. Check the deployed site version.');
   try{vault.setPassword(result.session);if(vault.getPassword()!==result.session)throw Error()}catch{try{await call(base,'/api/cli',{method:'DELETE',token:result.session})}catch{}throw Error('Could not save your session securely. Configure your system credential store and try again.')}
   try{const accountVault=await entry(base,historyIdentityKey(result.session));if(typeof result.cliHistoryAccount==='string'&&result.cliHistoryAccount)accountVault.setPassword(result.cliHistoryAccount)}catch{console.error('Warning: offline history identity could not be saved.')}
   console.log(`Signed in. Daily free searches: ${result.dailyFreeRemaining} of ${result.dailyFreeEffectiveLimit} remaining (resets midnight UTC).`);return 0;
  }
  let token;try{token=vault.getPassword()}catch{throw Error('Could not access your secure credential store.')};if(!token)throw Error('Not signed in. Run oxint login.');
  if(command==='wallet-off'){await call(base,'/api/cli/consent',{token,body:{approved:false}});console.log('Automatic CLI wallet use disabled for this account on all devices.');return 0}
  if(command==='logout'){let warning=false;try{await call(base,'/api/cli',{token,method:'DELETE'})}catch{warning=true}try{const meta=await entry(base,historyIdentityKey(token));if(meta.getPassword())meta.deletePassword()}catch{}try{vault.deletePassword()}catch{throw Error('Could not remove the local session from your credential store.')}console.log('Local session removed.'+(warning?' Revoke the remote session from your OXINT account.':' Signed out.'));return 0}
  if(command==='account'){const section=args.find(a=>a!=='--json');if(args.filter(a=>a!=='--json').length>1||(section&&!['plan','balance','modules','orders'].includes(section))||args.filter(a=>a==='--json').length>1||section&&args.includes('--json'))throw Error('Use oxint account [plan|balance|modules|orders] or oxint account --json.');showAccount(await call(base,'/api/cli?details=1',{token}),args.includes('--json'),section);return 0}
  if(command==='status'){const d=await call(base,'/api/cli',{token});console.log(`Signed in as ${clean(d.fullName||d.clientId||'Account')}.\nDaily free searches: ${d.dailyFreeRemaining} of ${d.dailyFreeEffectiveLimit} remaining. Resets at midnight UTC.`);if(d.passActive)console.log("An active time pass may set its own daily fair-use allowance.");console.log('USD wallet: '+(d.creditsUsd===null?'Unlimited':typeof d.creditsUsd==='number'?'$'+d.creditsUsd.toFixed(4):'Not available'));console.log('Lookup uses free allowance first, then your wallet after approval.');console.log('CLI wallet approval: '+(d.cliWalletApproved===true?'Approved (oxint wallet-off to revoke)':d.cliWalletApproved===false?'Not approved':'Not available'));return 0}
  return await runSearch(base,token,args);
 }catch(e){console.error('OXINT:',clean(e.message||'Request failed.',1000));return 1}
}
process.exitCode=await run(process.argv.slice(2));
