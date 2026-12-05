// Full-screen workspace. The terminal is restored before any command runs.
import { title, creatorLink, supportsColor, clean } from './ui.js';
import { StringDecoder } from 'node:string_decoder';
const colors=['\x1b[1;36m','\x1b[96m','\x1b[1;34m','\x1b[94m','\x1b[94m','\x1b[1;34m'];
const reset='\x1b[0m',cyan='\x1b[36m',green='\x1b[1;32m',white='\x1b[1;37m';
const aryan=[
 ' █████╗ ██████╗ ██╗   ██╗ █████╗ ███╗   ██╗',
 '██╔══██╗██╔══██╗╚██╗ ██╔╝██╔══██╗████╗  ██║',
 '███████║██████╔╝ ╚████╔╝ ███████║██╔██╗ ██║',
 '██╔══██║██╔══██╗  ╚██╔╝  ██╔══██║██╔██╗ ██║',
 '██║  ██║██║  ██║   ██║   ██║  ██║██║ ╚████║',
 '╚═╝  ╚═╝╚═╝  ╚═╝   ╚═╝  ╚═╝  ╚═╝╚═╝  ╚═══╝'
];
const by=['','','█    ▄  ▄','█▀▀▄ ▀▄▄█','▀▀▀  ▄▄▄▀',''];
const oxintBy=title.map((row,i)=>row+'  '+by[i].padEnd(9));
export const menu=[['1','Lookup'],['2','Account'],['3','Usage & wallet'],['4','API workspace'],['5','Diagnostics'],['6','Help'],['7','Update'],['8','Log out'],['9','Sign in'],['a','Tools'],['b','History'],['0','Exit']];
const glyphs=[...'ｦｱｳｴｵｶｷｹｺｻｼｽｾｿﾀﾂﾃﾅﾆﾇﾈﾊﾋﾎﾏﾐﾑﾒﾓﾔﾕﾗﾘﾜ0123456789ABCDEF$#@%&*<>'];
const enter=.95,hold=1,leave=1.15,oxintTime=enter+hold+leave+.15,aryanTime=7;
const dim=()=>({columns:process.stdout.columns||80,rows:process.stdout.rows||24});
export function workspaceAvailable(){const {columns,rows}=dim();return Boolean(process.stdin.isTTY&&supportsColor()&&typeof process.stdin.setRawMode==='function'&&columns>=69&&rows>=23)}
export function headerRows(elapsed,columns,animated=true){
 let phase=animated?(elapsed+enter)%(oxintTime+aryanTime):enter;
 if(phase<oxintTime){const width=oxintBy[0].length,center=Math.floor((columns-width)/2);let offset;
  if(phase<enter)offset=center-Math.round((width+center)*(1-phase/enter)**2);
  else if(phase<enter+hold)offset=center;
  else offset=center+Math.round((columns-center)*Math.min(1,(phase-enter-hold)/leave)**1.5);
  return oxintBy.map((letters,i)=>colors[i]+(' '.repeat(Math.max(0,offset))+letters.slice(Math.max(0,-offset))).slice(0,columns).padEnd(columns)+reset);
 }
 phase-=oxintTime;const width=aryan[0].length,margin=Math.max(0,Math.floor((columns-width)/2));
 return aryan.map((letters,i)=>{letters=letters.padEnd(width);let line;const color=colors[i];
  if(phase<3){const edge=Math.min(width-1,Math.floor(phase/3*width));line=color+letters.slice(0,edge)+white+'█'+' '.repeat(width-edge-1)}
  else if(phase<4.5){const wave=Math.floor((phase-3)/1.5*width),lo=Math.max(0,wave-2),hi=Math.min(width,wave+3);line=color+letters.slice(0,lo)+white+letters.slice(lo,hi)+reset+color+letters.slice(hi)}
  else if(phase<6.2)line=color+letters;
  else {const edge=Math.min(width-1,Math.floor((phase-6.2)/.8*width));line=' '.repeat(edge)+white+'█'+reset+color+letters.slice(edge+1)}
  return ' '.repeat(margin)+line+reset+' '.repeat(Math.max(0,columns-width-margin));
 });
}
const randint=(a,b)=>a+Math.floor(Math.random()*(b-a+1));
class MatrixRain{
 constructor(width,height){this.width=width;this.height=height;this.drops=Array.from({length:Math.floor(width/2)},()=>randint(-height,0));this.speeds=this.drops.map(()=>.6+Math.random()*.8);this.accum=this.drops.map(()=>0);this.lengths=this.drops.map(()=>randint(5,11));this.chars=this.drops.map(()=>Array.from({length:height},()=>glyphs[randint(0,glyphs.length-1)]));}
 advance(){for(let col=0;col<this.drops.length;col++){this.accum[col]+=this.speeds[col];const steps=Math.floor(this.accum[col]);if(steps){this.accum[col]-=steps;this.drops[col]+=steps;for(let row=0;row<this.height;row++)if(Math.random()<.1)this.chars[col][row]=glyphs[randint(0,glyphs.length-1)];}if(this.drops[col]-this.lengths[col]>this.height){this.drops[col]=randint(-4,0);this.lengths[col]=randint(5,11);this.speeds[col]=.6+Math.random()*.8;}}}
 row(row){return this.drops.map((head,col)=>{const d=head-row,c=d===0?white:d>0&&d<3?'\x1b[1;92m':d>=3&&d<7?'\x1b[32m':d>=7&&d<this.lengths[col]?'\x1b[2;32m':null;return c?c+this.chars[col][row]+reset+' ':'  '}).join('')+' '.repeat(this.width%2)}
}
export function menuBox(rain,selected){
 const left=44,right=rain.width+4,inside=left+1+right,lines=['╔'+'═'.repeat(inside)+'╗',...Array(6).fill('║'+' '.repeat(inside)+'║'),'╠'+'═'.repeat(inside)+'╣','║'+' '.repeat(inside)+'║','╠'+'═'.repeat(left)+'╦'+'═'.repeat(right)+'╣'];
 const first=Math.floor((rain.height+2-menu.length)/2);
 for(let i=0;i<rain.height+2;i++){let item=' '.repeat(left);const index=i-first;if(index>=0&&index<menu.length){const [key,label]=menu[index],text=`[${key}] ${label}`,style=key===selected?'\x1b[7;36m':green;item='  '+style+text+reset+' '.repeat(left-2-text.length)}
  const panel=i===0?green+'╔══ '+white+'MATRIX STREAM'+green+' '+'═'.repeat(rain.width-17)+'╗':i===rain.height+1?green+'╚'+'═'.repeat(rain.width)+'╝':green+'║'+reset+' '.repeat(rain.width)+green+'║';
  lines.push('║'+item+cyan+'║ '+panel+reset+cyan+' ║');
 }
 lines.push('╚'+'═'.repeat(left)+'╩'+'═'.repeat(right)+'╝');return lines.map((line,i)=>`\x1b[${i+1};2H${cyan}${line}${reset}`).join('');
}
export function selectAction(previous=''){
 return new Promise((resolve,reject)=>{
  const input=process.stdin,oldRaw=Boolean(input.isRaw),animated=process.env.OXINT_NO_ANIMATION!=='1';let selected=/^[1-9ab]$/.test(previous)?previous:'',size='',rain,redraw=true,lastHeader='',nextRain=0,pending='',timer,done=false;const start=performance.now();
  function finish(value,error){if(done)return;done=true;clearInterval(timer);input.off('data',onData);input.off('end',onEnd);for(const sig of ['SIGINT','SIGTERM','SIGHUP'])process.off(sig,onSignal);try{input.setRawMode(oldRaw);input.pause()}catch{}try{process.stdout.write(reset+'\x1b[?25h'+(/^[1-9ab]$/.test(value||'')&&!error?'':'\x1b[?1049l'))}catch{}if(error)reject(error);else resolve(value)}
  function onSignal(){finish(null)}function onEnd(){finish(null)}
  function onData(chunk){pending+=chunk.toString('utf8');while(pending&&!done){
   if(pending[0]==='\x1b'){if(pending==='\x1b'||pending==='\x1b[')break;if(pending.startsWith('\x1b[A')||pending.startsWith('\x1b[B')){const delta=pending[2]==='A'?-1:1;pending=pending.slice(3);let index=menu.findIndex(([k])=>k===selected);if(index<0)index=delta===1?-1:0;selected=menu[(index+delta+menu.length)%menu.length][0];redraw=true;continue}pending=pending.slice(1);continue}
   const key=pending[0];pending=pending.slice(1);if(['\x03','\x04','\x1a','q','Q','0'].includes(key))return finish(null);
   if(key==='\r'||key==='\n'){if(selected==='0')return finish(null);if(selected)return finish(selected)}else if(/^[1-9ab]$/i.test(key)){selected=key.toLowerCase();redraw=true}
  }}
  function draw(){try{
   const {columns,rows}=dim(),now=performance.now(),nextSize=columns+'x'+rows;
   if(nextSize!==size){size=nextSize;if(columns<69||rows<23)return finish('fallback');rain=new MatrixRain(Math.min(36,columns-52),Math.min(13,rows-13));if(!animated)for(let i=0;i<8;i++)rain.advance();process.stdout.write('\x1b[2J\x1b[H');redraw=true;lastHeader='';nextRain=now}
   let out='';if(redraw){out+=menuBox(rain,selected);const column=3+Math.max(0,Math.floor((49+rain.width-'t.me/thatonearyan'.length)/2));out+=`\x1b[9;${column}H\x1b[4;36m${creatorLink()}${reset}`;out+=`\x1b[1;4H${cyan} ↑/↓ or 1–9 / a / b: select   Enter: open   0: exit ${reset}`}
   const frame=headerRows((now-start)/1000,49+rain.width,animated).map((line,i)=>`\x1b[${i+2};3H${line}`).join('');
   if(redraw||(animated&&frame!==lastHeader)){out+=frame;lastHeader=frame}
   if(redraw||(animated&&now>=nextRain)){if(animated&&now>=nextRain){rain.advance();nextRain=now+65}for(let i=0;i<rain.height;i++)out+=`\x1b[${12+i};50H${rain.row(i)}`}
   redraw=false;if(out)process.stdout.write(out);
  }catch(e){finish(null,e)}}
  try{input.setRawMode(true);input.on('data',onData);input.on('end',onEnd);for(const sig of ['SIGINT','SIGTERM','SIGHUP'])process.on(sig,onSignal);process.stdout.write('\x1b[?1049h\x1b[?25l');input.resume();draw();if(!done)timer=setInterval(draw,animated?33:200)}catch(e){finish(null,e)}
 });
}


export function closeScreen(){try{process.stdout.write(reset+'\x1b[?25h\x1b[?1049l')}catch{}}
export function drawPanel(titleText,body,footer='Esc: back',position=null,total=null){
 const {columns,rows}=dim();if(columns<45||rows<16)return false;
 const width=columns-2,inner=width-2,cap=v=>clean(v,100000).slice(0,inner-2).padEnd(inner-2);
 const heading=(' OXINT  /  '+clean(titleText,36).toUpperCase()+' ').slice(0,inner);
 const lines=[cyan+'╔'+heading+'═'.repeat(inner-heading.length)+'╗'+reset];
 for(const line of headerRows(0,inner-2,false))lines.push(cyan+'║ '+reset+line+cyan+' ║'+reset);
 const link=creatorLink(),label=link==='https://t.me/thatonearyan'?link:'t.me/thatonearyan',left=Math.max(0,Math.floor((inner-label.length)/2));
 lines.push(cyan+'║'+' '.repeat(left)+'\x1b[4;36m'+link+reset+' '.repeat(inner-left-label.length)+cyan+'║'+reset);
 lines.push(cyan+'╠'+'═'.repeat(inner)+'╣'+reset);
 for(let i=0;i<rows-11;i++)lines.push(cyan+'║ '+reset+cap(body[i]||'')+cyan+' ║'+reset);
 let foot=(' '+clean(footer,inner)+(position!==null&&total?'  '+position+'/'+total:'')+' ').slice(0,inner);lines.push(cyan+'╚'+foot+'═'.repeat(inner-foot.length)+'╝'+reset);
 process.stdout.write(lines.map((line,i)=>`\x1b[${i+1};1H\x1b[2K${line}`).join('')+`\x1b[${rows};1H\x1b[2K`);return true;
}
function rawWidget(start){
 return new Promise((resolve,reject)=>{
  const input=process.stdin,oldRaw=Boolean(input.isRaw);let done=false,timer;const decoder=new StringDecoder('utf8');let onText=()=>{},onResize=()=>{},onDispose=()=>{};
  function finish(value,error){if(done)return;done=true;clearInterval(timer);try{onDispose()}catch{}input.off('data',onData);input.off('end',onEnd);for(const sig of ['SIGINT','SIGTERM','SIGHUP'])process.off(sig,onSignal);try{input.setRawMode(oldRaw);input.pause()}catch{}try{process.stdout.write('\x1b[?25h')}catch{}if(error)reject(error);else resolve(value)}
  function onData(chunk){try{onText(decoder.write(chunk))}catch(e){finish(null,e)}}function onEnd(){finish(null)}function onSignal(){finish(null)}
  try{input.setRawMode(true);input.on('data',onData);input.on('end',onEnd);for(const sig of ['SIGINT','SIGTERM','SIGHUP'])process.on(sig,onSignal);process.stdout.write('\x1b[?25l');input.resume();({onText,onResize,onDispose=()=>{}}=start(finish));if(!done)timer=setInterval(()=>{try{onResize()}catch(e){finish(null,e)}},200)}catch(e){finish(null,e)}
 });
}
export function field(titleText,description,label,{hidden=false}={}){
 return rawWidget(finish=>{let text='',size='';
  function render(){const {columns,rows}=dim(),shown=(hidden?'•'.repeat([...text].length):text).slice(-Math.max(1,columns-8));size=columns+'x'+rows;if(!drawPanel(titleText,[...description,'',label,'> '+shown],'Enter: continue   Esc: back'))finish(null)}
  render();return {onText(chunk){for(const key of chunk){if(['\x03','\x04','\x1a','\x1b'].includes(key))return finish(null);if(key==='\r'||key==='\n')return finish(text);if(key==='\x7f'||key==='\b')text=[...text].slice(0,-1).join('');else if(!/\p{C}/u.test(key)&&[...text].length<2048)text+=key}render()},onResize(){const d=dim();if(d.columns+'x'+d.rows!==size)render()}};
 });
}
export function showOutput(titleText,text){
 return rawWidget(finish=>{let offset=0,size='',pending='',escapeTimer=null;const raw=String(text).split(/\r?\n/);
  function render(){const {columns,rows}=dim();size=columns+'x'+rows;const width=Math.max(1,columns-6),height=rows-11;if(columns<45||rows<16)return finish(null);let lines=[];
   for(const row of raw.slice(0,5000)){const safe=clean(row,100000);if(!safe)lines.push('');else for(let i=0;i<safe.length;i+=width)lines.push(safe.slice(i,i+width));if(lines.length>=10000)break}
   if(raw.length>5000||lines.length>=10000)lines=[...lines.slice(0,9999),'... output truncated on screen; use the command line for full JSON.'];offset=Math.max(0,Math.min(offset,Math.max(0,lines.length-height)));drawPanel(titleText,lines.slice(offset,offset+height),'↑/↓: scroll   Enter / q: back',offset+1,lines.length);
  }
  render();return {onText(chunk){pending+=chunk;while(pending){if(pending[0]==='\x1b'){if(pending==='\x1b'||pending==='\x1b['){clearTimeout(escapeTimer);escapeTimer=setTimeout(()=>finish(null),60);return}clearTimeout(escapeTimer);if(pending.startsWith('\x1b[A')){offset=Math.max(0,offset-1);pending=pending.slice(3);continue}if(pending.startsWith('\x1b[B')){offset++;pending=pending.slice(3);continue}return finish(null)}const key=pending[0];pending=pending.slice(1);if(['\r','\n','q','Q','\x03','\x04'].includes(key))return finish(null);if(key==='j')offset++;if(key==='k')offset=Math.max(0,offset-1)}render()},onResize(){const d=dim();if(d.columns+'x'+d.rows!==size)render()},onDispose(){clearTimeout(escapeTimer)}};
 });
}
