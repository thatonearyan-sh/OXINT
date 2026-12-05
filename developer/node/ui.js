// Supplied OXINT artwork; the animation splits around the I.
export const title=[
 ' ██████╗ ██╗  ██╗██╗███╗   ██╗████████╗',
 '██╔═══██╗╚██╗██╔╝██║████╗  ██║╚══██╔══╝',
 '██║   ██║ ╚███╔╝ ██║██╔██╗ ██║   ██║   ',
 '██║   ██║ ██╔██╗ ██║██║╚██╗██║   ██║   ',
 '╚██████╔╝██╔╝ ██╗██║██║ ╚████║   ██║   ',
 ' ╚═════╝ ╚═╝  ╚═╝╚═╝╚═╝  ╚═══╝   ╚═╝   '
];
export const art=title.join('\n');
const colors=['\x1b[1;36m','\x1b[96m','\x1b[1;34m','\x1b[94m','\x1b[94m','\x1b[1;34m'],reset='\x1b[0m';
const reveal=0.80,slide=0.54,duration=1.80;
export function titleFrame(elapsed,columns){
 const travel=Math.min(10,Math.max(0,Math.floor((columns-1-title[0].length)/2))),width=title[0].length+2*travel;
 const p=Math.min(1,Math.max(0,(elapsed-reveal)/slide)),gap=Math.round(travel*(1-p*p*(3-2*p))),margin=' '.repeat(travel-gap),space=' '.repeat(gap),center=travel+18;
 return title.map((letters,row)=>{const color=colors[row];let line=margin+[letters.slice(0,17),letters.slice(17,20),letters.slice(20)].join(space)+margin;
  if(elapsed<reveal){const cursor=Math.min(width-1,Math.floor(Math.max(0,elapsed)/reveal*width));const visible=Math.max(0,...[9,17,20+travel,30+2*travel,width].filter(edge=>edge<=cursor));line=line.slice(0,visible).padEnd(cursor)+'\x1b[1;37m█'+reset+color+' '.repeat(width-cursor-1)}
  else if(elapsed>=reveal+slide&&elapsed<duration){const radius=Math.floor((elapsed-reveal-slide)/(duration-reveal-slide)*(title[0].length-17+7));line=[...line].map((ch,col)=>{const behind=radius-row*0.6-Math.abs(col-center);return behind>=0&&behind<1.3?'\x1b[1;37m'+ch+reset+color:behind>=1.3&&behind<4?'\x1b[96m'+ch+reset+color:ch}).join('')}
  return color+line+reset;
 });
}
export async function showTitle(){
 const columns=process.stdout.columns||80,rows=process.stdout.rows||24;
 if(columns<=title[0].length){console.log('OXINT');return}
 if(!supportsColor()||process.env.OXINT_NO_ANIMATION==='1'||rows<10){console.log(paint(art,'1;36'));return}
 // Reserve our six lines; don't clear the screen, switch buffers or hide the cursor.
 process.stdout.write('\n'.repeat(title.length));const started=performance.now();
 while(true){const elapsed=Math.min(duration,(performance.now()-started)/1000);process.stdout.write('\x1b[6A'+titleFrame(elapsed,columns).map(row=>'\r\x1b[2K'+row+'\n').join(''));if(elapsed>=duration)break;await new Promise(resolve=>setTimeout(resolve,1000/60));}
}
export function supportsColor(){return Boolean(process.stdout.isTTY&&!('NO_COLOR' in process.env)&&process.env.TERM!=='dumb')}
export function paint(value,code){return supportsColor()?`\x1b[${code}m${value}\x1b[0m`:value}
export function creatorLink(){const u='https://t.me/thatonearyan',term=process.env.TERM_PROGRAM||'';const v=Number(process.env.VTE_VERSION||0);const ok=supportsColor()&&(['iTerm.app','WezTerm','vscode','Hyper'].includes(term)||process.env.WT_SESSION||v>=5000);return ok?`\x1b]8;;${u}\x1b\\t.me/thatonearyan\x1b]8;;\x1b\\`:u}
export function clean(value,limit=180){let s=String(value??'').replace(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g,'').replace(/[\p{C}]/gu,' ');return s.length>limit?s.slice(0,limit-1)+'…':s}
export function renderSearch(data){
 const lines=[paint('SEARCH SUMMARY','1;36')];const results=Array.isArray(data.results)?data.results:[];
 for(const item of results){if(!item||typeof item!=='object')continue;lines.push(`  Query        ${clean(item.query)}`,`  Results      ${clean(item.totalResults??0)}`,`  Databases    ${clean(item.totalDatabases??0)}`,`  Cached       ${item.cached?'Yes':'No'}`);
  for(const db of Array.isArray(item.databases)?item.databases:[]){if(!db||typeof db!=='object')continue;lines.push(`\n  ${paint(clean(db.database||'Database'),'1')}`);const records=Array.isArray(db.records)?db.records:[];
   for(const [i,r] of records.slice(0,3).entries()){lines.push(`    Record ${i+1}`);if(!r||typeof r!=='object'||Array.isArray(r))continue;for(const [key,val] of Object.entries(r)){const v=/pass|token|secret|cookie|api.?key|session/i.test(key)?'[redacted]':(val!==null&&typeof val==='object'?'[nested data omitted]':clean(val));lines.push(`      ${clean(key,40)}: ${v}`)}}
   if(records.length>3)lines.push(`    ... ${records.length-3} more records not shown`);
  }
 }
 if(!results.length)lines.push('  No results returned.');
 if(data.dailyFreeRemaining!=null)lines.push(`\n  Daily free searches remaining: ${clean(data.dailyFreeRemaining)} (resets midnight UTC)`);
 lines.push('  Summary omits some data and redacts some sensitive fields; review before sharing. JSON contains full data.');return lines.join('\n');
}
