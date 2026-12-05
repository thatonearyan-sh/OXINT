// Non-secret, device-local CLI display preferences.
import { mkdirSync, readFileSync, openSync, writeFileSync, closeSync, renameSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
const path=()=>join(process.env.XDG_CONFIG_HOME||(process.platform==='win32'?process.env.APPDATA||join(homedir(),'AppData','Roaming'):join(homedir(),'.config')),'oxint','preferences.json');
export function getFormat(){try{const value=JSON.parse(readFileSync(path(),'utf8')).format;return ['json','hrs'].includes(value)?value:null}catch{return null}}
export function setFormat(value){if(![null,'json','hrs'].includes(value))throw Error('Invalid output format');const file=path();mkdirSync(join(file,'..'),{recursive:true,mode:0o700});const tmp=file+'.'+process.pid+'.tmp';let fd;try{fd=openSync(tmp,'wx',0o600);writeFileSync(fd,JSON.stringify({format:value}));closeSync(fd);fd=null;renameSync(tmp,file)}finally{if(fd!=null)closeSync(fd);try{unlinkSync(tmp)}catch{}}}
