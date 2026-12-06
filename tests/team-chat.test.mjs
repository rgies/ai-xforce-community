import {test} from "node:test";
import {strict as assert} from "node:assert";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
const url=new URL("../src/lib/team-contract.ts",import.meta.url).href;
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("Team v1 plan contract enforces dynamic leader, sequence, status and bounded outputs",()=>{
 const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",[
  'import {parseTeamResponse,parseTeamCapabilities,canApproveTeam,canReviseTeam,isTeamBusy,TEAM_RECIPIENT_ID,hasTeamMention,teamMessageText,resolveTeamMention,parseScopedTeamCapabilities,canUseTeamChat,parseUserTeamChatCapabilities} from '+JSON.stringify(url)+';',
  'const step=(step,agentId,agentName)=>({step,agentId,agentName,title:"Task",instruction:"Analyze",deliverable:"Report",dependsOn:step===1?[]:[step-1],status:"pending"});',
  'const plan={version:1,goal:"Launch",title:"Plan",leaderId:"agent-b",leaderName:"B",leaderReason:"Fit",steps:[step(1,"agent-a","A"),step(2,"agent-b","B")]};',
  'const base={planId:"12345678-1234-1234-1234-123456789abc",revision:1,goal:"Launch",plan,status:"draft",currentStep:0,results:[],updatedAt:"2026-11-28T12:00:00Z"};',
  'const wrap=run=>({version:1,run}); const parsed=parseTeamResponse(wrap(base));',
  'if(!canApproveTeam(parsed)||!canReviseTeam(parsed)||isTeamBusy(parsed))throw Error("draft policy");',
  'if(!isTeamBusy(parseTeamResponse(wrap({...base,status:"approved"}))))throw Error("approved policy");',
  'if(parseTeamResponse(wrap(null))!==null||!parseTeamCapabilities({version:1,available:true})||parseTeamCapabilities({version:2,available:true}))throw Error("availability");',
  'if(!hasTeamMention("@Team Launch")||hasTeamMention("@Teamwork")||teamMessageText("@Team Launch")!=="Launch"||/^[A-Za-z0-9_-]{3,80}$/.test(TEAM_RECIPIENT_ID))throw Error("recipient");',
  'for(const bad of [{...base,plan:{...plan,leaderId:"agent-a"}},{...base,plan:{...plan,steps:[step(1,"agent-a","A"),{...step(2,"agent-b","B"),dependsOn:[2]}]}},{...base,status:"completed"},{...base,currentStep:1},{...base,revision:0}]){let rejected=false;try{parseTeamResponse(wrap(bad))}catch{rejected=true}if(!rejected)throw Error("unsafe accepted");}',
  'const scope="12345678-1234-1234-1234-123456789abc", teams=[{id:scope,name:"Marketing"},{id:"default",name:"Standardteam"}];',
  'if(resolveTeamMention("@alle Ziel",scope,teams).teamId!=="global"||resolveTeamMention("@Team Ziel",scope,teams).teamId!==scope||resolveTeamMention("@Team Ziel","",teams).teamId!==null||resolveTeamMention("@Marketing Ziel","",teams).teamId!==scope||resolveTeamMention("@MarketingPlus Ziel","",teams)!==null)throw Error("scope routing");',
  'if(!parseScopedTeamCapabilities({version:1,available:true,scopedTeams:true})||parseScopedTeamCapabilities({version:1,available:true}))throw Error("scope capability");',
  'if(!canUseTeamChat(false,[scope],scope)||canUseTeamChat(false,[scope],"global")||canUseTeamChat(false,[scope],"default")||canUseTeamChat(false,[],scope)||!canUseTeamChat(true,[],"global"))throw Error("team grant policy");',
  'if(parseUserTeamChatCapabilities({version:1,available:true,scopedTeams:true})||!parseUserTeamChatCapabilities({version:1,available:true,scopedTeams:true,userTeamChatVersion:1}))throw Error("normal user capability");',
  'const named=parseTeamResponse(wrap({...base,teamId:scope,plan:{...plan,teamId:scope}}));if(named.teamId!==scope||parsed.teamId!=="global")throw Error("scope parsing");',
  'let rejected=false;try{parseTeamResponse(wrap({...base,teamId:scope,plan:{...plan,teamId:"global"}}))}catch{rejected=true}if(!rejected)throw Error("cross scope");',
  'const withMission=parseTeamResponse(wrap({...base,teamId:scope,plan:{...plan,teamId:scope,teamMission:"Kundenwert"}}));if(withMission.plan.teamMission!=="Kundenwert")throw Error("mission snapshot lost");',
  'for(const bad of [{...base,plan:{...plan,teamMission:"Not global"}},{...base,teamId:scope,plan:{...plan,teamId:scope,teamMission:"x".repeat(2001)}}]){let rejected=false;try{parseTeamResponse(wrap(bad))}catch{rejected=true}if(!rejected)throw Error("invalid mission accepted");}',
  'const final=parseTeamResponse(wrap({...base,status:"completed",currentStep:2,results:[{step:1,status:"done",output:"A"},{step:2,status:"done",output:"B"}]}));if(final.results.length!==2||canApproveTeam(final))throw Error("completed");',
  'console.log("PASS");'
 ].join("\n")],{encoding:"utf8"});assert.equal(run.status,0,run.stderr);assert.match(run.stdout,/PASS/);
});
test("Team route has explicit team grants, origin, ownership and request dedup checks",()=>{
 const route=read("src/app/api/workforce/team/route.ts");
 assert.match(route,/guardWorkforceRequest\(request,\{write:true\}\)/);
 assert.match(route,/canUseTeamChat\(admin,taskTeamIds,teamId\)/);
 assert.match(route,/getUserAgentAccess\(userId,directoryScope\(config.directoryUrl\)\)/);
 assert.match(route,/!admin&&grant\?\.teamChatEnabled!==true/);
 assert.ok(route.indexOf("!admin&&grant?.teamChatEnabled!==true")<route.indexOf("await postTeamRequest("));
 assert.match(route,/Team-Chat ist für dich nicht freigegeben\.",403/);
 assert.match(route,/role:admin\?"admin":"user"/);
 assert.match(route,/parseUserTeamChatCapabilities\(capabilities\)/);
 assert.ok(route.indexOf("canUseTeamChat(admin,taskTeamIds,teamId)")<route.indexOf("await postTeamRequest("));
 assert.doesNotMatch(route,/body\.taskTeamIds|body\.role|body\.taskExecution/);
 assert.match(route,/ownsConversation\(userId,conversationId\)/);
 assert.match(route,/createHash\("sha256"\)/);
 assert.doesNotMatch(route,/body\.userContext|body\.plan\b|body\.agentId/);
 assert.ok(route.indexOf("await beginUserMessage(")<route.lastIndexOf("await postTeamRequest("));
 assert.match(route,/started==="duplicate"/);
 assert.match(route,/markMessageUncertain/);
 const gateway=read("src/lib/team-gateway.ts");
 assert.match(gateway,/\+"\/team"/);assert.match(gateway,/X-Internal-Token/);assert.match(gateway,/redirect:"error"/);
 assert.doesNotMatch(gateway,/\/api\/v1\/workflows/);
});
test("Team approval is explicit and status polling does not resend operative calls",()=>{
 const ui=read("src/components/chat-panel.tsx");
 assert.match(ui,/approveTarget&&<ConfirmDialog/);assert.match(ui,/onApprove=\{requestTeamApproval\}/);assert.match(ui,/run\.revision!==target\.revision/);assert.match(ui,/run\.planId!==target\.planId/);assert.match(ui,/run\.teamId!==target\.teamId/);assert.match(ui,/id!==target\.conversationId/);
 assert.match(ui,/action:"approve",conversationId:id,planId:run.planId,revision:run.revision/);
 assert.match(ui,/action:"status",conversationId:id,teamId:scope/);
 assert.match(ui,/teamStatusContext\(messages\)/);
 assert.match(ui,/checkedTeamStatus\(data,scope,expectsTeamRun\)/);
 assert.match(ui,/prev\.teamId===scope\?prev\.run:null,known:false/);
 assert.match(ui,/sending\|\|mutating\|\|loadingMessages\)return/);
 assert.match(ui,/document\.visibilityState==="visible"/);
 assert.match(ui,/controller\.abort\(\)/);
 assert.match(ui,/teamSendBlocked/);
 assert.match(ui,/action:"revise"/);
});

test("Team plan stays at its original request before later agent messages and revisions",()=>{
 const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",[
  'import {teamPlanAnchor,TEAM_RECIPIENT_ID} from '+JSON.stringify(url)+';',
  'const msg=(id,role,agentId,content="")=>({id,role,agentId,content});',
  'const team=TEAM_RECIPIENT_ID, goal=msg("plan-1","user",team,"Goal"), ack=msg("ack-1","agent",team,"Team Execution Plan · Version 1 vorbereitet. Bitte den Plan prüfen und ausdrücklich freigeben."), follow=msg("follow","user","nadia","Create Doc"), answer=msg("answer","agent","nadia","Doc created"), revision=msg("revision","user",team,"Change plan");',
  'const check=(messages,expected)=>{if(teamPlanAnchor(messages,"plan-1")!==expected)throw Error("Wrong anchor "+JSON.stringify(messages));};',
  'check([goal],"plan-1");check([goal,ack],"ack-1");check([goal,ack,follow,answer],"ack-1");check([goal,ack,revision,follow,answer],"ack-1");check([goal,follow,answer,ack],"plan-1");check([msg("old","user",team),goal,follow],"plan-1");check([follow,answer],null);check([msg("plan-1","user","nadia")],null);',
  'console.log("PASS");'
 ].join("\n")],{encoding:"utf8"});assert.equal(run.status,0,run.stderr);assert.match(run.stdout,/PASS/);
});
test("Team plan is rendered within the message timeline and completed details are collapsed by default",()=>{
 const ui=read("src/components/chat-panel.tsx"),card=read("src/components/team-plan-card.tsx");
 assert.match(ui,/teamPlanAnchor\(messages,teamRun\.planId\)/);
 assert.match(ui,/\{messages\.map\(\(item, index\) => <Fragment key=\{item\.id\}>[\s\S]*?\{item\.id===planAnchor&&planCard\}[\s\S]*?<\/Fragment>\)\}/);
 assert.doesNotMatch(ui,/\{teamRun&&<TeamPlanCard/);
 assert.match(card,/const completed=run\.status==="completed"/);
 assert.match(card,/\{completed \? <>/);
 assert.match(card,/<details className="team-plan-disclosure"><summary>Plan und Einzelergebnisse anzeigen<\/summary>/);
 assert.match(card,/<details className="team-plan-disclosure team-plan-final"><summary>Konsolidiertes Ergebnis anzeigen<\/summary>/);
 assert.match(card,/: <>\{description\}\{progress\}\{stepDetails\}<\/>\}/);
 assert.match(card,/canApproveTeam\(run\)/);
});

test("Scoped execution is server-validated and persisted on chat requests",()=>{
 const route=read("src/app/api/workforce/team/route.ts"),chat=read("src/app/api/workforce/chat/route.ts"),store=read("src/lib/chat-store.ts"),ui=read("src/components/chat-panel.tsx");
 assert.match(route,/run\.teamId!==teamId/);assert.match(route,/parseScopedTeamCapabilities\(capabilities\)/);
 assert.match(chat,/directory\.teamContext!==true/);assert.match(chat,/access\.teams\.some\(t=>t\.id===teamId&&t\.agentIds\.includes\(agentId\)\)/);
 assert.ok(chat.indexOf("access.teams.some")<chat.indexOf("await beginUserMessage("));
 assert.match(store,/ADD COLUMN IF NOT EXISTS team_id TEXT NOT NULL DEFAULT 'global'/);
 assert.match(ui,/teamRun\.teamId!==targetScope/);assert.match(ui,/teamId:run\.teamId/);
});

test("Team status is tied to the persisted request including uploads and rejects missing or foreign confirmed runs",()=>{
 const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",[
  'import {teamStatusContext,checkedTeamStatus,TEAM_RECIPIENT_ID} from '+JSON.stringify(url)+';',
  'const scope="aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";',
  'const request={role:"user",agentId:TEAM_RECIPIENT_ID,teamId:scope,status:"completed",attachments:[{name:"screenshot.png"}]};',
  'const other={role:"user",agentId:"agent-a",teamId:"global",status:"completed"};',
  'const assert=(ok,msg)=>{if(!ok)throw Error(msg);};',
  'const ctx=teamStatusContext([request,other]);assert(ctx.teamId===scope&&ctx.confirmed,"scope lost after agent message");',
  'assert(teamStatusContext([{...request,teamId:undefined}]).teamId==="global","legacy global");',
  'assert(teamStatusContext([{...request,teamId:"default"}]).teamId==="default","default team");',
  'assert(teamStatusContext([other])===null,"non-team chat");',
  'assert(!teamStatusContext([{...request,status:"pending"}]).confirmed,"pending");',
  'assert(teamStatusContext([request,{...request,status:"uncertain"}]).confirmed,"prior confirmed plan");',
  'const step=(step,agentId,agentName)=>({step,agentId,agentName,title:"Task",instruction:"Analyze",deliverable:"Report",dependsOn:step===1?[]:[step-1],status:"pending",...(step===1?{useAttachments:true}:{})});',
  'const plan={version:1,teamId:scope,goal:"Image",title:"Plan",leaderId:"agent-b",leaderName:"B",leaderReason:"Fit",attachmentNames:["screenshot.png"],steps:[step(1,"agent-a","A"),step(2,"agent-b","B")]};',
  'const draft={planId:"12345678-1234-1234-1234-123456789abc",teamId:scope,revision:1,goal:"Image",plan,status:"draft",currentStep:0,results:[],updatedAt:"2026-11-28T12:00:00Z"};',
  'assert(checkedTeamStatus({version:1,run:draft},scope,true).plan.steps[0].useAttachments,"attachment draft lost");',
  'assert(checkedTeamStatus({version:1,run:null},scope,false)===null,"legitimate missing run");',
  'for(const [value,teamId] of [[{version:1,run:null},scope],[{version:1,run:draft},"global"]]){let rejected=false;try{checkedTeamStatus(value,teamId,true)}catch{rejected=true}assert(rejected,"contradictory status accepted");}',
  'assert(checkedTeamStatus({version:1,run:{...draft,teamId:"global",plan:{...plan,teamId:"global"}}},"global",true).teamId==="global","global draft");',
  'console.log("PASS");'
 ].join("\n")],{encoding:"utf8"});assert.equal(run.status,0,run.stderr);assert.match(run.stdout,/PASS/);
});


test("Reflective D permits exactly five or six steps by one accountable agent and survives server/browser parsing",()=>{
 const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",[
  'import {parseTeamResponse} from '+JSON.stringify(url)+';',
  'const step=(i)=>({step:i,agentId:"agent-a",agentName:"A",title:"Think",instruction:"Analyze",deliverable:"Report",dependsOn:i===1?[]:[i-1],status:"pending"});',
  'const plan={version:1,strategy:"D",goal:"Launch",title:"[D] Plan",leaderId:"agent-a",leaderName:"A",leaderReason:"Fit",steps:Array.from({length:5},(_,i)=>step(i+1))};',
  'const base={planId:"12345678-1234-1234-1234-123456789abc",revision:1,goal:"Launch",plan,status:"draft",currentStep:0,results:[],updatedAt:"2026-12-03T12:00:00Z"};',
  'const parse=plan=>parseTeamResponse({version:1,run:{...base,plan}});',
  'for(const n of [5,6]){const result=parse({...plan,steps:Array.from({length:n},(_,i)=>step(i+1))});if(result.plan.strategy!=="D"||parseTeamResponse({version:1,run:result}).plan.steps.length!==n)throw Error("D roundtrip");}',
  'for(const p of [{...plan,strategy:undefined},{...plan,strategy:"B"},{...plan,strategy:"C1"},{...plan,strategy:"C2"},{...plan,steps:plan.steps.slice(0,4)},{...plan,steps:plan.steps.map((s,i)=>i===1?{...s,agentId:"agent-b"}:s)},{...plan,steps:plan.steps.map((s,i)=>i===1?{...s,agentName:"B"}:s)},{...plan,leaderId:"agent-b"}]){let rejected=false;try{parse(p)}catch{rejected=true}if(!rejected)throw Error("invalid D or multi-agent plan accepted");}',
  'console.log("PASS");'
 ].join("\n")],{encoding:"utf8"});assert.equal(run.status,0,run.stderr);assert.match(run.stdout,/PASS/);
});
