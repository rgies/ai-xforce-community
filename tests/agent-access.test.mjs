import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Permission policy allows only explicit IDs, admin wildcard, and validates input", () => {
  const moduleUrl = new URL("../src/lib/agent-access-policy.ts", import.meta.url).href;
  const code = [
    'import { isAdministrator, canUseAgent, filterAgents, parseAgentIds } from ' + JSON.stringify(moduleUrl),
    'import assert from "node:assert/strict";',
    'assert.equal(isAdministrator("admin"), true);',
    'assert.equal(isAdministrator("user,admin"), true);',
    'assert.equal(isAdministrator("superadmin"), false);',
    'assert.equal(isAdministrator(undefined), false);',
    'assert.equal(canUseAgent([], "agent-mia"), false);',
    'assert.equal(canUseAgent(["agent-mia"], "agent-mia"), true);',
    'assert.equal(canUseAgent(["agent-mia"], "agent-clara"), false);',
    'assert.equal(canUseAgent(null, "agent-clara"), true);',
    'assert.deepEqual(filterAgents([{id:"agent-mia"},{id:"agent-clara"}], ["agent-mia"]), [{id:"agent-mia"}]);',
    'assert.deepEqual(parseAgentIds(["agent-mia","agent-mia"]), ["agent-mia"]);',
    'assert.deepEqual(parseAgentIds([]), []);',
    'assert.equal(parseAgentIds(["../../x"]), null);',
    'assert.equal(parseAgentIds([1]), null);',
    'assert.equal(parseAgentIds(null), null);',
    'assert.equal(parseAgentIds(Array(201).fill("agent-mia")), null);',
  ].join("\n");
  const run = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", code], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
});

test("Chat checks authenticated user's grants before history writes or external actions", () => {
  const route = read("src/app/api/workforce/chat/route.ts");
  const check = route.indexOf("await getDirectoryAccess(userId,session.user.role,config.directoryUrl");
  assert.ok(check >= 0 && check < route.indexOf("await beginUserMessage("));
  assert.ok(check < route.indexOf("await createWorkforceGateway(config).sendMessage("));
  assert.match(route, /if \(!canUseAgent\(grants, agentId\)\)/);
  assert.match(route,/userContext.taskTeamIds=.*access.teams.map/);
  assert.doesNotMatch(route,/body\.taskTeamIds/);
  assert.match(route, /status: 403/);
  assert.match(route, /Agentenberechtigungen konnten nicht geprüft werden/);
});

test("Directory is filtered and grants administration is protected", () => {
  const directory = read("src/app/api/workforce/directory/route.ts");
  const admin = read("src/app/api/users/[id]/agent-access/route.ts");
  const store = read("src/lib/agent-access.ts");
  assert.match(directory, /getDirectoryAccess\(session.user.id,session.user.role,config.directoryUrl/);
  assert.match(directory, /filterAgents\(directory.agents, grants\)/);
  assert.match(admin, /guardWorkforceRequest\(request, \{ admin: true \}\)/);
  assert.match(admin, /guardWorkforceRequest\(request, \{ admin: true, write: true \}\)/);
  assert.match(admin, /input.scope !== scope/);
  assert.match(admin, /parseTeamIds\(input.teamIds\)/);
  assert.match(admin, /key !== "scope" && key !== "teamIds"/);
  assert.match(admin, /setUserAgentAccess\(id, scope, teamIds, knowledgeAccess/);
  assert.match(store, /CREATE TABLE IF NOT EXISTS ai_portal.agent_access/);
  assert.match(store, /ON DELETE CASCADE/);
  assert.match(store, /team_chat_enabled BOOLEAN NOT NULL DEFAULT FALSE/);
  assert.match(store, /team_chat_enabled = COALESCE\(\$5::BOOLEAN, ai_portal\.agent_access\.team_chat_enabled\)/);
  assert.match(admin, /typeof input\.teamChatEnabled === "boolean"/);
  assert.match(admin, /"teamChatEnabled" in input && teamChatEnabled === undefined/);
  // D2: Teammitgliedschaft genügt; kein eigener Team-Chat-Schalter mehr.
  assert.doesNotMatch(read("src/components/agent-access-editor.tsx"), /Team-Chat erlauben/);
  assert.match(read("src/lib/agent-access.ts"), /teamChatEnabled:admin\|\|teams\.length>0/);
  assert.match(read("src/components/dashboard-live-network.tsx"), /!onMemberSelect&&teamChatEnabled&&teamId&&teamName/);
  assert.match(store, /ON CONFLICT \(user_id, directory_scope\)/);
  assert.match(store, /effectiveAgentIds\(await readWorkforceTeams\(config\),user.teamIds\)/);
  assert.doesNotMatch(store,/FROM ai_portal\.teams/);
});
