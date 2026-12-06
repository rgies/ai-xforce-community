import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const moduleUrl=new URL("../src/lib/smart-file-gateway.ts",import.meta.url).href;
test("Smart Files only adopts byte-verified native originals; file URL and scope remain server-side",()=>{
  const script=[
    'import {smartFileScope,verifySmartOriginal,readSmartOriginal,canUseSmartFile} from '+JSON.stringify(moduleUrl)+';',
    'import assert from "node:assert/strict";',
    'const cfg={directoryUrl:"https://example.test/webhook/directory",headerToken:"test"};',
    'const scope=smartFileScope("owner","conversation","global","agent-mia");',
    'assert.notEqual(scope.ownerId,smartFileScope("other","conversation","global","agent-mia").ownerId);',
    'assert.notEqual(scope.sessionId,smartFileScope("owner","other","global","agent-mia").sessionId);',
    'const file={id:"b0000000-0000-4000-8000-000000000001",name:"a.pdf",mimeType:"application/pdf",size:5,data:Buffer.from("%PDF-")};',
    'const assetId="a0000000-0000-4000-8000-000000000001";let mismatch=false,calls=0;',
    'globalThis.fetch=async(url,opts)=>{calls++;assert.equal(url.href,"https://example.test/webhook/files-v1");assert.equal(opts.headers["X-Internal-Token"],"test");assert.equal(opts.redirect,"error");if(opts.body instanceof FormData){const q=JSON.parse(opts.body.get("payload"));assert.deepEqual(q,{version:1,operation:"register",...scope,requestId:file.id});assert.deepEqual(Buffer.from(await opts.body.get("data").arrayBuffer()),file.data);return Response.json({version:1,status:"ready",assetId,fileName:file.name,mimeType:file.mimeType,sizeBytes:file.size,expiresAt:new Date(Date.now()+60000).toISOString()});}assert.deepEqual(JSON.parse(opts.body),{version:1,operation:"resolve",...scope,assetId});return new Response(mismatch?"%PDF!":"%PDF-",{headers:{"Content-Type":"application/octet-stream"}});};',
    'const ref=await verifySmartOriginal(cfg,scope,file,AbortSignal.timeout(5000));assert.equal(ref.assetId,assetId);assert.equal(calls,2);assert.deepEqual(await readSmartOriginal(cfg,scope,ref,file.size),file.data);',
    'mismatch=true;await assert.rejects(verifySmartOriginal(cfg,scope,file,AbortSignal.timeout(5000)),/stimmt nicht/);',
    'assert.equal(canUseSmartFile({mimeType:"text/plain"}),false);await assert.rejects(verifySmartOriginal(cfg,scope,{...file,mimeType:"text/plain"},AbortSignal.timeout(5000)));',
    'globalThis.fetch=async()=>new Response(null,{status:503});await assert.rejects(readSmartOriginal(cfg,scope,ref,file.size),/nicht verfügbar/);',
  ].join("\n");
  const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",script],{encoding:"utf8"});
  assert.equal(run.status,0,run.stderr);
});
test("migration is additive and replacement is ownership-bound, completed and byte-checked",()=>{
  const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
  const store=read("src/lib/chat-store.ts"),route=read("src/app/api/workforce/chat/route.ts"),download=read("src/app/api/chat/attachments/[id]/route.ts");
  assert.match(store,/ADD COLUMN IF NOT EXISTS smart_asset_id UUID/);
  assert.match(store,/a\.data=\$5 AND a\.smart_asset_id IS NULL/);
  assert.match(store,/c\.user_id=\$2 AND c\.id=\$3 AND m\.id=\$4/);
  assert.match(store,/m\.status='completed'/);
  assert.ok(route.indexOf("await completeUserMessage(")<route.indexOf("await verifySmartOriginal("));
  assert.ok(route.indexOf("await verifySmartOriginal(")<route.indexOf("await adoptSmartChatAttachment("));
  assert.match(route,/AbortSignal\.timeout\(15000\)/);
  assert.match(download,/smartFileScope\(userId,file\.conversationId,file\.teamId,file\.agentId\)/);
});

test("extended original formats are negotiated; byte readback stays mandatory and legacy native path unchanged",()=>{
  const script=[
    'import {smartFileScope,verifySmartOriginal,canUseSmartFile} from '+JSON.stringify(moduleUrl)+';',
    'import assert from "node:assert/strict";',
    'const types=["text/plain","text/markdown","text/csv","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"];',
    'for(const mimeType of types){assert.equal(canUseSmartFile({mimeType}),false);assert.equal(canUseSmartFile({mimeType},true),true);}',
    'assert.equal(canUseSmartFile({mimeType:"image/png"}),true);assert.equal(canUseSmartFile({mimeType:"application/zip"},true),false);assert.equal(canUseSmartFile({mimeType:"application/vnd.ms-word.document.macroEnabled.12"},true),false);',
    'const cfg={directoryUrl:"https://example.test/webhook/directory",headerToken:"test"},scope=smartFileScope("owner","conversation","global","agent-mia");',
    'const file={id:"b0000000-0000-4000-8000-000000000002",name:"a.csv",mimeType:"text/csv",size:4,data:Buffer.from("a,b\\n")};',
    'const assetId="a0000000-0000-4000-8000-000000000002";let calls=0;',
    'globalThis.fetch=async(url,opts)=>{calls++;if(opts.body instanceof FormData){assert.deepEqual(Buffer.from(await opts.body.get("data").arrayBuffer()),file.data);return Response.json({version:1,status:"ready",assetId,fileName:file.name,mimeType:file.mimeType,sizeBytes:file.size,expiresAt:new Date(Date.now()+60000).toISOString()});}return new Response(file.data,{headers:{"Content-Type":"application/octet-stream"}});};',
    'await assert.rejects(verifySmartOriginal(cfg,scope,file,AbortSignal.timeout(5000)));assert.equal(calls,0);',
    'assert.equal((await verifySmartOriginal(cfg,scope,file,AbortSignal.timeout(5000),true)).assetId,assetId);assert.equal(calls,2);',
  ].join("\n");
  const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",script],{encoding:"utf8"});
  assert.equal(run.status,0,run.stderr);
  const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
  const route=read("src/app/api/workforce/chat/route.ts"),gateway=read("src/lib/workforce-gateway.ts");
  assert.match(route,/extendedFileFormats=stableFileRequests&&directory\.smartFilesFormatsVersion===1/);
  assert.match(gateway,/directory\.smartFilesVersion===1&&directory\.smartFilesFormatsVersion===1/);
  assert.match(route,/verifySmartOriginal\(config,scope,file,signal,extendedFileFormats\)/);
  assert.match(gateway,/file\.text===undefined\?/); // native model transport is unchanged
});
