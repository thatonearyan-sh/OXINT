// Encrypted, device-local CLI lookup history; interoperable with the Python CLI.
import {createHash,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {mkdirSync,chmodSync,lstatSync,readdirSync,readFileSync,writeFileSync,openSync,closeSync,fsyncSync,unlinkSync,rmdirSync,renameSync,constants} from 'node:fs';
const wait=ms=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);
function location(base,account){const name=createHash('sha256').update(base+'\0'+account).digest('hex');return {name,dir:join(process.env.XDG_DATA_HOME||join(homedir(),'.local','share'),'oxint','history',name)}}
async function key(base,account,create=false){
 const {name,dir}=location(base,account);mkdirSync(dir,{recursive:true,mode:0o700});if(lstatSync(dir).isSymbolicLink())throw Error('Local history folder is unsafe.');if(process.platform!=='win32')chmodSync(dir,0o700);
 const {Entry}=await import('@napi-rs/keyring');const vault=new Entry('oxint-cli-history:'+name,'key',{linux:{store:'secret-service'}});let value=vault.getPassword();
 if(!value&&create){const lock=join(dir,'.key-lock');let locked=false;for(let i=0;i<200;i++){try{mkdirSync(lock,{mode:0o700});locked=true;break}catch(e){if(e.code!=='EEXIST')throw e;wait(25)}}if(!locked)throw Error('Local history key is busy; try again.');try{value=vault.getPassword();if(!value){if(readdirSync(dir).some(x=>x.endsWith('.json')))throw Error('Local history encryption key is missing.');value=randomBytes(32).toString('base64');vault.setPassword(value);if(vault.getPassword()!==value)throw Error('Could not securely save the history key.')}}finally{rmdirSync(lock)}}
 if(!value){if(readdirSync(dir).some(x=>x.endsWith('.json')))throw Error('Local history encryption key is missing.');return {dir,key:null}}
 const raw=Buffer.from(value,'base64');if(raw.length!==32)throw Error('Invalid local history key.');return {dir,key:raw};
}
export async function save(base,account,query,result,startedAt=null){
 const {dir,key:k}=await key(base,account,true),nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',k,nonce);
 const text=JSON.stringify({time:startedAt||new Date().toISOString(),query,result});const data=Buffer.concat([cipher.update(text,'utf8'),cipher.final(),cipher.getAuthTag()]);
 const box=JSON.stringify({v:1,nonce:nonce.toString('base64'),data:data.toString('base64')});const name=randomBytes(16).toString('hex'),path=join(dir,name+'.json'),temp=join(dir,'.'+name+'.tmp');
 const fd=openSync(temp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|(constants.O_NOFOLLOW||0),0o600);try{try{writeFileSync(fd,box);fsyncSync(fd)}finally{closeSync(fd)}renameSync(temp,path);if(process.platform!=='win32'){const d=openSync(dir,constants.O_RDONLY);try{fsyncSync(d)}finally{closeSync(d)}}}finally{try{unlinkSync(temp)}catch(e){if(e.code!=='ENOENT')throw e}}
}
export async function entries(base,account){
 const {dir,key:k}=await key(base,account);if(!k)return [];const rows=[];
 for(const name of readdirSync(dir).filter(n=>/^[0-9a-f]{32}\.json$/.test(n))){const path=join(dir,name);if(lstatSync(path).isSymbolicLink())continue;try{const box=JSON.parse(readFileSync(path,'utf8'));if(box.v!==1)throw Error();const data=Buffer.from(box.data,'base64'),dec=createDecipheriv('aes-256-gcm',k,Buffer.from(box.nonce,'base64'));dec.setAuthTag(data.subarray(-16));const row=JSON.parse(Buffer.concat([dec.update(data.subarray(0,-16)),dec.final()]).toString());row._file=name;rows.push(row)}catch{throw Error('Could not decrypt a local history entry; it was not deleted.')}}return rows.sort((a,b)=>b.time.localeCompare(a.time));
}
export function remove(base,account,name){if(!/^[0-9a-f]{32}\.json$/.test(name))throw Error('Invalid history entry.');unlinkSync(join(location(base,account).dir,name))}
