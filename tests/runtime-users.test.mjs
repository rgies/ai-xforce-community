// Normale Benutzer arbeiten mit Runtime-Mitarbeitern: ganze Kette Portal API → Runtime → Werkzeuge, immer mit eigener Identität.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const load = (f) => { const w = JSON.parse(readFileSync(new URL(`../n8n/workflows/${f}.json`, import.meta.url), "utf8")); return w.workflow ?? w; };
const run = (f, name, nodes, input = []) => { const wrap = (v) => [v ?? []].flat().map((json) => ({ json })), $ = (n) => ({ isExecuted: n in nodes, first: () => wrap(nodes[n])[0], all: () => wrap(nodes[n]) });
  return new Function("$", "$input", "$workflow", "$execution", load(f).nodes.find((n) => n.name === name).parameters.jsCode)($, { first: () => wrap(input)[0], all: () => wrap(input) }, { id: "RT" }, { id: "1" }).map((x) => x.json); };
const ID = "portal:" + "b".repeat(40), SESSION = "a".repeat(40), TEAM = "default", AGENT = "runtime-17";
const person = (role, extra = {}) => ({ personId: ID, displayName: "Test User", role, type: "human", channel: "PortalChat", email: "test@example.com", ...extra });
const members = [{ name: "Marc", workflowId: AGENT }, { name: "Paula", workflowId: "runtime-15" }];
const chat = (role, over = {}) => run("portal-api", "Validate Chat Request", { "POST Chat Message": { body: { agentId: AGENT, teamId: TEAM, message: "Hallo", sessionId: SESSION, userContext: person(role, { taskTeamIds: role === "user" ? [TEAM] : [] }), ...over } } }, { teamMembers: members })[0];
const runtime = (request) => run("agent-master-runtime", "Validate Request", { "Agent Request": {} }, { ...request, maxInputChars: 100000 })[0];

test("Chat: Benutzer und Administrator erreichen denselben Runtime-Mitarbeiter, jeder unter eigener Kennung", () => {
  for (const role of ["admin", "user"]) {
    const r = runtime(chat(role)); assert.deepEqual([r.agentName, r.teamId, r.personId], ["Marc", TEAM, ID + ":" + role]);
    const ctx = { agentName: "Marc", systemPrompt: "SYS", capabilityPolicy: { version: 1, groups: { Tools: [], Skills: [], Stakeholder: [], Experts: [] } }, personId: r.personId, portalUser: person(role), teamId: TEAM, agentWorkflowId: AGENT, sourceChannel: "PortalChat", sessionId: "Marc_portal_chat_" + SESSION, promptVersion: "1" };
    const prepare = (j) => run("agent-master-runtime", "Prepare Agent", { "Resolve Agent Identity": { ...r, agentWorkflowId: AGENT, memberId: 17, agentEmail: "marc@example.com", sessionKey: "k" }, "Read Email Settings": { mode: 3 } }, j)[0];
    assert.equal(prepare(ctx).mailIdentityConfigured, true, "Email_Send steht auch Benutzern zur Verfügung");
    // Der Kontext muss zu Person und Rolle des Auftrags passen, sonst bricht der Lauf ab.
    const other = role === "admin" ? "user" : "admin";
    assert.throws(() => prepare({ ...ctx, personId: ID + ":" + other }), /Runtime-Kontext/); assert.throws(() => prepare({ ...ctx, portalUser: person("guest") }), /Runtime-Kontext/); assert.throws(() => prepare({ ...ctx, portalUser: null }), /Runtime-Kontext/);
  }
});
test("Grenzen bleiben: fremdes Team, unbekannte Rolle, fehlende Identität", () => {
  assert.throws(() => chat("user", { userContext: person("user", { taskTeamIds: [] }) }), /Team nicht freigegeben/); assert.throws(() => chat("guest"), /Benutzerkontext/); assert.throws(() => chat("user", { agentId: "runtime-99" }), /Verzeichnis/);
  const ok = chat("user"); for (const bad of [{ role: "guest" }, { personId: "portal:x" }, { type: "agent" }, { channel: "Email" }]) assert.throws(() => runtime({ ...ok, userContext: JSON.stringify({ ...person("user"), ...bad }) }), /Portal-Benutzerkontext/);
});
test("Team als Empfänger: Benutzer bekommen Runtime-Mitarbeiter nur aus freigegebenen Teams", () => {
  const other = "11111111-1111-4111-8111-111111111111", teams = [{ id: TEAM, name: "Marketing", agentIds: [AGENT, "runtime-15"] }, { id: other, name: "Vertrieb", agentIds: ["runtime-16"] }];
  const people = [[AGENT, "Marc"], ["runtime-15", "Paula"], ["runtime-16", "Bernd"]].map(([workflowId, name]) => ({ workflowId, name, profile: '{"employeeType":"AI"}', tools: "[]", skills: "[]" }));
  const pick = (teamId, grants, role = "user") => run("team-member-select", "Build Candidates", { Configuration: { maxMessageChars: 1500, maxContextChars: 1500, maxCandidates: 20 }, "When Executed by Another Workflow": { teamId, role, taskTeamIds: grants, message: "Bitte einen Post" }, "Read Team Directory": { status: 200, body: { teams } }, "Read Personnel": people })[0].candidates.map((c) => c.name).sort();
  assert.deepEqual(pick(TEAM, [TEAM]), ["Marc", "Paula"]); assert.deepEqual(pick("global", [TEAM]), ["Marc", "Paula"], "„alle“ heißt für Benutzer: alle freigegebenen"); assert.throws(() => pick(other, [TEAM]), /nicht freigegeben/); assert.throws(() => pick(TEAM, undefined), /Teamfreigaben fehlen/);
  const req = chat("user", { agentId: undefined, route: { type: "team", teamId: TEAM }, teamId: undefined });
  const applied = run("portal-api", "Apply Team Route", { "Validate Chat Request": req, "Chat: Read Workforce Capabilities": { teamMembers: members } }, { agentId: AGENT, teamId: TEAM, teamName: "Marketing", mode: "rule" })[0]; assert.deepEqual([applied.agentId, applied.role], [AGENT, "user"]);
});
test("Delegation: im Team erlaubt, der Absender bleibt eindeutig", () => {
  const go = (over = {}) => run("internal-talk", "Authorize Recipient", { "Validate Delegation Context": { callerWorkflowId: AGENT, from: "Marc", to: "Paula", teamId: TEAM, message: "Text?", originSession: SESSION, userContext: JSON.stringify(person("user")), ...over }, "Read Team Directory": { status: 200, body: { version: 1, teams: [{ id: TEAM, agentIds: [AGENT, "runtime-15"] }] } } }, { teamMembers: members })[0];
  const r = go(); assert.deepEqual([r.agentId, r.sourceChannel, JSON.parse(r.userContext).role], ["runtime-15", "TeamDelegation", "user"]); assert.equal(runtime(r).personId, ID + ":user");
  assert.throws(() => go({ from: "Paula" }), /eindeutigem Absender/); assert.throws(() => go({ teamId: "11111111-1111-4111-8111-111111111111" }), /freigegebene Agenten/);
});
test("Keine Stelle auf dem Weg zum KI-Mitarbeiter sperrt Benutzer mehr pauschal aus", () => {
  for (const f of ["portal-api", "agent-master-runtime", "team-member-select", "internal-talk", "email-send", "tasks-agent-access", "order-step", "task-draft"]) assert.doesNotMatch(readFileSync(new URL(`../n8n/workflows/${f}.json`, import.meta.url), "utf8"), /role ?!== ?'admin'|:admin'|Admin-Kontext/, f);
});
