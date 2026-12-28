import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const wf=n=>JSON.parse(readFileSync(new URL("../n8n/workflows/"+n+".json",import.meta.url),"utf8"));

test("Häufige Verzeichnisabfragen verdrängen keine Agentenläufe aus dem Laufspeicher von n8n",()=>{
 for(const n of ["team-member-list","workforce-capabilities-get"]){
  const s=wf(n).settings;assert.equal(s.saveDataSuccessExecution,"none",n);assert.notEqual(s.saveDataErrorExecution,"none","Fehler bleiben gespeichert");
 }
});

test("Die Meldung am Schrittlimit rät zu einem klareren Auftrag, nicht zu einem höheren Limit",()=>{
 const code=wf("agent-master-runtime").nodes.find(n=>n.name==="Explain Agent Limit").parameters.jsCode;
 const run=message=>new Function("$input","$",code)({first:()=>({json:{error:{message}}})},()=>({first:()=>({json:{maxIterations:10}})}))[0].json;
 const out=run("Max iterations (10) reached.");
 assert.equal(out.iterationLimitReached,true);assert.match(out.output,/10 Arbeitsschritten/);assert.match(out.output,/kleinere Schritte/);assert.doesNotMatch(out.output,/erhöhen|Limits/);
 assert.throws(()=>run("Bad request"),/Bad request/);
});
