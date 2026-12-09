import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const wf=f=>JSON.parse(readFileSync(new URL(`../n8n/workflows/${f}.json`,import.meta.url),"utf8"));
const node=(f,name)=>wf(f).nodes.find(n=>n.name===name);
const composeCode=node("set-global-context","Compose Agent Prompt").parameters.jsCode;
const lib=new Function(composeCode.slice(0,composeCode.indexOf("const result=compose("))+"\nreturn {compose,decodePersonnel,renderDna,normalizeDna};")();

const roles=["Beobachter","Spezialist","Erfinder","Teamarbeiter","Wegbereiter","Koordinator","Umsetzer","Macher","Perfektionist"];
const dna={version:1,traits:{openness:3,conscientiousness:5,extraversion:3,agreeableness:5,composure:4},communication:{primary:"S",secondary:"G"},team:{primary:"Umsetzer",secondary:"Perfektionist"}};
const row=(over={})=>({id:1,memberId:1,name:"Pia",workflowId:"wf-pia",email:"pia@example.org",emailAliases:"[]",
  profile:JSON.stringify({jobTitle:"Assistenz",employeeType:"AI",summary:"",image:"",color:"blue",symbol:"☀",phone:"+491234567",contactPerson:"",language:"Deutsch",timezone:"Europe/Berlin",mission:"Klarheit schaffen."}),
  responsibility:"Organisieren.",behavior:"Offene Punkte nachhalten.",belbin:JSON.stringify(Object.fromEntries(roles.map(r=>[r,1]))),dna:JSON.stringify(dna),
  teamIds:"[]",tools:"[]",skills:"[]",stakeholders:"[]",experts:"[]",version:"1.0",...over});
const compose=r=>lib.compose([r],{masterContent:"MASTER",masterVersion:"1.0"},{agentName:"Pia",teamId:"global"},{version:1,insidePersona:"",afterPersona:"",skillKeys:[]}).col_1;

test("dna decoder accepts the contract and rejects invalid values",()=>{
 assert.deepEqual(lib.decodePersonnel(row()).dna,dna);
 assert.equal(lib.decodePersonnel(row({dna:""})).dna,null);
 assert.equal(lib.decodePersonnel(row({dna:null})).dna,null);
 for(const bad of [{...dna,traits:{...dna.traits,openness:6}},{...dna,communication:{primary:"S",secondary:"S"}},{...dna,team:{primary:null,secondary:"Macher"}},{...dna,extra:1}])
  assert.throws(()=>lib.normalizeDna(bad));
});

test("profile uses phone and mission, no whatsapp",()=>{
 const p=lib.decodePersonnel(row());
 assert.equal(p.profile.phone,"+491234567");
 assert.equal(p.profile.mission,"Klarheit schaffen.");
 assert.equal("whatsapp" in p.profile,false);
 assert.throws(()=>lib.decodePersonnel(row({profile:JSON.stringify({jobTitle:"x",employeeType:"AI",summary:"",image:"",color:"",symbol:"",whatsapp:"",contactPerson:"",language:"de",timezone:"Europe/Berlin"})})));
});

test("prompt renders DNA anchors, mission and phone, never Belbin",()=>{
 const p=compose(row());
 assert.match(p,/<mission>\nKlarheit schaffen\.\n<\/mission>/);
 assert.match(p,/Tel: \+491234567/);
 assert.doesNotMatch(p,/WA:|Belbin|\/5\)/);
 assert.match(p,/- Arbeitsweise: .*verifiziere Ergebnisse\./);
 assert.match(p,/überwiegend unterstützend .*; ergänzend analytisch/);
 assert.match(p,/nicht den Inhalt: Fehler, Risiken und Widerspruch benennst du immer klar/);
 assert.doesNotMatch(p,/Umsetzer|Perfektionist/,"team preference only in team runs");
});

test("without DNA only the honesty rule is rendered",()=>{
 const p=compose(row({dna:""}));
 assert.doesNotMatch(p,/Arbeitsweise:|Ton und Form:/);
 assert.match(p,/Fehler, Risiken und Widerspruch benennst du immer klar/);
});

test("personnel write path stores and guards dna",()=>{
 const w=node("personnel-api","Write Personnel").parameters;
 assert.ok(w.columns.value.dna);
 assert.ok(w.columns.schema.some(s=>s.id==="dna"));
 assert.ok(w.filters.conditions.some(c=>c.keyName==="dna"));
 const plan=node("personnel-api","Plan Personnel Change").parameters.jsCode;
 assert.match(plan,/"phone","contactPerson","language","timezone","mission"\]/);
 assert.match(plan,/dna:normalizeDna\(input\.changes\.dna\)/);
 for(const [f,n] of [["teams-write-api","Write Personnel"],["runtime-personnel-dismiss","Remove Active Personnel"]])
  assert.ok(node(f,n).parameters.filters.conditions.some(c=>c.keyName==="dna"),f);
 assert.match(node("runtime-personnel-create","Prepare Personnel").parameters.jsCode,/phone:'',.*mission:x\?x\.mission:''/);
});

test("no workflow template still uses the whatsapp profile field",()=>{
 for(const f of ["personnel-api","teams-api","teams-write-api","runtime-personnel-create","set-global-context"])
  assert.doesNotMatch(JSON.stringify(wf(f)),/"whatsapp"|whatsapp:''|\.whatsapp\b/,f);
});

import {build} from "esbuild";
const bundle=async f=>import("data:text/javascript;base64,"+Buffer.from((await build({entryPoints:[f],bundle:true,write:false,platform:"node",format:"esm"})).outputFiles[0].text).toString("base64"));
test("portal contract matches the n8n DNA contract and validates phone",async()=>{
 const {normalizeDna,validPhone}=await bundle("src/lib/agent-dna.ts");
 assert.deepEqual(normalizeDna(dna),lib.normalizeDna(dna));
 assert.equal(normalizeDna(null),null);
 for(const bad of [{...dna,traits:{...dna.traits,composure:0}},{...dna,communication:{primary:"X",secondary:null}},{...dna,team:{primary:"Macher",secondary:"Macher"}}]){assert.throws(()=>normalizeDna(bad));assert.throws(()=>lib.normalizeDna(bad));}
 assert.ok(validPhone("")&&validPhone("+4915112345678"));
 assert.ok(!validPhone("015112345678")&&!validPhone("+49 151 123"));
 const {normalizeEditable,editablePersonnel,editableFields}=await bundle("src/lib/personnel-management.ts");
 const p={memberId:1,workflowId:"a",profile:{name:"A",email:"",...Object.fromEntries(editableFields.map(k=>[k,""])),jobTitle:"J",language:"de",timezone:"Europe/Berlin"},belbin:Object.fromEntries(roles.map(r=>[r,0])),dna,responsibility:"r",behavior:"b",version:"1.0"};
 const e=editablePersonnel(p);
 assert.deepEqual(e.dna,dna);
 assert.equal(normalizeEditable({...e,dna:null}).dna,null);
 assert.throws(()=>normalizeEditable({...e,profile:{...e.profile,phone:"0151"}}));
 assert.throws(()=>{const {dna:_,...rest}=e;normalizeEditable(rest);});
});

test("portal preview renders exactly like the n8n working_style",async()=>{
 const {build}=await import("esbuild");
 const out=await build({entryPoints:["src/lib/agent-dna.ts"],bundle:true,write:false,platform:"node",format:"esm"});
 const ui=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
 const cases=[null,dna,ui.defaultDna(),{...dna,communication:{primary:"D",secondary:null}}];
 for(const t of ["openness","conscientiousness","extraversion","agreeableness","composure"])for(let v=1;v<=5;v++)cases.push({...dna,traits:{...dna.traits,[t]:v}});
 for(const d of cases)assert.equal(ui.renderDnaPreview(d),lib.renderDna(d));
 assert.deepEqual(ui.normalizeDna(ui.defaultDna()),ui.defaultDna());
});

test("style cards follow UI-06 and team preferences stay consistent",async()=>{
 const {build}=await import("esbuild");
 const bundle=async f=>{const o=await build({entryPoints:[f],bundle:true,write:false,platform:"node",format:"esm"});return import("data:text/javascript;base64,"+Buffer.from(o.outputFiles[0].text).toString("base64"));};
 const ui=await bundle("src/lib/agent-dna.ts");
 const d={...ui.defaultDna(),communication:{primary:"S",secondary:"G"}};
 assert.deepEqual(ui.chooseStyle(d,"G","primary").communication,{primary:"G",secondary:"S"},"swap when the secondary becomes primary");
 assert.deepEqual(ui.chooseStyle(d,"D","primary").communication,{primary:"D",secondary:"G"},"keep secondary otherwise");
 assert.equal(ui.chooseStyle(d,"S","primary"),d,"primary stays mandatory");
 assert.deepEqual(ui.chooseStyle(d,"S","secondary").communication,{primary:"G",secondary:"S"},"secondary on primary swaps");
 assert.deepEqual(ui.chooseStyle(d,"G","secondary").communication,{primary:"S",secondary:null},"second click clears secondary");
 const p={...d,communication:{primary:"S",secondary:null}};
 assert.equal(ui.chooseStyle(p,"S","secondary"),p,"no swap without secondary");
 assert.deepEqual(ui.chooseStyle(d,"I","secondary").communication,{primary:"S",secondary:"I"});
 for(const s of ["D","I","S","G"])for(const slot of ["primary","secondary"])assert.deepEqual(ui.normalizeDna(ui.chooseStyle(d,s,slot)),ui.chooseStyle(d,s,slot));
 const t={...d,team:{primary:"Umsetzer",secondary:"Perfektionist"}};
 assert.deepEqual(ui.chooseTeam(t,null,"Perfektionist").team,{primary:null,secondary:null});
 assert.deepEqual(ui.chooseTeam(t,"Perfektionist","Perfektionist").team,{primary:"Perfektionist",secondary:null});
 assert.equal(ui.dnaLevelLabels.length,5);
 const id=await bundle("src/lib/agent-identity.ts");
 assert.equal(id.identityColors.length>=24,true);
 assert.ok(id.identityColors.every(c=>id.validHexColor(c)));
 assert.equal(id.displayColor("blue"),"#4a9bd9");
 assert.equal(id.displayColor("#ABCDEF"),"#abcdef");
 assert.equal(id.displayColor("nonsense"),null);
 for(const ok of ["","☀️","👍🏽","👩‍👩‍👧‍👦","🏴󠁧󠁢󠁥󠁮󠁧󠁿"])assert.ok(id.validSymbol(ok),ok);
 for(const bad of ["ab","☀️☀️"," ","x".repeat(17)])assert.ok(!id.validSymbol(bad),bad);
});

test("change list names DNA, team and profile changes for the publish dialog",async()=>{
 const {build}=await import("esbuild");
 const o=await build({entryPoints:["src/lib/personnel-changes.ts"],bundle:true,write:false,platform:"node",format:"esm"});
 const {personnelChanges,changeSummary}=await import("data:text/javascript;base64,"+Buffer.from(o.outputFiles[0].text).toString("base64"));
 const profile={jobTitle:"A",summary:"",image:"",color:"blue",symbol:"",phone:"",contactPerson:"",language:"Deutsch",timezone:"Europe/Berlin",mission:""};
 const belbin=Object.fromEntries(roles.map(r=>[r,1]));
 const a={profile,belbin,dna:{...dna,team:{primary:null,secondary:null}},responsibility:"r",behavior:"b"};
 const b={...a,profile:{...profile,mission:"Klarheit",color:"#e68a40"},dna:{...dna,traits:{...dna.traits,conscientiousness:4},team:{primary:"Umsetzer",secondary:null}}};
 const c=personnelChanges(a,b);
 assert.deepEqual(c.map(x=>x.key).sort(),["color","dna.conscientiousness","dna.team","mission"].sort());
 assert.equal(c.find(x=>x.key==="dna.conscientiousness").to,"Hoch");
 assert.equal(c.find(x=>x.key==="dna.team").note,"Wirkt nur im Teamkontext");
 assert.deepEqual(personnelChanges(a,a),[]);
 assert.match(changeSummary(c),/Agenten-DNA/);
});
