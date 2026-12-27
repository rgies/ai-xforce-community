// Private Chats (Entscheidung 27.12.2026): Persönliches aus einem Plugin bleibt bei der Person und fließt in kein Firmenwissen.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";

const text = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8"), wf = (f) => JSON.parse(text("n8n/workflows/" + f + ".json"));
const node = (w, n) => w.nodes.find((x) => x.name === n), next = (w, n, out = 0) => (w.connections[n]?.main?.[out] ?? []).map((c) => c.node);
const wrap = (rows) => { const l = rows.map((json) => ({ json })); return { first: () => l[0], all: () => l, isExecuted: true }; };
const run = (w, name, nodes = {}, input = [{}]) => new Function("$input", "$", "$workflow", "$execution", node(w, name).parameters.jsCode)(wrap(input),
  (n) => n in nodes ? wrap(nodes[n]) : { first() {}, all: () => [], isExecuted: false }, { id: "wf" }, { id: "1" }).map((i) => i.json);
const gate = wf("autonomy-gate"), portal = wf("portal-api"), context = wf("set-global-context"), log = wf("agent-log-write"), memory = wf("smart-chat-memory-read"), trace = wf("execution-trace");
const ME = "portal:" + "1".repeat(40), HASH = "ab".repeat(20), user = (extra = {}) => ({ personId: ME, displayName: "Ada", role: "user", type: "human", channel: "PortalChat", ...extra });

const decide = ({ ctx = {}, u = user({ directChat: true }), effect = "read", effectRef = null, level = 5, tasks = [], privateSession = false } = {}) => run(gate, "Decide", {
  "Validate Call": [{ tool: "Tool_A", target: "wfT", effect, effectRef, args: {}, canonical: "{}", token: "t", approvalTtlDays: 7, defaultAgentLevel: 2 }],
  "Resolve Context": [{ context: { version: 1, callerWorkflowId: "runtime-1", agentName: "Alex", sourceChannel: "PortalChat", sessionId: "Alex_portal_chat_" + HASH, userContext: u, ...ctx }, privateSession }],
  "Read Agent Personnel": [{ id: 1, memberId: 1, workflowId: "runtime-1", name: "Alex", profile: '{"employeeType":"AI"}', tools: '["Tool_A"]', autonomy: level }], "Read Task Run": tasks })[0];

test("Persönliches gibt es nur im bestätigten eigenen Einzelchat", () => {
  const personal = (o) => decide(o).payload.xforce.personalChat;
  assert.equal(personal({}), true);
  assert.equal(personal({ u: user() }), false, "gemeinsames Gespräch oder älteres Portal");
  assert.equal(personal({ u: user({ directChat: "true" }) }), false);
  for (const ctx of [{ sourceChannel: "TeamDelegation", sessionId: "Alex_team_delegate_" + HASH + "_runtime-2" }, { sessionId: "Alex_portal_chat_00000000" + "a".repeat(32) }, { sessionId: "Alex_portal_chat_00000001" + "a".repeat(32) }, { sourceChannel: "Email", sessionId: "Alex_dialog_email_a@b.de" }])
    assert.equal(personal({ ctx }), false, JSON.stringify(ctx));
  assert.equal(personal({ tasks: [{ id: 3, assigneeType: "agent", assigneeId: "runtime-1", status: "running" }] }), false, "Aufgabenlauf");
  const approval = decide({ effect: "external", level: 3 });
  assert.equal(JSON.parse(approval.params[11]).xforce.personalChat, false, "nach einer Freigabe läuft das Werkzeug außerhalb des Chats");
});

test("Das Portal meldet den Einzelchat, die Fassade reicht ihn nur im echten Chat weiter", () => {
  const ask = (u, extra = {}) => JSON.parse(run(portal, "Validate Chat Request", { "POST Chat Message": [{ body: { agentId: "runtime-1", message: "Hallo", sessionId: HASH, userContext: u, ...extra } }] }, [{ teamMembers: [{ name: "Alex", workflowId: "runtime-1" }] }])[0].userContext).directChat;
  assert.equal(ask(user({ directChat: true })), true); assert.equal(ask(user()), undefined); assert.equal(ask(user({ directChat: 1 })), undefined);
  const evidence = JSON.stringify({ title: "T", description: "", expectedOutcome: "x", result: "y" });
  assert.equal(ask(user({ directChat: true }), { purpose: "task_review", message: evidence, sessionId: "00000001" + "a".repeat(32) }), undefined, "Ergebnisprüfung");
  const identity = (channel, sessionId) => run(context, "Resolve Agent Memory Identity", { "When Executed by Another Workflow": [{ teamId: "global", agentWorkflowId: "runtime-1", userContext: JSON.stringify(user({ directChat: true })) }] }, [])[0] ?? null;
  assert.match(node(context, "Resolve Agent Memory Identity").parameters.jsCode, /source==='portalchat'&&user\.directChat===true\?\{directChat:true\}/); void identity;
  const chat = text("src/app/api/workforce/chat/route.ts");
  assert.match(chat, /if \(access && access\.ownerId === userId && !shared\) userContext\.directChat = true;/);
  assert.equal(chat.match(/directChat/g).length, 1);
  for (const f of ["tasks-api", "order-step"]) assert.doesNotMatch(text("n8n/workflows/" + f + ".json"), /directChat/, f + ": Aufgaben sind nie ein Einzelchat");
});

test("Das Gespräch ist markiert, bevor der KI-Mitarbeiter Persönliches sieht; sonst gibt es kein Ergebnis", () => {
  assert.deepEqual([next(gate, "Execute Tool"), next(gate, "Private Result?", 0), next(gate, "Private Result?", 1), next(gate, "Mark Private Session"), next(gate, "Return Tool Result")], [["Private Result?"], ["Mark Private Session"], ["Return Tool Result"], ["Return Tool Result"], []]);
  assert.equal(node(gate, "Mark Private Session").onError, undefined, "ein Fehler beim Markieren bricht ab");
  assert.match(node(gate, "Private Result?").parameters.conditions.conditions[0].leftValue, /xforcePrivate === true.*personalChat === true/);
  const out = (result, marked) => run(gate, "Return Tool Result", { "Execute Tool": result, ...(marked === undefined ? {} : { "Mark Private Session": [{ marked }] }) });
  assert.deepEqual(out([{ a: 1 }, { b: 2 }]), [{ a: 1 }, { b: 2 }], "normale Ergebnisse unverändert");
  assert.deepEqual(out([{ answer: "geheim", xforcePrivate: true }], true), [{ answer: "geheim" }]);
  for (const marked of [undefined, false]) { const r = out([{ answer: "geheim", xforcePrivate: true }], marked); assert.equal(r[0].status, "blocked"); assert.doesNotMatch(JSON.stringify(r), /geheim/); }
  const collected = run(gate, "Collect Result", { Configuration: [{ maxResultChars: 1000 }], "Claim Approval": [{ id: 1 }] }, [{ answer: "geheim", xforcePrivate: true }]);
  assert.doesNotMatch(JSON.stringify(collected), /geheim/, "nie in einer gespeicherten Freigabe");
});

test("In einem privaten Gespräch braucht jede Aktion mit Wirkung eine Freigabe", () => {
  assert.equal(decide({ privateSession: true }).route, "allow", "Lesen bleibt frei");
  for (const effect of ["internal", "external"]) { assert.equal(decide({ effect }).route, "allow"); assert.equal(decide({ effect, privateSession: true }).route, "approval"); }
  assert.equal(decide({ effect: "external", privateSession: true, effectRef: { kind: "requester" }, u: user({ directChat: true, email: "ada@example.com" }) }).route, "allow", "E-Mail an sich selbst");
  assert.equal(decide({ effect: "external", privateSession: true, level: 1 }).route, "blocked", "gesperrt bleibt gesperrt");
  assert.match(node(wf("approvals-api"), "Read Approvals").parameters.query, /\(\$2::boolean AND NOT public\.ai_xforce_session_private\(context->>'sessionId'\)\) OR approver_person_id=\$1/, "Administratoren sehen fremde Freigaben aus privaten Chats nicht");
  assert.match(node(wf("approvals-api"), "Record Decision").parameters.query, /\(\$5::boolean AND NOT public\.ai_xforce_session_private\(context->>'sessionId'\)\) OR approver_person_id=\$6/, "und entscheiden sie auch nicht über die Nummer");
});

test("Die Antwort meldet das private Gespräch ans Portal", () => {
  assert.deepEqual([next(portal, "Call Agent Human Chat"), next(portal, "Read Chat Privacy")], [["Read Chat Privacy"], ["Format Chat Response"]]);
  const reply = (p) => run(portal, "Format Chat Response", { "Validate Chat Request": [{ purpose: "human_chat", agentId: "runtime-1", teamId: "global", agentName: "Alex" }], "Call Agent Human Chat": [{ output: "Hallo" }], "Read Chat Privacy": [{ private: p }] })[0];
  assert.equal(reply(true).private, true); assert.equal("private" in reply(false), false); assert.equal(reply(false).reply, "Hallo");
});

test("Nur das Protokoll schreibt und nur das Gesprächsgedächtnis liest private Texte", () => {
  const files = readdirSync(new URL("../n8n/workflows/", import.meta.url)).filter((f) => f.endsWith(".json"));
  const uses = files.filter((f) => JSON.parse(text("n8n/workflows/" + f)).nodes.some((n) => /agent_logs_private/.test(n.parameters.query ?? n.parameters.jsCode ?? ""))).sort();
  assert.deepEqual(uses, ["agent-log-write.json", "smart-chat-memory-read.json"]);
  const block = text("n8n/seed/postgres.sql").match(/-- Private Chats \(Entscheidung[\s\S]*?s\.session_hash = [^\n]+\n\$fn\$;/)[0];
  assert.ok(node(log, "Create or Migrate Agent Log Table").parameters.query.includes(block), "Schema im Installer und im Protokoll-Workflow gleich");
  // Trace: Kosten und Ablauf bleiben, Inhalte nicht.
  const js = node(trace, "Analyze Execution Trace").parameters.jsCode, src = js.slice(js.indexOf("function preview("), js.indexOf("\n}", js.indexOf("function preview(")) + 2);
  const preview = (flag) => new Function("$", "request", "safeStringify", src + ";return preview('geheim');")(() => ({ first: () => ({ json: { private_session: flag } }) }), { previewChars: 100 }, String);
  assert.equal(preview(false), "geheim"); assert.equal(preview(true), "[privater Chat]");
});

test("PostgreSQL: Texte privater Gespräche stehen nicht in agent_logs, das Gespräch selbst erinnert sich", { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const client = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL }), schema = "private_" + randomUUID().replaceAll("-", "");
  const own = (sql) => sql.replaceAll("public.", schema + ".");
  await client.connect();
  try {
    await client.query(`CREATE SCHEMA ${schema}; SET search_path=${schema}`);
    const migrate = own(node(log, "Create or Migrate Agent Log Table").parameters.query);
    await client.query(migrate); await client.query(migrate);
    const write = (session, channel, input, output, person = ME + ":user") => client.query(own(node(log, "Insert Agent Log").parameters.query), ["Alex", "v1", channel, session, "11", "runtime-1", input, output, person, "global", ""]);
    const mark = async (session) => (await client.query(own(node(gate, "Mark Private Session").parameters.query), [session])).rows[0].marked;
    const chat = "portal_chat_" + HASH, other = "portal_chat_" + "c".repeat(40);
    assert.equal((await write(chat, "PortalChat", "vorher", "offen")).rows[0].origin, "human");
    assert.equal(await mark("Alex_" + chat), true); assert.equal(await mark(chat), true, "wiederholbar"); assert.equal(await mark("dialog_x"), false, "ohne Gespräch keine Markierung");
    const raw = async () => (await client.query("SELECT session_id FROM agent_chat_memory ORDER BY 1")).rows.map((r) => r.session_id);
    await client.query("CREATE TABLE agent_chat_memory(session_id text)"); await client.query("INSERT INTO agent_chat_memory VALUES ('smart:v1:runtime-1:11'),('smart:v1:runtime-1:111')");
    await write(other.replaceAll("c", "d"), "PortalChat", "x", "y"); assert.equal((await raw()).length, 2, "offene Gespräche behalten ihren Rohspeicher");
    await client.query("DELETE FROM agent_logs WHERE user_input='x'");
    const row = (await write(chat, "PortalChat", "Frage geheim", "Antwort geheim")).rows[0];
    assert.deepEqual(await raw(), ["smart:v1:runtime-1:111"], "nur der Rohspeicher dieses Laufs ist weg");
    assert.equal(row.agent_name, "Alex");
    await write("team_delegate_" + HASH + "_runtime-1", "TeamDelegation", "Delegation geheim", "Ergebnis geheim");
    await write("portal_human_" + HASH, "PortalHumanChat", "Mensch geheim", "");
    await write(other, "PortalChat", "anderes", "Gespräch");
    const logs = (await client.query("SELECT user_input, agent_output, processed_for_wiki FROM agent_logs ORDER BY id")).rows;
    assert.deepEqual(logs.map((r) => r.user_input), ["vorher", null, null, null, "anderes"]);
    assert.deepEqual(logs.map((r) => r.processed_for_wiki), [false, true, true, true, false]);
    assert.doesNotMatch(JSON.stringify(logs), /geheim/);
    const remember = async (over) => (await client.query(own(node(memory, "Read Recent Dialogue").parameters.query), [JSON.stringify({ agent: "Alex", workflow: "runtime-1", session: chat, channel: "PortalChat", team: "global", person: ME + ":user", maxTurns: 5, inputChars: 1000, outputChars: 1000, ...over })])).rows[0].turns.map((t) => t.user_text);
    assert.deepEqual(await remember({}), ["Frage geheim", "vorher"]);
    assert.deepEqual(await remember({ person: "portal:" + "2".repeat(40) + ":user" }), [], "nie für eine andere Person");
    assert.deepEqual(await remember({ session: other }), ["anderes"]);
    await client.query("DELETE FROM agent_logs WHERE id=$1", [row.id]);
    assert.equal((await client.query("SELECT count(*)::int AS n FROM agent_logs_private WHERE log_id=$1", [row.id])).rows[0].n, 0, "Löschen nimmt den Text mit");
  } finally { await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => {}); await client.end(); }
});

test("Portal: private Gespräche bleiben allein, auch wenn gleichzeitig jemand dazukommt", () => {
  const store = text("src/lib/chat-store.ts"), add = text("src/app/api/chat/conversations/[id]/messages/route.ts"), chat = text("src/app/api/workforce/chat/route.ts");
  assert.match(store, /FROM ai_portal\.conversations WHERE id = \$1 FOR UPDATE\), added AS/); assert.match(store, /AND NOT c\.private/);
  assert.match(add, /if \(!await addConversationMembers\(id, userId, fresh\)\) return json\([^\n]*409\)/);
  assert.match(store, /if \(!alone\.rowCount\) reply = PRIVATE_REPLY_WITHHELD/); assert.match(chat, /if\(withheld\)return NextResponse\.json\(\{\.\.\.result,reply:PRIVATE_REPLY_WITHHELD\}/);
});

test("Portal: Den Profil-Reiter eines Plugins öffnet jeder nur für sich selbst", () => {
  const route = text("src/app/api/workforce/plugin-profile/[id]/route.ts");
  assert.match(route, /context:\{profile:true,viewer:\{personId:portalPersonId\(session\.user\.id\),name\}\}/);
  assert.doesNotMatch(route, /searchParams|admin:true/); assert.match(route, /profilePlugins\(\)\)\.some/);
});
