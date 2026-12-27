// „Schick mir das per E-Mail“ geht an die Anmeldeadresse der auftraggebenden Person. Der Test führt den echten
// Knotencode des ganzen Wegs aus: Portal API → Set Global Context → Runtime → Email Send, dazu Aufgaben und Installer.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const text = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const wf = (f) => JSON.parse(text("n8n/workflows/" + f + ".json"));
const node = (f, name) => wf(f).nodes.find((n) => n.name === name);
const lookup = (data) => (n) => { const items = (data[n] ?? []).map((json) => ({ json })); return { first: () => items[0], all: () => items, item: items[0] }; };
const run = (f, name, input, data = {}) => {
  const items = input.map((json) => ({ json }));
  const $input = { first: () => items[0], all: () => items };
  return new Function("$", "$input", "$json", "$execution", "$workflow", "$now", node(f, name).parameters.jsCode)(lookup(data), $input, input[0], { id: "99" }, { id: "wf" }, null)[0].json;
};
const hex = "a".repeat(40);
const person = { personId: "portal:" + hex, displayName: "Robin", role: "admin", type: "human", channel: "PortalChat" };
const mail = "robin@example.com";

function globalContext(userContext) {
  const request = { agentName: "Eva", sourceChannel: "PortalChat", sessionId: "Eva_portal_chat_" + hex, teamId: "global", agentWorkflowId: "runtime-21", userContext };
  return run("set-global-context", "Resolve Agent Memory Identity", [request], { "When Executed by Another Workflow": [request] }).portalUser;
}
// Führt den Weg des Werkzeugs „Email_Send“ aus: Parameter der Runtime → Context Access → Prüfknoten des Versands.
function send(portalUser, params = {}, allow = []) {
  const expr = node("agent-master-runtime", "Email_Send").parameters.workflowInputs.value.args.slice(3, -2);
  const values = { Subject: "Bericht", HTML: "<p>x</p>", ...params };
  const args = new Function("$", "$fromAI", "return " + expr)(lookup({ "Prepare Agent": [{ emailSender: null }] }), (name, _d, _t, def) => (name in values ? values[name] : def));
  const conf = run("agent-tools-context-access", "Configuration", [{ ...args, mcpContextHeader: "v1.12345678-1234-1234-1234-123456789abc" }]);
  const context = { version: 1, purpose: "agent-task", capabilityPolicy: { version: 1, groups: { Tools: [] } }, callerWorkflowId: "runtime-21", agentName: "Eva", sourceChannel: "PortalChat", teamId: "global", sessionId: "Eva_portal_chat_" + hex, userContext: portalUser, smartFiles: null };
  const row = { id: 1, memberId: 21, workflowId: "runtime-21", name: "Eva", email: "eva@example.com", profile: '{"employeeType":"AI"}', tools: "[]" };
  assert.deepEqual(run("agent-tools-context-access", "Verify Context", [{ context }], { Configuration: [conf] }), { callerWorkflowId: "runtime-21", agentName: "Eva" });
  const input = run("agent-tools-context-access", "Prepare Authorized Tool Input", [{}], { Configuration: [conf], "Resolve MCP Context": [{ context }], "Read Caller Personnel": [row] });
  const cfg = { maxSubjectChars: 200, maxHtmlChars: 200000, maxAttachments: 3, ...input };
  return run("email-send", "Validate Request", [{}], { Configuration: [cfg], "Read Email Settings": [{ mode: 2, senderEmail: "system@example.com" }], "Read Email Accounts": [], "Read Ingress": [{}], "Read Allowlist": allow });
}

test("chat: the signed-in address travels to the mail workflow and is the recipient", () => {
  // Portal API baut den Kontext neu auf; nur eine gültige Adresse kommt mit.
  const code = node("portal-api", "Validate Chat Request").parameters.jsCode;
  const from = code.indexOf("const personEmail"), to = code.indexOf(";\n", code.indexOf("const userContext = JSON.stringify")) + 1;
  const build = (ctx) => new Function("ctx", "portalFileRequests", "personalContext", "taskTeamIds", "isReview", code.slice(from, to) + "return userContext;")(ctx, {}, undefined, undefined, false);
  const context = build({ ...person, email: mail });
  assert.equal(JSON.parse(context).email, mail);
  const portalUser = globalContext(context);
  assert.equal(portalUser.email, mail);
  assert.equal(send(portalUser).toEmail, mail);
  for (const email of [undefined, "", "kein-mail", "a@b.de\nBcc: x@evil.org", 5, "a".repeat(250) + "@example.com"]) {
    const user = globalContext(build({ ...person, email }));
    assert.equal(Object.hasOwn(user, "email"), false, String(email));
    const r = send(user);
    assert.equal(r.valid, false);
    assert.match(r.error, /Kein Empfänger/);
  }
});

test("another recipient only from the whitelist, never without a signed-in person", () => {
  const user = { ...person, email: mail };
  assert.match(send(user, { To_Email: "x@evil.org" }).error, /Whitelist/);
  assert.equal(send(user, { To_Email: "Max@Partner.de" }, [{ id: 1, pattern: "*@partner.de", kind: "external", use: "recipient" }]).toEmail, "max@partner.de");
  assert.equal(send(user, { To_Email: "max@partner.de" }, [{ id: 1, pattern: "*@partner.de", kind: "external", use: "sender" }]).valid, false);
  assert.equal(send(user, { To_Email: "Robin@Example.com" }).toEmail, mail, "naming the own address needs no whitelist entry");
  assert.equal(send({ ...user, role: "user" }, { To_Email: "" }).toEmail, mail, "normal users reach their own address too");
  assert.match(send({ ...user, role: "user" }, { To_Email: "x@evil.org" }).error, /Whitelist/);
  assert.equal(send({ ...user, role: "guest" }).valid, false);
  assert.throws(() => send(null), /Berechtigung oder Kontext/);
  assert.doesNotMatch(node("set-global-context", "Inject Agent Memory Context").parameters.jsCode, /portal\.email/, "the address is not part of the prompt");
});

test("tasks keep the address of the person who saved them, also when the scheduler starts them", () => {
  const configure = (body) => run("tasks-api", "Configuration", [{ body }]);
  const access = (source) => ({ version: 1, source, teamIds: [] });
  const saved = configure({ action: "createV3", userContext: { ...person, email: mail }, taskAccess: access("portal"), task: {} });
  assert.equal(saved.userContext.email, mail);
  assert.equal(saved.actor.email, mail);
  assert.equal(Object.hasOwn(configure({ action: "createV3", userContext: { ...person, email: "x" }, taskAccess: access("portal"), task: {} }).actor, "email"), false);

  const runId = "11111111-2222-4333-8444-555555555555";
  const row = { id: 5, title: "Bericht", description: "Schick ihn mir per E-Mail", expectedOutcome: "Mail", assigneeType: "agent", assigneeId: "runtime-21", teamContextId: "", status: "open", triggerType: "recurring",
    createdBy: person.personId, ownerName: "Robin", revision: 3, runId: "", nextRunAt: "2026-01-01T08:00:00.000Z", scheduleRule: JSON.stringify({ paused: false, frequency: "once", firstAt: "2026-01-01T08:00:00.000Z", timeZone: "Europe/Berlin" }),
    runHistory: "[]", completionMode: "auto", taskAuthorization: JSON.stringify({ version: 1, delegation: saved.actor, run: null }) };
  // Der Zeitplaner kennt die Adresse nicht; sie kommt aus der gespeicherten Aufgabe.
  const c = configure({ action: "scheduledStart", id: 5, revision: 3, runId, userContext: person, taskAccess: access("scheduler") });
  assert.equal(Object.hasOwn(c.actor, "email"), false);
  const plan = run("tasks-api", "Prepare Action", [row], { Configuration: [c] });
  assert.equal(plan.next, "launch", JSON.stringify(plan));
  assert.equal(JSON.parse(plan.row.taskAuthorization).run.email, mail);
  const launch = run("tasks-api", "Prepare Launch", [plan.row], { "Validate Assignment": [plan], Configuration: [c] });
  assert.equal(launch.route, "launch", JSON.stringify(launch));
  assert.equal(launch.request.userContext.email, mail);
  assert.equal(JSON.stringify(launch.body).includes(mail), false, "API answers do not expose the address");
  assert.match(node("tasks-agent-access", "Configuration").parameters.jsCode, /\{email:u\.email\}/, "tasks created by an agent in the chat");
});

test("continuing after an approval keeps the person context including the address", () => {
  const r = run("autonomy-continue", "Build Continuation", [{ id: 7, agent_name: "Eva", tool: "Task_Create", status: "executed", context: { sessionId: "Eva_portal_chat_" + hex, callerWorkflowId: "runtime-21", teamId: "global", userContext: { ...person, email: mail } } }], { Configuration: [{ runtimeWorkflowId: "rt", resultMaxChars: 1000 }] });
  assert.equal(JSON.parse(r.userContext).email, mail);
});

test("portal: the address comes from the session, never from the request", async () => {
  const { contextEmail } = await import("../src/lib/agent-mail.ts");
  assert.deepEqual(contextEmail(" Robin@example.com "), { email: "Robin@example.com" });
  for (const v of [undefined, null, "", "x", 5]) assert.deepEqual(contextEmail(v), {});
  assert.match(text("src/app/api/workforce/chat/route.ts"), /\.\.\.contextEmail\(session\.user\.email\)/);
  assert.match(text("src/lib/task-server.ts"), /\.\.\.contextEmail\(user\.email\?\?""\)/);
  assert.match(text("src/app/api/workforce/email-settings/route.ts"), /contextEmail\(\(await getAuth\(\)\.api\.getSession\(\{ headers: request\.headers \}\)\)\?\.user\.email\)/);
});

test("the approval recipient is gone everywhere except its removal", () => {
  for (const f of ["email-send", "email-settings-api", "email-receive", "email-allowlist-api", "agent-master-runtime", "agent-tools", "set-global-context"]) assert.doesNotMatch(text(`n8n/workflows/${f}.json`), /approvalRecipient|Freigabeempfänger/, f);
  for (const f of ["src/lib/agent-mail.ts", "src/lib/agent-triggers.ts", "src/lib/portal-guide.ts", "src/components/email-mode.tsx", "src/components/mail-settings-panel.tsx", "src/components/email-allowlist.tsx", "src/components/agent-triggers.tsx", "src/components/sender-checks.tsx"]) assert.doesNotMatch(text(f), /approvalRecipient|Freigabeempfänger/, f);
});

// Installer gegen eine nachgebaute n8n-API: Der frühere Freigabeempfänger bleibt interner Absender.
async function install({ settings, allow, accounts = [], triggers = [] }, patches = []) {
  const seed = JSON.parse(text("n8n/seed/data-tables.json"));
  const tables = seed.tables.map((t, i) => ({ id: "t" + i, name: t.name, key: t.key, columns: t.columns }));
  const id = (key) => tables.find((t) => t.key === key).id;
  const rows = { [id("Email Settings")]: settings, [id("Email Allowlist")]: allow, [id("Email Accounts")]: accounts, [id("Agent Triggers")]: triggers }, posts = [];
  const server = createServer((req, res) => {
    let raw = ""; req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const send = (code, data) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
      const path = req.url.replace("/api/v1", "").split("?")[0];
      if (req.method === "PATCH" && path === `/data-tables/${id("Email Accounts")}/rows/update`) { patches.push(JSON.parse(raw)); return send(200, {}); }
      const m = /^\/data-tables\/([^/]+)\/(rows|columns)$/.exec(path);
      if (path === "/data-tables") return send(200, { data: tables.map(({ id, name }) => ({ id, name })) });
      if (m && m[2] === "columns") return send(200, tables.find((t) => t.id === m[1]).columns);
      if (m && req.method === "GET") return send(200, { data: rows[m[1]] ?? [] });
      if (m && req.method === "POST") { const { data } = JSON.parse(raw); if (m[1] === id("Email Allowlist")) posts.push(...data); (rows[m[1]] ??= []).push(...data); return send(200, {}); }
      if (path === "/workflows" && req.method === "GET") return send(200, { data: [] });
      if (path.startsWith("/credentials")) return send(200, { id: "c1", name: "x" });
      send(400, { message: "stop after tables" });
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const dir = mkdtempSync(join(tmpdir(), "n8n-recipient-"));
  writeFileSync(join(dir, "instance.json"), JSON.stringify({ n8nApiUrl: `http://127.0.0.1:${server.address().port}`, n8nApiKey: "k", publicN8nUrl: "https://n8n.example.com", internalN8nUrl: "http://n8n:5678",
    companyName: "Beispiel GmbH", ownerEmail: "Admin@Example.com", openAiApiKey: "not-configured", postgres: { host: "postgres", port: 5432, database: "n8n", user: "u", password: "p" } }));
  const child = spawn(process.execPath, [new URL("../ops/n8n-install.mjs", import.meta.url).pathname, join(dir, "instance.json"), "--state", join(dir, "state.json")]);
  let out = ""; child.stdout.on("data", (d) => (out += d)); child.stderr.on("data", (d) => (out += d));
  await new Promise((r) => child.on("close", r)); server.close();
  assert.match(out, /Datentabellen/, out);
  return posts.map((p) => p.pattern);
}

test("installer: the former approval recipient stays an internal sender, without duplicates", async () => {
  const other = { id: 1, pattern: "*@firma.de", kind: "internal", use: "both" };
  assert.deepEqual(await install({ settings: [{ id: 1, mode: 2, approvalRecipient: "Chef@Firma.org" }], allow: [other] }), ["chef@firma.org"]);
  assert.deepEqual(await install({ settings: [{ id: 1, mode: 2, approvalRecipient: "Chef@Firma.org" }], allow: [{ ...other, pattern: "chef@firma.org" }] }), []);
  assert.deepEqual(await install({ settings: [{ id: 1, mode: 4, approvalRecipient: "" }], allow: [other] }), []);
  assert.deepEqual(await install({ settings: [], allow: [] }), ["admin@example.com"], "a new installation starts with its administrator");
});

test("installer: the authserv-id moves once from the e-mail trigger to the mail account", async () => {
  const trigger = (memberId, value, type = "email") => ({ id: memberId, memberId, type, settings: value });
  const patches = [];
  await install({ settings: [{ id: 1, mode: 4 }], allow: [{ id: 1, pattern: "a@b.de", kind: "internal", use: "both" }],
    accounts: [{ id: 31, memberId: 1 }, { id: 32, memberId: 2, imapAuthservId: "own.example.com" }, { id: 33, memberId: 3 }, { id: 34, memberId: 4 }],
    triggers: [trigger(1, '{"authservId":"MX.example.com"}'), trigger(2, '{"authservId":"mx.example.com"}'), trigger(3, "{}"), trigger(4, "{"), trigger(4, '{"authservId":"mx.example.com"}', "whatsapp"), trigger(9, '{"authservId":"mx.example.com"}')] }, patches);
  assert.deepEqual(patches.map((p) => [p.filter.filters[0].value, p.data]), [[31, { imapAuthservId: "mx.example.com" }]], "only empty accounts are filled");
});
