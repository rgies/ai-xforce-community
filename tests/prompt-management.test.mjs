import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("master prompt versioning preserves body, updates one tag, handles rollback version ordering",()=>{
 const url=new URL("../src/lib/prompt-model.ts",import.meta.url).href;
 const code=[
 'import {nextPromptVersion,versionMasterContent} from '+JSON.stringify(url)+';',
 'import assert from "node:assert/strict";',
 'assert.equal(nextPromptVersion(["1.9","1.62","1.63"]),"1.64");',
 'assert.equal(versionMasterContent("<master_prompt_version>1.62</master_prompt_version>\\nbody","1.63"),"<master_prompt_version>1.63</master_prompt_version>\\nbody");',
 'assert.throws(()=>versionMasterContent("<master_prompt_version>1</master_prompt_version><master_prompt_version>2</master_prompt_version>","1.63"));',
 ].join("\n");
 const r=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});assert.equal(r.status,0,r.stderr);
});
test("prompt management is admin-only and publishing compares the live baseline",()=>{
 const route=read("src/app/api/workforce/prompts/route.ts"),store=read("src/lib/prompt-store.ts"),gateway=read("src/lib/prompt-gateway.ts");
 assert.match(route,/admin:true,system:true,write:true/);assert.match(route,/admin:true,system:true\}/);
 assert.match(store,/promptRevision\(current\)!==input.revision/);
 assert.match(store,/ai_portal.prompt_versions/);
 assert.ok(store.indexOf('insert(client,scope,next,"pending"')<store.indexOf("gateway.publish(current,next)"));
 assert.match(store,/await gateway.read\(\)/);assert.match(gateway,/expectedContent:expected.content/);
 assert.doesNotMatch(gateway,/api\/v1|X-N8N-API-KEY/);
 assert.match(read("src/components/settings-menu.tsx"),/\{isSystemAdmin && <Link href="\/dashboard\/prompts"/);
});

test("prompt overview explains workforce-wide impact and confirms live publication",()=>{
 const page=read("src/app/dashboard/prompts/page.tsx"),manager=read("src/components/prompt-manager.tsx");
 assert.match(page,/Das Betriebssystem deiner AI-Workforce/);
 assert.match(page,/Veröffentlichte Änderungen werden beim nächsten Prompt-Abruf wirksam/);
 assert.match(page,/prompt-hero-art/);
 assert.match(manager,/Die neue Version wirkt bei angebundenen Agenten ab dem nächsten Prompt-Abruf/);
 assert.doesNotMatch(manager,/solange sie noch nicht umgestellt wurden/);
});

test("Company Brain prompts are isolated, do not receive a master tag, and retain master compatibility",()=>{
 const url=new URL("../src/lib/prompt-model.ts",import.meta.url).href;
 const code=[
 'import {isPromptKey,versionPromptContent} from '+JSON.stringify(url)+';',
 'import assert from "node:assert/strict";',
 'for(const key of ["brain.extraction","brain.ingestion","brain.initialData"]){assert.equal(isPromptKey(key),true);assert.equal(versionPromptContent(key,"  Inhalt\\n","1.1"),"  Inhalt\\n");}',
 'assert.equal(versionPromptContent("master","body","1.1"),"<master_prompt_version>1.1</master_prompt_version>\\nbody");',
 'assert.equal(isPromptKey("archive:master:1.67"),false);',
 'assert.throws(()=>versionPromptContent("brain.ingestion","","1.1"));',
 ].join("\n");
 const r=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});assert.equal(r.status,0,r.stderr);
 const route=read("src/app/api/workforce/prompts/route.ts"),store=read("src/lib/prompt-store.ts"),gateway=read("src/lib/prompt-gateway.ts"),ui=read("src/components/prompt-manager.tsx");
 assert.match(route,/loadPrompt\(config,promptKey\)/);
 assert.match(store,/versionPromptContent\(key,input.content,before.nextVersion\)/);
 assert.match(store,/prompt_key=\$2/);
 assert.match(gateway,/data.promptKey !== key/);
 assert.match(gateway,/promptKey:key,expectedVersion/);
 assert.match(ui,/key=\{promptKey\}/);
 assert.match(ui,/Ungespeicherte Editoränderungen verwerfen/);
 assert.match(ui,/supportedKeys/);
});
