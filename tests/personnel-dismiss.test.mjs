import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import pg from "pg";
const read=f=>readFileSync(new URL("../"+f,import.meta.url),"utf8");
const wf=JSON.parse(read("n8n/workflows/runtime-personnel-dismiss.json"));
const node=n=>wf.nodes.find(x=>x.name===n);

/** Führt den Workflow von der Anfrage bis zur Antwort im Speicher aus: Code, IF, Datentabellen; n8n-API und PostgreSQL als Attrappe. */
function run(body,{tables,http=()=>200,sql=()=>({result:{purged:true}})}){
 const ran=new Map(),calls=[];let nextId=1000;
 const evaluate=(v,json)=>typeof v==="string"&&v.startsWith("={{")?new Function("$","$json","return ("+v.slice(3,-2)+")")($,json):v;
 const $=n=>({isExecuted:ran.has(n),first:()=>ran.get(n)[0],all:()=>ran.get(n)});
 const table=p=>tables[/^\{\{TABLE:(.+)\}\}$/.exec(p.dataTableId.value)[1]];
 const exec=(n,items)=>{
  const p=n.parameters,json=items[0]?.json??{};
  switch(n.type.split(".")[1]){
   case "code":return new Function("$","$input","$json",p.jsCode)($,{all:()=>items,first:()=>items[0]},json);
   case "wait":return items;
   case "postgres":calls.push(n.name);return [{json:sql(n.name,p.options.queryReplacement?evaluate(p.options.queryReplacement,json):null)}];
   case "httpRequest":return items.map(i=>{const method=evaluate(p.method,i.json),url=evaluate(p.url,i.json);calls.push(method+" "+url.split("}}")[1]);return {json:{statusCode:http(method,url)}};});
   case "dataTable":{
    const rows=table(p),hit=r=>p.filters.conditions.every(c=>{const v=evaluate(c.keyValue,json),op=evaluate(c.condition,json);return op==="isEmpty"?r[c.keyName]==null||r[c.keyName]==="":r[c.keyName]===v;});
    let out;
    if(p.operation==="get")out=rows.map(r=>({...r}));
    else if(p.operation==="insert"){const r={id:nextId++,...Object.fromEntries(Object.entries(p.columns.value).map(([k,v])=>[k,evaluate(v,json)]))};rows.push(r);out=[r];}
    else if(p.operation==="update"){out=rows.filter(hit);out.forEach(r=>Object.assign(r,Object.fromEntries(Object.entries(p.columns.value).map(([k,v])=>[k,evaluate(v,json)]))));out=out.map(r=>({...r}));}
    else{out=rows.filter(hit);for(const r of out)rows.splice(rows.indexOf(r),1);}
    return out.length?out.map(json=>({json})):[{json:{}}];
   }
  }
  throw Error("Unbekannter Knoten "+n.type);
 };
 let name="Dismiss Runtime Agent",items=[{json:{body}}];ran.set(name,items);
 for(let i=0;i<80;i++){
  let branch=0;const n=node(name);
  if(i>0&&n.type.endsWith(".if")){const c=n.parameters.conditions.conditions[0];branch=evaluate(c.leftValue,items[0].json)===c.rightValue?0:1;ran.set(name,items);}
  else if(i>0){if(name==="Respond JSON")return {...items[0].json,calls,ran:[...ran.keys()]};items=exec(n,items);ran.set(name,items);}
  name=wf.connections[name].main[branch][0].node;
 }
 throw Error("Kein Ende");
}
const person=(over={})=>({id:1,memberId:7,name:"Lena",workflowId:"runtime-7",version:"1.2",profile:JSON.stringify({employeeType:"AI"}),email:"lena@example.com",emailAliases:null,responsibility:"R",behavior:"B",dna:null,teamIds:"[]",tools:"[]",skills:"[]",stakeholders:"[]",experts:"[]",...over});
const setup=(over={})=>({Teams:[{id:1,teamId:"default",version:3}],Personnel:[person(),person({id:2,memberId:8,name:"Omar",workflowId:"runtime-8",email:""})],"Personnel - Departures":[],
 Tasks:[{id:1,assigneeId:"runtime-7",status:"done",nextRunAt:null},{id:2,assigneeId:"runtime-8",reviewerId:"runtime-7",status:"done",nextRunAt:null}],
 "Agent Triggers":[{id:1,memberId:7,type:"email",workflowId:"mailflow7"},{id:2,memberId:7,type:"whatsapp",workflowId:"pluginflow"},{id:3,memberId:8,type:"email",workflowId:"mailflow8"}],
 "Email Accounts":[{id:1,memberId:7,smtpCredentialId:"smtp7",imapCredentialId:"imap7"},{id:2,memberId:8,smtpCredentialId:"smtp8",imapCredentialId:""}],"Email Sender Checks":[{id:1,memberId:7}],...over});
const request={memberId:7,expectedVersion:"1.2"};

test("Entlassen löst Postfach und Auslöser selbst und archiviert die vollständige Personalakte",()=>{
 const tables=setup(),r=run(request,{tables});
 assert.deepEqual([r.status,r.body],[200,{version:1,ok:true,memberId:7,workflowId:"runtime-7"}]);
 // Reihenfolge: Auslöser stoppen und löschen, dann erst die Credentials; der Workflow des Plugins bleibt unberührt.
 assert.deepEqual(r.calls,["POST /workflows/mailflow7/deactivate","DELETE /workflows/mailflow7","DELETE /credentials/smtp7","DELETE /credentials/imap7"]);
 assert.deepEqual(tables["Agent Triggers"].map(t=>t.memberId),[8]);assert.deepEqual(tables["Email Accounts"].map(t=>t.memberId),[8]);assert.equal(tables["Email Sender Checks"].length,0);
 assert.deepEqual(tables.Personnel.map(p=>p.memberId),[8]);assert.equal(tables.Tasks.length,2,"Aufgaben bleiben ohne purge");
 const [a]=tables["Personnel - Departures"];assert.equal(a.name,"Lena");assert.equal(JSON.parse(a.snapshot).email,"lena@example.com");
 assert.equal(tables.Teams[0].version,4);
});

test("Entlassen ohne Postfach und Auslöser ruft die n8n-API nicht auf, auch mit Adresse in der Personalakte",()=>{
 const tables=setup({"Agent Triggers":[],"Email Accounts":[],"Email Sender Checks":[]}),r=run(request,{tables});
 assert.equal(r.status,200);assert.deepEqual(r.calls,[]);
 // Gemeinsame Runtime als Workflow-ID (erster Mitarbeiter einer Installation)
 const master=setup({Personnel:[person({workflowId:"{{WORKFLOW:Agent Master Runtime}}"})],"Agent Triggers":[{id:1,memberId:7,type:"email",workflowId:"{{WORKFLOW:Agent Master Runtime}}"}],"Email Accounts":[]});
 const m=run(request,{tables:master});assert.equal(m.status,200);assert.deepEqual(m.calls,[],"die gemeinsame Runtime wird nie gelöscht");
});

test("Entlassen mit purge löscht Daten und Aufgaben und behält nur die gesperrte ID ohne Inhalt",()=>{
 const tables=setup();let params;
 const r=run({...request,purge:true},{tables,sql:(n,p)=>{if(p)params=JSON.parse(p[0]);return n==="Purge Agent Data"?{result:{purged:true}}:{ready:true};}});
 assert.deepEqual([r.status,r.body],[200,{version:1,ok:true,memberId:7,workflowId:"runtime-7",purged:true}]);
 assert.deepEqual(params,{memberId:7,workflowId:"runtime-7",name:"Lena"});
 assert.deepEqual(tables.Tasks.map(t=>t.id),[2],"Aufgaben anderer bleiben");
 const [a]=tables["Personnel - Departures"];assert.deepEqual([a.memberId,a.name,a.snapshot],[7,"Gelöscht #7","{}"]);
 assert.doesNotMatch(JSON.stringify(a),/Lena|lena@/);
});

test("Entlassen bricht vor jeder Entfernung ab: offene Aufgaben, eigener Workflow, Aliasse, veraltete Version",()=>{
 for(const [tables,req,error] of [
  [setup({Tasks:[{id:1,assigneeId:"runtime-7",status:"open",nextRunAt:null}]}),request,/Offene oder geplante Aufgaben/],
  [setup({Tasks:[{id:1,assigneeId:"runtime-7",status:"done",nextRunAt:"2027-01-01"}]}),request,/Offene oder geplante Aufgaben/],
  [setup({Personnel:[person({workflowId:"eigenerWorkflow"})]}),request,/Nur isolierte Runtime-Mitarbeiter/],
  [setup({Personnel:[person({emailAliases:'["l@example.com"]'})]}),request,/Nur isolierte Runtime-Mitarbeiter/],
  [setup(),{...request,expectedVersion:"1.1"},/Nur isolierte Runtime-Mitarbeiter/],
 ]){
  const r=run({...req,purge:true},{tables});assert.equal(r.status,409);assert.match(r.body.error,error);assert.deepEqual(r.calls,[]);
  assert.equal(tables["Email Accounts"].length,2);assert.equal(tables["Personnel - Departures"].length,0);assert.equal(tables.Teams[0].version,4,"Sperre wieder frei");
 }
});

test("Entlassen meldet Teilfehler, gibt die Sperre frei und lässt sich wiederholen",()=>{
 const tables=setup();
 const first=run(request,{tables,http:(m,u)=>u.endsWith("/credentials/imap7")?500:200});
 assert.equal(first.status,409);assert.match(first.body.error,/nicht entlassen/);
 assert.equal(tables.Personnel.length,2);assert.equal(tables["Email Accounts"].length,2);assert.equal(tables.Teams[0].version,4);
 const again=run(request,{tables,http:(m,u)=>u.endsWith("/credentials/imap7")?200:404});
 assert.equal(again.status,200,"bereits Entferntes gilt als erledigt");
 const failed=setup(),r=run({...request,purge:true},{tables:failed,sql:()=>({message:"Verbindung fehlgeschlagen"})});
 assert.equal(r.status,409);assert.match(r.body.error,/Daten nicht gelöscht/);
 assert.equal(failed.Personnel.length,2);assert.equal(failed.Tasks.length,2);assert.equal(failed.Teams[0].version,4);
 for(const n of ["Ensure Purge Function","Purge Agent Data","Deactivate Triggers","Remove Access"])assert.equal(node(n).onError,"continueRegularOutput",n+" darf die Verzeichnissperre nie hängen lassen");
});

test("Entlassen lehnt unbekannte Felder und Typen ab",()=>{
 for(const bad of [{...request,purge:"ja"},{...request,name:"Lena"},{memberId:7}])assert.throws(()=>run(bad,{tables:setup()}),/Ungültige Entlassungsanfrage/);
});

test("Portal bietet das Löschen nur an, wenn die AI-Workforce es meldet, und koppelt Portal- und n8n-Daten",()=>{
 const format=JSON.parse(read("n8n/workflows/personnel-api.json")).nodes.find(n=>n.name==="Format Personnel").parameters.jsCode;
 assert.match(format,/dismissPurgeEnabled:true/);
 const api=read("src/app/api/workforce/personnel/route.ts"),ui=read("src/components/personnel-preview.tsx"),store=read("src/lib/personnel-history.ts");
 assert.match(api,/if\(purge&&!state\.dismissPurgeEnabled\)return json/);assert.match(api,/if\(purge\)await purgePersonnelData\(config\.directoryUrl,current,dismiss\)/);
 assert.match(ui,/\{purgeEnabled&&<label className="checkbox-label">/);assert.match(ui,/setPurge\(false\);setDismissTarget\(base\)/,"Häkchen startet immer leer");assert.match(ui,/nicht umkehrbar/);
 assert.ok(store.indexOf("await dismiss();")<store.indexOf('query("COMMIT")'),"erst n8n, dann bestätigen");
});

test("Nach dem Entlassen schließt die Personalakte, statt die nächste zu zeigen; die Meldung erscheint in der Ansicht darunter",()=>{
 const ui=read("src/components/personnel-preview.tsx"),teams=read("src/components/teams-workspace.tsx"),chat=read("src/components/chat-panel.tsx");
 assert.match(ui,/if\(embedded\)\{onSaved\?\.\(\);embedded\.onDismissed\(target\.workflowId\?\?"",message,wipe\);return;\}/);
 // Nicht über closeDrawer/closeProfile: die sperren, solange die Akte noch „beschäftigt“ meldet.
 assert.match(teams,/function memberDismissed\([^)]*\)\{drawerState\.current=\{dirty:false,busy:false\};setDrawer\(null\);showNotice\.current=true;setNotice\(message\);\}/);
 assert.match(chat,/if \(!purged \|\| !messages\.some\(m => m\.agentId === workflowId\)\) return;/,"gelöschte Nachrichten verschwinden sofort aus dem offenen Gespräch");
 assert.match(teams,/onDismissed:memberDismissed/);assert.match(chat,/onDismissed: profileDismissed/);
 assert.match(chat,/setProfile\(null\); setProfileNotice\(message\);\s*setAgents\(old => old\.filter\(a => a\.id !== workflowId\)\)/);
});

const url=process.env.TEST_DATABASE_URL;
test("PostgreSQL: Löschfunktion trifft genau einen KI-Mitarbeiter und verträgt fehlende Tabellen",{skip:!url},async()=>{
 const client=new pg.Client({connectionString:url});await client.connect();
 try{
  // DDL ist transaktional: alles wird am Ende zurückgerollt.
  await client.query("BEGIN");
  for(const t of ["agent_logs","ai_xforce_approvals","agent_memory_entries","agent_chat_memory","ai_xforce_ingress","ai_xforce_coach_rules","ai_xforce_improve_findings","ai_xforce_improve_notes","ai_xforce_improve_metrics"])await client.query(`DROP TABLE IF EXISTS public.${t} CASCADE`);
  await client.query(node("Ensure Purge Function").parameters.query);
  const purge=async p=>(await client.query(node("Purge Agent Data").parameters.query,[JSON.stringify(p)])).rows[0].result;
  assert.deepEqual(await purge({memberId:7,workflowId:"runtime-7",name:"Lena"}),{purged:true,rows:{}});
  await client.query(`CREATE TABLE public.agent_logs(id serial,agent_name text,workflow_id text);CREATE TABLE public.ai_xforce_approvals(id serial,agent_name text,agent_workflow_id text,tool text,args jsonb);CREATE TABLE public.ai_xforce_coach_rules(id serial,member_id bigint);CREATE TABLE public.ai_xforce_improve_findings(id serial,member_id bigint);CREATE TABLE public.ai_xforce_improve_notes(id serial,member_id bigint);CREATE TABLE public.ai_xforce_improve_metrics(id serial,agent_name text,workflow_id text);
   CREATE TABLE public.agent_memory_entries(id serial,metadata jsonb);CREATE TABLE public.agent_chat_memory(id serial,session_id varchar(255));CREATE TABLE public.ai_xforce_ingress(id serial,member_id int);
   INSERT INTO public.agent_logs(agent_name,workflow_id) VALUES('Lena','runtime-7'),('Lena früher','runtime-7'),('Lena','runtime-77'),('Lena','alterWorkflow'),('Ted''s Test','master'),('Andere','master');
   INSERT INTO public.ai_xforce_approvals(agent_name,agent_workflow_id) VALUES('Lena','runtime-7'),('Omar','runtime-8'),('Ted''s Test','master');
   INSERT INTO public.ai_xforce_approvals(agent_name,agent_workflow_id,tool,args) VALUES('Agenten-Coach','coach','Agent_Rule_Adopt','{"member_id":7}'),('Agenten-Coach','coach','Agent_Rule_Adopt','{"member_id":77}');
   INSERT INTO public.ai_xforce_coach_rules(member_id) VALUES(7),(77);
   INSERT INTO public.ai_xforce_improve_findings(member_id) VALUES(7),(77),(NULL);INSERT INTO public.ai_xforce_improve_notes(member_id) VALUES(7),(77);INSERT INTO public.ai_xforce_improve_metrics(agent_name,workflow_id) VALUES('Lena','runtime-7'),('Andere','master');
   INSERT INTO public.agent_memory_entries(metadata) VALUES('{"agent_name":"Lena"}'),('{"agent_name":"Omar"}');
   INSERT INTO public.agent_chat_memory(session_id) VALUES('prototype:7:x'),('prototype:77:x'),('prototype:10:x');
   INSERT INTO public.ai_xforce_ingress(member_id) VALUES(7),(77);`);
  assert.deepEqual((await purge({memberId:7,workflowId:"runtime-7",name:"Lena"})).rows,{agent_logs:2,ai_xforce_approvals:2,ai_xforce_coach_rules:1,ai_xforce_improve_findings:1,ai_xforce_improve_notes:1,ai_xforce_improve_metrics:1,agent_memory_entries:1,agent_chat_memory:1,ai_xforce_ingress:1});
  assert.deepEqual((await purge({memberId:10,workflowId:"master",name:"Ted's Test"})).rows,{agent_logs:1,ai_xforce_approvals:1,ai_xforce_coach_rules:0,ai_xforce_improve_findings:0,ai_xforce_improve_notes:0,ai_xforce_improve_metrics:0,agent_memory_entries:0,agent_chat_memory:1,ai_xforce_ingress:0});
  assert.deepEqual((await client.query("SELECT agent_name,workflow_id FROM public.agent_logs ORDER BY id")).rows.map(r=>r.agent_name+"@"+r.workflow_id),["Lena@runtime-77","Lena@alterWorkflow","Andere@master"]);
  for(const bad of [{memberId:7,workflowId:"",name:"Lena"},{memberId:7,workflowId:"runtime-7"},{workflowId:"runtime-7",name:"Lena"}]){await client.query("SAVEPOINT s");await assert.rejects(purge(bad),/Ungültiger Löschauftrag/);await client.query("ROLLBACK TO s");}
 }finally{await client.query("ROLLBACK");await client.end();}
});

test("PostgreSQL: Portal löscht nur Nachrichten des KI-Mitarbeiters und nimmt alles zurück, wenn n8n nicht bestätigt",{skip:!url},async()=>{
 const schema="purgetest_"+randomUUID().replaceAll("-",""),pool=new pg.Pool({connectionString:url,max:2});
 const source=read("src/lib/personnel-history.ts").replaceAll("ai_portal",schema),fn=source.slice(source.indexOf("export async function purgePersonnelData")).replace("export ","").replace(/url:string,p:Pick<[^>]*>,dismiss:\(\)=>Promise<void>/,"url,p,dismiss");
 const purge=new Function("portalDataPool","ensureChatSchema","ensureSchema","scope",fn+"return purgePersonnelData;")(()=>pool,async()=>{},async()=>{},x=>x);
 const id=randomUUID,[only,mixed,other]=[id(),id(),id()];
 const count=async()=>(await pool.query(`SELECT (SELECT count(*) FROM ${schema}.conversations)::int c,(SELECT count(*) FROM ${schema}.messages)::int m,(SELECT count(*) FROM ${schema}.personnel_versions)::int v`)).rows[0];
 try{
  await pool.query(`CREATE SCHEMA ${schema};CREATE TABLE ${schema}.conversations(id uuid PRIMARY KEY);CREATE TABLE ${schema}.messages(id uuid PRIMARY KEY,conversation_id uuid REFERENCES ${schema}.conversations(id) ON DELETE CASCADE,agent_id text NOT NULL);CREATE TABLE ${schema}.personnel_versions(directory_scope text,member_id bigint)`);
  for(const c of [only,mixed,other])await pool.query(`INSERT INTO ${schema}.conversations VALUES($1)`,[c]);
  for(const [c,a] of [[only,"runtime-7"],[only,"runtime-7"],[mixed,"runtime-7"],[mixed,"runtime-8"],[other,"runtime-8"]])await pool.query(`INSERT INTO ${schema}.messages VALUES($1,$2,$3)`,[id(),c,a]);
  await pool.query(`INSERT INTO ${schema}.personnel_versions VALUES('u',7),('u',8),('anderes',7)`);
  await assert.rejects(purge("u",{memberId:7,workflowId:"runtime-7"},async()=>{throw Error("nicht bestätigt");}),/nicht bestätigt/);
  assert.deepEqual(await count(),{c:3,m:5,v:3});
  await assert.rejects(purge("u",{memberId:7,workflowId:""},async()=>{}),/Workflow-ID/);
  await purge("u",{memberId:7,workflowId:"runtime-7"},async()=>{});
  assert.deepEqual(await count(),{c:2,m:2,v:2});
  assert.equal((await pool.query(`SELECT 1 FROM ${schema}.conversations WHERE id=$1`,[only])).rowCount,0);
 }finally{await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await pool.end();}
});
