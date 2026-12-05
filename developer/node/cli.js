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
import { getFormat, setFormat } from './preferences.js';
import { showAccount } from './account.js';
import { offerUpdate } from './update-check.js';
import { showTitle, paint, creatorLink, clean, renderSearch } from './ui.js';
import { workspaceAvailable, selectAction, closeScreen, drawPanel, field, showOutput, menu, choose, queryEditor } from './workspace.js';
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
async function call(base,path,{token,body,method,timeout=65000}={}){let r;try{r=await fetch(base+path,{method:method||(body?'POST':'GET'),redirect:'error',signal:AbortSignal.timeout(timeout),headers:{accept:'application/json',...(body?{'content-type':'application/json'}:{}),...(token?{authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})})}catch{throw Error('Could not reach OXINT. Check your connection and site URL.')};if(r.status===404&&['/api/cli/lookup','/api/cli/lookup-v2'].includes(path))throw Error('The lookup endpoint is unavailable. The site may need an update; do not retry until the lookup status is known.');let data;try{data=await r.json()}catch{throw Error('Could not read the OXINT response.')};if(!r.ok){const e=Error(data.error||'OXINT could not complete the request.');e.code=data.code;e.status=r.status;throw e}return data}
async function entry(base,key='session'){try{const {Entry}=await import('@napi-rs/keyring');return new Entry('oxint-cli:'+base,key,{linux:{store:'secret-service'}})}catch{throw Error('A secure system credential store is unavailable. Set up your OS keyring and try again; no session was saved.')}}
const historyIdentityKey=token=>'history-account:'+createHash('sha256').update(token).digest('hex');
let panelPrompt=null,panelResults=null;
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
  try{attempted=true;d=await call(base,'/api/cli/lookup-v2',{token,body})}catch(e){
   if(e.code!=='CLI_WALLET_APPROVAL_REQUIRED')throw e;attempted=false;
   if(!process.stdin.isTTY&&!panelPrompt)throw Error('Wallet approval is required. Run an interactive lookup to approve it.');
   const answer=(await prompt('Free allowance finished. Allow automatic CLI wallet use across this account’s devices? [y/N] '))?.trim().toLowerCase();
   if(!['y','yes'].includes(answer))throw Error('Wallet use not approved; lookup was not sent.');
   await call(base,'/api/cli/consent',{token,body:{approved:true}});attempted=true;d=await call(base,'/api/cli/lookup-v2',{token,body});
  }
  const operationId=d.cliOperationId;if(typeof operationId!=='string'||!/^[a-f0-9]{64}\.[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(operationId))throw Error('Lookup receipt was incomplete; its outcome is unknown. Do not repeat it until checked.');
  if(panelResults)panelResults.push({...d});let historySaved=false;completed=true;if(typeof d.cliHistoryAccount==='string'&&d.cliHistoryAccount){try{(await entry(base,historyIdentityKey(token))).setPassword(d.cliHistoryAccount);const h=await import('./history.js');await h.save(base,d.cliHistoryAccount,query,d,startedAt);historySaved=true}catch{console.error('Warning: could not save this lookup to encrypted local history.')}}else console.error('Warning: this site does not support local lookup history yet.');
  if(!Object.hasOwn(d,'oxintAttribution'))d.oxintAttribution=attribution;const json=JSON.stringify(d,null,2);
  if(fd!==null){writeFileSync(fd,json+'\n');closeSync(fd);fd=null;console.error('Full JSON saved to a new file. Protect it as sensitive data.')}
  console.log(opts.hrs?renderSearch(d):json);if(typeof d.totalCostUsd==='number'){const balance=d.remainingCreditsUsd===null?'Unlimited':typeof d.remainingCreditsUsd==='number'?'$'+d.remainingCreditsUsd.toFixed(4):'Not available';console.error(`${d.cliReplayed?'Originally charged':'Charged'}: $${d.totalCostUsd.toFixed(6)}  |  USD balance: ${balance}`)}if(!opts.hrs&&d.dailyFreeRemaining!=null)console.error(`Daily free searches remaining: ${d.dailyFreeRemaining} (resets midnight UTC)`);if(d.cliReplayed)console.error('Recovered the previous lookup; no new lookup was charged.');if(!panelPrompt)await new Promise((resolve,reject)=>process.stdout.write('',error=>error?reject(error):resolve()));try{if(historySaved||!panelPrompt)await call(base,'/api/cli/lookup-ack',{token,body:{operationId}});else console.error('Lookup receipt retained for safe recovery; local history could not be saved.')}catch{console.error('Warning: receipt acknowledgement failed; a repeat may recover this result instead of starting a new lookup.')}return 0;
 }catch(error){if(attempted&&!completed&&!error.status&&!error.code)error=Error('Lookup outcome is unknown. Do not run a new lookup until checked; repeating the same target can recover a completed result.');if(attempted&&!completed){try{let account=(await entry(base,historyIdentityKey(token))).getPassword();if(!account)account=(await call(base,'/api/cli',{token})).cliHistoryAccount;if(account){const h=await import('./history.js');await h.save(base,account,query,{ok:false,status:'failed_or_unknown',error:String(error.message||'Lookup failed.')},startedAt)}else console.error('Warning: could not identify the account for local history.')}catch{console.error('Warning: could not save the failed lookup to local history.')}}if(fd!==null){try{closeSync(fd)}catch{}try{const current=lstatSync(opts.output);if(current.ino===identity.ino&&current.dev===identity.dev)unlinkSync(opts.output)}catch{}}throw error}
}
async function menuField(title,desc,label,panel){if(panel)return field(title,desc,label);console.log('\n'+title+'\n'+desc.join('\n'));return prompt(label+' ')}
async function menuOutput(title,text,panel){if(panel)return showOutput(title,text);console.log('\n'+text+'\n')}
async function session(){const base=site(),vault=await entry(base),token=vault.getPassword();if(!token)throw Error('Not signed in. Run oxint login.');return {base,token}}
async function menuHistory(panel=true){
 try{const {base,token}=await session();let account=(await entry(base,historyIdentityKey(token))).getPassword();if(!account){const info=await call(base,'/api/cli',{token});account=info.cliHistoryAccount;if(account)(await entry(base,historyIdentityKey(token))).setPassword(account)}if(typeof account!=='string'||!account)throw Error('The site must be updated to use local history.');const history=await import('./history.js');
  while(true){const rows=await history.entries(base,account);const options=[['clear','Clear local history'],...rows.map((r,i)=>[String(i),clean(r.time,40)+'  '+clean(r.query,90)+'  '+(r.result?.status==='failed_or_unknown'?'unknown':'saved')])];
   const choice=await chooseMenu('History',options,{panel,searchable:true,description:['Encrypted on this device. Opening does not run a lookup.']});if(choice===null)return;
   if(choice==='clear'){if(!rows.length){await menuOutput('History','No saved lookups on this device.',panel);continue}const yes=await menuField('Clear history',['Delete all saved lookups for this account on this device?','Other devices and website history are not affected.'],'Confirm [y/N]',panel);if(['y','yes'].includes(yes?.trim().toLowerCase()))for(const row of rows)history.remove(base,account,row._file);continue}
   const row=rows[Number(choice)];while(true){const action=await chooseMenu('Saved lookup',[['open','Open saved result'],['delete','Delete this entry']],{panel,description:['Query: '+clean(row.query,80),'Time (UTC): '+clean(row.time,40)]});if(action===null)break;
    if(action==='open')await menuOutput('Saved lookup','Opened locally — no new lookup was run.\nQuery: '+String(row.query||'')+'\nTime (UTC): '+String(row.time||'')+'\n\n'+JSON.stringify(row.result,null,2),panel);
    else if(action==='delete'){const yes=await menuField('Delete history',['Delete this saved lookup from this device?'],'Confirm [y/N]',panel);if(['y','yes'].includes(yes?.trim().toLowerCase())){history.remove(base,account,row._file);break}}
   }
  }
 }catch(e){await menuOutput('History','OXINT: '+clean(e.message||'History failed.',500),panel)}
}

async function chooseMenu(title,options,{panel=true,description=[],searchable=false}={}){
 if(panel)return choose(title,options,{description,searchable});
 let query='',page=0;const pageSize=20;
 while(true){const rows=searchable&&options.length?[options[0],...options.slice(1).filter(([,label])=>label.toLocaleLowerCase().includes(query.toLocaleLowerCase()))]:options,pages=Math.max(1,Math.ceil(rows.length/pageSize));page=Math.max(0,Math.min(page,pages-1));const shown=rows.slice(page*pageSize,(page+1)*pageSize);
  console.log('\n  '+title);for(const line of description)console.log('  '+line);if(searchable)console.log('  Filter: '+(query||'(none)'));shown.forEach(([,label],i)=>console.log(`  ${i+1}. ${label}`));if(!shown.length)console.log('  No choices available.');
  const answer=(await prompt(`  Page ${page+1}/${pages} · number, n/p${searchable?', f text':''}, 0 back: `))?.trim();if(!answer||answer==='0')return null;if(answer.toLowerCase()==='n'){page++;continue}if(answer.toLowerCase()==='p'){page--;continue}if(searchable&&(answer.toLowerCase()==='f'||answer.toLowerCase().startsWith('f '))){query=answer.slice(1).trim();page=0;continue}const i=Number(answer)-1;if(/^\d+$/.test(answer)&&Number.isInteger(i)&&i>=0&&i<shown.length)return shown[i][0];console.log('  Choose a displayed option.');
 }
}
async function displayFormat(panel){const saved=getFormat();if(saved)return saved;const choice=await chooseMenu('Output format',[['json','Full JSON'],['hrs','Human-readable summary']],{panel,description:['Choose an output view.']});if(choice===null)return null;const save=await chooseMenu('Remember output format',[['no','Just this time'],['yes','Save as default']],{panel,description:['Change this later in Settings.']});if(save===null)return null;if(save==='yes')setFormat(choice);return choice}
async function menuTools(panel=true){
 const options=[['address','Address generator'],['pan','PAN analyzer'],['gstin','GSTIN analyzer'],['upi','UPI analyzer'],['rc','Vehicle RC analyzer'],['phone','Phone analyzer'],['ip','IP lookup'],['domain','Domain lookup'],['ssl','SSL lookup'],['ifsc','IFSC lookup'],['pincode','Pincode lookup']];
 try{const action=await chooseMenu('Tools',options,{panel,description:['Tool access depends on your plan.']});if(action===null)return;const label=options.find(([v])=>v===action)[1];let body,base,token,fmt;
  if(action==='address'){
   ({base,token}=await session());const catalog=(await call(base,'/api/cli/locations',{token})).countries;if(!Array.isArray(catalog)||!catalog.length)throw Error('The site needs the location catalog update.');
   let choice=await chooseMenu('Address / Country',[['','Any country'],...catalog.map((c,i)=>[String(i),c.name])],{panel,searchable:true,description:['Synthetic fixtures; not delivery addresses.']});if(choice===null)return;
   let countries=choice===''?catalog:[catalog[Number(choice)]],states=countries.flatMap(c=>c.states.map(s=>[c,s]));
   choice=await chooseMenu('Address / State',[['','Any state or region'],...states.map(([c,s],i)=>[String(i),s.name+' · '+c.name])],{panel,searchable:true});if(choice===null)return;if(choice!==''){countries=[states[Number(choice)][0]];states=[states[Number(choice)]]}
   const cities=states.flatMap(([c,s])=>s.cities.map(city=>[c,s,city]));choice=await chooseMenu('Address / City',[['','Any city'],...cities.map(([c,s,city],i)=>[String(i),city+' · '+s.name+' · '+c.name])],{panel,searchable:true});if(choice===null)return;
   let country,state,city;if(choice!=='')[country,state,city]=cities[Number(choice)];else {country=countries[Math.floor(Math.random()*countries.length)];if(states.length===1)state=states[0][1]}
   let count=await chooseMenu('Address / Quantity',[['3','3 addresses (default)'],['1','1 address'],['5','5 addresses'],['10','10 addresses'],['custom','Custom (1–20)']],{panel});if(count===null)return;if(count==='custom')count=await menuField(label,['Choose a whole number from 1 to 20.'],'Count',panel);if(count===null)return;if(!/^\d+$/.test(count)||Number(count)<1||Number(count)>20)throw Error('Count must be a whole number from 1 to 20.');
   fmt=await displayFormat(panel);if(fmt===null)return;body={action:'address',country:country.code,count:Number(count),...(state?{state:state.name}:{}),...(city?{city}:{})};
   const review=await chooseMenu('Address / Review',[['generate','Generate addresses'],['change','Change selections']],{panel,description:['Country: '+country.name,'State: '+(state?.name||'Any'),'City: '+(city||'Any'),'Quantity: '+count,'Synthetic fixtures; not delivery addresses.']});if(review===null)return;if(review==='change')return menuTools(panel);
  }else{
   const hints={pan:'PAN format, for example ABCDE1234F.',gstin:'Enter a 15-character GSTIN.',upi:'Enter a UPI ID, for example name@bank.',rc:'Enter a vehicle registration number.',phone:'Enter an Indian mobile number.',ip:'Enter a public IPv4 or IPv6 address.',domain:'Enter a public domain, for example example.org.',ssl:'Enter a public domain without a URL or path.',ifsc:'Enter an 11-character IFSC.',pincode:'Enter a six-digit Indian pincode.'};
   const enrich=['ip','domain','ssl','ifsc','pincode'].includes(action),value=panel&&!enrich?await queryEditor(label,hints[action]+' One per line, up to 50.'):await menuField(label,[hints[action]],'Value',panel);if(!value?.trim())return;const values=value.split(/\r?\n/).map(v=>v.trim()).filter(Boolean);if(values.length>50)throw Error('At most 50 values are supported; no tool was run.');body=enrich?{action:'enrich',type:action,value:value.trim()}:{action,[action]:values.length===1?values[0]:values};fmt=await displayFormat(panel);if(fmt===null)return;({base,token}=await session());
  }
  if(panel)drawPanel(label,['Working…','Please wait.'],'Working');const result=await call(base,'/api/cli/tools',{token,body});
  function lines(obj,level=0){if(Array.isArray(obj))return obj.flatMap((v,i)=>['  '.repeat(level)+'#'+(i+1),...lines(v,level+1)]);if(obj&&typeof obj==='object')return Object.entries(obj).flatMap(([k,v])=>v&&typeof v==='object'?['  '.repeat(level)+k+':',...lines(v,level+1)]:['  '.repeat(level)+k+': '+String(v)]);return ['  '.repeat(level)+String(obj)]}
  let text=fmt==='json'?JSON.stringify(result,null,2):lines(result).join('\n');if(action==='address')text='Synthetic fixtures; not verified delivery addresses.\n\n'+text;await menuOutput(label,text,panel);
 }catch(e){await menuOutput('Tools','OXINT: '+clean(e.message||'Tool failed.',500),panel)}
}
async function menuSettings(panel=true){
 while(true){const choice=await chooseMenu('Settings',[['2','Account'],['3','Usage & wallet'],['4','API workspace'],['5','Diagnostics'],['6','Help'],['7','Update'],['w','Revoke wallet approval'],['f','Default output format']],{panel});if(choice===null)return;
  if(choice==='f'){const value=await chooseMenu('Default output format',[['ask','Ask each time'],['json','Full JSON'],['hrs','Human-readable summary']],{panel,description:['Current: '+(getFormat()||'Ask each time')]});if(value!==null)setFormat(value==='ask'?null:value)}
  else if(choice==='w'){const yes=await menuField('Wallet approval',['Disable automatic CLI wallet use for this account on all devices?'],'Confirm [y/N]',panel);if(['y','yes'].includes(yes?.trim().toLowerCase())){try{const {base,token}=await session();await call(base,'/api/cli/consent',{token,body:{approved:false}});await menuOutput('Wallet approval','Automatic wallet use disabled.',panel)}catch(e){await menuOutput('Wallet approval','OXINT: '+clean(e.message,500),panel)}}}
  else if(panel)await workspaceAction(choice);else if(choice==='4'){const action=await chooseMenu('API workspace',[['login','Connect API key'],['status','API account'],['health','API health'],['usage','API usage'],['estimate','Free estimate'],['get-key','Key plans'],['logout','Disconnect local API key']],{panel:false});if(action){const args=action==='get-key'?['get-key']:['api',action];if(action==='estimate'){const value=await menuField('API estimate',['Free estimate only.'],'Query',false);if(!value)continue;args.push(value)}await run(args)}}else await run(({2:['account'],3:['status'],5:['doctor'],6:['help'],7:['update']})[choice]);
 }
}
async function workspaceAction(choice){
 if(choice==='s')return menuSettings(true);if(choice==='a')return menuTools(true);if(choice==='b')return menuHistory(true);
 const titles={'1':'Lookup','2':'Account','3':'Daily free usage','4':'API workspace','5':'Diagnostics','6':'Help','7':'Update','8':'Log out','9':'Sign in'},title=titles[choice];
 let args={'2':['account'],'3':['status'],'5':['doctor'],'6':['help'],'7':['update'],'8':['logout'],'9':['login']}[choice],secret=null,queries=null,format=null;
 if(choice==='1'){
  const query=await queryEditor();if(!query?.trim())return;
  queries=[...new Set(query.split(/\r?\n/).map(line=>line.trim()).filter(Boolean))];if(queries.length>25){await showOutput(title,'A maximum of 25 targets is supported. No lookup was sent.');return}
  if(queries.length>1){try{const {base,token}=await session(),info=await call(base,'/api/cli',{token});const cap=Number.isInteger(info.maxBatchSize)&&info.maxBatchSize>=0?info.maxBatchSize:25;if(queries.length>cap){await showOutput(title,`Your plan allows ${cap} targets per batch. No lookup was sent.`);return}}catch(e){await showOutput(title,'Could not check the plan batch limit; no lookup was sent. '+clean(e.message,300));return}}
  format=await displayFormat(true);if(format===null)return;args=['search',queries[0],...(format==='hrs'?['--hrs']:[])];
 }else if(choice==='4'){
  const action=await choose(title,[['1','Connect API key'],['2','API account'],['3','API health'],['4','API usage'],['5','Free estimate'],['6','Key plans'],['7','Disconnect local API key']]);if(action===null)return;
  const mapping={'1':['api','login'],'2':['api','status'],'3':['api','health'],'4':['api','usage'],'6':['get-key'],'7':['api','logout']};
  if(action==='5'){const query=await field('API estimate',['Free estimate only; it does not run a paid search.'],'Search query');if(!query?.trim())return;args=['api','estimate',query.trim()]}else args=mapping[action];
  if(!args){await showOutput(title,'Choose a number from 0 to 6.');return}
  if(action==='1'){secret=await field('Connect API key',['Your API key is stored in your OS credential store.','Input is hidden; the account passcode is separate.'],'API key',{hidden:true});if(!secret?.trim())return}
 }else if(choice==='9'){
  let url;try{url=site()+'/cli-login';open(url)}catch{await showOutput(title,'Could not open the sign-in page. Check OXINT_SITE_URL.');return}
  secret=await field(title,['Open: '+url,'Your account passcode is visible here. Keep your screen private.'],'Account passcode');if(!secret?.trim())return;
 }else if(choice==='7'||choice==='8'){
  const action=choice==='7'?'update the installed CLI':'log out and revoke this CLI session';const answer=await field(title,['This will '+action+'.'],choice==='8'?'Are you sure? [y/N]':'Type YES to continue');if(!(choice==='8'?['y','yes']:['yes']).includes(answer?.trim().toLowerCase()))return;
 }
 drawPanel(title,['Working…','Please wait.'],'Working');let loadingTimer=null;const startLoading=()=>{if(process.env.OXINT_NO_ANIMATION!=='1')loadingTimer=setInterval(()=>drawPanel(title,['Working…','Please wait.'],'Working'),120)},stopLoading=()=>{if(loadingTimer)clearInterval(loadingTimer);loadingTimer=null};startLoading();
 const stdout=[],stderr=[],oldLog=console.log,oldError=console.error;panelResults=choice==='1'?[]:null;
 try{
  console.log=(...a)=>stdout.push(formatLog(...a));console.error=(...a)=>stderr.push(formatLog(...a));if(secret&&choice==='9')panelPrompt=async()=>secret.trim();if(choice==='1')panelPrompt=async()=>{stopLoading();try{return await field('Wallet approval',['Free allowance is exhausted. Future CLI lookups may','charge this account wallet on all signed-in devices.'],'Approve automatic wallet use? [y/N]')}finally{startLoading()}};if(secret&&choice==='4')panelSecret=secret.trim();
  let rc;if(queries&&queries.length>1){rc=0;for(let i=0;i<queries.length;i++){console.log(`\n--- Lookup ${i+1} of ${queries.length} ---`);rc=await run(['search',queries[i],...(format==='hrs'?['--hrs']:[])],{panel:true});if(rc){console.log(`Stopped after ${i+1} of ${queries.length} targets. Later targets were not sent.`);break}}}else rc=await run(args,{panel:true});let text=stdout.join('\n')+(stderr.length?'\n'+stderr.join('\n'):'');if(secret)text=text.split(secret.trim()).join('[redacted]');
  if(!text.trim())text=rc===0?'Done.':'The operation could not be completed.';
  stopLoading();console.log=oldLog;console.error=oldError;panelPrompt=null;panelSecret=null;
  let alternateText=null,alternateKey=null;if(choice==='1'&&panelResults?.length){alternateKey=format==='hrs'?'j':'h';alternateText=panelResults.map((item,i)=>`Lookup ${i+1} of ${panelResults.length}\n`+(format==='hrs'?JSON.stringify(item,null,2):renderSearch(item)+`\nCharge: ${item.totalCostUsd??'unavailable'} USD | Balance: ${item.remainingCreditsUsd??'unlimited or unavailable'}`)).join('\n\n');if(stderr.length)alternateText+='\n\n'+stderr.join('\n')}
  await showOutput(title,text,{alternateText,alternateKey});
 }finally{stopLoading();console.log=oldLog;console.error=oldError;panelPrompt=null;panelSecret=null;panelResults=null}
}

async function home(){
 let fullscreen=workspaceAvailable(),showMenu=true,previous='',checkedToken=null,invalidToken=null,updateChecked=false;
 if(!fullscreen){await showTitle();console.log(paint('  ACCOUNT  /  FIELD TERMINAL','2'));console.log('  Created by '+creatorLink()+'\n')}
 const choices={'2':['account'],'3':['status'],'4':['api'],'5':['doctor'],'6':['help'],'7':['update'],'8':['logout'],'9':['login']};
 while(true){let choice,signedIn;try{const base=site(),token=(await entry(base)).getPassword();if(token&&token!==checkedToken){try{await call(base,'/api/cli',{token,timeout:5000});invalidToken=null}catch(e){if(e.status===401)invalidToken=token}checkedToken=token}signedIn=Boolean(token&&token!==invalidToken)}catch(e){console.error('OXINT:',clean(e.message,500));return 1}
  if(signedIn&&!updateChecked){updateChecked=true;try{await offerUpdate({current:version(),interactive:true,performUpdate:update})}catch(e){console.error('OXINT:',e.message)}}
  const items=signedIn?[['1','Lookup'],['a','Tools'],['b','History'],['s','Settings'],['8','Log out']]:[['9','Sign in']];
  if(fullscreen){choice=await selectAction(previous,items);if(choice==null){console.log('  Goodbye.');return 0}if(choice==='fallback'){fullscreen=false;showMenu=true;console.log('  Terminal too small for the animated workspace; using the compact menu.');continue}previous=choice;const onSignal=()=>{try{if(process.stdin.isTTY)process.stdin.setRawMode(false)}catch{}closeScreen();process.exit(0)};for(const sig of ['SIGINT','SIGTERM','SIGHUP'])process.on(sig,onSignal);try{await workspaceAction(choice)}finally{for(const sig of ['SIGINT','SIGTERM','SIGHUP'])process.off(sig,onSignal);closeScreen()}continue}
  else{
   if(showMenu){console.log('  YOUR WORKSPACE');for(const [key,label] of items)console.log(`  [${key}] ${label}`);console.log('  [q] Exit');showMenu=false}
   choice=(await prompt('  Choose 0–9, a or b: '))?.trim().toLowerCase();if(choice==null||['0','q','quit','exit'].includes(choice)){console.log('\n  Goodbye.');return 0}if(!choice)continue;
  }
  if(!items.some(([key])=>key===choice)){console.log('  Choose an available option.');continue}if(choice==='s'){await menuSettings(false);showMenu=true;continue}
  if(choice==='a'){await menuTools(false);showMenu=true;continue}if(choice==='b'){await menuHistory(false);showMenu=true;continue}
  let args=choices[choice];if(choice==='4'){
   console.log('  API: 1 Connect   2 Status   3 Health   4 Usage   5 Estimate   6 Key plans   0 Back');
   const action=(await prompt('  Choose: '))?.trim();if(!action||action==='0')continue;
   const map={'1':['api','login'],'2':['api','status'],'3':['api','health'],'4':['api','usage'],'6':['get-key']};
   if(action==='5'){const query=(await prompt('  Estimate query (blank to cancel): '))?.trim();if(!query)continue;args=['api','estimate',query]}else args=map[action];
  }
  if(choice==='1'){const query=(await prompt('  Lookup query (blank to cancel): '))?.trim();if(!query)continue;const fmt=await displayFormat(false);if(fmt===null)continue;args=['search',query,...(fmt==='hrs'?['--hrs']:[])]}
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
