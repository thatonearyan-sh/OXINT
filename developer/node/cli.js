#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { overview } from './help-text.js';
import { showAccount } from './account.js';
import { offerUpdate } from './update-check.js';
const attribution='https://t.me/thatonearyan';
const [command,...args]=process.argv.slice(2);
const help=overview;
const commandHelp={
 update:'oxint update — Update a global CLI installation via npm. Does not sign in or alter your session.',
 login:'oxint login — Open the site and paste your account passcode visibly. Your session is stored in the OS credential store. Keep your screen private.',
 status:'oxint status — Show your account name and daily allowance. Resets at midnight UTC. Use oxint account for full details.',
 account:'oxint account [--json] — Show your plan, time pass, account wallet, quota, limits and enabled modules. JSON output contains personal data. API-key billing modes vary. Requires an updated OXINT site.',
 search:'oxint search "person@example.org" — Search one query in smart mode, up to 100 results. Uses daily allowance only, never paid-wallet fallback. Output is JSON. Shell history may retain the query.',
 logout:'oxint logout — Revoke this CLI session and remove its locally stored token, without deleting your account.',
 'get-key':'oxint get-key — Open API-key plans and management. API keys are separate and API calls may be billable.'
};
if(command==='--help'||command==='-h'){console.log(help);process.exit(0)}
if(command==='help'){console.log(args.length===1?(commandHelp[args[0]]||help):help);process.exit(0)}
if(command==='--version'||command==='-v'){console.log('oxint '+JSON.parse(readFileSync(new URL('./package.json',import.meta.url),'utf8')).version);process.exit(0)}
if(args.includes('--help')||args.includes('-h')){console.log(commandHelp[command]||help);process.exit(0)}
function site(){const raw=(process.env.OXINT_SITE_URL||'https://oxint.vercel.app').replace(/\/+$/,'');const u=new URL(raw);if(u.username||u.password||u.search||u.hash||u.pathname!=='/'||!(u.protocol==='https:'||(u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname))))throw Error('OXINT_SITE_URL must be an HTTPS site origin (HTTP is allowed for local tests).');return u.origin}
function open(url){try{const cmd=process.platform==='darwin'?'open':process.platform==='win32'?'rundll32':'xdg-open';const a=process.platform==='win32'?['url.dll,FileProtocolHandler',url]:[url];const p=spawn(cmd,a,{detached:true,stdio:'ignore'});p.on('error',()=>{});p.unref()}catch{}}
async function call(base,path,{token,body,method}={}){let r;try{r=await fetch(base+path,{method:method||(body?'POST':'GET'),redirect:'error',signal:AbortSignal.timeout(65000),headers:{accept:'application/json',...(body?{'content-type':'application/json'}:{}),...(token?{authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})})}catch{throw Error('Could not reach OXINT. Check your connection and site URL.')};let data;try{data=await r.json()}catch{throw Error('Could not read the OXINT response.')};if(!r.ok)throw Error(data.error||'OXINT could not complete the request.');return data}
async function entry(base){try{const {Entry}=await import('@napi-rs/keyring');return new Entry('oxint-cli:'+base,'session',{linux:{store:'secret-service'}})}catch{throw Error('A secure system credential store is unavailable. Set up your OS keyring and try again; no session was saved.')}}
async function readPasscode(){
 if(!process.stdin.isTTY)throw Error('Login requires an interactive terminal.');
 console.log('Your passcode will be visible on screen. Keep it private.');
 const rl=createInterface({input:process.stdin,output:process.stdout,terminal:true});
 try{return (await rl.question('Paste your account passcode: ')).trim()}finally{rl.close()}
}
function update(){
 // Do not install globally when this executable belongs to a local project.
 const npm=process.platform==='win32'?'npm.cmd':'npm';
 const opts={encoding:'utf8',...(process.platform==='win32'?{shell:true}:{})};
 const root=spawnSync(npm,['root','-g'],opts);
 if(root.error||root.status!==0)throw Error('Could not find npm. Check your Node.js installation.');
 let globalDir;
 try{globalDir=realpathSync(join(root.stdout.trim(),'@thatonearyan','oxint'))}catch{throw Error('This is not a global install. Update it from your project with npm update @thatonearyan/oxint.')}
 if(realpathSync(dirname(fileURLToPath(import.meta.url)))!==globalDir)throw Error('This is not a global install. Update it from your project with npm update @thatonearyan/oxint.');
 console.log('Updating OXINT using your global npm installation…');
 const result=spawnSync(npm,['install','-g','@thatonearyan/oxint'],{stdio:'inherit',...(process.platform==='win32'?{shell:true}:{})});
 if(result.error||result.status!==0)throw Error('Update failed. See the npm message above.');
 console.log('Package manager finished. Run oxint --version to check the installed version.');
}

try{
 if(!command){console.log(help);const current=JSON.parse(readFileSync(new URL('./package.json',import.meta.url),'utf8')).version;await offerUpdate({current,interactive:Boolean(process.stdin.isTTY&&process.stdout.isTTY),performUpdate:update});process.exitCode=0}
 else if(command==='update'){update();process.exit(0)}
 if(!command)process.exit(0);
 const base=site();
 if(command==='get-key'){const url=base+'/api-access';console.log('Open API-key plans:',url);open(url);process.exit(0)}
 if(!['login','status','account','logout','search'].includes(command))throw Error('Unknown command. Run oxint --help.');
 const vault=await entry(base);
 if(command==='login'){
  const url=base+'/cli-login';console.log('Open this page to create an account or sign in:',url);open(url);const code=await readPasscode();if(!code)throw Error('No passcode entered.');const result=await call(base,'/api/cli',{body:{passcode:code}});
  try{vault.setPassword(result.session);if(vault.getPassword()!==result.session)throw Error()}catch{try{await call(base,'/api/cli',{method:'DELETE',token:result.session})}catch{}throw Error('Could not save your session securely. Configure your system credential store and try again.')}
  console.log(`Signed in. ${result.dailyFreeRemaining} of ${result.dailyFreeEffectiveLimit} free lookups remain today (UTC).`);
 }else{
  let token;try{token=vault.getPassword()}catch{throw Error('Could not access your secure credential store.')};if(!token)throw Error('Not signed in. Run oxint login.');
  if(command==='logout'){let warning=false;try{await call(base,'/api/cli',{token,method:'DELETE'})}catch{warning=true}try{vault.deletePassword()}catch{throw Error('Could not remove the local session from your credential store.')}console.log('Local session removed.'+(warning?' Revoke the remote session from your OXINT account.':' Signed out.'))}
  else if(command==='account'){if(args.some(a=>a!=='--json')||args.length>1)throw Error('Use oxint account or oxint account --json.');showAccount(await call(base,'/api/cli?details=1',{token}),args.includes('--json'))}
  else if(command==='status'){const d=await call(base,'/api/cli',{token});console.log(`Signed in as ${d.fullName||d.clientId}.\nFree lookups: ${d.dailyFreeRemaining} of ${d.dailyFreeEffectiveLimit} remaining. Resets at midnight UTC.`)}
  else{const query=args.join(' ').trim();if(!query)throw Error('Enter a search query. Run oxint search --help.');const d=await call(base,'/api/cli/search',{token,body:{query}});if(!Object.hasOwn(d,'oxintAttribution'))d.oxintAttribution=attribution;console.log(JSON.stringify(d,null,2));if(d.dailyFreeRemaining!=null)console.error(`Free lookups remaining today: ${d.dailyFreeRemaining} (UTC).`)}
 }
}catch(e){console.error('OXINT:',e.message||'Request failed.');process.exitCode=1}
