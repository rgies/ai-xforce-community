import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {transformSync} from "esbuild";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const policy=await import("data:text/javascript;base64,"+Buffer.from(transformSync(read("src/lib/team-people-policy.ts"),{loader:"ts",format:"esm"}).code).toString("base64"));
const person=(id,teamIds,role="user")=>({id,name:id[0].toUpperCase()+id.slice(1),image:"/api/profile/avatar?v=x",role,teamIds});

test("Team people: only visible teams; all signed-in users see each other's pictures",()=>{
 const rows=[person("alice",["t1","t2"]),person("bob",["t2"]),person("carl",["t3"])];
 const seen=policy.visibleTeamPeople(rows,["t1"],{id:"bob",admin:false});
 assert.deepEqual(seen.map(p=>[p.id,p.teamIds,p.image]),[["alice",["t1"],"/api/profile/avatar?v=x"]]);
 const avatar=read("src/app/api/profile/avatar/route.ts");assert.match(avatar,/canReadAvatar\(session\.user\.id,userId\)/);
});

test("Team tile mixes people and AI in one alphabetical row with a card limit",()=>{
 const members=policy.teamMembers([{id:"a1",name:"Pia"},{id:"a2",name:"Marc"}],[person("lena",["t1"]),person("zoe",["t2"])],"t1");
 assert.deepEqual(members.map(m=>[m.kind,m.name]),[["person","Lena"],["agent","Marc"],["agent","Pia"]]);
 assert.equal(policy.TEAM_CARD_MEMBER_LIMIT,8);
 const ui=read("src/components/teams-workspace.tsx");
 assert.match(ui,/members\.slice\(0,TEAM_CARD_MEMBER_LIMIT\)/);assert.match(ui,/showTeamPeople\(t\.id\)/);assert.match(ui,/tw-ai-badge">KI</);assert.doesNotMatch(ui,/KI-MITARBEITER|MENSCHEN/);
});

test("Person file access: admin, self or shared team; unknown and foreign look identical",()=>{
 assert.equal(policy.canOpenPersonFile({id:"a",admin:false},"b",[]),false);
 assert.equal(policy.canOpenPersonFile({id:"a",admin:false},"b",["t1"]),true);
 assert.equal(policy.canOpenPersonFile({id:"a",admin:false},"a",[]),true);
 assert.equal(policy.canOpenPersonFile({id:"a",admin:true},"b",[]),true);
 const route=read("src/app/api/workforce/people/route.ts");
 assert.match(route,/guardWorkforceRequest\(request\)/);assert.match(route,/Personalakte nicht verfügbar\." \}, 404/);
 assert.match(route,/admin \|\| self \? \{ private:/);assert.match(route,/image: person\.image,/);
 const ui=read("src/components/person-file.tsx");assert.match(ui,/\["Übersicht","Profil","Zusammenarbeit",\.\.\.\(person\?\.self\?\["Erinnerungen" as const\]:\[\]\),\.\.\.\(person\?\.private\?\["Zugriff" as const\]:\[\]\)\]/);
 assert.match(ui,/tab==="Erinnerungen"&&own&&/);assert.match(ui,/tab==="Zugriff"&&person\.private&&/);assert.match(ui,/\{admin&&<Link className="person-file-admin" href="\/dashboard\/users">Verwaltung<\/Link>\}/);
 assert.match(route,/mission: profile\?\.mission \?\? ""/);
 assert.match(route,/knowledgeAccess: isAdministrator\(person\.role\) \? "manager" : access\?\.knowledgeAccess \?\? "none"/);
});

test("Contact person lookup only returns visible agents",()=>{
 const id="portal:"+"a".repeat(40),rows=[{profile:JSON.stringify({workflowId:"w1",contactPersonId:id})},{workflowId:"w2",contactPersonId:id},{workflowId:"w3",contactPersonId:null},{profile:"{"}];
 assert.deepEqual(policy.contactAgentIds(rows,id,["w1","w3"]),["w1"]);
 assert.deepEqual(policy.contactAgentIds(rows,id,["w1","w2"]).sort(),["w1","w2"]);
});

test("Team editor scales: chips plus search, people writes the portal team grant atomically",()=>{
 assert.deepEqual(policy.parsePersonIds(["a","b"]),["a","b"]);
 for(const bad of [["a","a"],[1],"a",Array(201).fill("x").map((x,i)=>x+i),["a\u0000"]])assert.equal(policy.parsePersonIds(bad),null);
 assert.deepEqual(policy.teamPeopleChanges([person("a",["t1"]),person("b",[])],"t1",["b"]),{add:["b"],remove:["a"]});
 const picker=read("src/components/team-member-picker.tsx"),ui=read("src/components/teams-workspace.tsx"),route=read("src/app/api/workforce/teams/route.ts"),access=read("src/lib/agent-access.ts");
 assert.match(picker,/RESULT_LIMIT=5/);assert.match(picker,/hits\.slice\(0,RESULT_LIMIT\)/);assert.match(picker,/<button type="button" className="tmp-result"[^>]*onClick=\{\(\)=>toggle\(e,true\)\}/);assert.doesNotMatch(picker,/＋ Hinzufügen/);assert.doesNotMatch(ui,/ts-member-grid/);
 assert.match(route,/input\.action === "people"/);assert.match(route,/Administratorkonten ändert nur ein Administrator/);assert.match(route,/admin:true,write:true/);
 assert.match(access,/BEGIN[\s\S]*array_append[\s\S]*array_remove[\s\S]*COMMIT/);
});

test("Header orbit shows a team's people with the AI badge on the Teams page and the dashboard",()=>{
 const orbit=read("src/components/dashboard-live-network.tsx"),galaxy=read("src/components/dashboard-galaxy.tsx"),ui=read("src/components/teams-workspace.tsx"),mc=read("src/components/mission-control.tsx"),page=read("src/app/dashboard/teams/page.tsx");
 assert.match(orbit,/const humans=people\?\?\[\],showKind=people!==undefined/);assert.match(orbit,/person&&onPersonSelect\?onPersonSelect\(person\):onMemberSelect\(a\.id,teamId\)/);
 assert.match(orbit,/!person&&showKind&&<span className="mc-live-ai-badge">KI<\/span>/);assert.match(orbit,/a\.personId\?"":statuses/);assert.match(orbit,/teamMemberSummary\(agentList,people\)/);
 assert.match(orbit,/href:person\?personChatHref\(person\)/);assert.match(orbit,/dm:personId/);
 assert.match(galaxy,/people&&teamId\?people\.filter\(p=>p\.teamIds\.includes\(teamId\)\):undefined/);
 assert.match(ui,/people=\{teamPeople\} onPersonSelect=\{openPerson\}/);assert.match(ui,/initialPerson\?\{personId:initialPerson\}/);
 assert.match(mc,/readVisibleTeamPeople\(\{id:userId,admin:isAdministrator\(role\)\}/);assert.match(page,/initialPerson=\{initialPerson\}/);
});


test("Only the chat sender avatar opens the matching person or agent file in the existing drawer",()=>{
 const ui=read("src/components/chat-panel.tsx");
 assert.match(ui,/function ChatAvatarLink[\s\S]*?<button type="button" className="chat-portrait-button"[\s\S]*?onClick=\{onOpen\}/);
 assert.match(ui,/personProfileOpener\(item\.senderId \?\? me\.id\) : profileOpener\(item\.agentId\)/);
 assert.match(ui,/personId === me\.id \|\| admin \|\| people\.some\(p => p\.id === personId\)/);
 assert.match(ui,/<ChatAvatarLink[\s\S]*?<UserAvatar[\s\S]*?<ChatPortrait[^\n]*\/>\}\s*<\/ChatAvatarLink>\s*<span>\{item\.role === "user"/);
 assert.match(read("src/app/globals.css"),/\.chat-portrait-button\{[^}]*border-radius:var\(--radius-pill\)/);
 assert.match(ui,/profile\.kind === "person" \? <PersonFile key=\{profile\.id\} personId=\{profile\.id\}[\s\S]*?: <PersonnelPreview/);
 assert.match(ui,/leaveProfile\(\(\) => \{ profileState\.current = \{ dirty: false, busy: false \}; setProfileRevision/);
});
