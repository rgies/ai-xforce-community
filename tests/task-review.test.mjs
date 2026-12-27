import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
// Zwei KI-Abnahmen: die interne KI-Prüfung (ein Modellaufruf) und ein KI-Mitarbeiter mit eigenem Modell und nur lesenden Werkzeugen.
const wf=f=>JSON.parse(readFileSync("n8n/workflows/"+f+".json","utf8")),portal=wf("portal-api"),tasks=wf("tasks-api"),gate=wf("autonomy-gate"),runtime=wf("agent-master-runtime"),node=(w,n)=>w.nodes.find(x=>x.name===n);
const run=(w,name,input,nodes={})=>{const wrap=v=>{const l=v.map(json=>({json}));return {first:()=>l[0],all:()=>l,isExecuted:true};};return new Function("$input","$","$workflow","$execution",node(w,name).parameters.jsCode)(wrap(input),n=>n in nodes?wrap(nodes[n]):{first(){},all:()=>[],isExecuted:false},{id:"wf"},{id:"1"}).map(i=>i.json);};
const RUN="8d477ef7-f48b-4b3d-9c28-f936b1be7431",SESSION="00000001"+RUN.replace(/-/g,""),ME="portal:"+"a".repeat(40);
const evidence=JSON.stringify({title:"Leitfaden\nkurz",description:"Schreibe",expectedOutcome:"Drei Beispiele",result:"Siehe Dokument"});
const agents=[{name:"Kim",workflowId:"runtime-19"},{name:"Alt",workflowId:"agent-alt"}];
const ask=(agentId,role="admin")=>run(portal,"Validate Chat Request",[{teamMembers:agents}],{"POST Chat Message":[{body:{agentId,purpose:"task_review",message:evidence,sessionId:SESSION,teamId:"global",userContext:{personId:ME,displayName:"Ada",role,type:"human",channel:"PortalChat"}}}]})[0];

test("Interne KI-Prüfung bleibt ein Modellaufruf, KI-Mitarbeiter prüfen über die Runtime",()=>{
 const goes=j=>node(portal,"Review Request?").parameters.conditions.conditions.every(c=>j[c.leftValue.match(/\$json\.(\w+)/)[1]]===c.rightValue);
 const s=ask("system","user");assert.equal(goes(s),true);assert.equal(s.agentName,"KI-Prüfung");assert.equal(s.chatInput,evidence);
 const t=ask("runtime-19");assert.equal(goes(t),false);assert.match(t.chatInput,/Nur lesen/);assert.ok(t.chatInput.includes(evidence));assert.equal(t.dataInput,"Ergebnisprüfung: Leitfaden kurz");
 assert.equal(run(runtime,"Validate Request",[{...t,maxInputChars:300000}],{"Agent Request":[{}]})[0].agentName,"Kim","die Runtime nimmt den Prüfauftrag an");
 assert.throws(()=>ask("agent-alt"),/Runtime/);assert.equal(ask("runtime-19","user").role,"user","Prüfauftrag eines Benutzers");
 const c=portal.connections["Review Request?"].main;assert.equal(c[0][0].node,"Task Result Review");assert.equal(c[1][0].node,"Team Route?");
});

test("Nur ein eindeutiges Urteil zählt, alles andere entscheidet der Mensch",()=>{
 const reply=output=>JSON.parse(run(portal,"Format Chat Response",[{private:false}],{"Validate Chat Request":[ask("runtime-19")],"Call Agent Human Chat":[{output}],"Read Chat Privacy":[{private:false}]}).at(0).reply);
 assert.deepEqual(reply('{"decision":"approved","reason":"Belegt."}'),{decision:"approved",reason:"Belegt."});
 assert.equal(reply('```json\n{"decision":"rejected","reason":"Beispiel 3 fehlt."}\n```').reason,"Beispiel 3 fehlt.");
 assert.equal(reply('{"decision":"rejected","reason":"'+"x".repeat(3000)+'"}').reason.length,900);
 for(const o of ["Bestanden, alles gut.",'{"decision":"yes","reason":"x"}','{"decision":"approved","reason":""}',"Höchstzahl von 10 Arbeitsschritten erreicht"])assert.equal(reply(o).decision,"rejected",o);
});

test("In Prüfsitzungen ist nur Lesen erlaubt, Chat und Aufträge bleiben unverändert",()=>{
 const go=(sessionId,effect,effectRef=null)=>run(gate,"Decide",[],{"Validate Call":[{tool:"T",target:"wf1",effect,effectRef,args:{},canonical:"{}",token:"",approvalTtlDays:7,defaultAgentLevel:2}],"Resolve Context":[{context:{version:1,callerWorkflowId:"runtime-19",agentName:"Kim",sourceChannel:"PortalChat",sessionId,userContext:{type:"human",personId:ME,email:"ada@example.com"}}}],"Read Agent Personnel":[{id:1,name:"Kim",workflowId:"runtime-19",memberId:19,autonomy:5,tools:'["T"]',profile:'{"employeeType":"AI"}'}]})[0].route;
 assert.equal(go("Kim_portal_chat_"+SESSION,"read"),"allow");
 for(const e of ["internal","external"])assert.equal(go("Kim_portal_chat_"+SESSION,e),"blocked");
 assert.equal(go("Kim_portal_chat_"+SESSION,"external",{kind:"requester"}),"blocked","auch keine E-Mail an den Auftraggeber");
 for(const s of ["b".repeat(40),"00000000"+RUN.replace(/-/g,"")])for(const e of ["internal","external"])assert.equal(go("Kim_portal_chat_"+s,e),"allow");
});

test("Portal und Tasks API kennen die KI-Prüfung als Prüfer ohne KI-Mitarbeiter",async()=>{
 assert.match(node(tasks,"Apply Review").parameters.jsCode,/reviewRatingAvailable:true,systemReviewAvailable:true/);
 assert.match(node(tasks,"Validate Assignment").parameters.jsCode,/reviewerAllowed=r\.reviewerId==='system'\|\|!!r\.reviewerId&&runtimeId\(r\.reviewerId\)&&ids\.has/);
 const load=async f=>{const out=await build({entryPoints:[f],bundle:true,write:false,platform:"node",format:"esm",alias:{"@":"./src"}});return import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].contents).toString("base64"));};
 const c=await load("src/lib/task-contract.ts"),{mayAssignTask:may}=await load("src/lib/task-access-policy.ts"),t={assigneeType:"agent",assigneeId:"runtime-1",teamContextId:"",completionMode:"agent",reviewerId:c.SYSTEM_REVIEWER};
 assert.equal(c.assignmentAvailable(t,[{id:"runtime-1",name:"A"}],[]),true);assert.equal(c.assignmentAvailable({...t,reviewerId:"runtime-9"},[{id:"runtime-1",name:"A"}],[]),false);
 assert.equal(may({personId:ME,role:"admin",teamIds:[]},t,["runtime-1"],[]),true);assert.equal(may({personId:ME,role:"admin",teamIds:[]},{...t,reviewerId:"runtime-1"},["runtime-1"],[]),false);
 const list=x=>c.parseTaskList({version:1,tasks:[],nextCursor:null,automationAvailable:true,taskAccessVersion:1,...x},true).systemReviewAvailable;
 assert.equal(list({systemReviewAvailable:true}),true);assert.equal(list({}),false,"ältere Workforce: Option bleibt verborgen");
});

test("Die Auswahl zeigt beide Wege und bietet nur Runtime-Mitarbeiter als Prüfer an",async()=>{
 const out=await build({stdin:{contents:'import {createElement as h} from "react";import {renderToStaticMarkup as r} from "react-dom/server";import {ReviewPanel} from "./src/components/task-fields";export default p=>r(h(ReviewPanel,p));',resolveDir:process.cwd(),loader:"ts"},bundle:true,write:false,platform:"node",format:"cjs",jsx:"automatic",alias:{"@":"./src"},loader:{".css":"empty"}});
 const m={exports:{}};const {createRequire}=await import("node:module");new Function("module","exports","require",out.outputFiles[0].text)(m,m.exports,createRequire(import.meta.url));
 const html=(draft,systemReview=true)=>m.exports.default({task:null,draft:{assigneeType:"agent",assigneeId:"runtime-1",completionMode:"auto",reviewerId:"",expectedOutcome:"x",...draft},ctx:{agents:[{id:"runtime-1",name:"Ada"},{id:"runtime-19",name:"Kim"},{id:"agent-alt",name:"Altbestand"}],teams:[],people:[],extras:false,systemReview},onChange(){},close(){}});
 assert.match(html({}),/KI-Prüfung/);assert.doesNotMatch(html({},false),/KI-Prüfung/);
 const pick=html({completionMode:"agent",reviewerId:"runtime-19"});assert.match(pick,/Kim/);assert.doesNotMatch(pick,/Altbestand|>Ada</);
 assert.doesNotMatch(html({completionMode:"agent",reviewerId:"system"}),/Welcher KI-Mitarbeiter/);
 assert.match(html({completionMode:"agent",reviewerId:"system",expectedOutcome:""}),/Erwartetes Ergebnis \(Pflicht\)/);
});
