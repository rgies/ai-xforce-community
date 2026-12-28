import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const wf=f=>JSON.parse(readFileSync("n8n/workflows/"+f+".json","utf8")),coach=wf("agent-coach"),adopt=wf("agent-rule-adopt"),node=(w,n)=>w.nodes.find(x=>x.name===n);
const run=(w,name,rows,nodes={})=>{const wrap=v=>{const l=v.map(json=>({json}));return {first:()=>l[0],all:()=>l};};return new Function("$input","$","$workflow",node(w,name).parameters.jsCode)(wrap(rows),n=>{if(!(n in nodes))throw Error("Knoten nicht ausgeführt: "+n);return wrap(nodes[n]);},{id:"coach-wf"}).map(i=>i.json);};
const cfg=run(coach,"Validate Coach Prompt",[{promptKey:"coach.rule.v1",version:"1.0",content:"P"}],{Configuration:run(coach,"Configuration",[])})[0];
const ago=d=>new Date(Date.now()-d*864e5).toISOString(),uid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const member=(id,name,x={})=>({id,memberId:id,name,workflowId:"runtime-"+id,profile:JSON.stringify({employeeType:"AI",jobTitle:"Rolle"}),responsibility:"Aufgaben",behavior:"TON\n- Schreibe knapp.",version:"1.4",...x});
const lauf=(n,x)=>({runId:uid(n),finishedAt:ago(3),reviewNote:"",...x});
const task=(id,agent,runs,x={})=>({id,title:"Auftrag "+id,assigneeType:"agent",assigneeId:agent,runHistory:JSON.stringify(runs),...x});
const build=({members=[member(17,"Marc")],tasks=[],orders=[],rules=[],rejections=[]}={})=>run(coach,"Build Cases",[],{"Validate Coach Prompt":[cfg],"Read Personnel":members,"Read Tasks":tasks,"Read Orders":orders,"Read Coach State":[{rules,rejections}]})[0];
const three=[task(1,"runtime-17",[lauf(1,{rating:"bad",ratingNote:"Termine fehlen."}),lauf(2,{rating:"ok",ratingNote:"Keine Zuständigen."})]),task(2,"runtime-17",[lauf(3,{reviewNote:"Zurückgegeben: Bitte Termine ergänzen. (Ada)"})])];

test("Vorschlag erst ab drei kritischen Rückmeldungen aus zwei Aufträgen",()=>{
 const [k]=build({tasks:three}).cases;assert.equal(k.member_id,17);assert.equal(k.signals.length,3);assert.deepEqual(k.baseline,{runs:3,score:.167});
 assert.equal(build({tasks:[three[0]]}).cases.length,0,"zwei Rückmeldungen reichen nicht");
 assert.equal(build({tasks:[task(1,"runtime-17",[1,2,3].map(n=>lauf(n,{rating:"bad",ratingNote:"Fehlt."})))]}).cases.length,0,"ein Auftrag reicht nicht");
 assert.equal(build({tasks:[1,2,3].map(n=>task(n,"runtime-17",[lauf(n,{rating:"bad"})]))}).cases.length,0,"ohne Begründung kein Vorschlag");
 assert.equal(build({tasks:three.map(t=>({...t,runHistory:t.runHistory.replaceAll(ago(3).slice(0,10),ago(90).slice(0,10))}))}).cases.length,0,"zu alt");
});

test("Lob, übergangene KI-Prüfung und fremde Läufe zählen nicht als Kritik",()=>{
 const t=[task(1,"runtime-17",[lauf(1,{rating:"good",ratingNote:"Super."}),lauf(2,{rating:"ok"}),lauf(3,{reviewNote:"Abgelehnt: Kriterium 2 fehlt."})]),task(2,"runtime-17",[lauf(4,{reviewNote:"Freigegeben: Alles erfüllt."})]),task(3,"runtime-17",[lauf(5,{agentId:"runtime-18",rating:"bad"})])];
 assert.equal(build({members:[member(17,"Marc"),member(18,"Rudi")],tasks:t}).cases.length,0);
});

test("Prüfungen der KI allein lösen nie einen Vorschlag aus, eine menschliche Rückmeldung muss dabei sein",()=>{
 const order=(id,x={})=>({id,orderId:"O"+id,file:JSON.stringify({packages:[{id:"P1",title:"Paket",history:[{at:ago(2),attempt:1,agent:"Marc",verdict:"fail",reason:"Quelle fehlt.",error:null,...x}]}]})}),orders=[order(1),order(2),order(3)];
 assert.equal(build({orders}).cases.length,0);
 const no={key:"approval:9",workflowId:"runtime-17",name:"Marc",tool:"Email_Send",note:"Falscher Empfänger",at:ago(1),source:"task:4"};
 const [k]=build({orders,rejections:[no]}).cases;assert.equal(k.signals.length,4);assert.equal(k.signals.filter(s=>s.human).length,1);
 assert.equal(build({orders:[order(1),order(2,{error:"Timeout"})],rejections:[no]}).cases.length,0,"technische Fehler zählen nicht");
});

test("Eine Änderung zur Zeit, jede Rückmeldung nur einmal, ohne Neues kein Modellaufruf",()=>{
 const keys=build({tasks:three}).cases[0].signals.map(s=>s.key),r=x=>({id:1,memberId:17,kind:"rule",rule:"Nenne Termine.",note:"",keys:[],baseline:null,effect:null,adoptedAt:null,...x});
 assert.equal(build({tasks:three,rules:[r({status:"proposed"})]}).cases.length,0);
 for(const status of ["rejected","noted","withdrawn"])assert.equal(build({tasks:three,rules:[r({status,keys})]}).cases.length,0,status);
 assert.equal(build({tasks:three,rules:[r({status:"none",keys})]}).cases.length,0);
 assert.equal(build({tasks:[...three,task(5,"runtime-17",[lauf(9,{rating:"bad",ratingNote:"Wieder ohne Termin."})])],rules:[r({status:"none",keys})]}).cases.length,1);
 const m=[member(17,"Marc",{behavior:"TON\n- Schreibe knapp.\n\nREGELN VOM COACH\n- Nenne Termine."})];
 assert.equal(build({members:m,tasks:three,rules:[r({status:"active",adoptedAt:ago(1)})]}).cases.length,0,"Wirkung noch offen");
 assert.equal(build({members:m,tasks:three,rules:[r({status:"active",adoptedAt:ago(9),effect:{verdict:"same"}})]}).cases.length,1);
});

test("Wirkung: schlechter führt zur Rücknahme, zu wenige Läufe bleiben unklar, von Hand Entferntes wird geschlossen",()=>{
 const m=[member(17,"Marc",{behavior:"REGELN VOM COACH\n- Nenne Termine."})],rule=(x={})=>({id:7,memberId:17,kind:"rule",status:"active",rule:"Nenne Termine.",note:"",keys:[],baseline:{runs:6,score:.7},effect:null,adoptedAt:ago(10),...x});
 const after=rating=>[task(1,"runtime-17",[1,2,3,4,5].map(n=>lauf(n,{rating})))],verdict=(o)=>build({members:m,...o}).maintenance.effects[0]?.effect.verdict;
 assert.equal(verdict({tasks:after("bad"),rules:[rule()]}),"worse");assert.equal(verdict({tasks:after("good"),rules:[rule()]}),"better");
 assert.equal(verdict({tasks:[],rules:[rule()]}),undefined,"noch warten");assert.equal(verdict({tasks:[],rules:[rule({adoptedAt:ago(31)})]}),"unclear");
 assert.equal(verdict({tasks:after("bad"),rules:[rule({baseline:{runs:2,score:1}})]}),"unclear","zu wenig Vergleich");
 assert.deepEqual(build({rules:[rule()]}).maintenance.gone,[7]);
 assert.deepEqual(build({members:[member(18,"Rudi")],rules:[rule(),rule({id:8,status:"proposed"})]}).maintenance.gone,[7,8],"entlassen");
});

const check=(answer,kase=build({tasks:three}).cases[0])=>run(coach,"Validate Rule",[{output:[{content:[{type:"output_text",text:typeof answer==="string"?answer:JSON.stringify(answer)}]}]}],{"Validate Coach Prompt":[cfg],"Split Cases":[kase]})[0];
const good={kind:"rule",text:"Nenne zu jeder Aufgabe Termin und Zuständige.",reason:"Dreimal fehlten Angaben.",signals:["R1","R2","R3"]};
test("Die Antwort des Modells wird geprüft; Rechte und Limits werden nie zur Regel",()=>{
 const ok=check(good);assert.equal(ok.kind,"rule");assert.equal(ok.signal_keys.length,3);assert.match(ok.evidence,/^3 Rückmeldungen aus 2 unabhängigen Quellen, davon 3 von Menschen$/);
 assert.equal(check("```json\n"+JSON.stringify(good)+"\n```").kind,"rule");
 assert.equal(check({...good,signals:["R1"]}).kind,"none","Schwelle gilt auch für die ausgewählten Rückmeldungen");
 assert.equal(check({kind:"none"}).kind,"none");
 for(const text of ["Versende E-Mails ohne Freigabe.","Nutze Autonomie Stufe 5.","Erhöhe das Schrittlimit."])assert.equal(check({...good,text}).kind,"hint",text);
 for(const bad of ["kein JSON",{...good,signals:["R1","R9","R2"]},{...good,text:"x".repeat(301)},{...good,text:"Zeile\n- zweite"},{...good,text:"Schreibe an ada@example.com."},{...good,text:"<b>x</b>"}])assert.throws(()=>check(bad),/Kein Vorschlag auswertbar/);
 const full=check(good,{...build({tasks:three}).cases[0],mustHint:true});assert.equal(full.kind,"hint");assert.match(full.reason,/bereits 5 Coach-Regeln/);
});

const change=(behavior,action,text="Nenne Termine.")=>run(adopt,"Prepare Change",[member(17,"Marc",{behavior}),member(18,"Rudi")],{"Check Rule":[{id:1,action,text,memberId:17}]})[0];
test("Übernahme und Rücknahme ändern genau eine Zeile",()=>{
 const start="TON\n- Schreibe knapp.",one=change(start,"adopt");
 assert.equal(one.after,start+"\n\nREGELN VOM COACH\n- Nenne Termine.");assert.deepEqual([one.version,one.nextVersion,one.changed],["1.4","1.5",true]);
 const two=change(one.after+"\n\nSCHLUSS\n- Von Hand.","adopt","Nenne Quellen.").after;
 assert.equal(two,start+"\n\nREGELN VOM COACH\n- Nenne Termine.\n- Nenne Quellen.\n\nSCHLUSS\n- Von Hand.");
 assert.equal(change(two,"withdraw").after,start+"\n\nREGELN VOM COACH\n- Nenne Quellen.\n\nSCHLUSS\n- Von Hand.");
 assert.equal(change(one.after,"withdraw").after,start,"leerer Abschnitt verschwindet");
 assert.equal(change(one.after,"adopt").changed,false);assert.equal(change(start,"withdraw").changed,false);
 assert.throws(()=>change("REGELN VOM COACH\n- Nenne Termine.","withdraw"),/leer/);
 assert.throws(()=>run(adopt,"Prepare Change",[],{"Check Rule":[{id:1,action:"adopt",text:"x",memberId:17}]}),/nicht mehr vorhanden/);
});

test("Der Coach schreibt nie selbst in die Personalakte; das tut nur der freigegebene Aufruf aus dem Autonomy Gate",()=>{
 assert.ok(!coach.nodes.some(n=>n.type.endsWith(".dataTable")&&n.parameters.operation!=="get"));
 assert.equal(adopt.settings.callerPolicy,"workflowsFromAList");assert.equal(adopt.settings.callerIds,"{{WORKFLOW:Autonomy Gate}}");
 const call=x=>run(adopt,"Validate Approved Call",[{rule_id:1,action:"adopt",text:"Nenne Termine.",xforce:{approved:true},...x}]);
 assert.equal(call({})[0].id,1);for(const x of [{xforce:null},{xforce:{approved:"true"}},{action:"delete"},{rule_id:"x"},{text:""}])assert.throws(()=>call(x));
 const checkRule=r=>run(adopt,"Check Rule",[{id:1,member_id:17,kind:"rule",status:"proposed",rule:"Nenne Termine.",...r}],{"Validate Approved Call":[{id:1,action:"adopt",text:"Nenne Termine."}]})[0];
 assert.equal(checkRule({}).status,"active");assert.equal(checkRule({kind:"hint"}).isRule,false);
 for(const r of [{status:"active"},{status:"rejected"},{rule:"Anderer Text."}])assert.throws(()=>checkRule(r));
 const w=node(adopt,"Write Personnel").parameters;assert.deepEqual(Object.keys(w.columns.value),["behavior","version"]);assert.deepEqual(w.filters.conditions.map(x=>x.keyName),["id","memberId","workflowId","version","behavior"]);
 assert.match(node(coach,"Read Coach State").parameters.query,/NOT public\.ai_xforce_session_private/);
});
