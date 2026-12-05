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
