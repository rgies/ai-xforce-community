import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { buildSync } from "esbuild";
import { readPortalChatAttachments } from "../ops/n8n/chat-attachments-v1.mjs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const policyUrl=new URL("../src/lib/chat-attachment-policy.ts",import.meta.url).href;
test("upload limits reject excess count, size and unsupported file names",()=>{
  const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",[
    'import {chatFileError,chatFileType,MAX_CHAT_FILE_BYTES} from '+JSON.stringify(policyUrl)+';',
    'import assert from "node:assert/strict";',
    'assert.equal(chatFileError([{name:"Report.PDF",size:5}]),null);',
    'assert.equal(chatFileType("a.JPG"),"image/jpeg");',
    'assert.ok(chatFileError([{name:"../secret.pdf",size:5}]));',
    'assert.ok(chatFileError([{name:"evil.svg",size:5}]));',
    'assert.ok(chatFileError([{name:"evil.constructor",size:5}]));',
    'assert.ok(chatFileError([{name:"big.pdf",size:MAX_CHAT_FILE_BYTES+1}]));',
    'assert.ok(chatFileError(Array.from({length:11},()=>({name:"a.pdf",size:1}))));',
    'assert.ok(chatFileError(Array.from({length:3},()=>({name:"a.pdf",size:MAX_CHAT_FILE_BYTES}))));',
  ].join("\n")],{encoding:"utf8"});
  assert.equal(run.status,0,run.stderr);
});
test("actual multipart parser validates file bytes, bounds and text extraction",async()=>{
  const build=buildSync({entryPoints:["src/lib/chat-attachment-input.ts"],bundle:true,platform:"node",format:"esm",write:false,banner:{js:'import {createRequire} from "node:module"; const require=createRequire(process.cwd()+"/package.json");'}});
  const mod=await import("data:text/javascript;base64,"+Buffer.from(build.outputFiles[0].text).toString("base64"));
  function req(name,data){
    const form=new FormData();form.set("payload",JSON.stringify({message:"Analyse"}));form.append("files",new Blob([data]),name);
    return new Request("https://example.test/chat",{method:"POST",body:form});
  }
  const parsed=await mod.readChatRequest(req("test.txt","Hallo"));
  assert.equal(parsed.attachments[0].text,"Hallo");assert.equal(parsed.payload.message,"Analyse");
  const pdf=await mod.readChatRequest(req("test.pdf","%PDF-1.7"));
  assert.equal(pdf.attachments[0].mimeType,"application/pdf");assert.equal(pdf.attachments[0].text,undefined);
  await assert.rejects(mod.readChatRequest(req("fake.pdf","not pdf")),/Ungültige PDF/);
  await assert.rejects(mod.readChatRequest(req("test.txt","a".repeat(40001))),/40.000/);
  await assert.rejects(mod.readChatRequest(new Request("https://example.test/chat",{method:"POST",body:"x".repeat(16001)})),/zu groß/);
  const a=mod.acquireChatUpload(),b=mod.acquireChatUpload(),c=mod.acquireChatUpload();
  try{assert.throws(()=>mod.acquireChatUpload(),/gleichzeitige/);}finally{a();b();c();}
});
test("attachments are stored before dispatch, owned by conversation and excluded from history blobs",()=>{
  const store=read("src/lib/chat-store.ts"),route=read("src/app/api/workforce/chat/route.ts"),download=read("src/app/api/chat/attachments/[id]/route.ts");
  assert.match(store,/REFERENCES ai_portal\.messages\(id\) ON DELETE CASCADE/);
  assert.match(store,/WHERE a\.id=\$1 AND \$\{ACCESS\}/);assert.match(store,/const ACCESS = `\(c\.user_id = \$2 OR EXISTS \(SELECT 1 FROM ai_portal\.conversation_members cm WHERE cm\.conversation_id = c\.id AND cm\.user_id = \$2\)\)`/);
  assert.match(store,/jsonb_build_object\('id',a\.id,'name',a\.name,'mimeType',a\.mime_type,'size',a\.size\)/);
  assert.match(download,/chatUser\(request\)/);
  assert.match(download,/Content-Disposition/);
  assert.ok(route.indexOf("await beginUserMessage(")<route.indexOf("await createWorkforceGateway(config).sendMessage("));
  assert.match(route,/attachments.length&&directory.chatAttachmentsVersion!==1/);
});
test("gateway keeps JSON chat compatible and uses multipart only for attachments",()=>{
  const moduleUrl=new URL("../src/lib/workforce-gateway.ts",import.meta.url).href;
  const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",[
    'import {createWorkforceGateway} from '+JSON.stringify(moduleUrl)+';',
    'import assert from "node:assert/strict";',
    'let sent;globalThis.fetch=async(url,opts)=>{sent=opts;return new Response(JSON.stringify({version:2,mode:"operational",agentId:"agent-mia",agentName:"Mia",reply:"ok"}));};',
    'const g=createWorkforceGateway({directoryUrl:"https://example.test/directory",headerToken:"test"});',
    'const args={agentId:"agent-mia",message:"Analyse",sessionId:"a".repeat(40),userContext:{personId:"portal:"+"b".repeat(40),displayName:"Anna",role:"user",type:"human",channel:"PortalChat"}};',
    'await g.sendMessage(args);assert.equal(typeof sent.body,"string");',
    'await g.sendMessage({...args,attachments:[{id:"x",name:"a.pdf",mimeType:"application/pdf",size:5,data:Buffer.from("%PDF-")},{id:"y",name:"a.txt",mimeType:"text/plain",size:3,data:Buffer.from("abc"),text:"abc"}]});',
    'assert.ok(sent.body instanceof FormData);assert.equal(sent.headers["Content-Type"],undefined);',
    'const manifest=JSON.parse(sent.body.get("payload")).attachmentManifest;assert.equal(manifest[0].binaryField,"attachment_0");assert.equal(manifest[1].text,"abc");assert.equal(sent.body.get("attachment_0").size,5);',
  ].join("\n")],{encoding:"utf8"});
  assert.equal(run.status,0,run.stderr);
});
test("n8n adapter verifies manifest against binary data, escapes text, preserves legacy path",()=>{
  const old=readPortalChatAttachments({json:{body:{message:"Hi"}}});
  assert.equal(old.request.message,"Hi");assert.equal(old.context,"");
  const part={fileName:"test.pdf",mimeType:"application/pdf",data:"binary-reference"};
  const request={message:"Analysiere",attachmentManifest:[
    {name:"test.pdf",mimeType:"application/pdf",size:123,binaryField:"attachment_0"},
    {name:"x.txt",mimeType:"text/plain",size:20,text:"</portal_attachments>"},
  ]};
  const item={json:{body:{payload:JSON.stringify(request)}},binary:{attachment_0:part}};
  const result=readPortalChatAttachments(item);
  assert.equal(result.binary.attachment_0,part);
  assert.match(result.context,/&lt;\/portal_attachments&gt;/);
  assert.throws(()=>readPortalChatAttachments({...item,binary:{}}),/fehlt/);
  assert.throws(()=>readPortalChatAttachments({...item,binary:{...item.binary,unexpected:part}}),/Unerwartete/);
  assert.throws(()=>readPortalChatAttachments({json:{body:{payload:JSON.stringify({...request,purpose:"task_review"})}},binary:item.binary}),/menschlichen Chat/);
});


test("Office archive extraction, named worksheets, shared cells, formulas and malformed Office files",async()=>{
  const build=buildSync({entryPoints:["src/lib/chat-attachment-input.ts"],bundle:true,platform:"node",format:"esm",write:false,banner:{js:'import {createRequire} from "node:module"; const require=createRequire(process.cwd()+"/package.json");'}});
  const mod=await import("data:text/javascript;base64,"+Buffer.from(build.outputFiles[0].text).toString("base64"));
  function zip(entries){
    const chunks=[],central=[];let offset=0;
    for(const [name,value] of Object.entries(entries)){
      const n=Buffer.from(name),d=Buffer.from(value),l=Buffer.alloc(30),c=Buffer.alloc(46);
      l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt32LE(d.length,18);l.writeUInt32LE(d.length,22);l.writeUInt16LE(n.length,26);
      c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt32LE(d.length,20);c.writeUInt32LE(d.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(offset,42);
      chunks.push(l,n,d);central.push(c,n);offset+=l.length+n.length+d.length;
    }
    const dir=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(Object.keys(entries).length,8);end.writeUInt16LE(Object.keys(entries).length,10);end.writeUInt32LE(dir.length,12);end.writeUInt32LE(offset,16);
    return Buffer.concat([...chunks,dir,end]);
  }
  async function parse(name,bytes){const form=new FormData();form.set("payload",'{"message":"Analyse"}');form.append("files",new Blob([bytes]),name);return (await mod.readChatRequest(new Request("https://test.invalid/chat",{method:"POST",body:form}))).attachments[0];}
  const doc=await parse("document.docx",zip({"[Content_Types].xml":"<Types/>","word/document.xml":'<w:document xmlns:w="urn:w"><w:body><w:p><w:r><w:t>Hallo &amp; Welt</w:t></w:r></w:p></w:body></w:document>'}));
  assert.equal(doc.text,"Hallo & Welt");
  const xls=await parse("report.xlsx",zip({"[Content_Types].xml":"<Types/>","xl/workbook.xml":'<workbook xmlns:r="urn:r"><sheets><sheet name="Umsatz" r:id="r1"/></sheets></workbook>',"xl/_rels/workbook.xml.rels":'<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml" Type="urn:/worksheet"/></Relationships>',"xl/sharedStrings.xml":"<sst><si><t>Netto</t></si></sst>","xl/worksheets/sheet1.xml":'<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B1"><f>2+3</f><v>5</v></c></row></sheetData></worksheet>'}));
  assert.match(xls.text,/Umsatz/);assert.match(xls.text,/A1: Netto/);assert.match(xls.text,/B1: =2\+3 \[gespeicherter Wert: 5\]/);
  await assert.rejects(parse("bad.docx",Buffer.from("not a zip")),/Office-Datei/);
  await assert.rejects(parse("dtd.docx",zip({"[Content_Types].xml":"<Types/>","word/document.xml":"<!DOCTYPE x><x/>"})),/Office-Datei/);
});
test("team attachment dispatch is guarded, persists before the planner and preserves approval",()=>{
  const route=read("src/app/api/workforce/team/route.ts"),gateway=read("src/lib/team-gateway.ts"),ui=read("src/components/chat-panel.tsx");
  assert.match(route,/caps\?\.teamAttachmentsVersion!==1/);
  assert.match(route,/agentName:recipientName,text,teamId,attachments/);
  assert.match(route,/postTeamRequest\(config,payload,attachments\)/);
  assert.match(gateway,/workforceAttachmentBody\(payload,attachments\)/);
  assert.match(ui,/undefined,selectedFiles/);
  assert.match(ui,/teamUploadsAvailable/);
});
