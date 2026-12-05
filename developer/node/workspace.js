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
const hold=1,aryanTime=7,slideSpeed=24;
const dim=()=>({columns:process.stdout.columns||80,rows:process.stdout.rows||24});
export function workspaceAvailable(){const {columns,rows}=dim();return Boolean(process.stdin.isTTY&&supportsColor()&&typeof process.stdin.setRawMode==='function'&&columns>=69&&rows>=23)}
export function headerRows(elapsed,columns,animated=true){
 const width=oxintBy[0].length,center=Math.floor((columns-width)/2);
 const enter=(width+center)/slideSpeed,leave=(columns-center)/slideSpeed,oxintTime=enter+hold+leave+.15;
 let phase=animated?(elapsed+enter)%(oxintTime+aryanTime):enter;
 if(phase<oxintTime){let offset;
  if(phase<enter)offset=center-Math.round((enter-phase)*slideSpeed);
  else if(phase<enter+hold)offset=center;
  else offset=center+Math.round(Math.min(leave,phase-enter-hold)*slideSpeed);
  return oxintBy.map((letters,i)=>colors[i]+(' '.repeat(Math.max(0,offset))+letters.slice(Math.max(0,-offset))).slice(0,columns).padEnd(columns)+reset);
 }
 phase-=oxintTime;const aryanWidth=aryan[0].length,margin=Math.max(0,Math.floor((columns-aryanWidth)/2));
 return aryan.map((letters,i)=>{letters=letters.padEnd(aryanWidth);let line;const color=colors[i];
  if(phase<3){const edge=Math.min(aryanWidth-1,Math.floor(phase/3*aryanWidth));line=color+letters.slice(0,edge)+white+'█'+' '.repeat(aryanWidth-edge-1)}
  else if(phase<4.5){const wave=Math.floor((phase-3)/1.5*aryanWidth),lo=Math.max(0,wave-2),hi=Math.min(aryanWidth,wave+3);line=color+letters.slice(0,lo)+white+letters.slice(lo,hi)+reset+color+letters.slice(hi)}
  else if(phase<6.2)line=color+letters;
  else {const edge=Math.min(aryanWidth-1,Math.floor((phase-6.2)/.8*aryanWidth));line=' '.repeat(edge)+white+'█'+reset+color+letters.slice(edge+1)}
  return ' '.repeat(margin)+line+reset+' '.repeat(Math.max(0,columns-aryanWidth-margin));
 });
}
const randint=(a,b)=>a+Math.floor(Math.random()*(b-a+1));
class MatrixRain{
 constructor(width,height){this.width=width;this.height=height;this.drops=Array.from({length:Math.floor(width/2)},()=>randint(-height,0));this.speeds=this.drops.map(()=>.6+Math.random()*.8);this.accum=this.drops.map(()=>0);this.lengths=this.drops.map(()=>randint(5,11));this.chars=this.drops.map(()=>Array.from({length:height},()=>glyphs[randint(0,glyphs.length-1)]));}
 advance(){for(let col=0;col<this.drops.length;col++){this.accum[col]+=this.speeds[col];const steps=Math.floor(this.accum[col]);if(steps){this.accum[col]-=steps;this.drops[col]+=steps;for(let row=0;row<this.height;row++)if(Math.random()<.1)this.chars[col][row]=glyphs[randint(0,glyphs.length-1)];}if(this.drops[col]-this.lengths[col]>this.height){this.drops[col]=randint(-4,0);this.lengths[col]=randint(5,11);this.speeds[col]=.6+Math.random()*.8;}}}
 row(row){return this.drops.map((head,col)=>{const d=head-row,c=d===0?white:d>0&&d<3?'\x1b[1;92m':d>=3&&d<7?'\x1b[32m':d>=7&&d<this.lengths[col]?'\x1b[2;32m':null;return c?c+this.chars[col][row]+reset+' ':'  '}).join('')+' '.repeat(this.width%2)}
}
export function menuBox(rain,selected,items=menu){
 const left=44,right=rain.width+4,inside=left+1+right,lines=['╔'+'═'.repeat(inside)+'╗',...Array(6).fill('║'+' '.repeat(inside)+'║'),'╠'+'═'.repeat(inside)+'╣','║'+' '.repeat(inside)+'║','╠'+'═'.repeat(left)+'╦'+'═'.repeat(right)+'╣'];
 const first=Math.floor((rain.height+2-items.length)/2);
 for(let i=0;i<rain.height+2;i++){let item=' '.repeat(left);const index=i-first;if(index>=0&&index<items.length){const [key,label]=items[index],text=`[${key}] ${label}`,style=key===selected?'\x1b[7;36m':green;item='  '+style+text+reset+' '.repeat(left-2-text.length)}
  const panel=i===0?green+'╔══ '+white+'MATRIX STREAM'+green+' '+'═'.repeat(rain.width-17)+'╗':i===rain.height+1?green+'╚'+'═'.repeat(rain.width)+'╝':green+'║'+reset+' '.repeat(rain.width)+green+'║';
  lines.push('║'+item+cyan+'║ '+panel+reset+cyan+' ║');
 }
 lines.push('╚'+'═'.repeat(left)+'╩'+'═'.repeat(right)+'╝');return lines.map((line,i)=>`\x1b[${i+1};2H${cyan}${line}${reset}`).join('');
}
export function selectAction(previous='',items=menu){
 panelCache=null;
 return new Promise((resolve,reject)=>{
  const input=process.stdin,oldRaw=Boolean(input.isRaw),animated=process.env.OXINT_NO_ANIMATION!=='1';let selected=items.some(([k])=>k===previous)?previous:(items.length===1?items[0][0]:''),size='',rain,redraw=true,lastHeader='',nextRain=0,pending='',timer,done=false;const start=performance.now();
  function finish(value,error){if(done)return;done=true;clearInterval(timer);input.off('data',onData);input.off('end',onEnd);for(const sig of ['SIGINT','SIGTERM','SIGHUP'])process.off(sig,onSignal);try{input.setRawMode(oldRaw);input.pause()}catch{}try{process.stdout.write(reset+'\x1b[?25h'+(items.some(([k])=>k===value)&&!error?'':'\x1b[?1049l'))}catch{}if(error)reject(error);else resolve(value)}
  function onSignal(){finish(null)}function onEnd(){finish(null)}
  function onData(chunk){pending+=chunk.toString('utf8');while(pending&&!done){
   if(pending[0]==='\x1b'){if(pending==='\x1b'||pending==='\x1b[')break;if(pending.startsWith('\x1b[A')||pending.startsWith('\x1b[B')){const delta=pending[2]==='A'?-1:1;pending=pending.slice(3);let index=items.findIndex(([k])=>k===selected);if(index<0)index=delta===1?-1:0;selected=items[(index+delta+items.length)%items.length][0];redraw=true;continue}pending=pending.slice(1);continue}
   const key=pending[0];pending=pending.slice(1);if(['\x03','\x04','\x1a','q','Q','0'].includes(key))return finish(null);
   if(key==='\r'||key==='\n'){if(selected==='0')return finish(null);if(selected)return finish(selected)}else if(items.some(([k])=>k===key.toLowerCase())){selected=key.toLowerCase();redraw=true}
  }}
  function draw(){try{
   const {columns,rows}=dim(),now=performance.now(),nextSize=columns+'x'+rows;
   if(nextSize!==size){size=nextSize;if(columns<69||rows<23)return finish('fallback');rain=new MatrixRain(Math.min(36,columns-52),Math.min(13,rows-13));if(!animated)for(let i=0;i<8;i++)rain.advance();process.stdout.write('\x1b[2J\x1b[H');redraw=true;lastHeader='';nextRain=now}
   let out='';if(redraw){out+=menuBox(rain,selected,items);const column=3+Math.max(0,Math.floor((49+rain.width-'t.me/thatonearyan'.length)/2));out+=`\x1b[9;${column}H\x1b[4;36m${creatorLink()}${reset}`;out+=`\x1b[1;4H${cyan} ↑/↓ or key: select   Enter: open   Q: exit ${reset}`}
   const frame=headerRows((now-start)/1000,49+rain.width,animated).map((line,i)=>`\x1b[${i+2};3H${line}`).join('');
   if(redraw||(animated&&frame!==lastHeader)){out+=frame;lastHeader=frame}
   if(redraw||(animated&&now>=nextRain)){if(animated&&now>=nextRain){rain.advance();nextRain=now+65}for(let i=0;i<rain.height;i++)out+=`\x1b[${12+i};50H${rain.row(i)}`}
   redraw=false;if(out)process.stdout.write(out);
  }catch(e){finish(null,e)}}
  try{input.setRawMode(true);input.on('data',onData);input.on('end',onEnd);for(const sig of ['SIGINT','SIGTERM','SIGHUP'])process.on(sig,onSignal);process.stdout.write('\x1b[?1049h\x1b[?25l');input.resume();draw();if(!done)timer=setInterval(draw,animated?16:200)}catch(e){finish(null,e)}
 });
}


export function closeScreen(){try{panelCache=null;process.stdout.write(reset+'\x1b[?25h\x1b[?1049l')}catch{}}
function cellWidth(ch){const n=ch.codePointAt(0);if(/\p{Mark}/u.test(ch)||n===0x200d||n===0xfe0f)return 0;return n>=0x1100&&(n<=0x115f||n===0x2329||n===0x232a||(n>=0x2e80&&n<=0xa4cf)||(n>=0xac00&&n<=0xd7a3)||(n>=0xf900&&n<=0xfaff)||(n>=0xfe10&&n<=0xfe6f)||(n>=0xff00&&n<=0xff60)||(n>=0xffe0&&n<=0xffe6)||(n>=0x1f300&&n<=0x1faff)||(n>=0x20000&&n<=0x3fffd))?2:1}
export function fitCells(value,width){const text=clean(value,100000);let result='',used=0;for(const ch of text){const w=cellWidth(ch);if(used+w>width)break;result+=ch;used+=w}return result+' '.repeat(Math.max(0,width-used))}
export function editorLines(text,cursor,width){const marked=text.slice(0,cursor)+'\0'+text.slice(cursor),lines=[];let line='',used=0,cursorLine=0;for(const ch of marked){if(ch==='\n'){lines.push(line);line='';used=0;continue}const w=ch==='\0'?1:cellWidth(ch);if(used+w>width){lines.push(line);line='';used=0}if(ch==='\0'){cursorLine=lines.length;line+='|'}else line+=ch;used+=w}lines.push(line);return {lines,cursorLine}}
// Text layout with a real terminal cursor; cursor is not part of the query or display text.
export function editorLayout(text,cursor,width){const marked=text.slice(0,cursor)+'\0'+text.slice(cursor),lines=[];let line='',used=0,cursorLine=0,cursorColumn=0;for(const ch of marked){if(ch==='\n'){lines.push(line);line='';used=0;continue}if(ch==='\0'){if(used>=width){lines.push(line);line='';used=0}cursorLine=lines.length;cursorColumn=used;continue}const w=cellWidth(ch);if(used+w>width){lines.push(line);line='';used=0}line+=ch;used+=w}lines.push(line);return {lines,cursorLine,cursorColumn}}
const lookupTypes=['Email','Full name','Telephone','Password','Nickname','Passport number','Link','VK ID','IP','Document number','Steam ID','SSN','Taxpayer number','Company name','Facebook ID','Car number','SNILS number','Contact person','VIN','Login','Telegram ID','App name','Domain','Instagram identifier'];
function lookupLines(width){const lines=[];let line='';for(const item of lookupTypes){const next=line?line+' · '+item:item;if(next.length>width&&line){lines.push(line);line=item}else line=next}if(line)lines.push(line);return lines}
let panelCache=null;
export function drawPanel(titleText,body,footer='Esc: back',position=null,total=null){
 const {columns,rows}=dim();if(columns<45||rows<16)return false;
 const width=columns-2,inner=width-2,cap=v=>fitCells(v,inner-2);
 const heading=(' OXINT  /  '+clean(titleText,36).toUpperCase()+' ').slice(0,inner);
 const lines=[cyan+'╔'+heading+'═'.repeat(inner-heading.length)+'╗'+reset];
 for(const line of headerRows(performance.now()/1000,inner-2,process.env.OXINT_NO_ANIMATION!=='1'))lines.push(cyan+'║ '+reset+line+cyan+' ║'+reset);
 const link=creatorLink(),label=link==='https://t.me/thatonearyan'?link:'t.me/thatonearyan',left=Math.max(0,Math.floor((inner-label.length)/2));
 lines.push(cyan+'║'+' '.repeat(left)+'\x1b[4;36m'+link+reset+' '.repeat(inner-left-label.length)+cyan+'║'+reset);
 lines.push(cyan+'╠'+'═'.repeat(inner)+'╣'+reset);
 for(let i=0;i<rows-11;i++)lines.push(cyan+'║ '+reset+cap(body[i]||'')+cyan+' ║'+reset);
 let foot=(' '+clean(footer,inner)+(position!==null&&total?'  '+position+'/'+total:'')+' ').slice(0,inner);lines.push(cyan+'╚'+foot+'═'.repeat(inner-foot.length)+'╝'+reset);
 const key=columns+'x'+rows;const previous=panelCache?.key===key?panelCache.lines:[];const changed=lines.map((line,i)=>line===previous[i]?'':`\x1b[${i+1};1H\x1b[2K${line}`).join('');panelCache={key,lines};if(changed)process.stdout.write('\x1b7'+changed+'\x1b8');return true;
}
function rawWidget(start){
 panelCache=null;
 return new Promise((resolve,reject)=>{
  const input=process.stdin,oldRaw=Boolean(input.isRaw);let done=false,timer;const decoder=new StringDecoder('utf8');let onText=()=>{},onResize=()=>{},onDispose=()=>{};
  function finish(value,error){if(done)return;done=true;clearInterval(timer);try{onDispose()}catch{}input.off('data',onData);input.off('end',onEnd);for(const sig of ['SIGINT','SIGTERM','SIGHUP'])process.off(sig,onSignal);try{input.setRawMode(oldRaw);input.pause()}catch{}try{process.stdout.write('\x1b[?25h')}catch{}if(error)reject(error);else resolve(value)}
  function onData(chunk){try{onText(decoder.write(chunk))}catch(e){finish(null,e)}}function onEnd(){finish(null)}function onSignal(){finish(null)}
  try{input.setRawMode(true);input.on('data',onData);input.on('end',onEnd);for(const sig of ['SIGINT','SIGTERM','SIGHUP'])process.on(sig,onSignal);process.stdout.write('\x1b[?25l');input.resume();({onText,onResize,onDispose=()=>{}}=start(finish));if(!done)timer=setInterval(()=>{try{onResize()}catch(e){finish(null,e)}},process.env.OXINT_NO_ANIMATION==='1'?200:33)}catch(e){finish(null,e)}
 });
}
export function field(titleText,description,label,{hidden=false}={}){
 return rawWidget(finish=>{let text='',size='';
  function render(){const {columns,rows}=dim(),shown=(hidden?'•'.repeat([...text].length):text).slice(-Math.max(1,columns-8));size=columns+'x'+rows;if(!drawPanel(titleText,[...description,'',label,'> '+shown],'Enter: continue   Esc: back'))finish(null)}
  render();return {onText(chunk){for(const key of chunk){if(['\x03','\x04','\x1a','\x1b'].includes(key))return finish(null);if(key==='\r'||key==='\n')return finish(text);if(key==='\x7f'||key==='\b')text=[...text].slice(0,-1).join('');else if(!/\p{C}/u.test(key)&&[...text].length<2048)text+=key}render()},onResize(){const d=dim();if(process.env.OXINT_NO_ANIMATION!=='1'||d.columns+'x'+d.rows!==size)render()}};
 });
}
export function showOutput(titleText,text,{alternateText=null,alternateKey=null}={}){
 return rawWidget(finish=>{let offset=0,size='',pending='',escapeTimer=null;const original=String(text).split(/\r?\n/),alternate=alternateText===null?null:String(alternateText).split(/\r?\n/);let raw=original;
  function render(){const {columns,rows}=dim();size=columns+'x'+rows;const width=Math.max(1,columns-6),height=rows-11;if(columns<45||rows<16)return finish(null);let lines=[];
   for(const row of raw.slice(0,5000)){const safe=clean(row,100000);if(!safe)lines.push('');else for(let i=0;i<safe.length;i+=width)lines.push(safe.slice(i,i+width));if(lines.length>=10000)break}
   if(raw.length>5000||lines.length>=10000)lines=[...lines.slice(0,9999),'... output truncated on screen; use the command line for full JSON.'];offset=Math.max(0,Math.min(offset,Math.max(0,lines.length-height)));drawPanel(titleText,lines.slice(offset,offset+height),'↑/↓: scroll   '+(alternate?String(alternateKey).toUpperCase()+': switch view   ':'')+'Enter / q: back',offset+1,lines.length);
  }
  render();return {onText(chunk){pending+=chunk;while(pending){if(pending[0]==='\x1b'){if(pending==='\x1b'||pending==='\x1b['){clearTimeout(escapeTimer);escapeTimer=setTimeout(()=>finish(null),60);return}clearTimeout(escapeTimer);if(pending.startsWith('\x1b[A')){offset=Math.max(0,offset-1);pending=pending.slice(3);continue}if(pending.startsWith('\x1b[B')){offset++;pending=pending.slice(3);continue}return finish(null)}const key=pending[0];pending=pending.slice(1);if(['\r','\n','q','Q','\x03','\x04'].includes(key))return finish(null);if(alternate&&key.toLowerCase()===String(alternateKey).toLowerCase()){raw=raw===original?alternate:original;offset=0;continue}if(key==='j')offset++;if(key==='k')offset=Math.max(0,offset-1)}render()},onResize(){const d=dim();if(process.env.OXINT_NO_ANIMATION!=='1'||d.columns+'x'+d.rows!==size)render()},onDispose(){clearTimeout(escapeTimer)}};
 });
}

// Shared vertical selector. The first entry stays visible when a searchable list is filtered.
export function choose(titleText,options,{description=[],searchable=false}={}){
 return rawWidget(finish=>{let query='',index=0,pending='',escTimer=null;
  function render(){const {columns,rows}=dim();if(columns<45||rows<16)return finish(null);
   const visible=searchable&&options.length?[options[0],...options.slice(1).filter(([,label])=>label.toLocaleLowerCase().includes(query.toLocaleLowerCase()))]:options;
   index=Math.max(0,Math.min(index,visible.length-1));const height=Math.max(1,rows-11-description.length-(searchable?2:0));const start=Math.max(0,Math.min(index-height+1,Math.max(0,visible.length-height)));
   const body=[...description,...(searchable?['Filter: '+query+'|','']:[]),...visible.slice(start,start+height).map(([,label],i)=>(start+i===index?'  ❯ ':'    ')+label)];
   if(!visible.length)body.push('  No choices available.');drawPanel(titleText,body,'↑/↓ select · Enter open · Esc back',visible.length?index+1:null,visible.length);
  }
  function visible(){return searchable&&options.length?[options[0],...options.slice(1).filter(([,label])=>label.toLocaleLowerCase().includes(query.toLocaleLowerCase()))]:options}
  render();return {onText(chunk){pending+=chunk;while(pending){if(pending[0]==='\x1b'){if(pending==='\x1b'||pending==='\x1b['){clearTimeout(escTimer);escTimer=setTimeout(()=>finish(null),60);return}clearTimeout(escTimer);if(pending.startsWith('\x1b[A')||pending.startsWith('\x1b[B')){index=Math.max(0,Math.min(visible().length-1,index+(pending[2]==='A'?-1:1)));pending=pending.slice(3);continue}return finish(null)}
   const c=[...pending][0];pending=pending.slice(c.length);if(['\x03','\x04','\x1a'].includes(c))return finish(null);if(c==='\r'||c==='\n')return finish(visible()[index]?.[0]??null);
   if(searchable){if(c==='\x7f'||c==='\b')query=[...query].slice(0,-1).join('');else if(!/\p{C}/u.test(c)&&query.length<128)query+=c;index=0}else if(/^[1-9]$/.test(c)&&Number(c)<=visible().length)index=Number(c)-1;
  }render()},onResize(){render()},onDispose(){clearTimeout(escTimer)}}
 });
}

export function queryEditor(titleText='Lookup',description='Enter targets, one per line. Free allowance first.'){
 return rawWidget(finish=>{let text='',cursor=0,pending='',escTimer=null,page=0,lastCursorState=null;
  function render(){const {columns,rows}=dim();if(columns<45||rows<16)return finish(null);
   const width=Math.max(10,columns-10),contentWidth=width-2,{lines,cursorLine,cursorColumn}=editorLayout(text,cursor,contentWidth),lookup=titleText==='Lookup',desc=rows>=20?[description]:[],available=rows-11;
   const height=Math.max(1,Math.min(3,available-desc.length-(lookup?4:2))),start=Math.max(0,cursorLine-height+1);
   const body=[...desc,'┌'+'─'.repeat(width)+'┐',...lines.slice(start,start+height).map(line=>'│ '+fitCells(line,contentWidth)+' │')];while(body.length<desc.length+1+height)body.push('│ '+fitCells('',contentWidth)+' │');body.push('└'+'─'.repeat(width)+'┘');
   if(lookup){const categories=lookupLines(columns-8),room=available-body.length-1,slots=Math.max(1,room-(room>=2?1:0)),pages=Math.max(1,Math.ceil(categories.length/slots));page%=pages;body.push('Search types'+(pages>1?` (${page+1}/${pages}, Tab: more)`:'')+':');body.push(...categories.slice(page*slots,(page+1)*slots));if(body.length<available)body.push('Results depend on source data and account access.');}
   drawPanel(titleText,body,lookup?'Enter: lookup · Ctrl-J/Shift-Enter: newline · Tab: types · Esc: back':'Enter: submit · Ctrl-J/Shift-Enter: newline · Esc: back');
   const state=[text,cursor,columns,rows,page].join('\0');if(state!==lastCursorState){process.stdout.write(`\x1b[${11+desc.length+cursorLine-start};${5+cursorColumn}H`+(lastCursorState===null?'\x1b[?25h\x1b[5 q':''));lastCursorState=state}
  }
  render();return {onText(chunk){pending+=chunk;while(pending){if(pending[0]==='\x1b'){const sequences=['\x1b[A','\x1b[B','\x1b[C','\x1b[D','\x1b[H','\x1b[F','\x1b[3~','\x1b[13;2u','\x1b[27;2;13~'];const match=sequences.find(seq=>pending.startsWith(seq));if(!match){if(sequences.some(seq=>seq.startsWith(pending))){clearTimeout(escTimer);escTimer=setTimeout(()=>finish(null),60);return}return finish(null)}clearTimeout(escTimer);pending=pending.slice(match.length);
   if(['\x1b[13;2u','\x1b[27;2;13~'].includes(match)){if(text.length<2048){text=text.slice(0,cursor)+'\n'+text.slice(cursor);cursor++}}
   else if(match==='\x1b[D'){const previous=[...text.slice(0,cursor)].at(-1);if(previous)cursor-=previous.length}
   else if(match==='\x1b[C'){const next=[...text.slice(cursor)][0];if(next)cursor+=next.length}
   else if(match==='\x1b[H')cursor=text.lastIndexOf('\n',cursor-1)+1;
   else if(match==='\x1b[F'){const end=text.indexOf('\n',cursor);cursor=end<0?text.length:end}
   else if(match==='\x1b[3~'){const next=[...text.slice(cursor)][0];if(next)text=text.slice(0,cursor)+text.slice(cursor+next.length)}
   else {const start=text.lastIndexOf('\n',cursor-1)+1,column=cursor-start;if(match==='\x1b[A'&&start>0){const end=start-1,prev=text.lastIndexOf('\n',end-1)+1;cursor=Math.min(prev+column,end)}else if(match==='\x1b[B'){const end=text.indexOf('\n',cursor);if(end>=0){const next=end+1,nextEnd=text.indexOf('\n',next);cursor=Math.min(next+column,nextEnd<0?text.length:nextEnd)}}}continue}const c=[...pending][0];pending=pending.slice(c.length);if(c==='\t'&&titleText==='Lookup'){page++;continue}if(['\x03','\x04','\x1a'].includes(c))return finish(null);if(c==='\r')return finish(text.trim()?text:null);if(c==='\x7f'||c==='\b'){if(cursor){const before=[...text.slice(0,cursor)];before.pop();text=before.join('')+text.slice(cursor);cursor=before.join('').length}continue}if((c==='\n'||! /\p{C}/u.test(c))&&text.length+c.length<=2048){text=text.slice(0,cursor)+c+text.slice(cursor);cursor+=c.length}}
  render()},onResize(){render()},onDispose(){clearTimeout(escTimer);process.stdout.write('\x1b[0 q')}}
 });
}
