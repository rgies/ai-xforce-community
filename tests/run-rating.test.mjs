import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
// Nachträgliche Bewertung: Jeder abgeschlossene Lauf ist bewertbar, auch in Aufträgen ohne Abnahme.
const tasks=JSON.parse(readFileSync("n8n/workflows/tasks-api.json","utf8")),node=n=>tasks.nodes.find(x=>x.name===n);
const run=(name,rows,nodes)=>{const wrap=v=>{const l=v.map(json=>({json}));return {first:()=>l[0],all:()=>l,isExecuted:true};};return new Function("$input","$","$workflow","$execution",node(name).parameters.jsCode)(wrap(rows),n=>n in nodes?wrap(nodes[n]):{first(){},all:()=>[],isExecuted:false},{id:"wf"},{id:"1"}).map(i=>i.json);};
const ME="portal:"+"a".repeat(40),OTHER="portal:"+"b".repeat(40),RUN="11111111-1111-4111-8111-111111111111",OLD="22222222-2222-4222-8222-222222222222";
const receipt=(runId,x={})=>({runId,startedAt:"2026-12-20T08:00:00.000Z",finishedAt:"2026-12-20T08:05:00.000Z",executionId:"7",resultPreview:"Ergebnis",reviewNote:"",...x});
const row=(x={})=>({id:5,revision:3,title:"Wochenplan",description:"",expectedOutcome:"Plan",tags:"[]",assigneeType:"agent",assigneeId:"runtime-17",teamContextId:"",priority:"normal",status:"open",triggerType:"recurring",completionMode:"auto",reviewerId:"",createdBy:ME,ownerName:"Ada",result:"Ergebnis",runId:"",executionId:"",scheduleRule:"",taskAuthorization:"",work:"",runHistory:JSON.stringify([receipt(OLD),receipt(RUN)]),createdAt:"2026-12-01T08:00:00Z",updatedAt:"2026-12-20T08:05:00Z",...x});
const rate=({review={rating:"ok",note:""},runId=RUN,task=row(),person=ME,role="admin",source="portal"}={})=>{
 const body={action:"rate",id:5,revision:3,runId,review,userContext:{personId:person,displayName:"Ada",role,type:"human",channel:"PortalChat"},taskAccess:{version:1,source,teamIds:[]},workspaceVersion:2,workspaceMinor:1,...(source==="agent"?{agentScope:{callerWorkflowId:"runtime-17",teamId:"global"}}:{})};
 const api=[{body}],c=run("Configuration",api,{}),p=run("Prepare Action",[task],{Configuration:c,"Task API":api});
 return run("Apply Review",p,{Configuration:c,"Task API":api})[0];
};

test("Ein Klick bewertet einen abgeschlossenen Lauf ohne Abnahme und ändert sonst nichts",()=>{
 const before=row(),out=rate({task:before});assert.equal(out.route,"update");
 const {runHistory,revision,...rest}=out.row,{runHistory:h0,revision:r0,...same}=before;
 assert.deepEqual(rest,same,"Status, Termin und Ergebnis bleiben");assert.equal(revision,r0+1);
 const [old,rated]=JSON.parse(runHistory);assert.deepEqual(old,JSON.parse(h0)[0]);
 assert.deepEqual([rated.rating,rated.ratingNote,rated.ratedBy,rated.reviewedBy],["ok","","Ada",undefined]);
 assert.equal(out.learning,null,"die Stufe allein ist keine Beobachtung");
});

test("Der erste Satz wird Beobachtung, eine Korrektur nicht noch einmal",()=>{
 const first=rate({review:{rating:"bad",note:"Termine fehlen."}});
 assert.equal(first.learning.client_key,"task:5:"+RUN);assert.match(first.learning.insight,/^Nachträgliche Bewertung: unbrauchbar/);
 const again=rate({task:row({runHistory:first.row.runHistory}),review:{rating:"ok",note:"Termine fehlten teilweise."}});
 assert.equal(again.learning,null);assert.equal(JSON.parse(again.row.runHistory)[1].ratingNote,"Termine fehlten teilweise.");
});

test("Bewerten dürfen nur Auftraggeber und Administratoren im Portal, nie während eines Laufs",()=>{
 assert.equal(rate({person:OTHER}).route,"update","Administrator");
 assert.notEqual(rate({person:OTHER,role:"user"}).route,"update");
 assert.equal(rate({role:"user"}).route,"update","Auftraggeber");
 for(const status of ["running","approval","agentReview","reviewing","uncertain"])assert.equal(rate({task:row({status})}).status,409,status);
 for(const status of ["open","waiting","review","done","cancelled"])assert.equal(rate({task:row({status})}).route,"update",status);
 assert.equal(rate({runId:"33333333-3333-4333-8333-333333333333"}).status,409);
 assert.throws(()=>rate({source:"agent"}),/Ungültiger Agenten-Aufgabenaufruf|im Portal/,"KI-Mitarbeiter bewerten sich nicht selbst");
 assert.throws(()=>rate({runId:"x"}),/Ausführungs-ID/);
 for(const review of [undefined,{},{rating:"",note:" "},{rating:"super"},{rating:"ok",by:"x"}])assert.throws(()=>rate({review:review===undefined?null:review}),/Bewertung/);
});

test("Laufbelege nennen den ausführenden KI-Mitarbeiter",()=>{
 for(const n of ["Prepare Action","Prepare Outcome","Prepare Team State"])assert.match(node(n).parameters.jsCode,/r\.assigneeType==='agent'\?\{agentId:r\.assigneeId\}:\{\}/,n);
});

test("Portal bietet die Bewertung nur mit passender Workforce und Berechtigung an",async()=>{
 const out=await build({entryPoints:["src/lib/task-contract.ts"],bundle:true,write:false,platform:"node",format:"esm",alias:{"@":"./src"}});
 const c=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].contents).toString("base64"));
 const list=x=>c.parseTaskList({version:1,tasks:[],nextCursor:null,automationAvailable:true,taskAccessVersion:1,taskWorkspaceVersion:2,...x},true).runRatingAvailable;
 assert.equal(list({runRatingAvailable:true}),true);assert.equal(list({}),false);
 const t={assigneeType:"agent",status:"open",canManage:true};assert.equal(c.canRateRuns(t),true);
 for(const x of [{status:"running"},{status:"approval"},{canManage:false},{assigneeType:"human"}])assert.equal(c.canRateRuns({...t,...x}),false);
 const route=readFileSync("src/app/api/workforce/tasks/route.ts","utf8");
 assert.match(route,/if\(action==="rate"\)\{\s*if\(!scoped\)/);assert.match(route,/payload\.review=review;payload\.runId=body\.runId/);
 const win=readFileSync("src/components/task-window.tsx","utf8");
 assert.match(win,/rateable=!!task&&p\.full&&ctx\.runRatings&&canRateRuns\(task\)/);assert.match(win,/\{rateable&&rating\(h\)\}/);
});
