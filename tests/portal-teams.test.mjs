import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("Team validation and UI filters fail closed for unknown IDs; shared agents are supported",()=>{
  const url=new URL("../src/lib/team-access-policy.ts",import.meta.url).href;
  const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",[
    'import {agentsForTeam,parseTeamIds,parseTeamName} from '+JSON.stringify(url),
    'import assert from "node:assert/strict";',
    'const agents=[{id:"mia"},{id:"kai"},{id:"clara"}];const teams=[{id:"default",name:"A",agentIds:["mia","kai"],version:1},{id:"b",name:"B",agentIds:["mia","clara"],version:1}];',
    'assert.deepEqual(agentsForTeam(agents,teams,""),agents);',
    'assert.deepEqual(agentsForTeam(agents,teams,"default"),agents.slice(0,2));',
    'assert.deepEqual(agentsForTeam(agents,teams,"b"),[agents[0],agents[2]]);',
    'assert.deepEqual(agentsForTeam(agents,teams,"deleted"),[]);',
    'assert.deepEqual(agentsForTeam([agents[0]],teams,"default"),[agents[0]]);',
    'assert.deepEqual(parseTeamIds(["default","default"]),["default"]);',
    'assert.equal(parseTeamIds(["../x"]),null);assert.equal(parseTeamIds(null),null);',
    'assert.equal(parseTeamName(" Vertrieb "),"Vertrieb");assert.equal(parseTeamName(" "),null);'
  ].join("\n")],{encoding:"utf8"});
  assert.equal(run.status,0,run.stderr);
});
test("Unified teams are read from n8n; legacy portal scopes and direct grants cannot be reused",()=>{
  const store=read("src/lib/agent-access.ts");
  assert.match(store,/workforce-teams:v1/);
  assert.match(store,/ADD COLUMN IF NOT EXISTS team_ids TEXT\[\] NOT NULL DEFAULT '\{\}'/);
  assert.match(store,/UPDATE ai_portal.agent_access SET agent_ids = '\{\}' WHERE cardinality\(agent_ids\) > 0/);
  assert.doesNotMatch(store,/FROM ai_portal\.teams|INSERT INTO ai_portal\.teams|CREATE TABLE IF NOT EXISTS ai_portal\.teams/);
  assert.match(store,/effectiveAgentIds\(await readWorkforceTeams\(config\),user.teamIds\)/);
  assert.match(store,/teamIds.some\(id=>!teams.some\(t=>t.id===id\)\)/);
  assert.match(store,/DO UPDATE SET team_ids = EXCLUDED.team_ids/);
});
test("Team mutation is admin/origin protected and forwards optimistic versions",()=>{
  const route=read("src/app/api/workforce/teams/route.ts"),store=read("src/lib/agent-access.ts"),gateway=read("src/lib/team-directory-gateway.ts");
  assert.match(route,/guardWorkforceRequest\(request, \{admin:true,write:true\}\)/);
  assert.match(route,/input.scope !== scope/);
  assert.match(route,/agentIds.some\(id=>!liveIds.has\(id\)\)/);
  assert.match(store,/action:"update",id,version,name,agentIds/);
  assert.match(store,/if \(id === DEFAULT_TEAM_ID\) return false/);
  assert.match(gateway,/redirect:"error"/);
  assert.match(gateway,/response.status===409/);
  assert.match(read("src/app/api/workforce/directory/route.ts"),/getDirectoryAccess\(session.user.id/);
  const execution=read("src/app/api/workforce/team/route.ts");
  assert.match(execution,/guardWorkforceRequest\(request,\{write:true\}\)/);
  assert.match(execution,/canUseTeamChat\(admin,taskTeamIds,teamId\)/);
});
test("Live directory parser and effective grants reject incomplete, duplicate, or locked data",()=>{
  const url=new URL("../src/lib/team-access-policy.ts",import.meta.url).href;
  const script=[
    'import {parseWorkforceTeams,effectiveAgentIds,parseTeamMission} from '+JSON.stringify(url),
    'import assert from "node:assert/strict";',
    'const id="12345678-1234-1234-1234-123456789abc"; const a={id:"default",name:"Standardteam",version:4,agentIds:["mia","kai"]};const b={id,name:"Innovation",version:2,agentIds:["kai","jan"]};',
    'const teams=parseWorkforceTeams({version:1,teams:[a,b]});',
    'assert.equal(teams[0].mission,undefined);assert.equal(parseWorkforceTeams({version:1,teams:[{...a,mission:"Kundenwert"}, {...b,mission:""}]})[0].mission,"Kundenwert");',
    'assert.equal(parseTeamMission("  Auftrag  "),"Auftrag");assert.equal(parseTeamMission(""),"");assert.equal(parseTeamMission("x".repeat(2001)),null);assert.equal(parseTeamMission(42),null);assert.equal(parseTeamMission("x"+String.fromCharCode(0)),null);',
    'for(const mission of [42,null,"x".repeat(2001)," x "])assert.throws(()=>parseWorkforceTeams({version:1,teams:[{...a,mission}]}));',
    'assert.deepEqual(effectiveAgentIds(teams,[]),[]);assert.deepEqual(effectiveAgentIds(teams,[id]),["kai","jan"]);assert.deepEqual(effectiveAgentIds(teams,["default",id]),["mia","kai","jan"]);assert.deepEqual(effectiveAgentIds([a],[id]),[]);',
    'for(const list of [[],[b],[a,{...b,version:-1}],[a,{...b,id:"default"}],[a,{...b,name:"standardteam"}],[a,{...b,agentIds:["jan","jan"]}],[a,{...b,agentIds:["../../x"]}]])assert.throws(()=>parseWorkforceTeams({version:1,teams:list}));'
  ].join("\n");
  const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",script],{encoding:"utf8"});
  assert.equal(run.status,0,run.stderr);
});
test("User editor only exposes whole-team grants",()=>{
  const ui=read("src/components/agent-access-editor.tsx");
  assert.match(ui,/scope: access.scope, teamIds: selectedTeams/);
  assert.doesNotMatch(ui,/agentIds: selected|access.agents|Zusätzliche einzelne Agenten/);
});
test("Personnel team membership changes exactly one agent in one team and keeps the rest",()=>{
  const url=new URL("../src/lib/team-access-policy.ts",import.meta.url).href;
  const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",[
    'import {teamMembership} from '+JSON.stringify(url),
    'import assert from "node:assert/strict";',
    'assert.deepEqual(teamMembership(["mia","kai"],"clara",true),["mia","kai","clara"]);',
    'assert.deepEqual(teamMembership(["mia","kai"],"mia",false),["kai"]);',
    'assert.equal(teamMembership(["mia"],"mia",true),null);assert.equal(teamMembership(["mia"],"kai",false),null);'
  ].join("\n")],{encoding:"utf8"});
  assert.equal(run.status,0,run.stderr);
  const route=read("src/app/api/workforce/teams/route.ts"),ui=read("src/components/personnel-preview.tsx");
  assert.match(route,/input.action === "membership"/);
  assert.match(route,/teamMembership\(team.agentIds, agentId, member\)/);
  assert.match(route,/updatePortalTeam\(scope,team.id,team.version,team.name,agentIds\)/);
  assert.ok(route.indexOf('guardWorkforceRequest(request, {admin:true,write:true})')<route.indexOf('"membership"'),"Membership must stay behind admin/write guard");
  assert.match(ui,/action:"membership",id:teamId,agentId:target.workflowId,member/);
  assert.match(ui,/setData\(old=>old.map\(apply\)\);setOriginal\(old=>old.map\(apply\)\)/);
});
