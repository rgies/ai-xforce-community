import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const {outputText}=ts.transpileModule(read("src/lib/brain-dialog.ts"),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}});
const {parseBrainDialogRequest,parseBrainDialogResponse,buildInnovationEntryChange,buildInnovationArchive}=await import("data:text/javascript;base64,"+Buffer.from(outputText).toString("base64"));
const id="11111111-1111-4111-8111-111111111111";
test("separates inquiry and confirmed management; learnings are append-only",()=>{
 assert.ok(parseBrainDialogRequest({brain:"learning",action:"ask",text:"Was haben wir gelernt?"}));
 assert.equal(parseBrainDialogRequest({brain:"company",action:"ask",text:"Test"}),null);
 assert.equal(parseBrainDialogRequest({brain:"learning",action:"capture",text:"Test",request_id:id,approved:false}),null);
 assert.equal(parseBrainDialogRequest({brain:"learning",action:"revise",record_id:id,expected_version:1,approved:true,reason:"Testgrund",text:"Neu"}),null);
 assert.equal(parseBrainDialogRequest({brain:"learning",action:"capture",text:"Test",request_id:id,approved:true,learning:{evidence_status:"observation"}}),null);
 assert.ok(parseBrainDialogRequest({brain:"learning",action:"capture",text:"Test",request_id:id,approved:true,learning:{evidence_status:"observation",observation:"Beleg",source:"Testquelle"}}));
 assert.ok(parseBrainDialogRequest({brain:"innovation",action:"revise",record_id:id,expected_version:1,approved:true,reason:"Testgrund",text:"Neu"}));
});
test("rejects cross-brain receipts and invalid source IDs; projection is repeatable",()=>{
 const r=parseBrainDialogRequest({brain:"learning",action:"ask",text:"Test"});
 const response={version:1,brain:"learning",action:"ask",answer:"Keine Treffer",source_count:0,sources:[]};
 assert.deepEqual(parseBrainDialogResponse(parseBrainDialogResponse(response,r),r),response);
 assert.equal(parseBrainDialogResponse({...response,brain:"innovation"},r),null);
 assert.equal(parseBrainDialogResponse({...response,sources:[{id:"fake",title:"Test",status:"hypothesis"}]},r),null);
 const cap=parseBrainDialogRequest({brain:"learning",action:"capture",approved:true,request_id:id,text:"Test"});
 assert.ok(parseBrainDialogResponse({version:1,brain:"learning",action:"capture",stored:true,created:true,id,indexed:null,warning:null},cap));
});
test("uses existing design, protected dialog facade and separated brain routes",()=>{
 const api=read("src/app/api/workforce/knowledge/dialog/route.ts"),page=read("src/app/dashboard/knowledge/page.tsx"),ui=read("src/components/brain-dialog.tsx");
 assert.match(api,/guardWorkforceRequest\(request,\{admin:true,write:true\}\)/);
 assert.match(api,/X-Internal-Token/);
 assert.match(api,/redirect:"error"/);
 assert.match(page,/KnowledgeChat configured/);
 assert.match(page,/BrainDialog/);
 assert.match(ui,/chat-composer knowledge-composer/);
 assert.match(ui,/approved:true/);
});

test("entry-level idea edits use exact current version and existing curation actions",()=>{
 const record={id,title:"Test",text:"Originaltext",version:7,status:"active",implementation_status:"open"};
 assert.deepEqual(buildInnovationEntryChange(record,"revise","Neuer Text","Korrektur"),{brain:"innovation",action:"revise",approved:true,record_id:id,expected_version:7,reason:"Korrektur",text:"Neuer Text"});
 assert.deepEqual(buildInnovationEntryChange(record,"set_implementation_status","done","Abgenommen"),{brain:"innovation",action:"set_implementation_status",approved:true,record_id:id,expected_version:7,reason:"Abgenommen",text:"done"});
 assert.equal(buildInnovationEntryChange(record,"revise"," Originaltext ","Korrektur"),null);
 assert.equal(buildInnovationEntryChange(record,"set_implementation_status","open","Unverändert"),null);
 assert.equal(buildInnovationEntryChange(record,"set_implementation_status","unknown","Korrektur"),null);
 for(const status of ["on_hold","rejected"])assert.equal(buildInnovationEntryChange(record,"set_implementation_status",status,"Begründung")?.text,status);
 for(const implementation_status of ["done","rejected"])assert.deepEqual(buildInnovationArchive({...record,implementation_status}),{brain:"innovation",action:"archive",approved:true,record_id:id,expected_version:7,reason:"Im Portal gelöscht (archiviert).",text:""});
 for(const implementation_status of ["open","in_progress","on_hold","partially_implemented"])assert.equal(buildInnovationArchive({...record,implementation_status}),null);
 assert.equal(buildInnovationArchive({...record,status:"archived",implementation_status:"done"}),null);
 assert.equal(buildInnovationEntryChange({...record,version:undefined},"revise","Neu","Korrektur"),null);
 assert.equal(buildInnovationEntryChange({...record,status:"archived"},"revise","Neu","Korrektur"),null);
 assert.equal(buildInnovationEntryChange(record,"revise","Neu",""),null);
});
test("inline editor shares Brain Dialog client and only renders in innovation list",()=>{
 const ui=read("src/components/innovation-entry-editor.tsx"),list=read("src/components/knowledge-workspace-library.tsx"),client=read("src/lib/brain-dialog-client.ts");
 assert.match(list,/view==="innovation"&&<InnovationEntryEditor/);
 assert.match(list,/editingRef.current!==null\)\{deferredRefresh.current=true;return;/);
 assert.match(ui,/await readIdea\(id\)/);
 assert.match(ui,/if\(!request\|\|uncertain\|\|lock.current\)return/);
 assert.match(ui,/buildInnovationEntryChange\(record,action,value,reason\)/);
 assert.match(client,/\/api\/workforce\/knowledge\/dialog/);
 assert.match(client,/parseBrainDialogResponse\(raw,body\)/);
});
