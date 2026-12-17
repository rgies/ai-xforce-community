import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const run=code=>{const r=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});assert.equal(r.status,0,r.stderr);};
const lib=JSON.stringify(new URL("../src/lib/provider-keys.ts",import.meta.url).href);

test("provider key requests and status lists are validated strictly",()=>run(`
 import {parseProviderKeyRequest as req,parseProviderKeyList as list,validProviderKey as valid} from ${lib};
 import assert from "node:assert/strict";
 const key="sk-proj-"+"a".repeat(40),admin="sk-admin-"+"b".repeat(40),gem="AIza"+"c".repeat(35);
 assert.deepEqual(req({action:"list",x:1}),{action:"list"});
 assert.deepEqual(req({action:"test",provider:"gemini"}),{action:"test",provider:"gemini"});
 assert.deepEqual(req({action:"set",provider:"openai",key:" "+key+" "}),{action:"set",provider:"openai",key});
 for(const bad of [null,{action:"set",provider:"openai",key:admin},{action:"set",provider:"openai-admin",key},{action:"set",provider:"claude",key},{action:"set",provider:"gemini",key:"kurz"},{action:"delete",provider:"openai"}])assert.equal(req(bad),null);
 assert.ok(valid("openai-admin",admin)&&valid("gemini",gem)&&!valid("gemini","a b"+"c".repeat(30)));
 const row=(provider,extra={})=>({provider,status:"ok",last4:"x9Qa",checkedAt:"2026-12-12T00:28:54.046Z",message:"Verbindung bestätigt.",...extra});
 const ok={version:1,providers:[row("gemini"),row("openai",{key}),row("openai-admin",{status:"unknown",last4:null,checkedAt:null,message:""})]};
 const parsed=list(ok);
 assert.deepEqual(parsed.map(p=>p.provider),["openai","openai-admin","gemini"]);
 assert.equal(JSON.stringify(parsed).includes(key),false,"Schlüssel darf die Liste nicht passieren");
 const claude="sk-ant-api03-"+"d".repeat(40);
 assert.deepEqual(req({action:"set",provider:"anthropic",key:claude}),{action:"set",provider:"anthropic",key:claude});
 assert.equal(req({action:"set",provider:"anthropic",key:key}),null);
 assert.deepEqual(list({version:1,providers:[...ok.providers,row("anthropic",{status:"unknown",last4:null,checkedAt:null,message:""})]}).map(p=>p.provider),["openai","openai-admin","gemini","anthropic"]);
 assert.equal(list({version:1,providers:[row("openai"),row("openai-admin"),row("anthropic")]}),null,"ältere Pflichtanbieter fehlen");
 // Entfernen (2026-12-17): nur optionale Anbieter; Status „none“ = nicht eingerichtet.
 assert.deepEqual(req({action:"remove",provider:"anthropic"}),{action:"remove",provider:"anthropic"});
 assert.deepEqual(req({action:"remove",provider:"openai-admin"}),{action:"remove",provider:"openai-admin"});
 assert.equal(req({action:"remove",provider:"openai"}),null,"Pflichtschlüssel nie entfernen");
 assert.equal(list({version:1,providers:[...ok.providers,row("anthropic",{status:"none",last4:null})]})[3].status,"none");
 for(const bad of [{...ok,version:2},{version:1,providers:ok.providers.slice(1)},{version:1,providers:[row("openai"),row("openai"),row("gemini")]},{version:1,providers:[row("openai",{last4:"zu-lang"}),row("openai-admin"),row("gemini")]},{version:1,providers:[row("openai",{status:"maybe"}),row("openai-admin"),row("gemini")]}])assert.equal(list(bad),null);
`));

test("provider keys are system-admin only, origin-checked and confirmed in the panel",()=>{
 const route=read("src/app/api/workforce/provider-keys/route.ts"),panel=read("src/components/provider-keys-panel.tsx"),settings=read("src/components/workforce-settings.tsx");
 assert.match(route,/guardWorkforceRequest\(request,\{admin:true,system:true\}\)/);
 assert.match(route,/guardWorkforceRequest\(request,\{admin:true,system:true,write:true\}\)/);
 assert.match(route,/parseProviderKeyList\(value\)/);
 assert.doesNotMatch(route,/console\./);
 assert.match(panel,/useConfirmAction/);assert.doesNotMatch(panel,/window\.confirm|alert\(/);
 assert.match(panel,/shouldAutoSync/);assert.match(panel,/type="password"/);
 assert.match(settings,/<ProviderKeysPanel /);
});

test("provider keys facade stores no execution data and writes only a confirmed key",()=>{
 const wf=JSON.parse(read("n8n/workflows/provider-keys-api.json"));
 const n=Object.fromEntries(wf.nodes.map(x=>[x.name,x]));
 assert.equal(wf.settings.saveDataSuccessExecution,"none");
 assert.equal(wf.settings.saveDataErrorExecution,"none");
 assert.equal(wf.settings.saveManualExecutions,false);
 assert.equal(n["POST Provider Keys"].parameters.path,"ai-xforce/provider-keys");
 assert.equal(n["POST Provider Keys"].credentials.httpHeaderAuth.id,"{{CREDENTIAL:Portal Header Auth}}");
 assert.deepEqual(wf.connections["New Key Valid?"].main[0].map(c=>c.node),["Update Credential"]);
 assert.deepEqual(wf.connections["Credential Updated?"].main[0].map(c=>c.node),["Save Status"]);
 assert.equal(n["Update Credential"].parameters.method,"PATCH");
 // Entfernen ersetzt den Schlüssel durch den Installer-Platzhalter; das Credential bleibt (Workflows verweisen darauf).
 const remove=n["Route Request"].parameters.rules.values.findIndex(r=>r.outputKey==="remove");
 assert.deepEqual(wf.connections["Route Request"].main[remove].map(c=>c.node),["Update Credential"]);
 assert.match(n["Validate Request"].parameters.jsCode,/b\.provider === 'openai'\) return fail\(400/);
 assert.match(n["Validate Request"].parameters.jsCode,/const placeholder = 'not-configured'/);
 assert.match(n["Confirm Update"].parameters.jsCode,/status: removing \? 'none' : 'ok'/);
 assert.match(n["Save Status"].parameters.query,/WHEN EXCLUDED\.status = 'none' THEN NULL/);
 // Notbremse (Entscheidung 2026-12-17): Entfernen auch bei freigegebenen Modellen, die Bestätigung nennt sie.
 assert.doesNotMatch(read("src/app/api/workforce/provider-keys/route.ts"),/providerInUse/);
 assert.match(read("src/components/provider-keys-panel.tsx"),/models\.length>0&&<p className="error">Freigegeben/);
 assert.doesNotMatch(n["Build Status"].parameters.jsCode,/\bkey\b\s*:/);
 assert.doesNotMatch(n["Save Status"].parameters.query+n["Read Status"].parameters.query,/apiKey|headerValue/);
});
