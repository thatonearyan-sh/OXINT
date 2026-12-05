import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Oxint, OxintError } from './index.js';

test('all methods send auth and documented payloads, surface errors and do not follow redirects', async () => {
  const seen = [];
  const server = http.createServer(async (req,res) => { let body=''; for await (const chunk of req) body += chunk;
    seen.push({path:req.url, method:req.method, auth:req.headers.authorization, idem:req.headers['idempotency-key'], body:body && JSON.parse(body)});
    if(req.url === '/v1/health') { res.writeHead(401,{'Content-Type':'application/json'}); return res.end(JSON.stringify({error:'Invalid key',code:'INVALID_API_KEY',requestId:'req_test'})); }
    res.writeHead(200,{'Content-Type':'application/json'}); res.end(JSON.stringify(req.url.includes('cursor=preserved') ? {ok:true,oxintAttribution:'server-value'} : {ok:true})); });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try { const c = new Oxint({apiKey:'mock-secret',baseUrl:`http://127.0.0.1:${server.address().port}/v1`});
    assert.equal((await c.account()).oxintAttribution,'https://t.me/thatonearyan'); await assert.rejects(c.health(),e=>e instanceof OxintError && e.status===401 && e.code==='INVALID_API_KEY');
    await c.usage({limit:10,cursor:'next'}); await c.estimate({query:'example'}); await c.search({query:'example'},'retry-1'); await c.enrich({type:'ssl',value:'example.org'}); await c.tools({action:'address',country:'IN'});
    assert.equal(seen.length,7); assert(seen.every(x=>x.auth==='Bearer mock-secret')); assert.equal(seen[4].idem,'retry-1'); assert.equal(seen[5].body.type,'ssl'); assert.match(seen[2].path,/cursor=next/);
    assert.equal((await c.usage({cursor:'preserved'})).oxintAttribution,'server-value');
    assert.throws(()=>new Oxint({apiKey:'a',baseUrl:'http://example.org'}));
  } finally { await new Promise(r=>server.close(r)); }
});

test('CLI update acts only on its own global npm installation', {skip:process.platform==='win32'}, async () => {
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const {spawnSync} = await import('node:child_process'); const {fileURLToPath} = await import('node:url');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'oxint-update-test-'));
  try {
    const globalRoot=path.join(temp,'global'); const installed=path.join(globalRoot,'@thatonearyan','oxint'); const bin=path.join(temp,'bin');
    fs.mkdirSync(installed,{recursive:true}); fs.mkdirSync(bin,{recursive:true});
    const own=path.dirname(fileURLToPath(import.meta.url));
    for(const file of ['cli.js','help-text.js','account.js','update-check.js','ui.js','workspace.js','preferences.js','history.js','index.js','package.json']) fs.copyFileSync(path.join(own,file),path.join(installed,file));
    const log=path.join(temp,'npm-log');
    fs.writeFileSync(path.join(bin,'npm'),`#!/bin/sh\nif [ "$1" = root ]; then printf '%s\\n' "$TEST_GLOBAL_ROOT"; else printf '%s\\n' "$*" > "$TEST_NPM_LOG"; fi\n`,{mode:0o755});
    const env={...process.env,PATH:bin,TEST_GLOBAL_ROOT:globalRoot,TEST_NPM_LOG:log,OXINT_SITE_URL:'invalid'};
    let result=spawnSync(process.execPath,[path.join(installed,'cli.js'),'update'],{env,encoding:'utf8'});
    assert.equal(result.status,0,result.stderr); assert.equal(fs.readFileSync(log,'utf8').trim(),'install -g @thatonearyan/oxint');
    result=spawnSync(process.execPath,[path.join(own,'cli.js'),'update'],{env,encoding:'utf8'});
    assert.equal(result.status,1); assert.match(result.stderr,/not a global install/);
    result=spawnSync(process.execPath,[path.join(installed,'cli.js'),'--version'],{env,encoding:'utf8'});
    assert.equal(result.status,0);assert.equal(result.stdout.trim(),'oxint '+JSON.parse(fs.readFileSync(path.join(own,'package.json'),'utf8')).version);
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
});


test('account formatting is scoped and excludes secrets, with compatibility checks', async () => {
  const {showAccount}=await import('./account.js'); const lines=[]; const original=console.log;
  const fixture={accountDetailsVersion:1,fullName:'Agency Test',planName:'Agency Power',passType:'none',creditsUsd:23.45,dailyFreeRemaining:59,dailyFreeEffectiveLimit:60,dailyFreeUsed:1,activeSessions:2,apiKeysCount:1,maxSessions:4,maxQueryLimit:10000,maxBatchSize:25,freeApiKeySlots:1,allowedOffers:['email'],modules:[{id:'email',label:'Email',category:'search',secret:'DO_NOT_LEAK'}],recentOrders:[{planId:'agency_59',amountUsd:59,status:'paid',payLink:'DO_NOT_LEAK'}],session:'DO_NOT_LEAK'};
  try {
    console.log=(...args)=>lines.push(args.join(' '));showAccount(fixture,false);
    assert.match(lines.join('\n'),/Agency Power/);assert.match(lines.join('\n'),/59 of 60/);assert.match(lines.join('\n'),/23.4500/);assert.doesNotMatch(lines.join('\n'),/DO_NOT_LEAK/);
    lines.length=0;showAccount(fixture,true);let d=JSON.parse(lines.join('\n'));assert.equal(d.recentOrders[0].amountUsd,59);assert.doesNotMatch(lines.join('\n'),/DO_NOT_LEAK/);
    assert.throws(()=>showAccount({dailyFreeRemaining:5},false),/site does not yet/);
    lines.length=0;showAccount({...fixture,creditsUsd:0,passType:'monthly',passActive:false},false);assert.match(lines.join('\n'),/\$0\.0000/);assert.match(lines.join('\n'),/inactive\/expired/);
  } finally {console.log=original}
});

test('interactive update check requires confirmation and skips offline or piped use', async () => {
 const {offerUpdate,isNewer}=await import('./update-check.js');
 assert.equal(isNewer('1.2.9','1.10.0'),true);assert.equal(isNewer('1.2.0','1.2.0'),false);assert.throws(()=>isNewer('1.2.0','1.2.3\x1b'));
 let calls=0,questions=0,updates=0,lines=[];
 const opts={current:'1.2.0',interactive:true,check:async()=>{calls++;return '1.2.1'},ask:async()=>{questions++;return 'n'},performUpdate:()=>{updates++},print:v=>lines.push(v)};
 await offerUpdate(opts);assert.equal(calls,1);assert.equal(questions,1);assert.equal(updates,0);assert.match(lines.join(' '),/Update skipped/);
 opts.ask=async()=>{questions++;return 'YES'};await offerUpdate(opts);assert.equal(updates,1);
 opts.check=async()=>{throw Error('offline')};await offerUpdate(opts);assert.match(lines.join(' '),/Could not check/);assert.equal(updates,1);
 opts.interactive=false;opts.check=async()=>{throw Error('should not check')};await offerUpdate(opts);assert.equal(updates,1);
 opts.interactive=true;opts.check=async()=> '1.2.0';opts.ask=async()=>{throw Error('no prompt expected')};await offerUpdate(opts);assert.match(lines.join(' '),/up to date/);
});

test('CLI search JSON, safe summary, limit compatibility and exclusive output', async () => {
 const fs=await import('node:fs');const os=await import('node:os');const path=await import('node:path');const {spawn}=await import('node:child_process');const {fileURLToPath}=await import('node:url');
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'oxint-cli-test-'));const root=path.dirname(fileURLToPath(import.meta.url));const seen=[];let capability=true;
 const server=http.createServer(async(req,res)=>{let body='';for await(const c of req)body+=c;seen.push({path:req.url,body:body?JSON.parse(body):null});res.setHeader('content-type','application/json');res.end(JSON.stringify(req.url==='/api/cli'?capability?{cliSearchOptionsVersion:1}:{}:{cliOperationId:'a'.repeat(64)+'.'+'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',dailyFreeRemaining:3,results:[{query:'x',totalResults:1,totalDatabases:1,databases:[{database:'test\u001b[31m',records:[{password:'DO_NOT_PRINT',nested:{token:'DO_NOT_PRINT'},email:'test@example.org'}]}]}]}));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
  for(const file of ['cli.js','help-text.js','account.js','update-check.js','ui.js','workspace.js','preferences.js','index.js','package.json'])fs.copyFileSync(path.join(root,file),path.join(temp,file));
  const mod=path.join(temp,'node_modules','@napi-rs','keyring');fs.mkdirSync(mod,{recursive:true});fs.writeFileSync(path.join(mod,'package.json'),'{"type":"module","main":"index.js"}');fs.writeFileSync(path.join(mod,'index.js'),'export class Entry {getPassword(){return "session"}}');
  async function run(args){return await new Promise((resolve,reject)=>{let stdout='',stderr='';const p=spawn(process.execPath,[path.join(temp,'cli.js'),...args],{env:{...process.env,OXINT_SITE_URL:`http://127.0.0.1:${server.address().port}`}});p.stdout.on('data',d=>stdout+=d);p.stderr.on('data',d=>stderr+=d);p.on('error',reject);p.on('close',code=>resolve({code,stdout,stderr}));})}
  let r=await run(['search','x']);assert.equal(r.code,0,r.stderr);assert.equal(JSON.parse(r.stdout).results[0].query,'x');assert.deepEqual(seen.map(x=>x.path),['/api/cli/lookup-v2','/api/cli/lookup-ack']);
  seen.length=0;r=await run(['search','x','--hrs']);assert.equal(r.code,0,r.stderr);assert.match(r.stdout,/test@example.org/);assert.doesNotMatch(r.stdout,/DO_NOT_PRINT|\x1b/);assert.deepEqual(seen.map(x=>x.path),['/api/cli/lookup-v2','/api/cli/lookup-ack']);
  seen.length=0;const output=path.join(temp,'result.json');fs.writeFileSync(output,'existing');r=await run(['search','x','--output',output]);assert.equal(r.code,1);assert.equal(fs.readFileSync(output,'utf8'),'existing');assert.equal(seen.length,0);
  capability=false;r=await run(['search','x','--limit','5']);assert.equal(r.code,1);assert.deepEqual(seen.map(x=>x.path),['/api/cli']);
  capability=true;seen.length=0;fs.unlinkSync(output);r=await run(['search','x','--limit','5','--output',output]);assert.equal(r.code,0,r.stderr);assert.equal(seen.at(-2).body.limit,5);assert.equal(JSON.parse(fs.readFileSync(output)).dailyFreeRemaining,3);if(process.platform!=='win32')assert.equal(fs.statSync(output).mode&0o777,0o600);
 }finally{await new Promise(r=>server.close(r));fs.rmSync(temp,{recursive:true,force:true});}
});


test('supplied title animation fits terminal widths and has six rows', async () => {
 const {title,titleFrame}=await import('./ui.js');assert.deepEqual(title.map(x=>x.length),[39,39,39,39,39,39]);
 for(const elapsed of [0,.5,.8,1.2,1.5,1.8])for(const columns of [40,59,80]){
  const rows=titleFrame(elapsed,columns);assert.equal(rows.length,6);
  for(const row of rows)assert(row.replace(/\x1b\[[0-9;]*m/g,'').length<=columns-1);
 }
});


test('workspace header frames and selected menu layout', async () => {
 const {headerRows,menuBox}=await import('./workspace.js');
 for(const elapsed of [0,1,2.5,4,6,8,10])for(const row of headerRows(elapsed,66))assert.equal(row.replace(/\x1b\[[0-9;]*m/g,'').length,66);
 const box=menuBox({width:17,height:8},'6');assert.match(box,/MATRIX STREAM/);assert.match(box,/\x1b\[7;36m\[6\] Help/);
});


test('wide terminal text and literal pipes keep the cursor and frame aligned',async()=>{
 const {fitCells,editorLines,editorLayout,headerRows}=await import('./workspace.js');
 assert.equal(fitCells('a界z',3),'a界');
 const out=editorLines('a|界',2,2);assert.deepEqual(out.lines,['a|','|','界']);assert.equal(out.cursorLine,1);
 assert.deepEqual(editorLayout('a|界',2,2),{lines:['a|','界'],cursorLine:1,cursorColumn:0});
 for(const width of [66,100]){const plain=t=>headerRows(t,width)[0].replace(/\x1b\[[0-9;]*m/g,'');assert.equal(plain(1.25).indexOf('█')-plain(0).indexOf('█'),6)}
});
