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
 assert.match(ui,/autonomyNote=[^\n]*\(t\.autonomy\?\?null\)===\(d\.autonomy\?\?null\)\?"":" Die Autonomiestufe unterstützt/);assert.equal(ui.split("autonomyNote(").length-1,2,"beim Anlegen und beim Ändern");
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

test("autonomy control: matrix per level, standard vs explicit A2, read-only and both views use the shared control",async()=>{
 const {AUTONOMY_LEVELS,AUTONOMY_EFFECT_LABELS,DEFAULT_AUTONOMY}=await bundle("src/lib/autonomy.ts");
 const matrix=AUTONOMY_LEVELS.map(l=>[l.effects.read,l.effects.internal,l.effects.external].map(e=>AUTONOMY_EFFECT_LABELS[e]).join("|"));
 assert.deepEqual(matrix,[
  "Selbstständig|Gesperrt|Gesperrt",
  "Selbstständig|Mit Freigabe|Gesperrt",
  "Selbstständig|Mit Freigabe|Mit Freigabe",
  "Selbstständig|Selbstständig|Mit Freigabe",
  "Selbstständig|Selbstständig|Selbstständig"]);
 assert.deepEqual(AUTONOMY_LEVELS.map(l=>l.short),["Beobachten","Vorbereiten","Mit Freigabe","Intern frei","Vollautonom"]);
 assert.equal(DEFAULT_AUTONOMY,2);
 const c=readFileSync("src/components/autonomy-control.tsx","utf8");
 assert.match(c,/role="radiogroup"/);assert.match(c,/role="radio" aria-checked=\{checked\}/);
 assert.match(c,/checked=\{value===null\}/);assert.match(c,/onChange\(e\.target\.checked\?null:fallback\.explicit\)/);
 assert.match(c,/disabled=\{disabled\}/);assert.match(c,/level!==value\)onChange\(level\)/);
 const ui=readFileSync("src/components/personnel-preview.tsx","utf8");
 assert.match(ui,/<AutonomyControl label="Autonomiestufe" value=\{p\.autonomy\} disabled=\{!admin\|\|locked\}/);
 assert.match(ui,/explicit:DEFAULT_AUTONOMY/);assert.doesNotMatch(ui,/<option value="">Standard/);
 const task=readFileSync("src/components/task-fields.tsx","utf8");
 assert.match(task,/AUTONOMY_LEVELS\.map\(l=><Option[^>]*on=\{d\.autonomy===l\.level\}/);
 assert.match(task,/label="Wie in der Personalakte" onPick=\{\(\)=>set\(null\)\}/);
 const css=readFileSync("src/components/autonomy-control.css","utf8");
 assert.doesNotMatch(css,/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
 const g=readFileSync("src/app/globals.css","utf8");
 for(const n of [1,2,3,4,5])for(const k of ["","-strong","-bg","-ink","-light","-on"])assert.match(g,new RegExp("--color-autonomy-"+n+k+":"));
});

test("personnel header shows the autonomy level instead of the network graphic and opens the autonomy card",()=>{
 const ui=readFileSync("src/components/personnel-preview.tsx","utf8");
 assert.match(ui,/p\.profile\.employeeType==="AI"&&p\.autonomy!==undefined\?<AutonomyBadge level=\{p\.autonomy\?\?DEFAULT_AUTONOMY\} standard=\{p\.autonomy===null\} onOpen=\{goAutonomy\}\/>:<div className="personnel-version">/);
 assert.match(ui,/function goAutonomy\(\)\{selectTab\("Profil"\);[^}]*getElementById\("profile-autonomy"\)/);
 const c=readFileSync("src/components/autonomy-control.tsx","utf8");
 assert.match(c,/export function AutonomyBadge/);assert.match(c,/Autonomie\{standard\?" · Standard":""\}/);
 const css=readFileSync("src/components/autonomy-control.css","utf8");
 assert.match(css,/\.autonomy-badge\[data-level="4"\]/);assert.match(css,/@media\(max-width:700px\)\{\n  \.autonomy-badge\{flex-direction:row/);
});

test("task card shows only an own task level as chip, never for workflow tasks",()=>{
 const ui=readFileSync("src/components/task-focus-card.tsx","utf8");
 assert.match(ui,/\{cards&&!human&&t\.assigneeType!=="workflow"&&t\.autonomy&&<AutonomyChip level=\{t\.autonomy\}\/>\}/);
 const c=readFileSync("src/components/autonomy-control.tsx","utf8");
 assert.match(c,/export function AutonomyChip/);assert.match(c,/A\{level\} · \{current\.short\}/);
});

test("capability effects: only catalog tools and known effects; chip shows strictest status at the level",async()=>{
 const {capabilityEffects}=await bundle("src/lib/personnel-management.ts");
 const {toolEffectChip}=await bundle("src/lib/autonomy.ts");
 const eff=capabilityEffects({A:["external","read"],B:null,C:["oops"],D:[],E:["internal","internal"],X:["read"]},["A","B","C","D","E"]);
 assert.deepEqual(eff,{A:["read","external"],B:null});
 assert.deepEqual(capabilityEffects("nope",["A"]),{});
 assert.deepEqual(toolEffectChip(["external"],4),{text:"Außenwirkung",status:"approval",label:"Mit Freigabe"});
 assert.deepEqual(toolEffectChip(["read","external"],4),{text:"Lesen · Außenwirkung",status:"approval",label:"Mit Freigabe · je nach Aufruf"});
 assert.deepEqual(toolEffectChip(["internal"],1),{text:"Intern",status:"blocked",label:"Gesperrt"});
 assert.deepEqual(toolEffectChip(["read"],1),{text:"Lesen",status:"free",label:"Selbstständig"});
 assert.deepEqual(toolEffectChip(null,5),{text:"",status:"none",label:"Ohne Stufenprüfung"});
 assert.equal(toolEffectChip(["read"],9),null);
});

test("personnel file: who receives e-mails follows from level and reachability, like the gate decides",async()=>{
 const {mailRecipients}=await bundle("src/lib/autonomy.ts");
 const table=reach=>[1,2,3,4,5].map(l=>mailRecipients(l,reach).map(r=>r.effect));
 assert.deepEqual(table("internal"),[["free","blocked","blocked"],["free","approval","blocked"],["free","approval","approval"],["free","free","approval"],["free","free","free"]]);
 assert.deepEqual(table("public")[4],["free","free","approval"],"Public: nach außen nie ohne Freigabe");
 assert.deepEqual(mailRecipients(9,"internal"),[]);
 const src=readFileSync("src/components/personnel-preview.tsx","utf8");
 assert.match(src,/mailRecipients\(p\.autonomy\?\?DEFAULT_AUTONOMY,p\.reachability\)/);
});
