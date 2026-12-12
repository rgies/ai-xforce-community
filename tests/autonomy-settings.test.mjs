import {test} from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {spawnSync} from "node:child_process";
import {readFileSync} from "node:fs";
const bundle=async f=>import("data:text/javascript;base64,"+Buffer.from((await build({entryPoints:[f],bundle:true,write:false,platform:"node",format:"esm"})).outputFiles[0].text).toString("base64"));
const {normalizeEditable,editablePersonnel,editableFields,applyEditable,sameEditable}=await bundle("src/lib/personnel-management.ts");
const {parsePersonnel}=await bundle("src/lib/personnel-preview.ts");
const {personnelChanges}=await bundle("src/lib/personnel-changes.ts");
const profile={name:"Agent",email:"",...Object.fromEntries(editableFields.map(k=>[k,k==="phone"?"":k])),employeeType:"AI"};
const record=extra=>({memberId:1,workflowId:"agent-a",profile,dna:null,responsibility:"r",behavior:"b",capabilities:[],integratedTools:[],workflowVersion:null,promptKey:null,masterVersion:"",sourceVersion:"",version:"1.1",...extra});

test("personnel: autonomy is optional, 1–5 or null, and only offered when the workforce delivers it",()=>{
 const [withLevel]=parsePersonnel(JSON.stringify([record({autonomy:4})]));assert.equal(withLevel.autonomy,4);
 const [legacy]=parsePersonnel(JSON.stringify([record({})]));assert.equal(legacy.autonomy,undefined);
 assert.equal(editablePersonnel(legacy).autonomy,undefined);
 assert.equal(parsePersonnel(JSON.stringify([record({autonomy:null})]))[0].autonomy,null);
 for(const bad of [0,6,2.5,"3"])assert.throws(()=>parsePersonnel(JSON.stringify([record({autonomy:bad})])));
 const e=editablePersonnel(withLevel);assert.equal(e.autonomy,4);
 assert.equal(normalizeEditable({...e,autonomy:null}).autonomy,null);
 for(const bad of [0,6,1.5,"2"])assert.throws(()=>normalizeEditable({...e,autonomy:bad}));
 assert.ok(!sameEditable(e,{...e,autonomy:5}));
 assert.equal(applyEditable(withLevel,{...e,autonomy:2}).autonomy,2);
 assert.equal(applyEditable(legacy,{...editablePersonnel(legacy),autonomy:2}).autonomy,undefined);
 const changes=personnelChanges(e,{...e,autonomy:null});assert.equal(changes.length,1);assert.equal(changes[0].label,"Autonomiestufe");assert.match(changes[0].to,/Standard/);
});

test("personnel route: autonomy only together with the current level and confirmed on read-back",()=>{
 const api=readFileSync("src/app/api/workforce/personnel/route.ts","utf8");
 assert.match(api,/\(expected\.autonomy!==undefined\)!==\(changes\.autonomy!==undefined\)\|\|changes\.autonomy!==undefined&&current\.autonomy===undefined/);
 assert.match(api,/next\.autonomy!==\(changes\.autonomy!==undefined\?changes\.autonomy:current\.autonomy\)/);
 const ui=readFileSync("src/components/personnel-preview.tsx","utf8");
 assert.match(ui,/p\.autonomy!==undefined&&<article[^>]*id="profile-autonomy"/);
 assert.match(ui,/disabled=\{!admin\|\|locked\}/);
});

test("tasks: autonomy per task is null (agent level) or 1–5; the editor says when the workforce ignores it",()=>{
 const url=new URL("../src/lib/task-contract.ts",import.meta.url).href;
 const run=spawnSync(process.execPath,["--experimental-strip-types","--no-warnings","--input-type=module","-e",[
  "import {parseTaskDraft} from "+JSON.stringify(url)+";",
  'const base={title:"T",tags:[],assigneeType:"agent",assigneeId:"agent-a",priority:"normal",dueAt:null};',
  'if(parseTaskDraft(base).autonomy!==null||parseTaskDraft({...base,autonomy:null}).autonomy!==null||parseTaskDraft({...base,autonomy:5}).autonomy!==5)throw Error("valid");',
  'for(const v of [0,6,2.5,"3"]){let rejected=false;try{parseTaskDraft({...base,autonomy:v})}catch{rejected=true}if(!rejected)throw Error("bad "+v);}'
 ].join("\n")],{encoding:"utf8"});assert.equal(run.status,0,run.stderr);
 const ui=readFileSync("src/components/task-workspace.tsx","utf8");
 assert.match(ui,/Autonomiestufe für diese Aufgabe/);
 assert.match(ui,/autonomyKept\?"Aufgabe gespeichert\.":/);
});

test("contact person: only a portal person id or null, admins pick from portal users, hidden from non-admins",()=>{
 const C="portal:"+"c".repeat(40);
 return (async()=>{
  const [p]=parsePersonnel(JSON.stringify([record({autonomy:4,contactPersonId:C})]));assert.equal(p.contactPersonId,C);
  for(const bad of ["robert","portal:x",5])assert.throws(()=>parsePersonnel(JSON.stringify([record({contactPersonId:bad})])));
  const e=editablePersonnel(p);assert.equal(e.contactPersonId,C);
  assert.equal(normalizeEditable({...e,contactPersonId:null}).contactPersonId,null);
  assert.throws(()=>normalizeEditable({...e,contactPersonId:"portal:zz"}));
  assert.equal(applyEditable(p,{...e,contactPersonId:null}).contactPersonId,null);
  const {scopedPersonnel}=await bundle("src/lib/personnel-read-access.ts");
  assert.equal(scopedPersonnel([p],["agent-a"],[])[0].contactPersonId,undefined);
  const api=readFileSync("src/app/api/workforce/personnel/route.ts","utf8");
  assert.match(api,/Bezugsperson ist kein Portal-Benutzer/);
  assert.match(api,/next\.contactPersonId!==\(changes\.contactPersonId!==undefined\?changes\.contactPersonId:current\.contactPersonId\)/);
  assert.match(api,/contactOptions:await contactOptions\(\)/);
  const ui=readFileSync("src/components/personnel-preview.tsx","utf8");
  assert.match(ui,/\(nicht zugeordnet\)/);
 })();
});
