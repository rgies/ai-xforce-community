import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
const out=await build({entryPoints:["src/lib/dashboard-galaxy-policy.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {galaxyTeams,galaxySelection,galaxyCounts,galaxyPosition,pageOf,TEAMS_PER_PAGE,AGENTS_PER_PAGE,orbitSpread,ignitionPoints,teamTooltip,agentChatHref,galaxySummary,teamMemberSummary,teamActivitySnapshot,galaxyCoreActivity}=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
const agents=[{id:"mia",name:"Mia"},{id:"kai",name:"Kai"},{id:"jan",name:"Jan"}];
const teams=[{id:"a",name:"Marketing",agentIds:["mia","kai","hidden","mia"]},{id:"b",name:"Research",agentIds:["kai","jan"]}];
test("Zero, single and multi-team views; selected team is always resolved by stable granted ID",()=>{
 const groups=galaxyTeams(agents,teams);
 assert.equal(galaxySelection([],null),undefined);
 assert.equal(galaxySelection(groups.slice(0,1),null).id,"a");
 assert.equal(galaxySelection(groups,null),undefined);
 assert.equal(galaxySelection(groups,"b").name,"Research");
 assert.equal(galaxySelection(groups,"revoked"),undefined);
 assert.deepEqual(groups[0].agents,agents.slice(0,2));
 assert.deepEqual(groups[1].agents,agents.slice(1));
 assert.equal(galaxyTeams([],teams)[0].agents.length,0);
});
test("Team activity is aggregated once per agent and personal fallback never implies global idle",()=>{
 const snapshot={scope:"workforce",entries:[{agentId:"kai",status:"running"},{agentId:"jan",status:"waiting"},{agentId:"hidden",status:"running"}]};
 const groups=galaxyTeams(agents,teams);
 assert.deepEqual(galaxyCounts(groups[0].agents,snapshot),{working:1,waiting:0,pending:0,idle:1});
 assert.deepEqual(galaxyCounts(groups[1].agents,snapshot),{working:1,waiting:1,pending:0,idle:0});
 assert.deepEqual(galaxyCounts(groups.flatMap(t=>t.agents),snapshot),{working:1,waiting:1,pending:0,idle:1});
 assert.deepEqual(galaxyCounts(agents,{scope:"personal",entries:[{agentId:"kai",status:"pending"},{agentId:"hidden",status:"pending"}]}),{working:0,waiting:0,pending:1,idle:null});
 assert.equal(galaxyCounts(agents,{scope:"unavailable",entries:[]}).idle,null);
});
test("All 200 teams and 200 agents remain reachable with bounded pages and valid coordinates",()=>{
 const rows=Array.from({length:200},(_,i)=>i);
 for(const size of [TEAMS_PER_PAGE,AGENTS_PER_PAGE]){
   const pageCount=pageOf(rows,0,size).pageCount;
   assert.deepEqual(Array.from({length:pageCount},(_,i)=>pageOf(rows,i,size).items).flat(),rows);
   assert.equal(pageOf(rows,999,size).index,pageCount-1);
   assert.equal(pageOf([],999,size).index,0);
 }
 for(let n=1;n<=TEAMS_PER_PAGE;n++)for(let i=0;i<n;i++){const {x,y}=galaxyPosition(i,n);assert.ok(x>=50&&x<=300&&y>=35&&y<=255);}
});
test("Hero uses existing filtered directory and activity provider; detail retains real portraits, chat links and keyboard navigation",()=>{
 const hero=readFileSync("src/components/mission-control.tsx","utf8");
 const galaxy=readFileSync("src/components/dashboard-galaxy.tsx","utf8");
 const detail=readFileSync("src/components/dashboard-live-network.tsx","utf8");
 const css=readFileSync("src/components/dashboard-live-network.css","utf8");
 assert.match(hero,/DashboardGalaxy agents=\{agents\} teams=\{teams\}/);
 assert.match(hero,/teams=\{d.teams\}/);
 assert.match(galaxy,/useActivity\(\)/);
 assert.match(galaxy,/agents=\{detail.agents\} teamName=\{detail.name\}/);
 assert.match(galaxy,/inert=\{open\}/);
 assert.match(galaxy,/e.key==="Escape"/);
 assert.match(galaxy,/document.hidden/);
 assert.doesNotMatch(galaxy,/\bfetch\(|setInterval\(/);
 assert.match(detail,/href:person\?personChatHref\(person\):agentChatHref\(a.id,teamId\)/);
 assert.match(detail,/<img src=\{a.image\}/);
 assert.match(detail,/pageOf\(agents,page,AGENTS_PER_PAGE\)/);
 assert.match(css,/mc-galaxy-dive/);
 assert.match(css,/prefers-reduced-motion:reduce/);
});

test("Morph expands individual nodes monotonically and respects reduced motion",()=>{
 assert.equal(orbitSpread(0,true),.24);
 assert.ok(orbitSpread(.25,true)>orbitSpread(0,true));
 assert.ok(orbitSpread(.6,true)<1);
 assert.equal(orbitSpread(.85,true),1);
 assert.equal(orbitSpread(2,true),1);
 assert.equal(orbitSpread(0,false),1);
});

test("Ignition is bounded, deterministic and resolves onto actual visible team and agent positions",()=>{
 for(const multi of [true,false]){
   const count=multi?6:10,points=ignitionPoints(200,multi);
   assert.equal(points.length,18);
   assert.equal(points.filter(p=>p.visible).length,count);
   assert.deepEqual(points,ignitionPoints(200,multi));
   for(let i=0;i<count;i++){
     const target=multi?galaxyPosition(i,count):{x:175+104*Math.cos(-Math.PI/2+i*2*Math.PI/count),y:140+104*Math.sin(-Math.PI/2+i*2*Math.PI/count)};
     assert.ok(Math.abs(points[i].x+points[i].dx-target.x)<1e-8);
     assert.ok(Math.abs(points[i].y+points[i].dy-target.y)<1e-8);
   }
 }
 assert.equal(ignitionPoints(0,false).filter(p=>p.visible).length,0);
});
test("Team hub links to stable team ID and agent tooltip includes job title",()=>{
 const ui=readFileSync("src/components/dashboard-live-network.tsx","utf8");
 const galaxy=readFileSync("src/components/dashboard-galaxy.tsx","utf8");
 const projection=readFileSync("src/lib/dashboard-portraits.ts","utf8");
 assert.match(ui,/href=\{"\/dashboard\/chat\?team="\+encodeURIComponent\(teamId\)\}/);
 assert.match(ui,/title=\{\[a.name,a.jobTitle/);
 assert.match(galaxy,/teamId=\{selected\?\.id\}/);
 assert.match(galaxy,/teamId=\{detail.id\}/);
 assert.match(projection,/projectJobTitles\(projectPortraits\(directory.agents, rows\), rows\)/);
 assert.match(galaxy,/status==="loading"/);
 assert.match(galaxy,/<GalaxyIgnition loading=\{false\}/);
 const ignition=readFileSync("src/components/galaxy-ignition.tsx","utf8");
 assert.doesNotMatch(ignition,/fetch\(|setTimeout\(|setInterval\(/);
});
const accessBuild=await build({entryPoints:["src/lib/team-access-policy.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {teamChatEntry,validTeamId,scopedAgentChatEntry}=await import("data:text/javascript;base64,"+Buffer.from(accessBuild.outputFiles[0].text).toString("base64"));
test("Team chat entry never falls back to global or a different team when grants or capabilities are absent",()=>{
 assert.equal(teamChatEntry(agents,teams,"a",true,true),"ready");
 assert.equal(teamChatEntry(agents,teams,"revoked",true,true),"unknown");
 assert.equal(teamChatEntry(agents,teams,"a",false,true),"context-unavailable");
 assert.equal(teamChatEntry(agents,teams,"a",true,false),"dialog-only");
 assert.equal(teamChatEntry([agents[0]],teams,"a",true,true),"dialog-only");
 assert.equal(validTeamId(["default"]),false);
 const page=readFileSync("src/app/dashboard/chat/page.tsx","utf8");
 const chat=readFileSync("src/components/chat-panel.tsx","utf8");
 assert.match(page,/validTeamId\(team\)/);
 assert.match(chat,/setTeamFilter\(initialTeamId\)/);
 assert.match(chat,/entry==="ready"\?TEAM_RECIPIENT_ID:""/);
 assert.match(chat,/initialTeamId \? null/);
});

test("Smart interaction preserves missions only for supplied teams and uses compact native tooltips",()=>{
 const groups=galaxyTeams(agents,[{...teams[0],mission:"  Build   trust\nwith customers  "},teams[1]]);
 assert.equal(groups[0].mission,"  Build   trust\nwith customers  ");
 assert.equal(groups[1].mission,undefined);
 assert.equal(teamTooltip("Marketing",groups[0].mission,"2 Agenten"),"Marketing · Build trust with customers · 2 Agenten");
 assert.equal(teamTooltip("Research",undefined,"2 Agenten"),"Research · 2 Agenten");
 assert.equal(teamTooltip("Team","x".repeat(2000)).length,247);
 assert.equal(agentChatHref("kai","a"),"/dashboard/chat?agent=kai&team=a");
 assert.equal(agentChatHref("kai"),"/dashboard/chat?agent=kai");
 assert.equal(agentChatHref("a&b","x y"),"/dashboard/chat?agent=a%26b&team=x%20y");
 const galaxy=readFileSync("src/components/dashboard-galaxy.tsx","utf8");
 const detail=readFileSync("src/components/dashboard-live-network.tsx","utf8");
 assert.match(galaxy,/title=\{teamTooltip\(team.name,team.mission/);
 assert.match(detail,/title=\{teamTooltip\(teamName,teamMission/);
 assert.match(galaxy,/canGlobalChat&&<a href="\/dashboard\/chat\?team=global"/);
 assert.match(galaxy,/onMouseEnter/);
 assert.match(detail,/onFocus/);
 assert.doesNotMatch(galaxy,/role="dialog"/);
});
test("Agent deep link retains authorized team context; rejects forged, revoked and unsupported scopes",()=>{
 assert.equal(scopedAgentChatEntry(agents,teams,"a","kai",true),"kai");
 assert.equal(scopedAgentChatEntry(agents,teams,"b","kai",true),"kai");
 assert.equal(scopedAgentChatEntry(agents,teams,"b","mia",true),"");
 assert.equal(scopedAgentChatEntry(agents,teams,"a","hidden",true),"");
 assert.equal(scopedAgentChatEntry(agents,teams,"revoked","kai",true),"");
 assert.equal(scopedAgentChatEntry(agents,teams,"a","kai",false),"");
 const page=readFileSync("src/app/dashboard/chat/page.tsx","utf8");
 const chat=readFileSync("src/components/chat-panel.tsx","utf8");
 const hero=readFileSync("src/components/mission-control.tsx","utf8");
 const route=readFileSync("src/app/api/workforce/team/route.ts","utf8");
 assert.match(page,/team === "global" && isAdmin/);
 assert.match(page,/initialAgentId=\{initialAgentId\} initialTeamId=\{initialTeamId\}/);
 assert.match(chat,/initialTeamId===GLOBAL_TEAM_ID&&!initialAgentId/);
 assert.match(chat,/setSelectedAgentId\(hasGlobal\?TEAM_RECIPIENT_ID:""\)/);
 assert.match(chat,/scopedAgentChatEntry\(realAgents/);
 assert.match(hero,/globalChat=\{isAdministrator\(role\)/);
 assert.match(route,/guardWorkforceRequest\(request,\{write:true\}\)/);
 assert.match(route,/canUseTeamChat\(admin,taskTeamIds,teamId\)/);
 assert.match(chat,/routeAllowed\(GLOBAL_TEAM_ID\)\?\[\{id:"mention:global"/);
});


test("Team overview return button uses user-facing terminology",()=>{
 const ui=readFileSync("src/components/dashboard-galaxy.tsx","utf8");
 assert.match(ui,/onClick=\{back\}>‹ Zurück zur Teamübersicht<\/button>/);
 assert.doesNotMatch(ui,/Zurück zur Galaxy/);
});

test("Team legend shows members for every role without activity wording",()=>{
 const five=Array.from({length:5},(_,i)=>({id:"agent-"+i}));
 assert.equal(teamMemberSummary(five,[{id:"p1"},{id:"p2"}]),"5 KI-Mitarbeiter · 2 Menschen");
 assert.equal(teamMemberSummary([...five,five[0]],[{id:"p1"}]),"5 KI-Mitarbeiter · 1 Mensch");
 assert.equal(teamMemberSummary(five,[]),"5 KI-Mitarbeiter · 0 Menschen");
 assert.equal(teamMemberSummary(five),"5 KI-Mitarbeiter");
 const ui=readFileSync("src/components/dashboard-live-network.tsx","utf8");
 assert.match(ui,/teamMemberSummary\(agentList,people\)/);
 assert.doesNotMatch(ui,/nicht verfügbar<\/span>|eigene Chat-Anfragen offen|\} arbeiten</);
 const galaxy=readFileSync("src/components/dashboard-galaxy.tsx","utf8");
 assert.match(galaxy,/"@ALLE CHAT"/);
});

test("Galaxy summary displays unique agents and unique people of the visible teams",()=>{
 const seven=Array.from({length:7},(_,i)=>({id:"agent-"+i}));
 const teams=[{id:"a"},{id:"b"},{id:"c"},{id:"d"}];
 const people=[{id:"p1",teamIds:["a","b"]},{id:"p2",teamIds:["c"]},{id:"p3",teamIds:["hidden"]},{id:"p1",teamIds:["d"]}];
 const line=summary=>[summary.teams,summary.agents,summary.humans].filter(Boolean).join(" · ");
 assert.equal(line(galaxySummary(teams,[...seven,seven[0]],people)),"4 Teams · 7 KI-Mitarbeiter · 2 Menschen");
 assert.equal(line(galaxySummary([{id:"c"}],seven,people)),"1 Team · 7 KI-Mitarbeiter · 1 Mensch");
 assert.equal(line(galaxySummary([{id:"x"}],seven,people)),"1 Team · 7 KI-Mitarbeiter · 0 Menschen");
 assert.equal(line(galaxySummary(teams,seven)),"4 Teams · 7 KI-Mitarbeiter");
 const ui=readFileSync("src/components/dashboard-galaxy.tsx","utf8");
 const css=readFileSync("src/components/dashboard-live-network.css","utf8");
 assert.equal((ui.match(/className="mc-live-legend mc-galaxy-summary"/g)||[]).length,1);
 assert.match(ui,/summary\.teams,summary\.agents,summary\.humans/);
 assert.doesNotMatch(ui,/summary\.activity/);
 assert.match(css,/\.mc-galaxy-stage\{display:grid;width:min\(100%,390px\)/);
 assert.match(css,/\.mc-galaxy-graph\{position:relative;width:min\(100%,390px\)/);
 assert.match(css,/\.mc-ignition\{width:min\(100%,390px\)/);
 assert.match(css,/\.mc-galaxy-stage\{width:min\(100%,310px\)/);
});

 test("Named galaxy and detail scopes never inherit unscoped n8n execution or a different team",()=>{
 const shared={agentId:"kai",status:"running"};
 const own={agentId:"kai",teamId:"a",status:"pending"};
 const groups=galaxyTeams(agents,teams);
 const snapshot={scope:"workforce",entries:[shared],teamEntries:[own]};
 assert.equal(galaxyCounts(agents,snapshot).working,1);
 assert.deepEqual(galaxyCounts(groups[0].agents,teamActivitySnapshot(snapshot,"a")),{working:0,waiting:0,pending:1,idle:null});
 assert.deepEqual(galaxyCounts(groups[1].agents,teamActivitySnapshot(snapshot,"b")),{working:0,waiting:0,pending:0,idle:null});
 assert.equal(teamActivitySnapshot(snapshot,undefined),snapshot);
 assert.equal(teamActivitySnapshot({scope:"workforce",entries:[shared]},"a").scope,"unavailable");
 assert.equal(teamActivitySnapshot({...snapshot,teamEntries:[{...own,teamId:"global"}]},"a").entries.length,0);
 assert.equal(teamActivitySnapshot({...snapshot,teamEntries:[own,{...own,teamId:"b"}]},"b").entries.length,1);
 assert.equal(teamActivitySnapshot({...snapshot,teamEntries:[]},"a").entries.length,0);
 const galaxy=readFileSync("src/components/dashboard-galaxy.tsx","utf8");
 const detail=readFileSync("src/components/dashboard-live-network.tsx","utf8");
 assert.equal((galaxy.match(/teamActivitySnapshot\(snapshot,team.id\)/g)||[]).length,2);
 assert.match(detail,/teamActivitySnapshot\(globalSnapshot,teamId\)/);
 const route=readFileSync("src/app/api/workforce/network-activity/route.ts","utf8");
 assert.match(route,/m.team_id AS "teamId"/);
 assert.match(route,/t.id===r.teamId&&t.agentIds.includes\(r.agentId\)/);
});

test("Explicitly scoped pending requests get a distinct pulse, without mislabeling a running execution",()=>{
 const galaxy=readFileSync("src/components/dashboard-galaxy.tsx","utf8");
 const detail=readFileSync("src/components/dashboard-live-network.tsx","utf8");
 const css=readFileSync("src/components/dashboard-live-network.css","utf8");
 assert.match(galaxy,/c.pending\?" scoped-pending":""/);
 assert.match(detail,/teamId&&visualStatus\(a\)==="pending"\?" scoped-pending":""/);
 assert.match(css,/\.mc-galaxy-node\.scoped-pending \.mc-galaxy-wave,\.mc-live-node\.scoped-pending \.mc-live-ring-primary\{stroke:#d7b45d;animation:mc-live-wave/);
 assert.match(css,/prefers-reduced-motion:reduce\)\{\.mc-galaxy-node\.scoped-pending/);
});

 test("Unscoped execution pulses the core without assigning it to any team",()=>{
 const active={scope:"workforce",entries:[{agentId:"mia",status:"running"}],teamEntries:[]};
 const groups=galaxyTeams(agents,teams);
 assert.equal(galaxyCoreActivity(agents,active).state,"running");
 for(const team of groups)assert.equal(teamActivitySnapshot(active,team.id).entries.length,0);
 const simultaneous={...active,teamEntries:[{agentId:"kai",teamId:"b",status:"pending"}]};
 assert.equal(galaxyCoreActivity(agents,simultaneous).state,"running");
 assert.equal(galaxyCounts(groups.find(t=>t.id==="b").agents,teamActivitySnapshot(simultaneous,"b")).pending,1);
 assert.equal(galaxyCoreActivity(agents,{...active,entries:[{agentId:"hidden",status:"running"}]}).state,"");
 assert.equal(galaxyCoreActivity(agents,{...active,entries:[{agentId:"mia",status:"waiting"}]}).state,"waiting");
 assert.equal(galaxyCoreActivity(agents,{...active,entries:[]}).state,"");
 assert.equal(galaxyCoreActivity(agents,{scope:"personal",entries:[{agentId:"mia",status:"pending"}],teamEntries:[{agentId:"mia",teamId:"global",status:"pending"}]}).state,"pending");
 assert.equal(galaxyCoreActivity(agents,{scope:"personal",entries:[],teamEntries:[{agentId:"mia",teamId:"a",status:"pending"}]}).state,"");
 assert.equal(galaxyCoreActivity(agents,{scope:"unavailable",entries:[]}).state,"");
 const ui=readFileSync("src/components/dashboard-galaxy.tsx","utf8");
 const css=readFileSync("src/components/dashboard-live-network.css","utf8");
 assert.match(ui,/galaxyCoreActivity\(agents,snapshot\)/);
 assert.match(ui,/mc-galaxy-core-activity/);
 assert.match(css,/\.mc-galaxy-core-activity\.running \.mc-galaxy-core-wave\{animation:mc-live-wave/);
 assert.match(css,/\.mc-galaxy-world\[aria-hidden=true\] \.mc-galaxy-core-wave\{animation-play-state:paused/);
 assert.match(css,/prefers-reduced-motion:reduce\)\{\.mc-galaxy-core-activity\.running \.mc-galaxy-core-wave\{animation:none/);
});

 test("Live claimed team step lights only the exact team, even with overlapping membership",()=>{
 const step={agentId:"kai",teamId:"b",workerId:"123"};
 const active={scope:"workforce",entries:[{agentId:"kai",status:"running"}],teamEntries:[{agentId:"kai",teamId:"a",status:"pending"},{agentId:"kai",teamId:"b",status:"pending"}],activeTeamSteps:[step]};
 assert.equal(galaxyCounts(agents,teamActivitySnapshot(active,"a")).working,0);
 assert.equal(galaxyCounts(agents,teamActivitySnapshot(active,"a")).pending,1);
 assert.equal(galaxyCounts(agents,teamActivitySnapshot(active,"b")).working,1);
 assert.equal(galaxyCounts(agents,teamActivitySnapshot(active,"b")).pending,0);
 assert.equal(galaxyCoreActivity(agents,active).state,"running");
 assert.equal(galaxyCounts(agents,teamActivitySnapshot({...active,scope:"personal"},"b")).working,0);
 assert.equal(galaxyCounts(agents,teamActivitySnapshot({...active,activeTeamSteps:undefined},"b")).working,0);
 });
 test("Scoped live steps must have a valid team, directory identity and live worker",async()=>{
 const out=await build({entryPoints:["src/lib/network-polling-policy.ts"],bundle:true,write:false,platform:"node",format:"esm"});
 const {parseActiveTeamSteps,createNetworkSnapshotReader}=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
 const teamId="11111111-1111-1111-1111-111111111111",worker={executionId:"123",status:"running",stoppedAt:null};
 const steps=[{teamId,agentId:"kai",workerId:"123"},{teamId,agentId:"hidden",workerId:"123"},{teamId,agentId:"kai",workerId:"999"},{teamId:"bad",agentId:"kai",workerId:"123"}];
 const parsed=parseActiveTeamSteps(steps,[worker]);
 assert.equal(parsed.length,2);
 assert.equal(parseActiveTeamSteps(steps,[{...worker,status:"success"}]).length,0);
 assert.equal(parseActiveTeamSteps(undefined,[worker]),undefined);
 const result=await createNetworkSnapshotReader()("key",async()=>new Set(["kai"]),async()=>({entries:[],activeTeamSteps:parsed}));
 assert.deepEqual(result.activeTeamSteps,[steps[0]]);
 });
