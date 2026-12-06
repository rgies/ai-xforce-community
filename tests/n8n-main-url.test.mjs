import {test} from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
const load=async file=>{
  const out=await build({entryPoints:[file],bundle:true,write:false,platform:"node",format:"esm"});
  return import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
};
const {parseWorkforceConfig,publicWorkforceConfig,readWorkforceConfig,saveWorkforceConfig}=await load("src/lib/workforce-config.ts");
const {workflowEditorUrl,executionEditorUrl}=await load("src/lib/n8n-links.ts");
const legacy={version:2,directoryUrl:"http://n8n:5678/webhook/ai-xforce/directory",headerToken:"test-token-123456",updatedAt:"2026-01-01"};
test("legacy Docker configuration keeps its exact gateway and token when browser URL is added",()=>{
  const v=publicWorkforceConfig(legacy);
  assert.equal(v.n8nMainUrl,"");assert.equal(v.directoryUrl,legacy.directoryUrl);
  assert.ok(!("webhookBaseUrl" in v));assert.ok(!("directoryPath" in v));assert.ok(!("headerToken" in v));
  const next=parseWorkforceConfig({...v,n8nMainUrl:"https://editor.example.com/",headerToken:""},legacy);
  assert.equal(next.directoryUrl,legacy.directoryUrl);assert.equal(next.headerToken,legacy.headerToken);
  assert.equal(next.n8nMainUrl,"https://editor.example.com");
  assert.equal(publicWorkforceConfig(next).directoryUrl,legacy.directoryUrl);
});
test("external editor URL is independent, optional and never replaces the gateway",()=>{
  const next=parseWorkforceConfig({n8nMainUrl:"https://editor.example.com/n8n/",directoryUrl:legacy.directoryUrl,headerToken:"test-token-123456"},null);
  assert.equal(next.directoryUrl,legacy.directoryUrl);
  assert.equal(next.n8nMainUrl,"https://editor.example.com/n8n");
  assert.equal(parseWorkforceConfig({directoryUrl:next.directoryUrl,headerToken:""},next).n8nMainUrl,next.n8nMainUrl);
  const cleared=parseWorkforceConfig({directoryUrl:next.directoryUrl,n8nMainUrl:"",headerToken:""},next);
  assert.equal(cleared.n8nMainUrl,"");assert.equal(cleared.directoryUrl,legacy.directoryUrl);
  assert.throws(()=>parseWorkforceConfig({n8nMainUrl:"https://editor.example.com",headerToken:"test-token-123456"},null));
});
test("settings use only the complete directory URL and independent editor URL",()=>{
  const ui=readFileSync("src/components/workforce-settings.tsx","utf8");
  assert.match(ui,/Verzeichnis-Webhook \(Produktions-URL\)/);
  assert.match(ui,/value=\{directoryUrl\}/);
  assert.match(ui,/Externe n8n-URL/);
  assert.doesNotMatch(ui,/webhookBaseUrl|directoryPath|Abweichende interne Verbindungsadresse/);
});
test("v2 file persists additive field and can still be read with unchanged token",()=>{
  const dir=mkdtempSync(join(tmpdir(),"xforce-n8n-url-")),previous=process.env.PORTAL_DATA_DIR;
  try{
    process.env.PORTAL_DATA_DIR=dir;writeFileSync(join(dir,"workforce-config.json"),JSON.stringify(legacy));
    assert.equal(readWorkforceConfig().directoryUrl,legacy.directoryUrl);
    const next=parseWorkforceConfig({...publicWorkforceConfig(legacy),n8nMainUrl:"https://editor.example.com",headerToken:""},legacy);
    saveWorkforceConfig(next);assert.deepEqual(readWorkforceConfig(),next);
  }finally{if(previous===undefined)delete process.env.PORTAL_DATA_DIR;else process.env.PORTAL_DATA_DIR=previous;rmSync(dir,{recursive:true,force:true});}
});
test("safe deep links use existing IDs, preserve base path and reject dangerous input",()=>{
  assert.equal(workflowEditorUrl("https://editor.example.com/n8n/","agent-A_1"),"https://editor.example.com/n8n/workflow/agent-A_1");
  assert.equal(executionEditorUrl("https://editor.example.com","agent-A_1","123"),"https://editor.example.com/workflow/agent-A_1/executions/123");
  for(const url of ["","javascript:alert(1)","https://u:p@editor.example.com","https://editor.example.com?key=x","https://editor.example.com/webhook/foo"])assert.equal(workflowEditorUrl(url,"abc"),null);
  for(const id of [null,"../x","a/b","a?x","a#x"])assert.equal(workflowEditorUrl("https://editor.example.com",id),null);
  assert.equal(executionEditorUrl("https://editor.example.com","abc","../x"),null);
  for(const url of ["/webhook/ai-xforce/directory","https://example.com/webhook-test/a/directory","https://example.com/webhook/a/directory?x=1","https://u:p@example.com/webhook/a/directory"])assert.throws(()=>parseWorkforceConfig({n8nMainUrl:"https://editor.example.com",directoryUrl:url,headerToken:"test-token-123456"},null));
});
test("admin links reuse guarded responses and never carry secrets",()=>{
  const read=p=>readFileSync(p,"utf8");
  const api=read("src/app/api/workforce/personnel/route.ts");
  assert.match(api,/guardWorkforceRequest\(req\)/);assert.match(api,/if\(!admin\)\{/);
  assert.match(api,/return json\(\{version:1,rows,teams:teams.map[^\n]*writeEnabled:false,admin:false\}\)/);
  assert.match(api,/guardWorkforceRequest\(req,\{admin:true,write:true\}\)/);
  assert.match(read("src/app/dashboard/activity/page.tsx"),/if\(!isAdministrator\(session.user.role\)\)redirect/);
  const ui=read("src/components/personnel-preview.tsx")+read("src/components/activity-monitor.tsx");
  assert.match(ui,/workflowEditorUrl\(n8nMainUrl,/);assert.match(ui,/rel="noopener noreferrer"/);
  assert.doesNotMatch(ui,/X-Internal-Token/);
});
