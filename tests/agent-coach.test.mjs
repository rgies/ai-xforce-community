import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
// Übernahme einer freigegebenen Verhaltensregel in die Personalakte; was der Coach erkennt, prüft self-improvement.test.mjs.
const adopt=JSON.parse(readFileSync("n8n/workflows/agent-rule-adopt.json","utf8")),node=(w,n)=>w.nodes.find(x=>x.name===n);
const run=(w,name,rows,nodes={})=>{const wrap=v=>{const l=v.map(json=>({json}));return {first:()=>l[0],all:()=>l};};return new Function("$input","$",node(w,name).parameters.jsCode)(wrap(rows),n=>{if(!(n in nodes))throw Error("Knoten nicht ausgeführt: "+n);return wrap(nodes[n]);}).map(i=>i.json);};
const member=(id,name,x={})=>({id,memberId:id,name,workflowId:"runtime-"+id,profile:JSON.stringify({employeeType:"AI",jobTitle:"Rolle"}),responsibility:"Aufgaben",behavior:"TON\n- Schreibe knapp.",version:"1.4",...x});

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

test("Nur der freigegebene Aufruf aus dem Autonomy Gate ändert die Personalakte",()=>{
 assert.equal(adopt.settings.callerPolicy,"workflowsFromAList");assert.equal(adopt.settings.callerIds,"{{WORKFLOW:Autonomy Gate}}");
 const call=x=>run(adopt,"Validate Approved Call",[{rule_id:1,action:"adopt",text:"Nenne Termine.",xforce:{approved:true},...x}]);
 assert.equal(call({})[0].id,1);for(const x of [{xforce:null},{xforce:{approved:"true"}},{action:"delete"},{rule_id:"x"},{text:""}])assert.throws(()=>call(x));
 const checkRule=r=>run(adopt,"Check Rule",[{id:1,member_id:17,kind:"rule",status:"proposed",rule:"Nenne Termine.",...r}],{"Validate Approved Call":[{id:1,action:"adopt",text:"Nenne Termine."}]})[0];
 assert.equal(checkRule({}).status,"active");assert.equal(checkRule({kind:"hint"}).isRule,false);
 for(const r of [{status:"active"},{status:"rejected"},{rule:"Anderer Text."}])assert.throws(()=>checkRule(r));
 const w=node(adopt,"Write Personnel").parameters;assert.deepEqual(Object.keys(w.columns.value),["behavior","version"]);assert.deepEqual(w.filters.conditions.map(x=>x.keyName),["id","memberId","workflowId","version","behavior"]);
});
