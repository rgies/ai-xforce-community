import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const gateway = new URL("../src/lib/knowledge-gateway.ts", import.meta.url).href;
test("Company Brain uses the protected read-only facade with validated question and response", () => {
  const code = `
    import {askCompanyBrain,validKnowledgeQuestion} from ${JSON.stringify(gateway)};
    import assert from "node:assert/strict";
    const config={directoryUrl:"https://example.test/webhook/ai-xforce/directory",headerToken:"test-header-token",version:2,updatedAt:""};
    let calls=0;
    globalThis.fetch=async (url,opts)=>{
      calls++;
      assert.equal(String(url),"https://example.test/webhook/ai-xforce/knowledge");
      assert.equal(opts.method,"POST");
      assert.equal(opts.headers["X-Internal-Token"],"test-header-token");
      assert.equal(opts.redirect,"error");
      assert.deepEqual(JSON.parse(opts.body),{question:"Was ist bekannt?"});
      if(calls===2)return new Response("Not found",{status:404});
      if(calls===3)return Response.json({version:1,answer:" "});
      return Response.json({version:1,answer:"Belegte Antwort",secret:"ignored"});
    };
    assert.equal(await askCompanyBrain(config," Was ist bekannt? "),"Belegte Antwort");
    await assert.rejects(askCompanyBrain(config,"Was ist bekannt?"),/noch nicht eingerichtet/);
    await assert.rejects(askCompanyBrain(config,"Was ist bekannt?"),/Ungültige Antwort/);
    await assert.rejects(askCompanyBrain(config," "),/Ungültige Frage/);
    assert.equal(validKnowledgeQuestion("x".repeat(8001)),false);
    assert.equal(calls,3);
  `;
  const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});
  assert.equal(run.status,0,run.stderr);
});
test("knowledge is permission restricted in navigation, page and API, isolated from agent chat",()=>{
  assert.match(read("src/app/dashboard/layout.tsx"),/knowledgeAccess !== "none" && <Link href="\/dashboard\/knowledge"/);
  assert.match(read("src/app/dashboard/knowledge/page.tsx"),/knowledgeAccess === "none"/);
  const route=read("src/app/api/workforce/knowledge/route.ts");
  assert.match(route,/authorizeKnowledge\(request, "ask", true\)/);
  assert.match(route,/Cache-Control.*no-store/);
  assert.doesNotMatch(route,/chat-store|sendMessage/);
  const ui=read("src/components/knowledge-chat.tsx");
  assert.match(ui,/ChatMarkdown/);
  assert.match(ui,/busy\.current/);
  assert.doesNotMatch(ui,/localStorage|sessionStorage/);
});
