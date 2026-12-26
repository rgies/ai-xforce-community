import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {canReadTask,chatTaskTeams,mayAssignTask,parseTaskLevel,taskTeamGrants} from "../src/lib/task-access-policy.ts";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const teams=[{id:"t1",agentIds:["a1","a2"]}],live=["a1","a2"],me="portal:me";
const actor=level=>({personId:me,role:"user",teamIds:taskTeamGrants(level,["t1"])});
const row=(o={})=>({createdBy:"portal:x",assigneeType:"team",assigneeId:"t1",teamContextId:"",status:"open",...o});

test("task levels parse strictly and unknown values never grant access",()=>{
 assert.deepEqual(["none","personal","team"].map(parseTaskLevel),["none","personal","team"]);
 for(const v of [undefined,null,"","admin","Team",1,{}])assert.equal(parseTaskLevel(v),null);
});
test("personal level keeps human tasks and drops every team and AI assignment",()=>{
 const personal=actor("personal"),team=actor("team"),assign=(a,o)=>mayAssignTask(a,{assigneeType:"human",assigneeId:me,teamContextId:"",...o},live,teams);
 assert.equal(assign(personal,{}),true);
 for(const o of [{assigneeType:"agent",assigneeId:"a1"},{assigneeType:"team",assigneeId:"t1"},{teamContextId:"t1"},{assigneeType:"workflow",assigneeId:"w"}])assert.equal(assign(personal,o),false,JSON.stringify(o));
 for(const o of [{assigneeType:"agent",assigneeId:"a1"},{assigneeType:"team",assigneeId:"t1"},{teamContextId:"t1"}])assert.equal(assign(team,o),true,JSON.stringify(o));
 assert.equal(canReadTask(personal,row()),false);assert.equal(canReadTask(team,row()),true);
 assert.equal(canReadTask(personal,row({assigneeType:"human",assigneeId:me})),true);
 // Früher selbst vergebene KI-Aufträge bleiben sichtbar und lassen sich beenden.
 assert.equal(canReadTask(personal,row({createdBy:me})),true);
});
test("chat hands agents only the grants the task level allows",()=>{
 assert.equal(chatTaskTeams("none",["t1"],"global"),undefined);assert.equal(chatTaskTeams("none",["t1"],"t1"),undefined);
 assert.deepEqual(chatTaskTeams("personal",["t1"],"global"),[]);assert.equal(chatTaskTeams("personal",["t1"],"t1"),undefined);
 assert.deepEqual(chatTaskTeams("team",["t1"],"t1"),["t1"]);
});
test("every task entry point enforces the level on the server",()=>{
 const server=read("src/lib/task-server.ts"),route=read("src/app/api/workforce/tasks/route.ts"),inbox=read("src/lib/inbox-server.ts"),access=read("src/lib/agent-access.ts");
 assert.match(server,/level==="none"\)throw new TaskGatewayError\(403/);
 assert.match(server,/taskTeamGrants\(level,/);
 for(const p of ["src/app/api/workforce/tasks/route.ts","src/app/api/workforce/tasks/files/route.ts","src/app/api/workforce/task-draft/route.ts"])assert.match(read(p),/await taskCaller\(session\.user,config\)/,p);
 assert.match(route,/action==="start"&&caller\.level!=="team"/);
 assert.match(read("src/app/api/workforce/task-draft/route.ts"),/e instanceof TaskGatewayError\?/);
 assert.match(inbox,/access\.taskLevel === "none"\) return \{ messages: \[\], complete: true \}/);
 assert.match(inbox,/taskTeamGrants\(access\.taskLevel/);
 assert.match(read("src/lib/sprint-server.ts"),/access\.taskLevel !== "team"\) return null/);
 assert.match(read("src/lib/dashboard-data.ts"),/taskAccessVersion===1&&taskLevel!=="none"/);
 assert.match(read("src/lib/task-people.ts"),/r\.role!=="user"\|\|!without\.has\(r\.id\)/);
 // Bestehende Benutzer behalten beim Update ihren Umfang; Unlesbares zählt als kein Zugriff.
 assert.match(access,/task_access TEXT NOT NULL DEFAULT 'team' CHECK/);
 assert.match(access,/parseTaskLevel\(row\.task_access\) \?\? 'none'/);
 assert.match(access,/admin\?"team":user\?\.taskAccess\?\?"none"/);
});
test("permission drawer: long team lists are not squeezed and tasks have their own section",()=>{
 assert.match(read("src/components/users-manager.css"),/\.um-dialog-body>\*\{flex-shrink:0\}/);
 assert.match(read("src/components/agent-access-editor.tsx"),/name="task-access"/);
});
