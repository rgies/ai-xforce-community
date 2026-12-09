import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const {outputText}=ts.transpileModule(read("src/lib/knowledge-workspace.ts"),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}});
const {parseWorkspacePage,isWorkspaceView,isInnovationStatusFilter,matchesInnovationStatus}=await import("data:text/javascript;base64,"+Buffer.from(outputText).toString("base64"));
test("workspace contract rejects invalid or mismatched data and preserves empty results",()=>{
 const empty={version:1,view:"learning",total_count:0,offset:0,limit:10,items:[]};
 assert.deepEqual(parseWorkspacePage(empty,"learning",0),empty);
 assert.equal(parseWorkspacePage(empty,"article",0),null);
 assert.equal(parseWorkspacePage({...empty,total_count:-1},"learning",0),null);
 assert.equal(parseWorkspacePage({...empty,items:[{kind:"learning"}]},"learning",0),null);
 assert.equal(isWorkspaceView("company"),false);
 assert.equal(isWorkspaceView("innovation_transfer"),true);
});
test("workspace detail validates draft references and omits unknown fields",()=>{
 const item={kind:"improvement",id:"id:1",title:"Test",body:"Vorschlag",status:"draft",created_at:"2026-12-03T00:00:00Z",details:{finding_indices:[1,2],source_ids:["a","b"],unknown:"omit"}};
 const data={version:1,view:"improvement",total_count:1,offset:0,limit:10,items:[item]};
 const parsed=parseWorkspacePage(data,"improvement",0);
 assert.deepEqual(parsed.items[0].details,{source_ids:["a","b"],finding_indices:["1","2"]});
 assert.equal(parseWorkspacePage({...data,items:[item,item]},"improvement",0),null);
});
test("new knowledge areas are administrator-only and use protected read facade",()=>{
 const page=read("src/app/dashboard/knowledge/page.tsx"),route=read("src/app/api/workforce/knowledge/workspace/route.ts");
 assert.match(page,/admin&&isWorkspaceView\(requested\)/);
 assert.match(page,/admin&&<nav/);
 assert.match(route,/guardWorkforceRequest\(request,\{admin:true\}\)/);
 assert.match(route,/X-Internal-Token/);
 assert.match(route,/redirect:"error"/);
 assert.doesNotMatch(route,/export async function (POST|PATCH|DELETE|PUT)/);
});


// Execute the actual server page with mocked I/O and real React JSX elements.
// A duplicate sibling key is invalid even when both initial server renders look correct.
test("brain navigation renders exactly one keyed workspace with unique sibling keys",async()=>{
 const {createRequire}=await import("node:module");
 const require=createRequire(import.meta.url);
 const {runInNewContext}=await import("node:vm");
 const {outputText}=ts.transpileModule(read("src/app/dashboard/knowledge/page.tsx"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}});
 let admin=true;
 const KnowledgeMap=()=>null,KnowledgeChat=()=>null,BrainDialog=()=>null,KnowledgeWorkspaceLibrary=()=>null;
 const stubs={
  "@/lib/knowledge-access":{dashboardKnowledgeAccess:async()=>"manager"},
  "@/lib/auth":{getAuth:()=>({api:{getSession:async()=>({user:{id:"test",role:admin?"admin":"user"}})}})},
  "next/headers":{headers:async()=>({})},
  "next/navigation":{redirect:()=>{throw Error("unexpected redirect");}},
  "next/link":{__esModule:true,default:()=>null},
  "@/components/knowledge-map":{KnowledgeMap},
  "@/components/knowledge-chat":{KnowledgeChat},
  "@/components/brain-dialog":{BrainDialog},
  "@/components/knowledge-workspace-library":{KnowledgeWorkspaceLibrary},
  "@/lib/knowledge-workspace":{isWorkspaceView},
  "@/lib/agent-access-policy":{isAdministrator:role=>role==="admin"},
  "@/lib/workforce-config":{readWorkforceConfig:()=>({})},
 };
 const mod={exports:{}};
 runInNewContext(outputText,{exports:mod.exports,module:mod,require:id=>Object.hasOwn(stubs,id)?stubs[id]:require(id)});
 const render=async view=>mod.exports.default({searchParams:Promise.resolve({view})});
 const children=el=>(Array.isArray(el.props.children)?el.props.children:[el.props.children]).filter(x=>x&&typeof x==="object"&&"props" in x);
 const getWorkspace=el=>{
  const sections=children(el).filter(x=>x.type==="section");
  assert.equal(sections.length,1,"only the selected workspace may render");
  return sections[0];
 };
 for(const view of [undefined,"innovation","learning","patterns","article","improvement","innovation_transfer","company","invalid","innovation",undefined]){
  const el=await render(view),section=getWorkspace(el),parts=children(section);
  const keys=parts.map(x=>x.key).filter(k=>k!==null);
  assert.equal(new Set(keys).size,keys.length,"duplicate sibling key for "+view);
  assert.equal(parts.length,2);
  if(!isWorkspaceView(view)){
   assert.equal(section.key,"workspace:company");
   assert.equal(parts[0].type,KnowledgeMap);
   assert.equal(parts[1].type,KnowledgeChat);
  }else{
   const brain=view==="innovation"?"innovation":"learning";
   assert.equal(section.key,"workspace:"+brain);
   assert.equal(parts[0].type,KnowledgeWorkspaceLibrary);
   assert.equal(parts[0].props.view,view);
   assert.equal(parts[0].key,"library:"+view);
   assert.equal(parts[1].type,BrainDialog);
   assert.equal(parts[1].props.brain,brain);
   assert.equal(parts[1].key,"dialog:"+brain);
  }
  const nav=children(el).find(x=>x.props["aria-label"]==="Organisationales Gedächtnis");
  assert.equal(children(nav).filter(x=>x.props["aria-current"]==="page").length,1);
 }
 admin=false;
 const fallback=await render("innovation");
 assert.equal(getWorkspace(fallback).key,"workspace:company");
 assert.equal(children(fallback).filter(x=>x.type==="nav").length,0);
});

test("innovation status filter keeps closed ideas separate, and verifies server filter",()=>{
 const base={kind:"innovation",id:"idea",title:"Test",body:"Idee",created_at:"2026-12-03T00:00:00Z",details:{}};
 const result=(filter,status)=>({version:1,view:"innovation",offset:0,limit:10,total_count:1,status_filter:filter,items:[{...base,status}]});
 for(const status of ["open","in_progress","on_hold","partially_implemented"]){
  assert.ok(matchesInnovationStatus(status,"active"));
  assert.ok(parseWorkspacePage(result("active",status),"innovation",0,"active"));
  assert.equal(parseWorkspacePage(result("done",status),"innovation",0,"done"),null);
 }
 for(const status of ["done","rejected"]){
  assert.equal(matchesInnovationStatus(status,"active"),false);
  assert.ok(parseWorkspacePage(result("done",status),"innovation",0,"done"));
 }
 assert.ok(parseWorkspacePage(result("all","done"),"innovation",0,"all"));
 assert.equal(parseWorkspacePage(result("all","done"),"innovation",0,"active"),null);
 assert.equal(parseWorkspacePage(result(undefined,"open"),"innovation",0,"active"),null);
 assert.equal(isInnovationStatusFilter("archived"),false);
 assert.equal(parseWorkspacePage(result("active","done"),"innovation",0,"active"),null);
});
test("status filter is sent before pagination and defaults to active in innovation view",()=>{
 const ui=read("src/components/knowledge-workspace-library.tsx"),api=read("src/app/api/workforce/knowledge/workspace/route.ts");
 assert.match(ui,/useState<InnovationStatusFilter>\("active"\)/);
 assert.match(ui,/params.set\("status_filter",filter\)/);
 assert.match(ui,/setOffset\(0\);setStatusFilter\(next\)/);
 assert.match(ui,/offset>0&&parsed.total_count<=offset/);
 assert.match(api,/url.searchParams.set\("status_filter",filter\)/);
 assert.match(api,/parseWorkspacePage\(await response.json\(\),view,offset,filter\)/);
});
