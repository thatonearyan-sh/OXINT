#!/usr/bin/env node
import { spawn } from 'node:child_process';
const attribution='https://t.me/thatonearyan';
const [command,...args]=process.argv.slice(2);
const help=`OXINT — account access and free lookups\n\n  oxint login          Create an account or sign in in your browser\n  oxint status         Show your remaining free allowance\n  oxint search <query> Search using your account allowance\n  oxint get-key        Open API-key plans and key management\n  oxint logout         Sign out and remove your saved session\n\nSet OXINT_SITE_URL to use another OXINT deployment.\nAPI keys are separate from your account passcode. ${attribution}`;
const commandHelp={login:'oxint login — Open OXINT in a browser, then paste your account passcode securely.',status:'oxint status — Show your account and free lookup allowance.',logout:'oxint logout — Revoke and remove the saved CLI session.',search:'oxint search <query> — Use one free lookup. No paid balance is used.', 'get-key':'oxint get-key — Open API-key plans and key management in your browser.'};
if(!command||command==='--help'||command==='help'){console.log(help);process.exit(0)}
if(args.includes('--help')){console.log(commandHelp[command]||help);process.exit(0)}
function site(){const raw=(process.env.OXINT_SITE_URL||'https://oxint.vercel.app').replace(/\/+$/,'');const u=new URL(raw);if(u.username||u.password||u.search||u.hash||u.pathname!=='/'||!(u.protocol==='https:'||(u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname))))throw Error('OXINT_SITE_URL must be an HTTPS site origin (HTTP is allowed for local tests).');return u.origin}
function open(url){try{const cmd=process.platform==='darwin'?'open':process.platform==='win32'?'rundll32':'xdg-open';const a=process.platform==='win32'?['url.dll,FileProtocolHandler',url]:[url];const p=spawn(cmd,a,{detached:true,stdio:'ignore'});p.on('error',()=>{});p.unref()}catch{}}
async function call(base,path,{token,body,method}={}){let r;try{r=await fetch(base+path,{method:method||(body?'POST':'GET'),redirect:'error',signal:AbortSignal.timeout(65000),headers:{accept:'application/json',...(body?{'content-type':'application/json'}:{}),...(token?{authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})})}catch{throw Error('Could not reach OXINT. Check your connection and site URL.')};let data;try{data=await r.json()}catch{throw Error('Could not read the OXINT response.')};if(!r.ok)throw Error(data.error||'OXINT could not complete the request.');return data}
async function entry(base){try{const {Entry}=await import('@napi-rs/keyring');return new Entry('oxint-cli:'+base,'session',{linux:{store:'secret-service'}})}catch{throw Error('A secure system credential store is unavailable. Set up your OS keyring and try again; no session was saved.')}}
async function readPasscode(){if(!process.stdin.isTTY)throw Error('Login requires an interactive terminal.');return new Promise((resolve,reject)=>{process.stdout.write('Paste your account passcode: ');let value='';process.stdin.setRawMode(true);process.stdin.resume();function end(){process.stdin.setRawMode(false);process.stdin.pause();process.stdin.removeListener('data',onData);process.stdout.write('\n')}function onData(buf){for(const c of buf.toString('utf8')){if(c==='\u0003'){end();return reject(Error('Login cancelled.'))}if(c==='\r'||c==='\n'){end();return resolve(value.trim())}if(c==='\u007f'||c==='\b')value=value.slice(0,-1);else if(c>=' ')value+=c;}}process.stdin.on('data',onData)})}
try{
 const base=site();
 if(command==='get-key'){const url=base+'/api-access';console.log('Open API-key plans:',url);open(url);process.exit(0)}
 if(!['login','status','logout','search'].includes(command))throw Error('Unknown command. Run oxint --help.');
 const vault=await entry(base);
 if(command==='login'){
  const url=base+'/cli-login';console.log('Open this page to create an account or sign in:',url);open(url);const code=await readPasscode();if(!code)throw Error('No passcode entered.');const result=await call(base,'/api/cli',{body:{passcode:code}});
  try{vault.setPassword(result.session);if(vault.getPassword()!==result.session)throw Error()}catch{try{await call(base,'/api/cli',{method:'DELETE',token:result.session})}catch{}throw Error('Could not save your session securely. Configure your system credential store and try again.')}
  console.log(`Signed in. ${result.dailyFreeRemaining} of ${result.dailyFreeEffectiveLimit} free lookups remain today (UTC).`);
 }else{
  let token;try{token=vault.getPassword()}catch{throw Error('Could not access your secure credential store.')};if(!token)throw Error('Not signed in. Run oxint login.');
  if(command==='logout'){let warning=false;try{await call(base,'/api/cli',{token,method:'DELETE'})}catch{warning=true}try{vault.deletePassword()}catch{throw Error('Could not remove the local session from your credential store.')}console.log('Local session removed.'+(warning?' Revoke the remote session from your OXINT account.':' Signed out.'))}
  else if(command==='status'){const d=await call(base,'/api/cli',{token});console.log(`Signed in as ${d.fullName||d.clientId}.\nFree lookups: ${d.dailyFreeRemaining} of ${d.dailyFreeEffectiveLimit} remaining. Resets at midnight UTC.`)}
  else{const query=args.join(' ').trim();if(!query)throw Error('Enter a search query. Run oxint search --help.');const d=await call(base,'/api/cli/search',{token,body:{query}});if(!Object.hasOwn(d,'oxintAttribution'))d.oxintAttribution=attribution;console.log(JSON.stringify(d,null,2));if(d.dailyFreeRemaining!=null)console.error(`Free lookups remaining today: ${d.dailyFreeRemaining} (UTC).`)}
 }
}catch(e){console.error('OXINT:',e.message||'Request failed.');process.exitCode=1}
