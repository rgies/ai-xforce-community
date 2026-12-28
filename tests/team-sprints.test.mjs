import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const policy = new URL("../src/lib/sprint-policy.ts", import.meta.url).href;
const gateway = new URL("../src/lib/sprint-gateway.ts", import.meta.url).href;
const run = code => {
  const r = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", code], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
};
const T1 = "6c3796f3-b483-4d04-b834-162144dde437", T2 = "11111111-2222-4333-8444-555555555555";

test("facade input validation: strict fields, limits and decisions; never identity from the browser", () => run(`
  import {parseSprintRequest as p,orderPayload,decisionFits} from ${JSON.stringify(policy)};
  import assert from "node:assert/strict";
  const now=Date.parse("2026-12-10T12:00:00Z"),O="Omxhseqv7yppn";
  const start={action:"start",title:" Webinar ",briefing:"Ziel",teamId:"${T1}",limits:{maxRuns:20,maxCostUsd:10,endsAt:"2026-12-20T10:00:00Z"}};
  const ok=p(start,now);assert.equal(ok.title,"Webinar");assert.equal(ok.limits.endsAt,"2026-12-20T10:00:00.000Z");
  for(const bad of [{...start,actor:{personId:"x",role:"admin"}},{...start,owner:{personId:"x"}},{...start,testMode:true},{...start,packages:[]},
    {...start,teamId:"marketing"},{...start,title:""},{...start,title:"x".repeat(201)},{...start,limits:{maxRuns:0,maxCostUsd:10}},
    {...start,limits:{maxRuns:201,maxCostUsd:10}},{...start,limits:{maxRuns:5.5,maxCostUsd:10}},{...start,limits:{maxRuns:5,maxCostUsd:0}},
    {...start,limits:{maxRuns:5,maxCostUsd:200.5}},{...start,limits:{maxRuns:5,maxCostUsd:1.234}},{...start,limits:{maxRuns:5,maxCostUsd:1,endsAt:"2026-12-01T00:00:00Z"}},
    {...start,limits:{maxRuns:5,maxCostUsd:1,endsAt:"2027-06-01T00:00:00Z"}},{action:"stop",orderId:"P1"},{action:"stop",orderId:O,text:"a\\u0007"},
    {action:"budget",orderId:O},{action:"budget",orderId:O,addRuns:-1},{action:"budget",orderId:O,addRuns:0,addCostUsd:0},
    {action:"package",orderId:O,packageId:"P100",op:"hint",text:"x"},{action:"package",orderId:O,packageId:"P1",op:"hint"},
    {action:"package",orderId:O,packageId:"P1",op:"hint",text:"x".repeat(2001)},{action:"package",orderId:O,packageId:"P1",op:"reassign"},
    {action:"package",orderId:O,packageId:"P1",op:"delete"},{action:"package",orderId:O,packageId:"P1",op:"hint",text:"x",scope:"sprint"},
    {action:"reply",orderId:O,decision:"revise"},{action:"reply",orderId:O,decision:"answer",text:" "},{action:"reply",orderId:O,decision:"stop"},
    {action:"reply",orderId:O,decision:"publish-now"},{action:"reply",orderId:O,decision:"approve",notBefore:"2026-12-31T00:00:00Z"},{action:"list"},{action:"get",orderId:O},null,[]])
    assert.equal(typeof p(bad,now),"string",JSON.stringify(bad));
  assert.deepEqual(p({action:"budget",orderId:O,addRuns:5},now),{action:"budget",orderId:O,addRuns:5,addCostUsd:0});
  assert.equal(p({...start,limits:{maxCostUsd:10}},now).limits.maxRuns,null,"run budget follows the plan");
  const viewer={personId:"portal:abc",role:"member",teamIds:["${T1}"]},auth={personId:"portal:abc",displayName:"Ada",role:"user",teamIds:["${T1}"]};
  assert.deepEqual(orderPayload(p({action:"stop",orderId:O},now),viewer),{action:"stop",orderId:O,actor:{personId:"portal:abc",role:"member"}});
  const s=orderPayload(ok,viewer,auth);assert.deepEqual(s.authorization,auth);assert.equal("testMode" in s,false);assert.equal("actor" in s,false);
  assert.equal(decisionFits("approval","approve"),true);assert.equal(decisionFits("approval","answer"),false);
  assert.equal(decisionFits("stuck","answer"),true);assert.equal(decisionFits("plan","approve"),true);assert.equal(decisionFits("plan","revise"),true);assert.equal(decisionFits("plan","answer"),false);assert.equal(decisionFits("limit","approve"),false);
  assert.equal(p({...start,limits:{}},now).limits.maxCostUsd,null,"cost budget follows the plan");
  const reply=x=>p({action:"reply",orderId:O,...x},now);
  assert.equal(reply({decision:"revise",approach:"plan"}).approach,"plan");assert.equal(typeof reply({decision:"revise"}),"string");assert.equal(typeof reply({decision:"approve",approach:"plan"}),"string");assert.equal(typeof reply({decision:"revise",approach:"x"}),"string");
  assert.deepEqual(reply({decision:"revise",planCheck:true}),{action:"reply",orderId:O,decision:"revise",text:"",planCheck:true});assert.equal(orderPayload(reply({decision:"revise",planCheck:true}),viewer).planCheck,true);for(const x of [{decision:"approve",planCheck:true},{decision:"revise",planCheck:false,text:"a"},{decision:"revise",planCheck:true,text:"a"},{decision:"revise",planCheck:true,approach:"plan"}])assert.equal(typeof reply(x),"string");
  assert.equal(decisionFits("stalled","answer"),true);assert.equal(decisionFits("stalled","accept"),false);for(const k of ["stalled","limit","question"])assert.equal(decisionFits(k,"accept",true),true);assert.equal(decisionFits("plan","accept",true),false);
`));

test("viewer/actor derivation and read-only gating", () => run(`
  import {sprintRole,sprintViewer,sprintActor,canReadSprint,canControlSprint} from ${JSON.stringify(policy)};
  import assert from "node:assert/strict";
  assert.equal(sprintRole("admin"),"admin");assert.equal(sprintRole("user,operator"),"operator");assert.equal(sprintRole(null),"member");assert.equal(sprintRole("user"),"member");
  const v=sprintViewer("portal:me","user",["${T1}","${T1}","marketing","default"]);
  assert.deepEqual(v,{personId:"portal:me",role:"member",teamIds:["${T1}","default"]});
  assert.deepEqual(sprintActor(v),{personId:"portal:me",role:"member"});
  assert.throws(()=>sprintViewer("bad id","user",[]));
  const own={owner:{personId:"portal:me",displayName:"Ich"},teamId:"${T2}",status:"running"};
  const team={owner:{personId:"portal:boss",displayName:"Chefin"},teamId:"${T1}",status:"running"};
  const foreign={...team,teamId:"${T2}"};
  assert.equal(canReadSprint(v,own),true);assert.equal(canReadSprint(v,team),true);assert.equal(canReadSprint(v,foreign),false);
  assert.equal(canControlSprint(v,own),true);
  assert.equal(canControlSprint(v,team),false,"team members only read");
  for(const role of ["admin","operator"]){const a=sprintViewer("portal:x",role,[]);assert.equal(canReadSprint(a,foreign),true);assert.equal(canControlSprint(a,foreign),true);}
  assert.equal(canControlSprint(v,{...own,status:"cancelled"}),false,"final sprints have no controls");
`));

test("teaser priority, counts, filters and cost marking", () => run(`
  import {pickTeaserSprint as pick,sprintCounts,filterSprintRows,costLabel} from ${JSON.stringify(policy)};
  import assert from "node:assert/strict";
  const me={personId:"portal:me",role:"member"};
  const row=(id,status,pending,ownerId="portal:me")=>({orderId:id,title:id,status,owner:{personId:ownerId,displayName:"X"},teamId:null,pending:pending?{kind:"approval",packageId:"P3",text:"Freigabe"}:null,usage:{runs:0,costUsd:0,costUnknownRuns:0},limits:{maxRuns:20,maxCostUsd:10,endsAt:null},progress:{done:0,total:3},nextAction:null,updatedAt:""});
  const rows=[row("Orun1","running",false),row("Oteam1","running",true,"portal:other"),row("Owait1","stopped",true),row("Owait2","running",true),row("Odone1","done",false)];
  let r=pick(rows,me);assert.equal(r.top.orderId,"Owait1");assert.equal(r.moreWaiting,1);
  r=pick([row("Oteam1","running",true,"portal:other"),row("Orun1","running",false)],me);assert.equal(r.top.orderId,"Oteam1","read-only pending is not mine; first running wins");assert.equal(r.moreWaiting,0);
  assert.equal(pick([row("Odone1","done",false),row("Ostop1","stopped",false)],me).top,null);
  assert.deepEqual(sprintCounts(rows,me),{running:3,waiting:2,stopped:1,done:1,active:4,archive:1});
  assert.deepEqual(filterSprintRows(rows,me,false,"waiting","").map(r=>r.orderId),["Owait1","Owait2"]);
  assert.deepEqual(filterSprintRows(rows,me,true,"waiting","").map(r=>r.orderId),["Odone1"]);
  assert.deepEqual(filterSprintRows(rows,me,false,"stopped","owait").map(r=>r.orderId),["Owait1"]);
  assert.equal(costLabel({costUsd:1.5,costUnknownRuns:0},10),"1,50 US$ / 10,00 US$");
  assert.equal(costLabel({costUsd:1.5,costUnknownRuns:2},null),"≥ 1,50 US$");
`));

test("board column mapping, dependents and projection without internal IDs", () => run(`
  import {projectSprintOrder,boardColumns,packageColumn,dependentPackages,parseSprintRows,evaluationText,bestAvailable,planCheckText,taskSprintLabel} from ${JSON.stringify(policy)};
  import assert from "node:assert/strict";
  const viewer={personId:"portal:me",role:"member",teamIds:[]};
  const P=(id,x)=>({id,title:id,description:"d",acceptance:"a",type:"work",assignee:"Rudi",dependsOn:[],status:"open",attempts:0,hints:[],feedback:[],history:[],result:null,...x});
  const file={version:2,orderId:"Oabc12345",title:"T",goal:"G",briefing:"B",owner:{personId:"portal:me",displayName:"Ich"},teamId:"${T1}",status:"running",
    limits:{maxRuns:20,maxCostUsd:10,endsAt:null},usage:{runs:4,costUsd:0.5,costUnknownRuns:2},rules:[],decisions:[],
    pending:{type:"approval",packageId:"P3",text:"Freigabe P3",at:"2026-12-10T10:00:00Z"},
    log:[{at:"2026-12-10T10:00:00Z",actor:"portal:other",action:"reply",detail:"x"},{at:"2026-12-10T10:00:00Z",actor:"system",action:"passed",detail:"y"},{at:"2026-12-10T10:00:00Z",actor:"portal:me",action:"stop",detail:"z"}],
    packages:[P("P1",{status:"passed",history:[{at:"x",attempt:1,agent:"Rudi",agentExecutionId:"999",costUsd:0.2,verdict:"pass",reason:"ok",output:"o",error:null}]}),
      P("P2",{dependsOn:["P1"]}),P("P3",{type:"approval",dependsOn:["P1"]}),P("P4",{dependsOn:["P2"]}),
      P("P5",{type:"action",tool:"linkedin",status:"passed",notBefore:"2026-12-14T10:00:00Z",approved:{hash:"h"},execution:{at:"x",ok:true,detail:"d",result:{secret:1}},dependsOn:["P1"]}),
      P("P6",{awaiting:{since:"x",ids:[4],executionId:"999",output:"o",actions:["E-Mail senden"]},dependsOn:["P1"]}),
      P("P7",{status:"dropped",dependsOn:["P4"]}),P("P8",{type:"approval",dependsOn:["P4"]})]};
  const o=projectSprintOrder({ok:true,order:{orderId:"Oabc12345",status:"running",steps:3,file}},viewer);
  const json=JSON.stringify(o);
  for(const leaked of ["999","agentExecutionId","secret",'"hash"',"portal:other"])assert.equal(json.includes(leaked),false,leaked);
  assert.deepEqual(o.log.map(l=>l.actor),["Teammitglied","System","Du"]);
  const cols=boardColumns(o),ids=c=>cols[c].map(p=>p.id);
  assert.deepEqual(ids("done"),["P1","P5","P7"]);assert.deepEqual(o.packages[5].awaiting,["E-Mail senden"]);assert.deepEqual(ids("waiting"),["P3","P6"]);assert.deepEqual(ids("working"),["P2"]);
  assert.deepEqual(ids("open"),["P4","P8"]);
  assert.equal(packageColumn(o.packages[2],{...o,pending:null}),"waiting","ready approval waits on owner");
  assert.deepEqual(dependentPackages(o.packages,"P2"),["P4","P8"]);assert.deepEqual(dependentPackages(o.packages,"P5"),[]);
  assert.equal(packageColumn(o.packages[1],{...o,pending:{kind:"plan"}}),"open","nobody works before the plan is approved");
  assert.throws(()=>projectSprintOrder({ok:true,order:{orderId:"Oother1234",file}},viewer));
  assert.throws(()=>projectSprintOrder({ok:false,error:"x"},viewer));
  assert.equal(projectSprintOrder({ok:true,order:{orderId:"Oabc12345",file:{...file,status:"waiting"}}},viewer).status,"running","legacy v1 states");
  const rows=parseSprintRows({ok:true,rows:[{orderId:"Oabc12345",title:"T",status:"active",pending:{type:"question",kind:"stuck",packageId:null,text:"?"},usage:{},limits:{maxSteps:40},progress:{done:1,total:2}},{orderId:"../x",status:"running"}]});
  const agile=x=>projectSprintOrder({ok:true,order:{orderId:"Oabc12345",status:"running",file:{...file,approach:"agile",approachReason:"offen",phase:"final",results:[{id:"E1",title:"Leitfaden",step:"P1"},{id:"E2",title:"Mail",step:"P9"},{id:"../x",title:"x"}],pending:null,criteria:[{id:"K1",text:"nutzbar",state:"met",evidence:"„Zitat“"},{id:"K2",text:"kurz",state:"x"}],
    rounds:[{at:"x",round:1,steps:["P1"],met:1,total:2,learned:"L",why:"W",next:"P2"}],packages:[P("P1",{status:"passed",kind:"result",target:"E1",result:{summary:"",content:"Text",werkzeuge:[{ausgabe:"intern"}]}})],...x}}},viewer);
  const g=agile({});assert.deepEqual(g.criteria.map(k=>k.state),["met","open"]);assert.equal(g.rounds[0].next,"P2");assert.equal(JSON.stringify(g).includes("intern"),false,"tool output stays in n8n");
  assert.match(evaluationText(g),/unabhängige Stelle/);assert.match(evaluationText(agile({phase:"compare"})),/blind/);assert.deepEqual(g.results,[{id:"E1",title:"Leitfaden",step:"P1",waived:false},{id:"E2",title:"Mail",step:null,waived:false}]);assert.deepEqual([g.packages[0].kind,g.packages[0].target],["result","E1"]);assert.equal(agile({results:undefined,best:"P1"}).results[0].step,"P1","older agile sprints");assert.match(evaluationText(agile({phase:undefined})),/nächsten Schritt/);assert.equal(evaluationText(o),null);assert.equal(o.approach,null,"older sprints have no approach");
  const stalled={type:"question",kind:"stalled",packageId:null,text:"?",at:"x"};assert.equal(bestAvailable(agile({pending:stalled})),true);assert.equal(bestAvailable(agile({pending:stalled,results:[]})),false);assert.equal(bestAvailable(g),false);
  assert.equal(taskSprintLabel({status:"running",approach:"agile",done:1,total:3}),"1 von 3 Kriterien erfüllt");
  assert.equal(o.planCheck,null,"older workforce: no plan check");
  const c=x=>agile({planCheck:{mode:"auto",reason:"Komplex.",...x}}).planCheck;assert.match(planCheckText(c({})),/Nicht durchgeführt\. Begründung: Komplex/);assert.match(planCheckText(c({done:true,fixed:["a"],open:[]})),/gegengeprüft\.$/);assert.match(planCheckText(c({done:true,failed:true})),/ungeprüft/);assert.deepEqual(c({done:true,open:["q",7]}).open,["q"]);
  assert.equal(rows.length,1);assert.equal(rows[0].approach,"plan");assert.equal(rows[0].status,"running");assert.equal(rows[0].pending.kind,"stuck");assert.equal(rows[0].limits.maxRuns,40);
`));

test("order gateway: protected facade, capability probe and no retry on unclear writes", () => run(`
  import {postOrderRequest,orderApiAvailable,sprintCapability,forgetSprintCapability} from ${JSON.stringify(gateway)};
  import assert from "node:assert/strict";
  const config={directoryUrl:"https://example.test/webhook/ai-xforce/directory",headerToken:"test-header-token",version:2,updatedAt:""};
  const replies=[];let calls=0;
  globalThis.fetch=async (url,opts)=>{
    calls++;assert.equal(String(url),"https://example.test/webhook/ai-xforce/order");
    assert.equal(opts.headers["X-Internal-Token"],"test-header-token");assert.equal(opts.redirect,"error");assert.equal(opts.method,"POST");
    const r=replies.shift();if(r instanceof Error)throw r;return r(JSON.parse(opts.body));
  };
  replies.push(b=>{assert.equal(b.action,"list");assert.deepEqual(b.viewer.teamIds,[]);return Response.json({ok:true,rows:[]});});
  assert.equal(await orderApiAvailable(config),true);
  replies.push(()=>Response.json({code:404,message:"The requested webhook is not registered."},{status:404}));
  assert.equal(await orderApiAvailable(config),false);
  replies.push(()=>Response.json({ok:false,error:"Auftrag nicht gefunden."},{status:404}));
  await assert.rejects(postOrderRequest(config,{action:"get",orderId:"Oabc12345"}),e=>e.status===404&&!e.unavailable&&e.message==="Auftrag nicht gefunden.");
  replies.push(()=>Response.json({ok:false,error:"Auftrag wird gerade bearbeitet. Bitte gleich erneut versuchen."},{status:409}));
  await assert.rejects(postOrderRequest(config,{action:"stop"}),e=>e.status===409&&/gerade bearbeitet/.test(e.message));
  replies.push(()=>new Response("<html>",{status:500}));
  await assert.rejects(postOrderRequest(config,{action:"stop"}),e=>e.status===502&&/nicht blind wiederholen/.test(e.message));
  const before=calls;replies.push(new Error("timeout"));
  await assert.rejects(postOrderRequest(config,{action:"cancel"}),e=>e.status===502&&/nicht bestätigt/.test(e.message));
  assert.equal(calls,before+1,"no automatic retry");
  assert.equal(await sprintCapability(null),false,"no config → hidden");
  forgetSprintCapability();
`));

test("capability hidden state, server-side identity and UX standards", () => {
  const tasks = read("src/app/dashboard/tasks/page.tsx"), list = read("src/app/dashboard/tasks/sprints/page.tsx"), detail = read("src/app/dashboard/tasks/sprints/[orderId]/page.tsx");
  assert.match(tasks, /sprintTeaser=\{await sprintsAvailable\(session\.user\)\?<SprintTeaser\/>:undefined\}/);
  for (const page of [list, detail]) assert.match(page, /!\(await sprintsAvailable\(session\.user\)\)\)notFound\(\)/);
  assert.match(read("src/components/sprint-teaser.tsx"), /e\.status === 404 \|\| e\.status === 401\)\) setHidden\(true\)/);
  const route = read("src/app/api/workforce/sprints/route.ts");
  assert.match(route, /guardWorkforceRequest\(request, \{ write: true \}\)/);
  assert.match(route, /orderPayload\(req, ctx\.viewer, await sprintAuthorization\(ctx, ctx\.user\)\)/);
  assert.match(route, /canControlSprint\(ctx\.viewer, current\)/);
  assert.doesNotMatch(route, /body\.actor|input\.actor|viewer:\s*body/);
  assert.match(read("src/lib/sprint-server.ts"), /getDirectoryAccess\(user\.id, user\.role/);
  for (const f of ["src/components/sprint-detail.tsx", "src/components/sprint-list.tsx", "src/components/sprint-teaser.tsx"])
    assert.doesNotMatch(read(f), /window\.(confirm|alert|prompt)|X-Internal-Token|headerToken/);
  assert.doesNotMatch(read("src/components/sprints.css"), /#[0-9a-fA-F]{3,8}\b|rgba?\(/);
});

test("browser never sees foreign owner person ids", () => run(`
  import {maskSprintOwner,waitsOnViewer} from ${JSON.stringify(policy)};
  import assert from "node:assert/strict";
  const me={personId:"portal:me",role:"member"};
  const own={owner:{personId:"portal:me",displayName:"Ich"},pending:{kind:"approval"},status:"running"};
  const other={owner:{personId:"portal:other",displayName:"Eva"},pending:{kind:"approval"},status:"running"};
  assert.equal(maskSprintOwner(own,me).owner.personId,"portal:me");
  assert.equal(maskSprintOwner(other,me).owner.personId,"");
  assert.equal(maskSprintOwner(other,me).owner.displayName,"Eva");
  assert.equal(waitsOnViewer(maskSprintOwner(own,me),me),true);
  assert.equal(waitsOnViewer(maskSprintOwner(other,me),me),false);
  assert.equal(maskSprintOwner({owner:null},me).owner,null);
`));

test("detail hero never stretches the KPI cards (column flex without wrap)", () => {
  assert.match(read("src/components/sprints.css"), /\.sprint-detail-hero\{flex-direction:column;flex-wrap:nowrap;/);
});
