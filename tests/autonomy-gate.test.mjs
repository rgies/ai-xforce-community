// Autonomiestufen: prüft die Entscheidungslogik des Gates direkt aus der Vorlage und die Anbindung der Werkzeuge.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => JSON.parse(readFileSync(new URL("../" + p, import.meta.url), "utf8"));
const gate = read("n8n/workflows/autonomy-gate.json");
const api = read("n8n/workflows/approvals-api.json");
const tools = read("n8n/workflows/agent-tools.json");
const install = read("n8n/install/install.json");
const code = (wf, name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;
// Führt den Code eines Code-Nodes mit nachgebildeten n8n-Zugriffen aus.
function run(js, input, nodes = {}) {
  const items = (rows) => rows.map((json) => ({ json }));
  const $input = { first: () => items(input)[0], all: () => items(input) };
  // Gate-Decide liest Aufgaben und Whitelist über Knotennamen; ohne Angabe: Aufgaben = Eingabe, Whitelist leer.
  const rows = (name) => nodes[name] ?? (name === "Read Task Run" ? input : name === "Read Email Allowlist" ? [] : undefined);
  const $ = (name) => ({ first: () => items(rows(name))[0], all: () => items(rows(name)) });
  return new Function("$input", "$", js)($input, $).map((i) => i.json);
}

const ME = "portal:" + "1".repeat(40), CONTACT = "portal:" + "2".repeat(40);
const ctx = (extra = {}) => ({ version: 1, callerWorkflowId: "runtime-1", agentName: "Alex", sessionId: "s", ...extra });
const person = (extra = {}) => ({ id: 1, workflowId: "runtime-1", name: "Alex", profile: JSON.stringify({ employeeType: "AI" }), tools: JSON.stringify(["Tool_A"]), autonomy: 4, contactPersonId: null, ...extra });
const call = (effect) => ({ tool: "Tool_A", target: "wfTarget1", effect, args: { title: "x" }, canonical: "{}", token: "t", approvalTtlDays: 7, defaultAgentLevel: 2 });
const decide = ({ effect = "external", context = ctx(), people = [person()], tasks = [{}], senderClass = null } = {}) =>
  run(code(gate, "Decide"), tasks, { "Validate Call": [call(effect)], "Resolve Context": [{ context, triggerSenderClass: senderClass }], "Read Agent Personnel": people })[0];

test("level table: read is free, internal and external follow the five levels", () => {
  const want = { read: ["allow", "allow", "allow", "allow", "allow"], internal: ["blocked", "approval", "approval", "allow", "allow"], external: ["blocked", "blocked", "approval", "approval", "allow"] };
  for (const [effect, routes] of Object.entries(want))
    for (let level = 1; level <= 5; level++)
      assert.equal(decide({ effect, people: [person({ autonomy: level })] }).route, routes[level - 1], `${effect} auf Stufe ${level}`);
});

test("missing or invalid level falls back to the gate default (2)", () => {
  for (const autonomy of [null, undefined, 0, 6, "x", 2.5]) {
    assert.equal(decide({ effect: "internal", people: [person({ autonomy })] }).route, "approval");
    assert.equal(decide({ effect: "external", people: [person({ autonomy })] }).route, "blocked");
  }
});

test("a running task of this agent overrides the personnel level in both directions", () => {
  const task = (autonomy, extra = {}) => [{ id: 7, assigneeType: "agent", assigneeId: "runtime-1", status: "running", autonomy, ...extra }];
  assert.equal(decide({ people: [person({ autonomy: 4 })], tasks: task(5) }).route, "allow");
  assert.equal(decide({ people: [person({ autonomy: 5 })], tasks: task(1) }).route, "blocked");
  assert.equal(decide({ people: [person({ autonomy: 5 })], tasks: task(3) }).params[8], "7");
  assert.equal(decide({ people: [person({ autonomy: 4 })], tasks: task(null) }).route, "approval");
  // fremde, beendete oder Team-Aufgaben erhöhen nichts
  assert.equal(decide({ people: [person({ autonomy: 4 })], tasks: task(5, { assigneeId: "runtime-2" }) }).route, "approval");
  assert.equal(decide({ people: [person({ autonomy: 4 })], tasks: task(5, { status: "done" }) }).route, "approval");
  assert.equal(decide({ people: [person({ autonomy: 4 })], tasks: task(5, { assigneeType: "team" }) }).route, "approval");
});

test("without valid context or tool grant nothing runs, even for read tools", () => {
  assert.equal(decide({ effect: "read", context: null }).route, "blocked");
  assert.equal(decide({ effect: "read", context: ctx({ agentName: "Mallory" }) }).route, "blocked");
  assert.equal(decide({ effect: "read", people: [person({ tools: JSON.stringify(["Other"]) })] }).route, "blocked");
  assert.equal(decide({ effect: "read", people: [person({ profile: JSON.stringify({ employeeType: "Human" }) })] }).route, "blocked");
  assert.equal(decide({ effect: "read", people: [person(), person()] }).route, "blocked");
  assert.equal(decide({ effect: "read", people: [] }).route, "blocked");
});

test("approver: initiating person, else contact person, else nobody (admins and operators)", () => {
  const human = { type: "human", personId: ME, displayName: "Robin" };
  assert.equal(decide({ context: ctx({ userContext: human }), people: [person({ contactPersonId: CONTACT })] }).params[10], ME);
  assert.equal(decide({ people: [person({ contactPersonId: CONTACT })] }).params[10], CONTACT);
  assert.equal(decide({ people: [person({ contactPersonId: "robert" })] }).params[10], "");
  assert.equal(decide({ context: ctx({ userContext: { type: "agent", personId: ME } }) }).params[10], "");
});

test("an allowed call passes the arguments, the context token and the checked context (xforce v1) to the tool", () => {
  const xforce = { version: 1, memberId: 7, agentName: "Alex", callerWorkflowId: "runtime-1", sourceChannel: "", external: false, taskId: null, userContext: null, personalChat: false };
  assert.deepEqual(decide({ effect: "read", people: [person({ memberId: 7 })] }), { route: "allow", target: "wfTarget1", payload: { title: "x", mcpContextHeader: "t", xforce } });
  const email = ctx({ sourceChannel: "Email", sessionId: "Alex_dialog_email_anna@kunde.de" });
  assert.equal(decide({ effect: "read", context: email, senderClass: "allowlist" }).payload.xforce.external, true, "not internal = external");
  assert.equal(decide({ effect: "read", context: email, senderClass: null }).payload.xforce.external, true, "missing receipt = external");
  assert.equal(decide({ effect: "read", context: email, senderClass: "internal" }).payload.xforce.external, false);
  // Kernfelder überschreiben gleichnamige Parameter des Werkzeugs.
  const spoof = run(code(gate, "Decide"), [{}], { "Validate Call": [{ ...call("read"), args: { xforce: { memberId: 1 }, mcpContextHeader: "x" } }], "Resolve Context": [{ context: ctx(), triggerSenderClass: null }], "Read Agent Personnel": [person({ memberId: 7 })] })[0];
  assert.equal(spoof.payload.xforce.memberId, 7); assert.equal(spoof.payload.mcpContextHeader, "t");
  // Freigabepfad: der Kontext samt xforce wird mit der Freigabe gespeichert und bei der Ausführung mitgegeben.
  const approval = decide({ effect: "internal", people: [person({ memberId: 7, autonomy: 2 })] });
  assert.equal(JSON.parse(approval.params[11]).xforce.memberId, 7);
  assert.match(gate.nodes.find((n) => n.name === "Claim Approval").parameters.query, /c\.context->'xforce' AS xforce/);
  const approved = run(code(gate, "Prepare Approved Call"), [{ args: { a: 1 }, mcpContextHeader: "v1.x", xforce: { memberId: 7 } }])[0];
  assert.deepEqual(approved, { a: 1, mcpContextHeader: "v1.x", xforce: { memberId: 7 } });
});

test("effect declaration: fixed value, per parameter value, everything unknown is external", () => {
  const validate = (effect, args = {}, extra = {}) => run(code(gate, "Validate Call"), [{ tool: "Tool_A", target: "wfTarget1", effect, args, mcpContextHeader: "", maxArgsChars: 1000, ...extra }])[0];
  const map = JSON.stringify({ field: "action", map: { list: "read", update: "internal", publish: "external" }, default: "internal" });
  assert.equal(validate("read").effect, "read");
  assert.equal(validate("internal").effect, "internal");
  for (const bad of ["", "READ", "none", "{", "[]", undefined, 5]) assert.equal(validate(bad).effect, "external", String(bad));
  assert.equal(validate(map, { action: "list" }).effect, "read");
  assert.equal(validate(map, { action: "publish" }).effect, "external");
  assert.equal(validate(map, { action: "delete" }).effect, "internal");
  assert.equal(validate(map, {}).effect, "internal");
  assert.equal(validate(JSON.stringify({ field: "action", map: { list: "read" } }), { action: "constructor" }).effect, "external");
  assert.equal(validate(JSON.stringify({ field: "action", map: { list: "read" }, default: "nonsense" }), { action: "x" }).effect, "external");
  // Kontext nur in gültiger Form, Parameter als Objekt, Größe begrenzt, gleiche Parameter ergeben dieselbe Prüfbasis
  assert.equal(validate("read", {}, { mcpContextHeader: "v1.zzz" }).token, "");
  assert.equal(validate("read", { b: 1, a: { d: 1, c: [2, 1] } }).canonical, validate("read", { a: { c: [2, 1], d: 1 }, b: 1 }).canonical);
  assert.throws(() => validate("read", [1]));
  assert.throws(() => validate("read", { text: "x".repeat(2000) }));
  assert.throws(() => run(code(gate, "Validate Call"), [{ tool: "Tool A", target: "wfTarget1", effect: "read", args: {}, maxArgsChars: 1000 }]));
});

test("every tool node of the MCP server goes through the gate and declares target, effect and arguments", () => {
  const nodes = tools.nodes.filter((n) => /mcpTrigger/.test(n.type) === false && n.type !== "n8n-nodes-base.stickyNote");
  assert.ok(nodes.length >= 5);
  for (const n of nodes) {
    assert.equal(n.type, "@n8n/n8n-nodes-langchain.toolWorkflow", n.name);
    assert.equal(n.parameters.workflowId.value, "{{WORKFLOW:Autonomy Gate}}", n.name);
    const v = n.parameters.workflowInputs.value;
    assert.equal(v.tool, n.name.replace(/ /g, "_"), n.name);
    assert.match(v.target, /^\{\{WORKFLOW:[^{}]+\}\}$/, n.name);
    assert.ok(["read", "internal", "external"].includes(v.effect) || n.name === "Task_Create", n.name);
    assert.match(v.args, /^=\{\{ .*\$fromAI\(.*\}\}$/s, n.name);
    assert.equal((v.args.match(/\$fromAI\(/g) ?? []).length > 0, true, n.name);
    assert.equal(v.mcpContextHeader, "={{ $json.headers?.['x-xforce-context'] ?? '' }}", n.name);
  }
  const effect = Object.fromEntries(nodes.map((n) => [n.parameters.workflowInputs.value.tool, n.parameters.workflowInputs.value.effect]));
  // Task_Create hat zwei Betriebsarten: Verzeichnis nachschlagen (assignments=true) liest nur, Anlegen ändert.
  const create = JSON.parse(effect.Task_Create);
  assert.deepEqual(create, { field: "mode", map: { directory: "read", propose: "proposal" }, default: "internal" });
  assert.deepEqual({ ...effect, Task_Create: "per call" }, { Webpage_Read: "read", Web_Search: "read", Manual_Ask: "read", Task_Search: "read", Task_Create: "per call", Task_Update: "internal", Office_File_Create: "internal", Reminder_Manage: "read", Company_Brain_Ask: "read", Company_Brain_Capture: "internal", Innovation_Brain_Ask: "read", Innovation_Brain_Get: "read", Innovation_Brain_Capture: "internal" });
  const args = nodes.find((n) => n.name === "Task_Create").parameters.workflowInputs.value.args;
  const call = (vals) => new Function("$fromAI", "return " + args.slice(3, -2))((name, _d, _t, def) => (name in vals ? vals[name] : def));
  assert.deepEqual(call({ assignments: true, task: "{}" }), { tool: "Task_Create", payload: '{"assignments":true}', mode: "directory" });
  assert.deepEqual(call({ assignments: false, task: '{"title":"T","dueAt":null}' }), { tool: "Task_Create", payload: '{"task":{"title":"T","dueAt":null}}', mode: "write" });
  // Vorschlag: auf Wunsch des Agenten oder immer bei Teamaufträgen; Begründung nur dort.
  assert.deepEqual(call({ propose: true, reason: " Passt. ", task: '{"title":"T"}' }), { tool: "Task_Create", payload: '{"task":{"title":"T"}}', mode: "propose", reason: "Passt." });
  assert.equal(call({ propose: false, task: '{"title":"T","assigneeType":"team"}' }).mode, "propose");
  assert.equal(call({ propose: false, reason: "x", task: '{"title":"T","assigneeType":"agent"}' }).reason, undefined);
  assert.equal(call({ propose: true, assignments: true, task: "{}" }).mode, "directory");
  // Prüfer nur bei Abnahme durch einen KI-Mitarbeiter; sonst stünde eine rohe Personenkennung auf der Karte.
  assert.equal(call({ task: '{"title":"T","completionMode":"review","reviewerId":"portal:1"}' }).payload, '{"task":{"title":"T","completionMode":"review"}}');
  assert.equal(call({ task: '{"title":"T","completionMode":"agent","reviewerId":"runtime-2"}' }).payload, '{"task":{"title":"T","completionMode":"agent","reviewerId":"runtime-2"}}');
  assert.equal(call({ propose: false, task: "kein JSON" }).mode, "write");
  // n8n-Ausdrücke: catch ohne Parameter in inneren Funktionen bricht den Ausdrucksparser („null does not match type Pattern“).
  for (const n of nodes) assert.doesNotMatch(n.parameters.workflowInputs.value.args, /catch\s*\{/, n.name);
  // Verständliche Anzeige: statisch am Werkzeug deklariert, nur für die Freigabeseite.
  for (const name of ["Task_Create", "Task_Update"]) {
    const node = nodes.find((n) => n.name === name), raw = node.parameters.workflowInputs.value.display;
    assert.doesNotMatch(raw, /\$fromAI|=\{\{/, name);
    const d = JSON.parse(raw);
    assert.equal(d.version, 1, name);
    assert.ok(typeof d.action === "string" || (d.action && typeof d.action.path === "string"), name);
    assert.ok(d.fields.length > 5 && d.fields.every((f) => typeof f.label === "string" && /^[A-Za-z0-9_.]+$/.test(f.path)), name);
    assert.ok(node.parameters.workflowInputs.schema.some((c) => c.id === "display"), name);
  }
  for (const a of [false, "true", 1, undefined]) assert.equal(call({ assignments: a, task: '{"title":"x"}' }).mode, "write", String(a));
});

test("proposal: a human in the portal chat always decides, on every level; elsewhere it is refused", () => {
  const v = run(code(gate, "Validate Call"), [{ tool: "Tool_A", target: "wfTarget1", effect: JSON.stringify({ field: "mode", map: { propose: "proposal" }, default: "internal" }), args: { mode: "propose" }, mcpContextHeader: "", maxArgsChars: 1000 }])[0];
  assert.equal(v.effect, "internal"); assert.equal(v.proposal, true);
  const human = { type: "human", personId: ME, displayName: "Robin" };
  const decideProposal = (context, extra = {}) => run(code(gate, "Decide"), [{}], { "Validate Call": [{ ...call("internal"), proposal: true }], "Resolve Context": [{ context, triggerSenderClass: "internal" }], "Read Agent Personnel": [person(extra)] })[0];
  for (const autonomy of [1, 2, 3, 4, 5, null]) {
    const r = decideProposal(ctx({ sourceChannel: "PortalChat", userContext: human }), { autonomy });
    assert.equal(r.route, "approval", "Stufe " + autonomy); assert.equal(r.params[4], "internal"); assert.equal(r.params[10], ME);
  }
  for (const c of [{ sourceChannel: "Email", userContext: human }, { sourceChannel: "PortalChat" }, { sourceChannel: "PortalChat", userContext: { type: "agent", personId: ME } }, { sourceChannel: "PortalChat", userContext: { type: "human", personId: "robin" } }])
    assert.equal(decideProposal(ctx(c), { autonomy: 5 }).route, "blocked", JSON.stringify(c));
  // Zuordnung in der Personalakte bleibt Voraussetzung.
  assert.equal(decideProposal(ctx({ sourceChannel: "PortalChat", userContext: human }), { tools: "[]" }).route, "blocked");
  // Angenommene und ohne Notiz abgelehnte Vorschläge starten keinen weiteren Agentenlauf.
  const claim = read("n8n/workflows/autonomy-continue.json").nodes.find((n) => n.name === "Claim Approval").parameters.query;
  assert.match(claim, /AND NOT \(tool='Task_Create' AND args->>'mode'='propose' AND \(status='executed' OR \(status='rejected' AND COALESCE\(btrim\(decision_note\),''\)=''\)\)\)/);
});

test("rejected proposal with a note: the agent may adjust it once; other rejections stay final", () => {
  const js = code(read("n8n/workflows/autonomy-continue.json"), "Build Continuation");
  const text = (extra) => run(js, [{ id: 7, agent_name: "Alex", tool: "Task_Create", mode: "propose", status: "rejected", decision_note: "lieber als Team", context: { sessionId: "Alex_portal_chat_" + "a".repeat(40), callerWorkflowId: "runtime-1", userContext: {} }, ...extra }], { Configuration: [{ runtimeWorkflowId: "rt", resultMaxChars: 1000 }] })[0].chatInput;
  assert.match(text({}), /genau einmal erneut mit propose=true/); assert.match(text({}), /lieber als Team/);
  assert.match(text({ mode: "write" }), /frage dieselbe Aktion nicht erneut an/);
});

test("only the MCP server, the runtime and the approvals API may call the gate; agents cannot set a task level", () => {
  assert.equal(gate.settings.callerPolicy, "workflowsFromAList");
  assert.equal(gate.settings.callerIds, "{{CONFIG:Autonomy Gate Caller IDs}}");
  assert.equal(install.config["Autonomy Gate Caller IDs"], "{{WORKFLOW:Agent Tools}},{{WORKFLOW:Agent Master Runtime}},{{WORKFLOW:Approvals API}}");
  assert.ok(install.config["Task Agent Access Caller IDs"].split(",").includes("{{WORKFLOW:Autonomy Gate}}"));
  const access = JSON.stringify(read("n8n/workflows/tasks-agent-access.json"));
  assert.match(access, /const fields=\[[^\]]*'completionMode'[^\]]*\]/);
  assert.doesNotMatch(access.match(/const fields=\[[^\]]*\]/)[0], /autonomy/);
});

test("approvals API: strict requests, decisions only by approver, admin or operator", () => {
  const validate = (body) => run(code(api, "Validate Request"), [{ body }], { Configuration: [{ listLimit: 100, historyDays: 30 }] })[0];
  const actor = { personId: ME, role: "member", displayName: "Robin" };
  assert.equal(validate({ action: "list", viewer: { personId: ME, role: "member" } }).privileged, false);
  assert.equal(validate({ action: "list", viewer: { personId: ME, role: "operator" } }).privileged, true);
  assert.equal(validate({ action: "list", viewer: { personId: "robin", role: "admin" } }).status, 400);
  assert.equal(validate({ action: "list", viewer: { personId: ME, role: "owner" } }).status, 400);
  assert.equal(validate({ action: "get", viewer: { personId: ME, role: "admin" } }).status, 400);
  const ok = validate({ action: "decide", id: 3, decision: "approve", actor });
  assert.deepEqual(ok.params.slice(0, 2), ["3", "approved"]);
  assert.equal(ok.params[4], false);
  assert.equal(validate({ action: "decide", id: 3, decision: "revise", note: "kürzer", actor }).params[1], "changes_requested");
  for (const bad of [{ decision: "revise" }, { decision: "execute" }, { id: 0 }, { id: "3" }, { extra: 1 }, { note: "x".repeat(2001) }, { actor: { ...actor, displayName: "" } }])
    assert.equal(validate({ action: "decide", id: 3, decision: "approve", actor, ...bad }).status, 400, JSON.stringify(bad).slice(0, 40));
  // SQL: nur offene, nicht abgelaufene Freigaben; Berechtigung in derselben Anweisung
  const sql = api.nodes.find((n) => n.name === "Record Decision").parameters.query;
  assert.match(sql, /status='pending' AND expires_at>now\(\) AND \(\(\$5::boolean AND NOT public\.ai_xforce_session_private\(context->>'sessionId'\)\) OR approver_person_id=\$6\)/);
  const claim = gate.nodes.find((n) => n.name === "Claim Approval").parameters.query;
  assert.match(claim, /SET status='executing' WHERE id=\$1::bigint AND status='approved'/);
});

test("workflow conventions: German description up to 200 characters, documentation note, Configuration node", () => {
  for (const wf of [gate, api]) {
    assert.ok(wf.description.length <= 200 && wf.description.length > 40);
    assert.ok(wf.nodes.some((n) => n.name === "Configuration"));
    const note = wf.nodes.find((n) => n.name === "Documentation").parameters.content;
    for (const part of ["**Funktion:**", "**Übergabeparameter:**", "**Konfiguration:**", "**Besonderheiten:**"]) assert.ok(note.includes(part), part);
  }
});

test("display: stored for the approval page only, never executed and not part of the checksum", () => {
  const code = (name) => gate.nodes.find((n) => n.name === name).parameters.jsCode;
  assert.ok(gate.nodes[0].parameters.workflowInputs.values.some((v) => v.name === "display"));
  assert.match(code("Validate Call"), /JSON\.stringify\(display\)\.length>8000\)display=null/);
  assert.match(code("Validate Call"), /const canonical=canon\(\{tool:i\.tool,target:i\.target,args\}\)/);
  assert.match(code("Decide"), /JSON\.stringify\(call\.display\?\?null\)\]/);
  assert.doesNotMatch(code("Decide"), /payload:\{[^}]*display/);
  const create = gate.nodes.find((n) => n.name === "Create Approval").parameters.query;
  assert.match(create, /expires_at,display\)/);
  assert.match(create, /NULLIF\(\$14,'null'\)::jsonb/);
  assert.match(readFileSync(new URL("../n8n/seed/postgres.sql", import.meta.url), "utf8"), /ALTER TABLE public\.ai_xforce_approvals ADD COLUMN IF NOT EXISTS display jsonb;/);
  const api = read("n8n/workflows/approvals-api.json");
  assert.match(api.nodes.find((n) => n.name === "Read Approvals").parameters.query, /expires_at,display,followup,context->>'sessionId' AS origin_session,/);
  assert.match(api.nodes.find((n) => n.name === "Project Approvals").parameters.jsCode, /display:r\.display\?\?null/);
});

test("origin: only the requesting person learns the originating portal session", () => {
  const api = read("n8n/workflows/approvals-api.json");
  const project = api.nodes.find((n) => n.name === "Project Approvals").parameters.jsCode;
  assert.match(project, /const mine=r\.initiator\?\.personId===q\.personId;/);
  assert.match(project, /origin:mine\?\{session:/);
  assert.match(project, /portal_chat_\(\[0-9a-f\]\{40\}\)\$/);
  assert.doesNotMatch(project, /context:/);
});

test("followup: Approvals API starts Autonomy Continue once per portal-chat approval, reply only for the requesting person", () => {
  const api = read("n8n/workflows/approvals-api.json");
  const project = api.nodes.find((n) => n.name === "Project Approvals").parameters.jsCode;
  assert.match(project, /followup:mine&&r\.followup/);
  const start = api.nodes.find((n) => n.name === "Start Continuation");
  assert.equal(start.parameters.workflowId.value ?? start.parameters.workflowId, "{{WORKFLOW:Autonomy Continue}}");
  assert.equal(start.parameters.options.waitForSubWorkflow, false, "decision response must not wait for the agent");
  assert.equal(start.onError, "continueRegularOutput");
  const cont = read("n8n/workflows/autonomy-continue.json");
  assert.equal(cont.settings.callerPolicy, "workflowsFromAList");
  assert.equal(cont.settings.callerIds, "{{WORKFLOW:Approvals API}}");
  const claim = cont.nodes.find((n) => n.name === "Claim Approval").parameters.query;
  assert.match(claim, /followup IS NULL AND task_id IS NULL/);
  assert.match(claim, /context->>'sourceChannel'='PortalChat'/);
  assert.doesNotMatch(cont.nodes.find((n) => n.name === "Build Continuation").parameters.jsCode, /portalFileRequests:/);
  assert.match(readFileSync(new URL("../n8n/seed/postgres.sql", import.meta.url), "utf8"), /ALTER TABLE public\.ai_xforce_approvals ADD COLUMN IF NOT EXISTS followup jsonb;/);
});

test("runs from triggers: senders that are not internal cap the level at 3, internal senders keep the agent level", () => {
  const email = ctx({ sourceChannel: "Email", sessionId: "Alex_dialog_email_anna@kunde.de", userContext: null });
  const lvl = (autonomy, senderClass, effect = "internal") => decide({ effect, context: email, people: [person({ autonomy })], senderClass }).json?.route ?? decide({ effect, context: email, people: [person({ autonomy })], senderClass }).route;
  assert.equal(lvl(5, "allowlist", "internal"), "approval", "level 5 acts like 3 for external senders");
  assert.equal(lvl(5, "allowlist", "external"), "approval");
  assert.equal(lvl(5, null, "internal"), "approval", "missing receipt counts as external");
  assert.equal(lvl(5, "internal", "external"), "allow", "internal senders keep level 5");
  assert.equal(lvl(4, "internal", "internal"), "allow");
  assert.equal(lvl(2, "allowlist", "external"), "blocked", "a lower level stays lower");
  const r = decide({ effect: "external", context: email, people: [person({ autonomy: 5, contactPersonId: CONTACT })], senderClass: "allowlist" });
  assert.equal(r.route, "approval"); assert.equal(r.params[10], CONTACT, "approval goes to the contact person");
  // Custom agents in channel Email and portal chats are not affected.
  assert.equal(decide({ effect: "external", context: ctx({ sourceChannel: "Email", callerWorkflowId: "wfCustomPia", sessionId: "Pia_dialog_email_x@y.de" }), people: [person({ autonomy: 5, workflowId: "wfCustomPia" })] }).route, "allow");
  assert.equal(decide({ effect: "external", context: ctx({ sourceChannel: "PortalChat" }), people: [person({ autonomy: 5 })] }).route, "allow");
  const q = gate.nodes.find((n) => n.name === "Resolve Context").parameters.query;
  assert.match(q, /i\.status='processing'/); assert.match(q, /_dialog_email_\(\.\+\)\$/);
  assert.match(code(gate, "Decide"), /\^runtime-\[0-9\]\+\$/, "the level cap applies only to runtime runs");
});

test("Email_Send is a basic ability of the runtime: no grant needed, other tools and own workflows still need one", () => {
  const go = (tool, workflowId, senderClass = "internal") => run(code(gate, "Decide"), [{}], { "Validate Call": [{ ...call("external"), tool }], "Resolve Context": [{ context: ctx({ sourceChannel: "Email", callerWorkflowId: workflowId }), triggerSenderClass: senderClass }], "Read Agent Personnel": [person({ autonomy: 5, workflowId, tools: "[]" })] })[0];
  assert.equal(go("Email_Send", "runtime-7").route, "allow");
  assert.equal(go("Email_Send", "runtime-7", "allowlist").route, "approval", "external senders cap the level at 3");
  assert.equal(go("Email_Reply", "runtime-7").route, "blocked");
  assert.equal(go("Email_Send", "eigenerWorkflow").route, "blocked");
});

test("effect per recipient: the internal person who asks is free on every level, everyone else follows whitelist and level", () => {
  const spec = JSON.stringify({ field: "recipientType", map: { requester: "requester", whitelist: "recipient" }, address: "toEmail", default: "external" });
  const validate = (args) => run(code(gate, "Validate Call"), [{ tool: "Email_Send", target: "wfTarget1", effect: spec, args, mcpContextHeader: "", maxArgsChars: 250000, approvalTtlDays: 7, defaultAgentLevel: 2 }])[0];
  const own = validate({ recipientType: "requester" }), other = validate({ recipientType: "whitelist", toEmail: " Anna@Firma.de " }), unknown = validate({ recipientType: "internal" });
  assert.deepEqual([own.effect, own.effectRef], ["external", { kind: "requester" }]);
  assert.deepEqual([other.effect, other.effectRef], ["external", { kind: "recipient", address: "anna@firma.de" }]);
  assert.deepEqual([unknown.effect, unknown.effectRef], ["external", null]);
  const mailRun = ctx({ sourceChannel: "Email", sessionId: "Alex_dialog_email_chef@firma.de", userContext: null });
  const chat = ctx({ sourceChannel: "PortalChat", userContext: { type: "human", personId: ME, displayName: "Robin", role: "admin", email: "Robin@Firma.de" } });
  const go = (c, context, autonomy, { senderClass, allow = [], ...extra } = {}) => run(code(gate, "Decide"), [{}], { "Validate Call": [{ ...call(c.effect), tool: "Tool_A", effectRef: c.effectRef }], "Resolve Context": [{ context, triggerSenderClass: senderClass }], "Read Agent Personnel": [person({ autonomy, ...extra })], "Read Task Run": [], "Read Email Allowlist": allow })[0];
  const levels = (...a) => [1, 2, 3, 4, 5].map((l) => go(a[0], a[1], l, a[2]).route);
  const free = Array(5).fill("allow");
  assert.deepEqual(levels(own, chat), free, "chat");
  assert.deepEqual(levels(own, chat, { reachability: "public" }), free, "Public ändert daran nichts");
  assert.deepEqual(levels(own, mailRun, { senderClass: "internal" }), free, "Antwort an internen Absender");
  const external = ["blocked", "blocked", "approval", "approval", "approval"];
  assert.deepEqual(levels(own, mailRun, { senderClass: "allowlist", reachability: "public" }), external, "Antwort an externen Absender");
  assert.deepEqual(levels(own, mailRun, {}), external, "ohne Beleg gilt der Absender als extern");
  assert.deepEqual(levels(own, { ...chat, sourceChannel: "whatsapp" }, { senderClass: "internal" }), ["blocked", "blocked", "approval", "approval", "allow"], "Plugin-Kanäle haben keine E-Mail-Adresse der Person");
  const entry = { id: 1, pattern: "*@firma.de", kind: "internal", use: "both" };
  assert.deepEqual(levels(other, chat, { allow: [entry] }), ["blocked", "approval", "approval", "allow", "allow"], "andere interne Adresse");
  assert.deepEqual(levels(other, chat, { allow: [{ ...entry, kind: "external" }] }), ["blocked", "blocked", "approval", "approval", "allow"], "externe Adresse");
  assert.deepEqual(levels(other, chat, { allow: [{ ...entry, kind: "external" }], reachability: "public" }), external, "Public: nach außen nie ohne Freigabe");
  for (const allow of [[], [{ ...entry, use: "sender" }], [{ ...entry, pattern: "*@sub.firma.de" }]]) {
    const r = go(other, chat, 5, { allow });
    assert.equal(r.route, "blocked"); assert.match(r.reply.message, /Whitelist/);
  }
  // Die eigene Adresse ausdrücklich zu nennen ändert nichts: Es bleibt die auftraggebende Person.
  assert.equal(go(validate({ recipientType: "whitelist", toEmail: "robin@firma.de" }), chat, 1).route, "allow");
  assert.equal(go(validate({ recipientType: "whitelist", toEmail: "chef@firma.de" }), mailRun, 1, { senderClass: "internal" }).route, "allow");
  assert.equal(go(validate({ recipientType: "whitelist", toEmail: "chef@firma.de" }), mailRun, 4, { senderClass: "allowlist" }).route, "approval");
  const approval = go(other, chat, 3, { allow: [entry] });
  assert.equal(approval.params[4], "internal", "gespeicherte Wirkung ist die ermittelte");
});

test("team orders from the chat: a superfluous teamContextId is dropped, a refusal names its reason", () => {
  const access = read("n8n/workflows/tasks-agent-access.json"), TEAM = "6c3796f3-b483-4d04-b834-162144dde437";
  const person = { id: 1, workflowId: "wfMarc", memberId: 3, profile: JSON.stringify({ employeeType: "AI" }), tools: JSON.stringify(["Task_Create"]) };
  const build = (task) => run(code(access, "Configuration"), [person], { "When Executed by Another Workflow": [{ callerWorkflowId: "wfMarc", sourceChannel: "PortalChat", sessionId: "portal_chat_" + "a".repeat(40), teamId: TEAM, tool: "Task_Create",
    userContext: JSON.stringify({ personId: ME, displayName: "Robin", role: "admin", type: "human", channel: "PortalChat" }), capabilityPolicy: JSON.stringify({ version: 1, groups: { Tools: ["Task_Create"] } }), payload: JSON.stringify({ task }) }] })[0].body.task;
  assert.deepEqual(build({ title: "T", assigneeType: "team", assigneeId: TEAM, teamContextId: TEAM }), { title: "T", assigneeType: "team", assigneeId: TEAM, teamContextId: "" });
  assert.equal(build({ title: "T", assigneeType: "agent", assigneeId: "wfRudi", teamContextId: TEAM }).teamContextId, TEAM);
  const reply = (body) => run(code(access, "Format Task Result"), [{ statusCode: 400, body }], { Configuration: [{ body: { action: "createV3" } }] })[0].error;
  assert.equal(reply({ version: 1, error: "Ungültige Zuordnung." }), "Aufgabenparameter ungültig: Ungültige Zuordnung.");
  assert.equal(reply(undefined), "Aufgabenparameter ungültig.");
});
