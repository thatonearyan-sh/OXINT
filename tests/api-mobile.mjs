import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export async function checkMobile(binary, base, fixture) {
  const profile = await mkdtemp(join(tmpdir(), "oxint-chromium-"));
  const chrome = spawn(binary, ["--headless", "--disable-gpu", "--disable-background-networking",
    "--no-first-run", "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank"], {stdio:"ignore"});
  let ws;
  try {
    let port;
    for (let i=0;i<100 && !port;i++) { port=(await readFile(join(profile,"DevToolsActivePort"),"utf8").catch(()=>"")).split("\n")[0]; if (!port) await delay(100); }
    assert.ok(port,"Chromium debugging port");
    const pages=await (await fetch("http://127.0.0.1:"+port+"/json/list")).json();
    ws=new WebSocket(pages.find(p=>p.type==="page").webSocketDebuggerUrl);
    await once(ws,"open");
    const pending=new Map(); let seq=0;
    ws.addEventListener("message", e=>{const msg=JSON.parse(e.data); const done=pending.get(msg.id); if(done){pending.delete(msg.id);done(msg);}});
    async function cdp(method, params={}) {
      const id=++seq;
      const reply=new Promise(resolve=>pending.set(id,resolve));
      ws.send(JSON.stringify({id,method,params}));
      const msg=await reply;
      assert.ok(!msg.error,method); return msg.result;
    }
    async function evaluate(expression) {
      const r=await cdp("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
      assert.ok(!r.exceptionDetails,"Page evaluation failed");
      return r.result.value;
    }
    async function until(expression) {
      for(let i=0;i<100;i++){ if(await evaluate(expression))return; await delay(100); }
      assert.fail("Page did not reach the expected UI state");
    }
    await cdp("Network.enable");
    await cdp("Network.setBlockedURLs",{urls:["https://*"]});
    await cdp("Emulation.setDeviceMetricsOverride",{width:375,height:812,deviceScaleFactor:1,mobile:true});
    await cdp("Network.setCookie",{name:"osint_session",value:fixture.cookie.split("=")[1],url:base,httpOnly:true});
    await cdp("Page.navigate",{url:base+"/api-docs"});
    await until('document.querySelector("#live select")?.value === '+JSON.stringify(base+"/api/v1"));
    assert.equal(await evaluate("document.documentElement.scrollWidth"),375,"Docs viewport overflow");
    await evaluate(`const key=document.querySelector('#live input[type=password]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(key,${JSON.stringify(fixture.secret)});key.dispatchEvent(new Event("input",{bubbles:true}));`);
    await delay(150);
    await evaluate('document.querySelector("#live button").click()');
    await until('document.querySelector("#live [role=status]")?.textContent.includes("HTTP 200")');
    assert.equal(await evaluate("document.documentElement.scrollWidth"),375,"Live response overflow");
    await cdp("Page.navigate",{url:base+"/api-access"});
    await until('!!document.querySelector(".dev-key-controls")');
    await evaluate('document.querySelectorAll(".dev-key-controls details").forEach(d=>d.open=true)');
    await until('!!document.querySelector(".dev-metrics")');
    assert.equal(await evaluate("document.documentElement.scrollWidth"),375,"Open key settings and usage overflow");
    assert.ok(await evaluate('document.querySelector(".dev-key-controls pre").textContent.includes("oxint.vercel.app")'));
  } finally {
    ws?.close();
    if(chrome.exitCode===null){const exit=once(chrome,"exit");chrome.kill();await exit;}
    await rm(profile,{recursive:true,force:true});
  }
}
