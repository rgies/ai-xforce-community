import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import pg from "pg";
import {EMAIL_DRAFT_GUIDANCE,portalChatMessage} from "../src/lib/workforce-gateway.ts";
const wf=f=>JSON.parse(readFileSync(new URL("../n8n/workflows/"+f+".json",import.meta.url),"utf8"));
const node=(w,name)=>w.nodes.find(n=>n.name===name);
const consolidate=wf("agent-memory-consolidate"),context=wf("set-global-context"),log=wf("agent-log-write"),coach=wf("agent-coach");
const insert=node(log,"Insert Agent Log").parameters.query,replaceSql=node(consolidate,"Replace Older Memory").parameters.query;
const call=(code,refs,input=[])=>{
 const $=n=>{const items=(refs[n]??[]).map(json=>({json}));return {first:()=>items[0],item:items[0],all:()=>items,isExecuted:n in refs};};
 return new Function("$","$input","$json",code)($,{first:()=>({json:input[0]}),all:()=>input.map(json=>({json}))},input[0]);
};

// 1. Der Formathinweis des Portals ist keine Nachricht des Menschen.
const identity=input=>call(node(context,"Resolve Agent Memory Identity").parameters.jsCode,{"When Executed by Another Workflow":[input]},[input])[0].json;
test("Gedächtnissuche: der Formathinweis des Portals bestimmt die Suche nicht",()=>{
 const person="portal:"+"a".repeat(40),base={agentName:"Lena",sourceChannel:"PortalChat",sessionId:"portal_chat_"+"b".repeat(40),agentWorkflowId:"runtime-7",userContext:JSON.stringify({type:"human",channel:"PortalChat",personId:person,displayName:"Alex",role:"admin"})};
 const q=m=>identity({...base,dataInput:m,chatInput:m}).memoryQuery;
 assert.match(EMAIL_DRAFT_GUIDANCE,/^\n\n\[Portal-Ausgabeformat: [^\]]*\]$/,"ändert sich die Form, müssen Log und Gedächtnissuche mitziehen");
 assert.equal(q(portalChatMessage("Welche Termine habe ich heute?")),"Welche Termine habe ich heute?");
 assert.equal(q("Nutze [Klammern: so] bitte"),"Nutze [Klammern: so] bitte");
});

// 2. Laden allein hält eine Erinnerung nicht am Leben.
test("Nutzung zählt nur bei passenden Erinnerungen oder wenn danach gefragt wurde",()=>{
 const person="portal:"+"a".repeat(40)+":admin",code=node(context,"Inject Agent Memory Context").parameters.jsCode;
 const hit=(id,score)=>({score,document:{pageContent:"Notiz "+id,metadata:{memory_id:id,agent_name:"Lena",person_id:person,team_id:"global",status:"active",memory_type:"explicit_memory",importance:"5"}}});
 const hits=[hit("nah",0.45),hit("grenze",0.65),hit("fern",0.71)];
 const run=memoryIntent=>call(code,{"Resolve Agent Memory Identity":[{agentName:"Lena",personId:person,teamId:"global",memoryIntent,explicitRecallIntent:false}],"Agent Memory Recall":hits},hits)[0].json;
 assert.equal(run(false).agentMemoryCount,3,"geladen wird wie bisher");
 assert.deepEqual(run(false).agentMemoryIds,["nah","grenze"]);
 assert.deepEqual(run(true).agentMemoryIds,["nah","grenze","fern"]);
});

// 3. Eine Korrektur ist der alten Aussage fast gleich und darf nicht als Bestätigung untergehen.
const match=(memory,old,{score=0.04,pinned}={})=>call(node(consolidate,"Match Similar Memory").parameters.jsCode,
 {"Has Memory Entry":[{agentName:"Lena",personId:"p",teamId:"global",memory,memoryId:"neu"}],"Set Config":[{dedupMaxDistance:0.1}]},
 [{score,document:{pageContent:old,metadata:{memory_id:"alt",agent_name:"Lena",person_id:"p",team_id:"global",status:"active",...(pinned?{pinned}:{})}}}])[0].json;
test("fast gleiche Erinnerung: gleicher Wortlaut frischt auf, anderer ersetzt, angeheftet bleibt, fremd wird neu",()=>{
 const pick=r=>[r.knownMemoryId,r.replacedMemoryId],old="Bevorzugt Termine vormittags.";
 assert.deepEqual(pick(match("bevorzugt  Termine vormittags",old)),["alt",""]);
 assert.deepEqual(pick(match("Bevorzugt Termine nachmittags.",old)),["","alt"]);
 assert.deepEqual(pick(match("Bevorzugt Termine nachmittags.",old,{pinned:"true"})),["alt",""]);
 assert.deepEqual(pick(match("Bevorzugt Termine nachmittags.",old,{pinned:"false"})),["","alt"]);
 assert.deepEqual(pick(match("Arbeitet in München.",old,{score:0.5})),["",""]);
 const c=consolidate.connections;
 assert.equal(c["Store Agent Memory"].main[0][0].node,"Replace Older Memory");
 assert.equal(c["Replace Older Memory"].main[0][0].node,"Store One Memory at a Time");
 assert.equal(node(consolidate,"Replace Older Memory").executeOnce,true);
});

// 4. Persönliches gilt auch im Team, Team-Erinnerungen bleiben im Team.
const team="0b7c1c4e-1111-4222-8333-944445555666";
test("Teamkontext: persönliche und Team-Erinnerungen gemeinsam nach Ähnlichkeit, nichts aus fremden Teams oder von anderen",()=>{
 const person="portal:"+"a".repeat(40)+":admin",code=node(context,"Inject Agent Memory Context").parameters.jsCode;
 const hit=(id,score,m={})=>({score,document:{pageContent:"Notiz "+id,metadata:{memory_id:id,agent_name:"Lena",person_id:person,team_id:"global",status:"active",memory_type:"preference",importance:"4",...m}}});
 const inTeam={agentName:"Lena",personId:person,teamId:team,teamName:"Vertrieb",teamAgentNames:["Lena"],memoryIntent:false,explicitRecallIntent:false};
 const teamHits=[hit("team",0.5,{team_id:team}),hit("fremdesTeam",0.1,{team_id:"default"})],personal=[hit("persoenlich",0.4),hit("andere",0.1,{person_id:"portal:"+"b".repeat(40)+":user"}),{}];
 const ids=(ctx,refs)=>call(code,{"Resolve Agent Memory Identity":[ctx],"Verify Team Membership":[ctx],...refs},personal)[0].json.agentMemoryIds;
 assert.deepEqual(ids(inTeam,{"Agent Memory Recall":teamHits,"Agent Memory Recall - Personal":personal}),["persoenlich","team"]);
 assert.deepEqual(ids({...inTeam,teamId:"global"},{"Agent Memory Recall":[...teamHits,...personal]}),["persoenlich"],"ohne Team keine Team-Erinnerung");
 const c=context.connections,next=(n,i=0)=>c[n].main[i].map(x=>x.node);
 assert.deepEqual(next("Agent Memory Recall"),["Team Memory Context?"]);
 assert.deepEqual([next("Team Memory Context?"),next("Team Memory Context?",1)],[["Agent Memory Recall - Personal"],["Inject Agent Memory Context"]]);
 assert.deepEqual(next("Agent Memory Recall - Personal"),["Inject Agent Memory Context"]);
 const filter=Object.fromEntries(node(context,"Agent Memory Recall - Personal").parameters.options.metadata.metadataValues.map(v=>[v.name,v.value]));
 assert.deepEqual(Object.keys(filter).sort(),["agent_name","person_id","status","team_id"]);assert.equal(filter.team_id,"global");
 assert.equal(node(context,"Agent Memory Recall - Personal").executeOnce,true);
});

// 5. Ein Gedächtnis bekommen nur Personen, die es im Portal sehen und löschen können.
test("E-Mails werden nie dem Inhaber zugeordnet, auch nicht beim Abruf",()=>{
 assert.equal(identity({agentName:"Lena",sourceChannel:"Email",sessionId:"Lena_dialog_admin@example.com",dataInput:"Hallo"}).personId,"email:admin@example.com");
 assert.doesNotMatch(JSON.stringify([consolidate,context]),/CONFIG:Owner Email/);
});

const url=process.env.TEST_DATABASE_URL;
test("PostgreSQL: Ersetzen übernimmt Kennung und Zähler, Log ohne Formathinweis, Coach erkennt kurze Zustimmung",{skip:!url},async()=>{
 const client=new pg.Client({connectionString:url});await client.connect();
 try{
  await client.query("BEGIN");
  for(const t of ["agent_logs_private","agent_logs","agent_memory_entries"])await client.query(`DROP TABLE IF EXISTS public.${t} CASCADE`);
  await client.query("CREATE TABLE public.agent_memory_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),text text,metadata jsonb)");
  const add=(text,m)=>client.query("INSERT INTO public.agent_memory_entries(text,metadata) VALUES($1,$2)",[text,{status:"active",agent_name:"Lena",...m}]);
  await add("Bevorzugt Termine vormittags.",{memory_id:"alt",memory_type:"explicit_memory",retention:"long",importance:5,expires_at:"2027-12-01",use_count:"7",confirmations:"1",created_at:"2026-12-01"});
  await add("Andere Notiz.",{memory_id:"fremd"});
  await add("Bevorzugt Termine nachmittags.",{memory_id:"neu",memory_type:"preference",retention:"medium",importance:4,expires_at:"2027-06-01",created_at:"2027-01-02"});
  const replace=async(a,b)=>(await client.query(replaceSql,[a,b])).rows[0];
  assert.deepEqual(await replace("","neu"),{replaced:0,removed:0});
  assert.deepEqual(await replace("weg","neu"),{replaced:0,removed:0});
  assert.deepEqual(await replace("alt","fehlt"),{replaced:0,removed:0},"ohne neue Fassung bleibt die alte");
  assert.deepEqual(await replace("alt","neu"),{replaced:1,removed:1});
  const rows=(await client.query("SELECT text,metadata m FROM public.agent_memory_entries ORDER BY text")).rows;
  assert.deepEqual(rows.map(r=>r.text),["Andere Notiz.","Bevorzugt Termine nachmittags."]);
  const m=rows[1].m;
  assert.deepEqual([m.memory_id,m.previous_text,m.confirmations,m.use_count,m.importance,m.expires_at,m.memory_type,m.retention,m.created_at,m.status],["alt","Bevorzugt Termine vormittags.","2","7","5","2027-12-01","explicit_memory","long","2027-01-02","active"]);

  await client.query(node(log,"Create or Migrate Agent Log Table").parameters.query);
  const write=(text,session="Lena_portal_chat_"+"b".repeat(40))=>client.query(insert,["Lena","1.0","PortalChat",session,"1","runtime-7",text,"Gern.",null,"global",""]);
  const sent=portalChatMessage("ok, bitte veröffentlichen");
  await write(sent);await write("Zeile 1\n[Notiz: bleibt]");await write(null);
  assert.deepEqual((await client.query("SELECT user_input FROM agent_logs ORDER BY id")).rows.map(r=>r.user_input),["ok, bitte veröffentlichen","Zeile 1\n[Notiz: bleibt]",null]);
  const pattern=node(coach,"Read Improve State").parameters.query.match(/l\.user_input ~\* ('[^']+')/)[1],confirmed=async t=>(await client.query(`SELECT $1::text ~* ${pattern} AS hit`,[t])).rows[0].hit;
  assert.equal(await confirmed(sent),false,"mit Hinweis wurde die Zustimmung nie erkannt");
  assert.equal(await confirmed("ok, bitte veröffentlichen"),true);
  await client.query("INSERT INTO public.ai_xforce_private_sessions(session_hash) VALUES($1) ON CONFLICT DO NOTHING",["c".repeat(40)]);
  await write(sent,"Lena_portal_chat_"+"c".repeat(40));
  assert.deepEqual((await client.query("SELECT l.user_input,p.user_input AS private FROM agent_logs l JOIN agent_logs_private p ON p.log_id=l.id")).rows,[{user_input:null,private:"ok, bitte veröffentlichen"}]);
 }finally{await client.query("ROLLBACK");await client.end();}
});

test("PostgreSQL: nur bestätigte Personen werden ausgewertet, alles andere gilt ohne Modellaufruf als verarbeitet",{skip:!url},async()=>{
 const client=new pg.Client({connectionString:url});await client.connect();
 const owner="portal:"+"a".repeat(40)+":admin",load=node(consolidate,"Load Unprocessed Agent Logs").parameters.query;
 const rows=[["PortalChat","Lena_portal_chat_1",owner],["TeamDelegation","Lena_team_delegate_1","portal:"+"b".repeat(40)+":user"],["PortalChat","Lena_portal_chat_2",null],["PortalChatRestricted","Lena_portal_chat_3","portal:"+"b".repeat(40)+":user"],
  ["Email","Lena_dialog_admin@example.com",null],["InternalChat","Lena_intern_chat_message_1",null],["whatsapp","Lena_dialog_+49 151 0000001",null],["whatsapp","Lena_dialog_+49 151 0000002",null],["Talk with Tom","Lena_x",null]];
 const expected={[owner]:[1,2,6,7],owner:[1,2],"":[1,2]};
 try{
  for(const [ownerId,ids] of [...Object.entries(expected),[null,[1,2]]]){
   await client.query("BEGIN");
   for(const t of ["agent_logs_private","agent_logs","agent_memory_processed_logs"])await client.query(`DROP TABLE IF EXISTS public.${t} CASCADE`);
   await client.query("CREATE TABLE agent_logs(id int PRIMARY KEY,timestamp timestamp DEFAULT now(),agent_name text,source_channel text,session_id text,person_id text,team_id text DEFAULT 'global',user_input text DEFAULT 'x',agent_output text DEFAULT 'y')");
   await client.query("CREATE TABLE agent_memory_processed_logs(log_id bigint PRIMARY KEY,processed_at timestamptz DEFAULT now())");
   for(const [i,r] of rows.entries())await client.query("INSERT INTO agent_logs(id,agent_name,source_channel,session_id,person_id) VALUES($1,'Lena',$2,$3,$4)",[i+1,...r]);
   const run=async()=>(await client.query(load,["2026-01-01",100,"491510000001",ownerId])).rows.map(r=>r.id);
   assert.deepEqual(await run(),ids,String(ownerId));
   const done=(await client.query("SELECT log_id::int id FROM agent_memory_processed_logs ORDER BY 1")).rows.map(r=>r.id);
   assert.deepEqual(done,rows.map((_,i)=>i+1).filter(i=>!ids.includes(i)),"nichts bleibt liegen: "+ownerId);
   assert.deepEqual(await run(),ids,"ausgewertete Protokolle bleiben offen, bis sie gespeichert sind");
   await client.query("ROLLBACK");
  }
 }finally{await client.query("ROLLBACK");await client.end();}
});
