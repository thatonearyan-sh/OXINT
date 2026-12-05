import { createInterface } from 'node:readline/promises';
const REGISTRY = 'https://registry.npmjs.org/@thatonearyan%2foxint/latest';
const MAX_BYTES = 2 * 1024 * 1024;
export function versionTuple(value){
 if(typeof value!=='string'||!/^[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}$/.test(value))throw Error('Unsupported version');
 return value.split('.').map(Number);
}
export function isNewer(current,candidate){const a=versionTuple(current),b=versionTuple(candidate);for(let i=0;i<3;i++){if(b[i]!==a[i])return b[i]>a[i]}return false}
export async function latestRelease(){
 const r=await fetch(REGISTRY,{headers:{accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(3000)});
 if(!r.ok||!r.body)throw Error('Registry unavailable');
 const chunks=[];let size=0;
 for await(const chunk of r.body){size+=chunk.length;if(size>MAX_BYTES)throw Error('Registry response too large');chunks.push(chunk)}
 const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));versionTuple(data.version);return data.version;
}
async function prompt(){
 const rl=createInterface({input:process.stdin,output:process.stdout,terminal:true});
 return new Promise(resolve=>{
  let done=false;const finish=value=>{if(done)return;done=true;rl.close();resolve(value)};
  rl.on('close',()=>finish(null));rl.on('SIGINT',()=>finish(null));
  rl.question('Update now? [y/N] ').then(finish,()=>finish(null));
 });
}
export async function offerUpdate({current,interactive,check=latestRelease,ask=prompt,performUpdate,print=console.log}){
 if(!interactive||process.env.OXINT_NO_UPDATE_CHECK==='1')return;
 let latest,newer;
 try{latest=await check();newer=isNewer(current,latest)}catch{print('\nCould not check for updates. You can run oxint update later.');return}
 if(!newer){print(`\nOXINT ${current} is up to date.`);return}
 print(`\nOXINT ${latest} is available (installed: ${current}).`);
 const answer=await ask();
 if(!answer||!['y','yes'].includes(answer.trim().toLowerCase())){print('Update skipped. Run oxint update whenever you are ready.');return}
 await performUpdate();
}
