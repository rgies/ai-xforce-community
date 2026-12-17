import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
const read=p=>readFileSync(p,"utf8");
const out=await build({entryPoints:["src/lib/dashboard-portrait-policy.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {projectPublicSummaries}=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
test("Profile projection returns only authorized summaries, never internal personnel fields",()=>{
 const agents=[{id:"allowed",name:"A",email:"a@example.invalid"},{id:"other",name:"B",email:"b@example.invalid"}];
 const row=(id,summary)=>({profile:JSON.stringify({workflowId:id,profile:{summary},behavior:"private",responsibility:"private",tools:["secret"]})});
 const result=projectPublicSummaries(agents,[row("allowed","Mission"),row("hidden","Hidden"),row("other","One"),row("other","Two")]);
 assert.equal(result[0].summary,"Mission");assert.equal(result[1].summary,undefined);assert.doesNotMatch(JSON.stringify(result),/private|secret|Hidden|One|Two/);
});
test("Teams page and menu require effective team access; administration remains protected",()=>{
 const page=read("src/app/dashboard/teams/page.tsx"),layout=read("src/app/dashboard/layout.tsx"),studio=read("src/app/dashboard/teams/studio/page.tsx"),api=read("src/app/api/workforce/teams/route.ts");
 assert.match(page,/!admin&&!d.teams\?\.length\)notFound/);
 assert.match(layout,/showTeams && <Link href="\/dashboard\/teams">Teams/);
 assert.match(studio,/!isAdministrator\(session.user.role\)\)notFound/);
 assert.match(api,/admin:true,write:true/);
});
test("Explore mode never links the core to chat and retains member team context",()=>{
 const galaxy=read("src/components/dashboard-galaxy.tsx"),orbit=read("src/components/dashboard-live-network.tsx"),workspace=read("src/components/teams-workspace.tsx");
 assert.match(galaxy,/globalChat&&!onMemberSelect/);assert.match(galaxy,/onMemberSelect=\{onMemberSelect\}/);
 assert.match(orbit,/!onMemberSelect&&teamChatEnabled&&teamId&&teamName/);assert.match(orbit,/onMemberSelect\(a.id,teamId\)/);
 assert.match(workspace,/g.id===drawer.teamId&&g.agents.some\(a=>a.id===agentId\)/);assert.match(workspace,/agentChatHref\(agentId,t\?\.id\)/);assert.match(workspace,/onMemberSelect=\{openProfile\}/);
 assert.match(workspace,/chatHref:drawerChat/);assert.doesNotMatch(workspace,/Über mich|tw-profile/);assert.match(workspace,/<PersonnelPreview key=\{personnelRevision\}/);assert.doesNotMatch(workspace,/href="\/dashboard\/agents"/);
});

test("Team Studio is unified into the shared workspace with server-protected management",()=>{
 const ui=read("src/components/teams-workspace.tsx"),page=read("src/app/dashboard/teams/page.tsx"),studio=read("src/app/dashboard/teams/studio/page.tsx"),api=read("src/app/api/workforce/teams/route.ts");
 assert.match(studio,/redirect\("\/dashboard\/teams"\)/);assert.doesNotMatch(ui,/href="\/dashboard\/teams\/studio"/);
 assert.match(ui,/if\(admin\)void refresh\("initial"\)/);assert.match(ui,/if\(!admin\|\|denied\|\|!data\|\|lock.current\|\|needsReload\)return/);
 assert.match(ui,/hireMember}>＋ Neues Teammitglied<\/button>/);assert.match(ui,/canManage&&<div className="tw-team-actions"><button[^\n]*Neues Team<\/button>\{data\?\.createEnabled===true&&<button[^\n]*Neues Teammitglied<\/button>\}<\/div>/);assert.match(ui,/canManage&&<div className="ts-card-foot"/);assert.match(ui,/canManage&&data&&draft&&<form/);
 assert.match(ui,/const agents=admin\?\(data\?\.agents\?\?\[\]\):initialAgents/);assert.match(page,/if\(admin\)return <TeamsWorkspace admin=\{true\}/);
 assert.match(api,/guardWorkforceRequest\(request, \{admin:true\}\)/);assert.match(api,/guardWorkforceRequest\(request, \{admin:true,write:true\}\)/);
 assert.match(ui,/response.status===401\|\|response.status===403/);assert.match(ui,/setDenied\(true\)/);
});

test("Personnel workspace uses consistent labels without renaming the workforce metric",()=>{
 const workspace=read("src/components/teams-workspace.tsx"),preview=read("src/components/personnel-preview.tsx");
 assert.doesNotMatch(workspace,/selectView\("people"\)/,"kein eigener Reiter Personalakten mehr");assert.ok(workspace.includes('<aside ref={peopleRef} className="tw-people" aria-label="Personalakten">'),"Personalakten-Spalte links in Teams");
 assert.ok(workspace.includes("<small>KI-Mitarbeiter</small>"));
 assert.ok(preview.includes('<span>Teams</span><span aria-hidden="true">/</span><span>Personalakten</span>'),"Brotkrumen statt eigener Überschrift");
 assert.ok(preview.includes('aria-label="Personalakte wählen"'),"Agentenwahl in den Brotkrumen");
});

test("Team detail core opens the existing editor only for authorized administrators",()=>{
 const ui=read("src/components/teams-workspace.tsx"),galaxy=read("src/components/dashboard-galaxy.tsx"),orbit=read("src/components/dashboard-live-network.tsx");
 assert.ok(ui.includes("onTeamEdit={canManage&&!blocked&&data&&!pending?editTeam:undefined}"));
 assert.ok(ui.includes("if(!canManage||blocked||!data||pending||lock.current)return;"));
 assert.ok(ui.includes("const team=data.teams.find(t=>t.id===teamId);"));
 assert.ok(ui.includes('leavePersonnel(()=>changeEditor(()=>{setDrawer(null);setView("teams");open(copy(team,data.people??[]));}));'));
 assert.ok(ui.includes('if(view==="teams"&&draft?.id===teamId)'));
 assert.ok(ui.includes("onClick={()=>editTeam(t.id)}"));
 assert.equal((galaxy.match(/onTeamEdit=\{onTeamEdit\}/g)||[]).length,2);
 assert.ok(orbit.includes("const canEditTeam=!!(onMemberSelect&&onTeamEdit&&teamId&&teamName);"));
 assert.ok(orbit.includes("onClick={()=>onTeamEdit(teamId)}"));
 assert.ok(orbit.includes("!onMemberSelect&&teamChatEnabled&&teamId&&teamName&&<a"));
 assert.ok(orbit.includes("(!teamId||onMemberSelect&&!canEditTeam||!onMemberSelect&&!teamChatEnabled)&&"));
});

 test("Teams uses the same responsive content container as the dashboard",()=>{
 const css=read("src/components/teams-workspace.css"),global=read("src/app/globals.css"),layout=read("src/app/dashboard/layout.tsx");
 assert.match(layout,/<main className="content">/);
 assert.match(global,/\.content\{[^}]*max-width:1100px/);
 assert.doesNotMatch(css,/\.content\b[^{}]*\{[^{}]*max-width\s*:/);
 assert.match(global,/@media\(max-width:650px\)\{[^\n]*\.content\{padding:1\.5rem 1rem\}/);
});

test("Personnel drawer keeps wheel scrolling inside the overlay at its top and bottom",()=>{
 assert.match(read("src/components/personnel-preview.css"),/\.tw-drawer\{[^}]*overflow:auto;overscroll-behavior:contain/);
});

test("Hiring action lives in the Teams toolbar, reuses the verified Personnel capability and opens the existing dialog once",()=>{
 const workspace=read("src/components/teams-workspace.tsx"),preview=read("src/components/personnel-preview.tsx"),api=read("src/app/api/workforce/teams/route.ts"),meta=read("src/lib/personnel-metadata.ts");
 assert.match(workspace,/className="tw-team-actions"/);assert.match(workspace,/data\?\.createEnabled===true&&<button/);assert.match(workspace,/onClick=\{hireMember\}/);assert.match(workspace,/initialCreate=\{!!drawer.hire\}/);assert.match(preview,/hireRequested.current=false/);assert.doesNotMatch(preview,/onClick=\{beginCreate\}/);assert.match(api,/readPersonnelSnapshot\(config\)/);assert.match(meta,/data.createEnabled===true&&data.writeEnabled===true&&data.runtimeComposition==="structured"/);
});

test("Chat opens the same personnel drawer from an agent portrait, with server-side read scope and discard protection",()=>{
 const panel=read("src/components/chat-panel.tsx"),page=read("src/app/dashboard/chat/page.tsx");
 assert.match(panel,/onOpen=\{item\.role === "user" \? personProfileOpener\(item\.senderId \?\? me\.id\) : profileOpener\(item\.agentId\)\}/);
 assert.match(panel,/agentId !== TEAM_RECIPIENT_ID \? agents\.find/);
 assert.match(panel,/className="tw-drawer"/);
 assert.match(panel,/<PersonnelPreview key=\{profileRevision\} admin=\{admin\} initialAgent=\{profile\.id\}/);
 assert.match(panel,/if \(profileState\.current\.dirty\) setProfileDiscard/);
 assert.match(page,/admin=\{isAdmin\}/);
 assert.doesNotMatch(read("src/components/teams-workspace.css"),/\.tw-drawer\{/);
});

test("Personnel directory keeps intrinsic row heights in a bounded scroll area",()=>{
 const css=read("src/components/teams-workspace.css");
 const rule=selector=>css.match(new RegExp(selector+"\\{([^}]*)\\}"))?.[1]??"";
 const panel=rule("\\.tw-people"),list=rule("\\.tw-people-list"),row=rule("\\.tw-people \\.tw-person");
 assert.match(panel,/display:flex;flex-direction:column/);
 assert.match(list,/display:flex;flex-direction:column;flex:0 1 auto;min-height:0/);
 assert.match(list,/overflow:auto;overscroll-behavior:contain/);
 assert.match(row,/flex:none;min-width:0/);
 assert.doesNotMatch(row,/min-height:0/);
 assert.match(css,/\.tw-people>:not\(\.tw-people-list\)\{flex:none\}/);
 assert.match(css,/\.tw-person>span:nth-child\(2\)\{flex:1;min-width:0;[^}]*overflow-wrap:anywhere/);
 assert.match(css,/@media\(max-width:900px\)\{[^\n]*\.tw-people-list\{max-height:260px\}/);
});

test("Team limit: Neues Team gesperrt, Limit-Ablehnung ohne Synchronisationszwang und im Editor sichtbar",()=>{
 const ui=read("src/components/teams-workspace.tsx"),api=read("src/app/api/workforce/teams/route.ts");
 assert.match(api,/teamLimit:limits\.teams/);assert.match(api,/json\(\{error:limit,code:"limit"\},409\)/);
 assert.match(ui,/const teamsFull=!!data&&data\.teamLimit!==undefined&&data\.teams\.length>=data\.teamLimit/);
 assert.match(ui,/disabled=\{blocked\|\|!data\|\|teamsFull\}/);
 assert.match(ui,/if\(result\.code==="limit"\)\{setError\(result\.error\|\|"Limit erreicht\."\);return;\}/);
 assert.match(ui,/\{error&&!draft&&<p className="error"/);assert.match(ui,/\{error&&<p className="error" role="alert">\{error\}<\/p>\}\n\s*<div className="ts-savebar">/);
});
