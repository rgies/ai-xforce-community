import {test} from "node:test";
import {strict as assert} from "node:assert";
import {spawnSync} from "node:child_process";
import {readFileSync} from "node:fs";
const moduleUrl=new URL("../src/lib/smart-file-gateway.ts",import.meta.url).href;
test("result candidates are bounded and scope-verified PNG/JPEG/PDF/DOCX/XLSX bytes are required",()=>{
  const script=[
    'import {smartImageCandidates,smartFileScope,verifySmartImageResult} from '+JSON.stringify(moduleUrl)+';',
    'import assert from "node:assert/strict";import {createHash} from "node:crypto";',
    'const id="a0000000-0000-4000-8000-000000000001",other="b0000000-0000-4000-8000-000000000002";',
    'assert.deepEqual(smartImageCandidates("asset:"+id+" asset:"+id+" asset:"+other+" asset:"+id+"x"),[id,other]);',
    'assert.equal(smartImageCandidates("asset:fake").length,0);',
    'const config={directoryUrl:"https://example.test/webhook/directory",headerToken:"test"},scope=smartFileScope("owner","chat","global","agent-mia");',
    'const bytes=Buffer.from("89504e470d0a1a0a","hex");let mode="ok";',
    'globalThis.fetch=async(url,opts)=>{assert.equal(url.href,"https://example.test/webhook/files-v1");assert.deepEqual(JSON.parse(opts.body),{version:1,operation:"resolve",...scope,assetId:id});if(mode==="denied")return new Response(null,{status:403});let h={"Content-Type":"application/octet-stream","X-Smart-File-Id":mode==="wrong"?other:id,"X-Smart-File-Name":encodeURIComponent("Bild.png"),"X-Smart-File-Mime":"image/png","X-Smart-File-Size":String(mode==="size"?9:bytes.length),"X-Smart-File-Expires":new Date(Date.now()+60000).toISOString()};if(mode==="legacy")h={"Content-Type":"application/octet-stream"};return new Response(mode==="fake"?Buffer.alloc(bytes.length):bytes,{headers:h});};',
    'const get=()=>verifySmartImageResult(config,scope,id,AbortSignal.timeout(5000));const file=await get();assert.equal(file.name,"Bild.png");assert.equal(file.sha256,createHash("sha256").update(bytes).digest("hex"));',
    'for(const m of ["denied","wrong","size","legacy","fake"]){mode=m;await assert.rejects(get());}',
    'mode="ok";await assert.rejects(verifySmartImageResult(config,scope,id,AbortSignal.timeout(5000),4));',
    'const docx="application/vnd.openxmlformats-officedocument.wordprocessingml.document",zipBytes=Buffer.from("504b030414000000","hex");let office={name:"Bericht.docx",mime:docx,body:zipBytes};',
    'globalThis.fetch=async()=>new Response(office.body,{headers:{"Content-Type":"application/octet-stream","X-Smart-File-Id":id,"X-Smart-File-Name":encodeURIComponent(office.name),"X-Smart-File-Mime":office.mime,"X-Smart-File-Size":String(office.body.length),"X-Smart-File-Expires":new Date(Date.now()+60000).toISOString()}});',
    'const doc=await verifySmartImageResult(config,scope,id,AbortSignal.timeout(5000));assert.equal(doc.name,"Bericht.docx");assert.equal(doc.mimeType,docx);',
    'office={name:"Tabelle.xlsx",mime:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",body:zipBytes};assert.equal((await verifySmartImageResult(config,scope,id,AbortSignal.timeout(5000))).name,"Tabelle.xlsx");',
    'office={name:"Bericht.pdf",mime:"application/pdf",body:Buffer.from("%PDF-1.4\\n")};assert.equal((await verifySmartImageResult(config,scope,id,AbortSignal.timeout(5000))).mimeType,"application/pdf");',
    'for(const bad of [{name:"Bericht.xlsx",mime:docx,body:zipBytes},{name:"Bericht.docx",mime:docx,body:Buffer.from("not a zip")},{name:"Notiz.txt",mime:"text/plain",body:Buffer.from("text")},{name:"Bericht.pdf",mime:"application/pdf",body:Buffer.from("<html>")},{name:"Bericht.docx",mime:"application/pdf",body:Buffer.from("%PDF-1.4")}]){office=bad;await assert.rejects(verifySmartImageResult(config,scope,id,AbortSignal.timeout(5000)));}',
  ].join("\n");
  const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",script],{encoding:"utf8"});
  assert.equal(run.status,0,run.stderr);
});
test("result reference attaches only to the owned completed agent reply after verification",()=>{
  const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
  const store=read("src/lib/chat-store.ts"),route=read("src/app/api/workforce/chat/route.ts");
  assert.match(store,/c\.user_id=\$2 AND c\.id=\$3 AND m\.id=\$4 AND m\.role='agent' AND m\.status='completed'/);
  assert.match(store,/m\.id,\$5,\$6,\$7,NULL,\$8,\$9,\$10/);
  assert.ok(route.indexOf("await completeUserMessage(")<route.indexOf("await verifySmartImageResult("));
  assert.ok(route.indexOf("await verifySmartImageResult(")<route.indexOf("await attachSmartImageResult("));
});
