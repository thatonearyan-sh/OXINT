import test from "node:test";
import assert from "node:assert/strict";
import { choosePublicAddress } from "./ssl-check.ts";
import { normalizeEnrichTarget } from "./enrich-service.ts";

test("SSL pins only public addresses and rejects mixed DNS answers", () => {
  assert.equal(choosePublicAddress([{address:"127.0.0.1",family:4}]), null);
  assert.equal(choosePublicAddress([{address:"8.8.8.8",family:4},{address:"10.1.2.3",family:4}]), null);
  assert.equal(choosePublicAddress([{address:"::ffff:127.0.0.1",family:6}]), null);
  assert.equal(choosePublicAddress([{address:"169.254.169.254",family:4}]), null);
  assert.equal(choosePublicAddress([{address:"8.8.8.8",family:4}])?.address,"8.8.8.8");
});
test("SSL target validation disallows URLs, addresses, ports and paths", () => {
  for(const value of ["http://example.com", "example.com:443", "example.com/foo", "127.0.0.1", "localhost", "example.com@127.0.0.1"]) assert.equal(normalizeEnrichTarget("ssl",value).ok,false);
  assert.deepEqual(normalizeEnrichTarget("ssl","www.example.com"),{ok:true,normalized:"www.example.com"});
});

test("SSL enrichment requires the existing domain scope", async () => {
  const { enrichInput, enrichScopes } = await import("./api-input.ts");
  assert.equal(enrichScopes.ssl,"domain_dns");
  assert.deepEqual(enrichInput({type:"ssl",value:"www.example.com"}).items,[{type:"ssl",value:"www.example.com"}]);
});

test("SSL uses the existing enrichment charge and failure rules", async () => {
  const { enrichInput, runEnrich } = await import("./api-input.ts");
  const input = enrichInput({items:[{type:"ssl", value:"example.org"},{type:"ssl",value:"EXAMPLE.ORG"},{type:"ssl",value:"example.com"}]});
  assert.equal(input.items.length,2);
  const result = await runEnrich(input, async (_kind, domain) => domain === "example.org" ? {ok:true,cached:true,result:{trusted:true}} : {ok:false,status:502,error:"failed"});
  assert.equal(result.retailUsd,0.005);
  assert.equal(result.resultCount,1);
  assert.equal(result.cacheHits,1);
});

test("the address API exposes expanded country support at the unchanged tool rate", async () => {
  const { toolInput, runTool } = await import("./api-input.ts");
  for(const code of ["IN","US","UK","DE","CA","AU","AE"]) {
    const request = toolInput({action:"address",country:code,count:20});
    const response = runTool(request);
    assert.equal(response.retailUsd,0.002);
    assert.equal(response.resultCount,20);
  }
});
