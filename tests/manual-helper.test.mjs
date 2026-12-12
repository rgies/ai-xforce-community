import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const gateway = new URL("../src/lib/manual-gateway.ts", import.meta.url).href;
test("manual gateway uses the protected facade, signals availability and validates answers", () => {
  const code = `
    import {askManual,manualAvailable,validManualQuestion} from ${JSON.stringify(gateway)};
    import assert from "node:assert/strict";
    const config={directoryUrl:"https://example.test/webhook/ai-xforce/directory",headerToken:"test-header-token",version:2,updatedAt:""};
    const replies=[
      ()=>Response.json({version:1,manualVersion:1}),
      ()=>new Response("Not found",{status:404}),
      ()=>Response.json({version:1,answer:"Antwort",sources:["Portal",7,"x".repeat(201)],secret:"ignored"}),
      ()=>new Response("Not found",{status:404}),
      ()=>Response.json({version:1,answer:" "}),
    ];
    let calls=0;
    globalThis.fetch=async (url,opts)=>{
      assert.equal(String(url),"https://example.test/webhook/ai-xforce/manual");
      assert.equal(opts.headers["X-Internal-Token"],"test-header-token");
      assert.equal(opts.redirect,"error");
      if(opts.method==="POST"){const b=JSON.parse(opts.body);assert.equal(b.question,"Was kann Tessa?");assert.equal(b.audience,"portal");assert.equal(b.portalGuide,calls===2?"## Navigation\\nText":"");}
      return replies[calls++]();
    };
    assert.equal(await manualAvailable(config),true);
    assert.equal(await manualAvailable(config),false);
    assert.deepEqual(await askManual(config," Was kann Tessa? ","## Navigation\\nText"),{answer:"Antwort",sources:["Portal"]});
    await assert.rejects(askManual(config,"Was kann Tessa?",""),/nicht eingerichtet/);
    await assert.rejects(askManual(config,"Was kann Tessa?",""),/Ungültige Antwort/);
    await assert.rejects(askManual(config," ",""),/Ungültige Frage/);
    assert.equal(validManualQuestion("x".repeat(1001)),false);
    assert.equal(calls,5);
  `;
  const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});
  assert.equal(run.status,0,run.stderr);
});
test("manual helper is mounted for signed-in users, hidden without capability and never auto-retries", () => {
  assert.match(read("src/app/dashboard/layout.tsx"),/<ManualHelper \/>/);
  const route=read("src/app/api/workforce/manual/route.ts");
  assert.match(route,/guardWorkforceRequest\(request\)/);
  assert.match(route,/guardWorkforceRequest\(request, \{ write: true \}\)/);
  assert.match(route,/Cache-Control.*no-store/);
  assert.match(route,/askManual\(config, question, portalGuide\)/);
  const ui=read("src/components/manual-helper.tsx");
  assert.match(ui,/if \(!available\) return null/);
  assert.match(ui,/prefers-reduced-motion/);
  assert.match(ui,/Escape/);
  assert.match(ui,/ChatMarkdown/);
  assert.match(ui,/className="chat-thinking" role="status"/);
  assert.doesNotMatch(ui,/localStorage|sessionStorage|window\.confirm|alert\(|setInterval/);
  assert.equal(/maxQuestionLength = (\d+)/.exec(ui)[1],/maxManualQuestionLength = (\d+)/.exec(read("src/lib/manual-gateway.ts"))[1]);
  assert.doesNotMatch(read("src/components/manual-helper.css")+ui,/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
});
test("portal guide has summarised sections for the main menu and stays within the facade limit", () => {
  const guide = read("src/lib/portal-guide.ts");
  for (const h of ["Navigation","Chat","Aufträge","Teams und Personalakten","Wissen","Profil","Einstellungen und Administration","Aktivität"]) assert.match(guide, new RegExp("## " + h + "\\n[^-\\n]"));
  assert.ok(guide.length < 30000);
  assert.doesNotMatch(guide, /assigneeId|assigneeType|Task_Create|webhook\//);
});
