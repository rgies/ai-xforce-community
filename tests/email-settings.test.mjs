import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const text = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const seed = JSON.parse(text("n8n/seed/data-tables.json"));
const send = JSON.parse(text("n8n/workflows/email-send.json"));
const node = (name) => send.nodes.find((n) => n.name === name);

// Runs the Validate Request code of Email - Send with a table result and an input.
function validate(rows, input = {}, accounts = []) {
  const cfg = {
    callerWorkflowId: "runtime-1", recipientType: "requester", toEmail: "", subject: "Hallo", html: "<p>Text</p>", attachmentIds: "",
    maxSubjectChars: 200, maxHtmlChars: 200000, maxAttachments: 3, fileContext: "null",
    runtimeMailContext: JSON.stringify({ role: "admin", sourceChannel: "PortalChat", workflowId: "runtime-1", agentName: "Lena", personEmail: "robin@example.com" }),
    ...input,
  };
  const $ = (n) => n === "Configuration" ? { first: () => ({ json: cfg }) } : { all: () => (n === "Read Email Accounts" ? accounts : rows).map((json) => ({ json })) };
  return new Function("$", node("Validate Request").parameters.jsCode)($)[0].json;
}
const row = { id: 1, mode: 2, senderEmail: "system@example.com" };

test("Email Settings is a seeded single-row table, filled only while empty", () => {
  const t = seed.tables.find((x) => x.key === "Email Settings");
  assert.ok(t);
  assert.deepEqual(t.columns.map((c) => `${c.name}:${c.type}`), ["mode:number", "senderEmail:string", "smtpHost:string", "smtpPort:number", "smtpUser:string", "smtpCheckedAt:string"]);
  assert.equal(t.seedKey, undefined, "without seedKey the installer seeds only an empty table and never overwrites");
  assert.deepEqual(t.rows, [{ mode: 2, senderEmail: "{{CONFIG:Email Sender}}" }]);
  assert.deepEqual(t.retiredColumns, ["approvalRecipient"]);
});

test("Email - Send reads sender and mode from the table at send time", () => {
  const raw = text("n8n/workflows/email-send.json");
  assert.doesNotMatch(raw, /CONFIG:Email Sender|approvalRecipient/);
  const read = node("Read Email Settings");
  assert.equal(read.parameters.dataTableId.value, "{{TABLE:Email Settings}}");
  assert.equal(read.executeOnce, true);
  assert.equal(read.alwaysOutputData, true);
  assert.deepEqual(send.connections.Configuration.main[0].map((c) => c.node), ["Read Email Settings"]);
  assert.deepEqual(send.connections["Read Email Settings"].main[0].map((c) => c.node), ["Read Email Accounts"]);
  assert.deepEqual(send.connections["Read Email Accounts"].main[0].map((c) => c.node), ["Read Allowlist"]);
  assert.deepEqual(send.connections["Read Ingress"].main[0].map((c) => c.node), ["Validate Request"]);
});

test("mode 2 sends with the system address and needs no agent address", () => {
  const v = validate([row]);
  assert.equal(v.valid, true);
  assert.equal(v.fromEmail, '"Lena" <system@example.com>');
  assert.equal(v.toEmail, "robin@example.com", "goes to the person who asked");
});

test("mode 1, unsupported modes and missing or ambiguous settings are rejected", () => {
  assert.match(validate([{ ...row, mode: 1 }]).error, /ausgeschaltet/);
  for (const mode of [0, null, "x", 5]) assert.match(validate([{ ...row, mode }]).error, /Unbekannter E-Mail-Betriebsmodus/);
  assert.match(validate([{}]).error, /Email Settings/);
  assert.match(validate([row, row]).error, /nicht eindeutig/);
  assert.match(validate([{ ...row, senderEmail: "" }]).error, /nicht eingerichtet/);
});

test("the existing guards stay in place", () => {
  assert.match(validate([row], { runtimeMailContext: "{}" }).error, /Portal-Chat/);
  assert.match(validate([row], { toEmail: "x@example.com" }).error, /nicht wählbar/);
  assert.match(validate([row], { recipientType: "" }).error, /Empfängertyp/);
  assert.match(validate([row], { attachmentIds: "a" }).error, /Dateiauswahl/);
  assert.match(validate([row], { subject: "a\nb" }).error, /Betreff/);
});

test("smtp command stores the sender in Email Settings and leaves the mode alone", () => {
  const sh = text("ops/workforce-instance.sh");
  const block = sh.slice(sh.indexOf("  smtp)"), sh.indexOf("  status)"));
  assert.match(block, /data-tables\/\{table\}\/rows\/update/);
  assert.match(block, /"data":\{"senderEmail":os\.environ\["FROM"\]\}/);
  assert.doesNotMatch(block, /rows\/update[^\n]*"mode"/);
});

test("runtime shows Email_Send by mode: 1 never, 2 without agent address, 3/4 and unreadable settings only with address", () => {
  const rt = JSON.parse(text("n8n/workflows/agent-master-runtime.json"));
  const n = (name) => rt.nodes.find((x) => x.name === name);
  assert.equal(n("Read Email Settings").executeOnce, true);
  assert.equal(n("Read Agent Personnel").executeOnce, true);
  assert.ok(n("Configuration").parameters.assignments.assignments.some((a) => a.name === "emailSettingsTableId" && a.value === "{{TABLE:Email Settings}}"));
  assert.deepEqual(rt.connections["Read Model Settings"].main[0].map((c) => c.node), ["Read Email Settings"]);
  assert.deepEqual(rt.connections["Read Email Settings"].main[0].map((c) => c.node), ["Read Agent Personnel"]);
  const code = n("Prepare Agent").parameters.jsCode;
  const m = code.match(/const mailRows=.*?const mailIdentityConfigured=[^;]+;/);
  assert.ok(m, "mail mode rule present");
  const decide = (rows, agentEmail, admin = true) => new Function("$", "q", "j", m[0] + "return mailIdentityConfigured;")(
    () => ({ all: () => rows.map((json) => ({ json })) }),
    { sourceChannel: "PortalChat", personId: "portal:x:admin", agentEmail },
    { portalUser: { personId: admin ? "portal:x" : "portal:y", role: "admin" } });
  assert.equal(decide([{ mode: 1 }], "lena@example.com"), false);
  assert.equal(decide([{ mode: 2 }], ""), true);
  assert.equal(decide([{ mode: 2 }], "", false), false);
  for (const mode of [3, 4]) { assert.equal(decide([{ mode }], ""), false); assert.equal(decide([{ mode }], "lena@example.com"), true); }
  assert.equal(decide([{}], ""), false);
  assert.equal(decide([{}], "lena@example.com"), true);
  const email = (rows, agentEmail) => new Function("$", "q", "j", m[0] + "return mailIdentityConfigured;")(
    () => ({ all: () => rows.map((json) => ({ json })) }), { sourceChannel: "Email", personId: "", agentEmail }, { portalUser: null });
  assert.equal(email([{ mode: 4 }], "lena@example.com"), true, "e-mail runs may answer the sender");
  assert.equal(email([{ mode: 1 }], "lena@example.com"), false);
  assert.equal(email([{ mode: 4 }], ""), false);
});

test("an own address never blocks dismissal, whatever the mail mode", () => {
  // Entlassen löst Postfach und Auslöser selbst (tests/personnel-dismiss.test.mjs); nur Aliasse sperren weiter.
  assert.doesNotMatch(text("n8n/workflows/runtime-personnel-dismiss.json"), /mailMode|TABLE:Email Settings/);
  const api = text("n8n/workflows/personnel-api.json");
  assert.doesNotMatch(api, /mailMode|TABLE:Email Settings/);
  assert.match(api, /dismissibleMemberIds=items\.filter\([^\n]*emailAliases\?\?'\[\]'\)\.length===0/);
});

test("Email Settings API plans list, test and set and never stores the password in the table", () => {
  const wf = JSON.parse(text("n8n/workflows/email-settings-api.json"));
  const n = (name) => wf.nodes.find((x) => x.name === name);
  assert.equal(wf.settings.saveDataSuccessExecution, "none");
  assert.equal(wf.settings.saveDataErrorExecution, "none");
  assert.equal(n("POST Email Settings").parameters.path, "ai-xforce/email-settings");
  let people = [];
  const plan = (body, rows = [{ id: 3, mode: 2, senderEmail: "system@example.com" }]) => {
    const data = { "POST Email Settings": [{ body }], "Read Settings": rows, "Read Personnel": people };
    const $ = (k) => ({ first: () => ({ json: data[k][0] }), all: () => data[k].map((json) => ({ json })) });
    return new Function("$", n("Plan Request").parameters.jsCode)($)[0].json;
  };
  assert.equal(plan({ action: "list" }).route, "list");
  assert.equal(plan({ action: "list" }, []).status, 409);
  assert.equal(plan({ action: "test", to: "robin@example.com" }).to, "robin@example.com");
  for (const to of [undefined, "", "x", 5]) assert.equal(plan({ action: "test", to }).status, 400);
  assert.equal(plan({ action: "set", mode: 3 }).next.mode, 3);
  assert.equal(plan({ action: "set", mode: 5 }).status, 422);
  assert.equal(plan({ action: "set", foo: 1 }).status, 400);
  assert.equal(plan({ action: "set", approvalRecipient: "a@example.com" }).status, 400);
  const s = plan({ action: "set", mode: 1, senderEmail: "a@example.com", smtp: { host: "smtp.example.com", port: 465, user: "u", password: "geheim" } });
  assert.equal(s.route, "set");
  assert.equal(s.credentialChange, true);
  assert.deepEqual(s.patchBody, { data: { host: "smtp.example.com", port: 465, user: "u", password: "geheim", secure: true } });
  assert.equal(s.next.mode, 1);
  assert.equal(JSON.stringify(s.next).includes("geheim"), false);
  const cols = Object.keys(n("Update Settings").parameters.columns.value);
  assert.equal(cols.some((c) => /pass/i.test(c)), false);
  assert.equal(plan({ action: "set", mode: 2 }).credentialChange, false);
});

test("portal contract: agent mail parsing and requests", async () => {
  const { parseAgentMailStatus, parseAgentMailRequest } = await import("../src/lib/agent-mail.ts");
  assert.equal(parseAgentMailStatus({ version: 1, mode: 2, senderEmail: "a@example.com", smtp: null })?.mode, 2);
  assert.equal(parseAgentMailStatus({ version: 1, mode: 5, senderEmail: "", smtp: null }), null);
  assert.equal(parseAgentMailStatus({ version: 1, mode: 2, senderEmail: "", smtp: { host: "h", port: 70000, user: "u" } }), null);
  assert.deepEqual(parseAgentMailRequest({ action: "set", mode: 1 }), { action: "set", mode: 1 });
  assert.equal(parseAgentMailRequest({ action: "test", to: "x@example.com" }), null, "the browser never chooses the recipient of a test mail");
  assert.equal(parseAgentMailRequest({ action: "set", mode: 3 })?.mode, 3);
  assert.equal(parseAgentMailRequest({ action: "set", mode: 5 }), null);
  assert.equal(parseAgentMailRequest({ action: "set", smtp: {} }), null, "SMTP only via the system account route");
  assert.equal(parseAgentMailRequest({ action: "set" }), null);
  const route = text("src/app/api/portal-mail/route.ts");
  assert.ok(route.indexOf("await verifyMailConfig(config)") < route.indexOf("callAgentMail({ action: \"set\""));
});

test("mode 4 sends through the agent's own mailbox credential, set only from the verified identity", () => {
  const ctx = JSON.stringify({ role: "admin", sourceChannel: "PortalChat", workflowId: "runtime-1", agentName: "Lena", personEmail: "robin@example.com", memberId: 13, email: "lena@example.com" });
  const m4 = { ...row, mode: 4 };
  const box = { id: 1, memberId: 13, address: "lena@example.com", smtpCredentialId: "AbC123xyz" };
  const v = validate([m4], { runtimeMailContext: ctx }, [box]);
  assert.equal(v.valid, true);
  assert.equal(v.mailbox, true);
  assert.equal(v.fromEmail, '"Lena" <lena@example.com>');
  assert.equal(v.toEmail, "robin@example.com");
  const tpl = JSON.parse(v.mailboxWorkflow);
  assert.equal(tpl.nodes.find((n) => n.type === "n8n-nodes-base.emailSend").credentials.smtp.id, "AbC123xyz");
  assert.equal(JSON.stringify(tpl).includes("password"), false);
  assert.match(validate([m4], { runtimeMailContext: ctx }, []).error, /kein eigenes Postfach/);
  assert.match(validate([m4], { runtimeMailContext: ctx }, [{ ...box, address: "other@example.com" }]).error, /kein eigenes Postfach/);
  assert.match(validate([m4], { runtimeMailContext: ctx }, [{ ...box, smtpCredentialId: "x/../y" }]).error, /kein eigenes Postfach/);
  assert.match(validate([m4], { runtimeMailContext: ctx.replace("lena@example.com", "") }, [box]).error, /eigene E-Mail-Adresse/);
  assert.equal(validate([{ ...m4, senderEmail: "" }], { runtimeMailContext: ctx }, [box]).valid, true, "mode 4 needs no system sender");
  const n = (name) => send.nodes.find((x) => x.name === name);
  assert.equal(n("Send Via Own Mailbox").parameters.source, "parameter");
  assert.equal(n("Send Via Own Mailbox").parameters.workflowJson, "={{ $json.mailboxWorkflow }}");
  assert.deepEqual(send.connections["Own Mailbox?"].main.map((o) => o[0].node), ["Send Via Own Mailbox", "Send Email"]);
});

test("Email Accounts API: one native credential per agent, partial updates, no password in table or answer", () => {
  const wf = JSON.parse(text("n8n/workflows/email-accounts-api.json"));
  const n = (name) => wf.nodes.find((x) => x.name === name);
  assert.equal(wf.settings.saveDataSuccessExecution, "none");
  assert.equal(wf.settings.saveDataErrorExecution, "none");
  const lena = { id: 7, memberId: 13, email: "lena@example.com", profile: JSON.stringify({ employeeType: "AI" }) };
  const plan = (body, accounts = [], people = [lena], triggers = []) => {
    const data = { "POST Email Accounts": [{ body }], Configuration: [{ n8nApiBaseUrl: "http://n8n/api/v1" }], "Read Accounts": accounts, "Read Personnel": people, "Read Triggers": triggers };
    const $ = (k) => ({ first: () => ({ json: data[k][0] }), all: () => data[k].map((json) => ({ json })) });
    return new Function("$", n("Plan Request").parameters.jsCode)($)[0].json;
  };
  const fresh = plan({ action: "set", memberId: 13, smtp: { host: "SMTP.example.com", port: 587, user: "lena", password: "pw" } });
  assert.equal(fresh.route, "write");
  assert.deepEqual(fresh.ops.map((o) => [o.kind, o.method]), [["smtp", "POST"]]);
  assert.equal(fresh.ops[0].body.name, "AI-XForce Mailbox 13 SMTP");
  assert.equal(fresh.ops[0].body.data.host, "smtp.example.com");
  assert.equal(JSON.stringify(fresh.row).includes("pw"), false);
  assert.equal(plan({ action: "set", memberId: 13, smtp: { host: "h.example.com", port: 587, user: "lena" } }).status, 400, "new account needs a password");
  const existing = { id: 3, memberId: 13, smtpCredentialId: "S1", imapCredentialId: "I1" };
  const upd = plan({ action: "set", memberId: 13, smtp: { host: "h.example.com", port: 587, user: "lena2" }, imap: null }, [existing]);
  assert.deepEqual(upd.ops.map((o) => [o.kind, o.method]), [["smtp", "PATCH"], ["imap", "DELETE"]]);
  assert.equal(upd.ops[0].body.isPartialData, true);
  assert.equal("password" in upd.ops[0].body.data, false, "empty password keeps the stored one");
  assert.equal(plan({ action: "set", memberId: 13, smtp: { host: "h.example.com", port: 587, user: "l" } }, [], [{ ...lena, email: "" }]).status, 409);
  assert.equal(plan({ action: "set", memberId: 99, smtp: { host: "h.example.com", port: 587, user: "l", password: "p" } }).status, 409);
  assert.deepEqual(plan({ action: "remove", memberId: 13 }, [existing]).ops.map((o) => o.method), ["DELETE", "DELETE"]);
  const trigger = [{ id: 1, memberId: 13, type: "email", workflowId: "W1" }];
  assert.equal(plan({ action: "remove", memberId: 13 }, [existing], [lena], trigger).status, 409, "trigger first");
  assert.equal(plan({ action: "set", memberId: 13, smtp: { host: "h.example.com", port: 587, user: "l" }, imap: null }, [existing], [lena], trigger).status, 409, "IMAP stays while a trigger uses it");
  assert.equal(plan({ action: "set", memberId: 13, smtp: { host: "h.example.com", port: 587, user: "l" }, imap: { host: "i.example.com", port: 993, user: "l" } }, [existing], [lena], trigger).route, "write", "changing the IMAP login is fine");
  const imapSet = (extra, acc = existing, trg = []) => plan({ action: "set", memberId: 13, smtp: { host: "h.example.com", port: 587, user: "l" }, imap: { host: "i.example.com", port: 993, user: "l", ...extra } }, [acc], [lena], trg);
  const withAuth = imapSet({ authservId: " MX.Example.com " });
  assert.equal(withAuth.row.imapAuthservId, "mx.example.com");
  assert.equal(JSON.stringify(withAuth.ops).includes("mx.example.com"), false, "the authserv-id never goes into the credential");
  assert.equal(imapSet({}, { ...existing, imapAuthservId: "mx.example.com" }).row.imapAuthservId, "mx.example.com", "missing field keeps the stored value");
  assert.equal(imapSet({ authservId: "" }, { ...existing, imapAuthservId: "mx.example.com" }).row.imapAuthservId, "");
  assert.equal(imapSet({ authservId: "" }, { ...existing, imapAuthservId: "mx.example.com" }, trigger).status, 409, "a trigger needs the authserv-id");
  assert.equal(imapSet({ authservId: "mx example" }).status, 400);
  assert.equal(upd.row.imapAuthservId, "", "removed with the IMAP login");
  const cols = Object.keys(n("Save Account").parameters.columns.value);
  assert.ok(cols.includes("imapAuthservId"));
  assert.equal(cols.some((c) => /pass/i.test(c)), false);
  assert.equal(n("Save Account").parameters.operation, "upsert");
});

test("portal contract mode 4: mailbox list, requests without password echo, AI personnel only", async () => {
  const { parseAgentMailRequest, parseMailAccounts, parseAccountRequest, mailboxRows, suggestAuthservId } = await import("../src/lib/agent-mail.ts");
  assert.equal(parseAgentMailRequest({ action: "set", mode: 4 })?.mode, 4);
  const acc = { memberId: 13, address: "lena@example.com", smtp: { host: "smtp.example.com", port: 587, user: "lena", status: "ok" }, imap: null, checkedAt: "2026-12-13T10:00:00.000Z" };
  assert.equal(parseMailAccounts({ version: 1, accounts: [acc] })?.[0].smtp.status, "ok");
  assert.equal(parseMailAccounts({ version: 1, accounts: [{ ...acc, smtp: { ...acc.smtp, port: 0 } }] }), null);
  const set = parseAccountRequest({ action: "set", memberId: 13, smtp: { host: "smtp.example.com", port: "587", user: " lena ", password: "" }, imap: null });
  assert.deepEqual(set, { action: "set", memberId: 13, smtp: { host: "smtp.example.com", port: 587, user: "lena" }, imap: null }, "empty password = unchanged");
  assert.equal(parseAccountRequest({ action: "set", memberId: 13, smtp: { host: "bad host", port: 587, user: "u" }, imap: null }), null);
  assert.equal(parseAccountRequest({ action: "set", memberId: 13, smtp: { host: "h", port: 587, user: "u", extra: 1 }, imap: null }), null);
  assert.equal(parseAccountRequest({ action: "set", memberId: 13, smtp: { host: "h", port: 587, user: "u\r\nX" }, imap: null }), null);
  const login = { host: "imap.example.com", port: 993, user: "lena" };
  const imapReq = (imap) => parseAccountRequest({ action: "set", memberId: 13, smtp: { host: "h", port: 587, user: "u" }, imap });
  assert.deepEqual(imapReq({ ...login, authservId: " MX.Example.com " }).imap, { ...login, authservId: "mx.example.com" });
  assert.equal(imapReq({ ...login, authservId: "a b" }), null);
  assert.equal(imapReq({ ...login, extra: 1 }), null);
  const imapAcc = (imap) => parseMailAccounts({ version: 1, accounts: [{ ...acc, imap: { ...login, status: "ok", ...imap } }] });
  assert.equal(imapAcc({})[0].imap.authservId, "", "older n8n without the field");
  const known = mailboxRows([{ profile: JSON.stringify({ memberId: 13, profile: { name: "Lena", employeeType: "AI", email: "lena@example.com" } }) }], imapAcc({ authservId: "mx.example.com" }));
  assert.equal(suggestAuthservId(known, " IMAP.example.com "), "mx.example.com", "same mail server, same authserv-id");
  assert.equal(suggestAuthservId(known, "imap.other.org"), "");
  assert.equal(suggestAuthservId(known, ""), "");
  assert.deepEqual(parseAccountRequest({ action: "remove", memberId: 13 }), { action: "remove", memberId: 13 });
  assert.equal(parseAccountRequest({ action: "remove", memberId: 13, smtp: {} }), null);
  const person = (memberId, name, type, email) => ({ profile: JSON.stringify({ memberId, profile: { name, employeeType: type, email } }) });
  const rows = mailboxRows([person(13, "Lena", "AI", "lena@example.com"), person(2, "Robert", "Human", "r@example.com"), person(14, "Arno", "AI", ""), { profile: "{" }], [acc]);
  assert.deepEqual(rows.map((r) => [r.name, !!r.account]), [["Arno", false], ["Lena", true]]);
  const route = text("src/app/api/workforce/email-accounts/route.ts");
  assert.match(route, /admin: true, system: true \}\)/);
  assert.match(route, /admin: true, system: true, write: true \}\)/);
  const ui = text("src/components/mailbox-accounts.tsx");
  assert.match(ui, /type="password"/);
  assert.equal(/value=\{[^}]*\.password\b/.test(ui), false, "stored passwords are never shown");
});

test("mode 3 sends through the system account with the address from the personnel file", () => {
  const ctx = JSON.stringify({ role: "admin", sourceChannel: "PortalChat", workflowId: "runtime-1", agentName: "Lena", personEmail: "robin@example.com", memberId: 13, email: "lena@example.com" });
  const v = validate([{ ...row, mode: 3, senderEmail: "" }], { runtimeMailContext: ctx });
  assert.equal(v.valid, true);
  assert.equal(v.mailbox, undefined, "mode 3 uses the system credential, no inline mailbox");
  assert.equal(v.fromEmail, '"Lena" <lena@example.com>');
  assert.match(validate([{ ...row, mode: 3 }], { runtimeMailContext: ctx.replace("lena@example.com", "Lena@Example.com") }).error, /eigene E-Mail-Adresse/);
  assert.match(validate([{ ...row, mode: 3 }]).error, /eigene E-Mail-Adresse/);
});

test("attachments come only from the Smart Files context of the current chat session", () => {
  const hex = "a".repeat(40), person = "portal:" + "b".repeat(40), id = "11111111-2222-3333-4444-555555555555";
  const ctx = JSON.stringify({ role: "admin", sourceChannel: "PortalChat", workflowId: "runtime-1", agentName: "Lena", personEmail: "robin@example.com", teamId: "global", personId: person, sessionId: "portal_chat_" + hex });
  const files = { available: true, ownerId: person, scopeId: "portal:global:runtime-1:" + hex, assets: [{ assetId: id, status: "ready" }] };
  const v = validate([row], { runtimeMailContext: ctx, attachmentIds: "asset:" + id.toUpperCase(), fileContext: JSON.stringify(files) });
  assert.equal(v.valid, true);
  assert.deepEqual(v.attachmentIds, [id]);
  assert.deepEqual(v.files, { ownerId: person, scopeId: files.scopeId });
  const bad = (input) => validate([row], { runtimeMailContext: ctx, attachmentIds: id, fileContext: JSON.stringify(files), ...input }).error;
  assert.match(bad({ fileContext: JSON.stringify({ ...files, ownerId: "portal:" + "c".repeat(40) }) }), /aktuellen Chat/);
  assert.match(bad({ fileContext: JSON.stringify({ ...files, scopeId: "portal:global:runtime-2:" + hex }) }), /aktuellen Chat/);
  assert.match(bad({ fileContext: JSON.stringify({ ...files, assets: [] }) }), /nicht verfügbar/);
  assert.match(bad({ fileContext: "null" }), /aktuellen Chat/);
  assert.match(bad({ attachmentIds: [id, id].join(",") }), /Dateiauswahl/);
  assert.match(bad({ attachmentIds: "../etc" }), /Dateiauswahl/);
  assert.match(bad({ attachmentIds: Array.from({ length: 4 }, (_, i) => id.slice(0, -1) + i).join(",") }), /Dateiauswahl/);
  assert.deepEqual(validate([row]).attachmentIds, [], "no attachments: plain mail");
});

test("Email - Send resolves attachments via Smart Files and attaches them in every send path", () => {
  assert.deepEqual(send.connections["Compose Message"].main[0].map((c) => c.node), ["Has Attachments?"]);
  assert.deepEqual(send.connections["Has Attachments?"].main.map((o) => o[0].node), ["Attachment Requests", "Own Mailbox?"]);
  assert.deepEqual(send.connections["Collect Attachments"].main[0].map((c) => c.node), ["Own Mailbox?"]);
  assert.equal(node("Resolve Attachments").parameters.workflowId.value, "{{WORKFLOW:Smart Files}}");
  assert.equal(node("Send Email").parameters.options.fileAttachments, "={{ $json.attachmentFields || '' }}");
  const ctx = JSON.stringify({ role: "admin", sourceChannel: "PortalChat", workflowId: "runtime-1", agentName: "Lena", personEmail: "robin@example.com", memberId: 13, email: "lena@example.com" });
  const tpl = JSON.parse(validate([{ ...row, mode: 4 }], { runtimeMailContext: ctx }, [{ memberId: 13, address: "lena@example.com", smtpCredentialId: "AbC1" }]).mailboxWorkflow);
  assert.equal(tpl.nodes[1].parameters.options.fileAttachments, "={{ $json.attachmentFields || '' }}");
  assert.match(text("n8n/install/install.json"), /"Smart Files Caller IDs 1": "[^"]*\{\{WORKFLOW:Email Send\}\}/);
});

test("Email Settings API checks a mode 3 sender address and keeps only status and SMTP code", () => {
  const wf = JSON.parse(text("n8n/workflows/email-settings-api.json"));
  const n = (name) => wf.nodes.find((x) => x.name === name);
  const people = [{ memberId: 13, name: "Lena", email: "lena@example.com", profile: JSON.stringify({ employeeType: "AI" }) }];
  const plan = (body, persons = people) => {
    const data = { "POST Email Settings": [{ body }], "Read Settings": [{ id: 3, mode: 3, senderEmail: "" }], "Read Personnel": persons };
    const $ = (k) => ({ first: () => ({ json: data[k][0] }), all: () => data[k].map((json) => ({ json })) });
    return new Function("$", n("Plan Request").parameters.jsCode)($)[0].json;
  };
  const to = "robin@example.com", p = plan({ action: "test", memberId: 13, to });
  assert.equal(p.from, '"Lena" <lena@example.com>');
  assert.equal(p.to, to);
  assert.deepEqual(p.check, { memberId: 13, address: "lena@example.com" });
  assert.equal(plan({ action: "test", memberId: 13, to }, []).status, 409);
  assert.equal(plan({ action: "test", memberId: 13, to }, [{ ...people[0], email: "Lena@x.de" }]).status, 409);
  assert.equal(plan({ action: "test", memberId: "13", to }).status, 400);
  assert.equal(plan({ action: "test", to }).status, 409, "system test still needs the system sender");
  const evaluate = (result) => {
    const $ = (k) => ({ first: () => ({ json: p }) });
    return new Function("$", "$input", n("Evaluate Test").parameters.jsCode)($, { first: () => ({ json: result }) })[0].json;
  };
  assert.equal(evaluate({ accepted: ["admin@example.com"] }).check.status, "accepted");
  const r = evaluate({ error: { message: "553 5.7.1 Sender address rejected: not owned by user secret-user@example.com" } });
  assert.equal(r.check.status, "rejected");
  assert.equal(r.check.detail, "SMTP 553");
  assert.equal(JSON.stringify(r).includes("secret-user"), false, "no server text is stored or returned");
  assert.equal(n("Save Sender Check").parameters.dataTableId.value, "{{TABLE:Email Sender Checks}}");
  assert.equal(n("Save Sender Check").parameters.operation, "upsert");
  assert.ok(seed.tables.some((t) => t.key === "Email Sender Checks" && !t.columns.some((c) => /pass/i.test(c.name))));
  assert.match(n("Build Status").parameters.jsCode, /senderChecks/);
});

test("portal contract mode 3: sender checks only count for the address they were made with", async () => {
  const { parseAgentMailStatus, parseAgentMailRequest, senderRows } = await import("../src/lib/agent-mail.ts");
  const check = { memberId: 13, address: "lena@example.com", status: "rejected", detail: "SMTP 553", checkedAt: "2026-12-13T10:00:00.000Z" };
  const st = parseAgentMailStatus({ version: 1, mode: 3, senderEmail: "", smtp: null, senderChecks: [check] });
  assert.deepEqual(st?.senderChecks, [check]);
  assert.deepEqual(parseAgentMailStatus({ version: 1, mode: 2, senderEmail: "", smtp: null })?.senderChecks, []);
  assert.equal(parseAgentMailStatus({ version: 1, mode: 3, senderEmail: "", smtp: null, senderChecks: [{ ...check, status: "ok" }] }), null);
  assert.deepEqual(parseAgentMailRequest({ action: "test", memberId: 13 }), { action: "test", memberId: 13 });
  assert.equal(parseAgentMailRequest({ action: "test", memberId: "13" }), null);
  assert.equal(parseAgentMailRequest({ action: "test", memberId: 13, smtp: {} }), null);
  const person = (memberId, name, email) => ({ profile: JSON.stringify({ memberId, profile: { name, employeeType: "AI", email } }) });
  const rows = senderRows([person(13, "Lena", "lena@example.com"), person(14, "Max", "max@example.com")], [check, { ...check, memberId: 14, address: "old@example.com" }]);
  assert.equal(rows.find((r) => r.name === "Lena").check.detail, "SMTP 553");
  assert.equal(rows.find((r) => r.name === "Max").check, null, "a changed address needs a new check");
  const route = text("src/app/api/workforce/email-settings/route.ts");
  assert.match(route, /status\.mode === 3/);
  // E-Mail-Modus (2026-12-17): eigener Kopf mit Ring, Kacheln M1–M4 und Wechsel im Seitenpanel.
  const mode = text("src/components/email-mode.tsx");
  for (const m of [1, 2, 3, 4]) assert.match(mode, new RegExp("\\n  " + m + ":\\{title:"));
  assert.match(text("src/components/mail-settings-panel.tsx"), /<EmailModeHero mode=\{agents\.mode\}/);
  assert.match(text("src/components/mail-settings-panel.tsx"), /agentPost\(\{action:"set",mode\},"save"\)/);
  // Stand der Einrichtung als Effekt-Abhängigkeit muss stabil sein, sonst Render-Schleife mit der Übersicht.
  assert.match(text("src/components/mail-settings-panel.tsx"), /const readiness=useMemo\(\(\)=>readinessOf\(agents,senders,mailboxes\),\[agents,senders,mailboxes\]\)/);
  assert.match(text("src/components/workforce-settings.tsx"), /<EmailModeHero compact mode=\{emailMode\.state\.mode\}/);
});

test("Email Allowlist API: exact patterns, internal kind, check without subdomains or plus addresses", () => {
  const wf = JSON.parse(text("n8n/workflows/email-allowlist-api.json"));
  const n = (name) => wf.nodes.find((x) => x.name === name);
  assert.equal(n("POST Email Allowlist").parameters.path, "ai-xforce/email-allowlist");
  assert.equal(wf.settings.saveDataSuccessExecution, "none");
  const rows = [
    { id: 1, pattern: "*@kunde.de", kind: "external", use: "both", note: "" },
    { id: 2, pattern: "anna@lieferant.com", kind: "external", use: "recipient", note: "" },
    { id: 3, pattern: "*@beispiel-gmbh.de", kind: "internal", use: "both", note: "" },
  ];
  const plan = (body) => {
    const data = { "POST Email Allowlist": [{ body }], "Read Allowlist": rows };
    const $ = (k) => ({ first: () => ({ json: data[k][0] }), all: () => data[k].map((json) => ({ json })) });
    return new Function("$", n("Plan Request").parameters.jsCode)($)[0].json;
  };
  const check = (address) => plan({ action: "check", address }).body;
  assert.deepEqual(check("Max@Kunde.de"), { version: 1, address: "max@kunde.de", internal: false, sender: true, recipient: true, matches: ["*@kunde.de"] });
  assert.equal(check("max@service.kunde.de").sender, false, "no subdomains");
  assert.equal(check("anna+x@lieferant.com").recipient, false, "plus address is no hit");
  assert.deepEqual([check("anna@lieferant.com").sender, check("anna@lieferant.com").recipient], [false, true]);
  assert.equal(check("admin@example.com").internal, false, "only whitelist entries count as internal");
  assert.equal(check("eva@beispiel-gmbh.de").internal, true);
  assert.equal(plan({ action: "check", address: "kein-mail" }).status, 400);
  assert.equal(plan({ action: "list" }).body.entries.length, 3);
  const set = plan({ action: "set", pattern: " *@Partner.org ", kind: "external", use: "sender", note: "Partner" });
  assert.deepEqual(set, { route: "insert", rowId: null, values: { pattern: "*@partner.org", kind: "external", use: "sender", note: "Partner" } });
  for (const pattern of ["*@*.kunde.de", "*", "*@de", "a@b", "x@kunde.de,y@kunde.de"]) assert.equal(plan({ action: "set", pattern, kind: "external", use: "both" }).status, 400, pattern);
  assert.equal(plan({ action: "set", pattern: "*@kunde.de", kind: "external", use: "both" }).status, 409, "duplicate pattern");
  assert.equal(plan({ action: "set", id: 1, pattern: "*@kunde.de", kind: "internal", use: "both" }).route, "update");
  assert.equal(plan({ action: "set", pattern: "x@y.de", kind: "public", use: "both" }).status, 400);
  assert.equal(plan({ action: "remove", id: 2 }).route, "delete");
  assert.equal(plan({ action: "remove", id: 99 }).status, 404);
  assert.ok(seed.tables.some((t) => t.key === "Email Allowlist" && t.columns.map((c) => c.name).join() === "pattern,kind,use,note"));
});

test("Personnel API carries reachability (internal/public) like the contact person", () => {
  const wf = JSON.parse(text("n8n/workflows/personnel-api.json"));
  const n = (name) => wf.nodes.find((x) => x.name === name);
  for (const name of ["Format Personnel", "Plan Personnel Change", "Confirm Personnel Change"])
    assert.match(n(name).parameters.jsCode, /reachability:r\.reachability==='public'\?'public':'internal'/, name);
  const plan = n("Plan Personnel Change").parameters.jsCode;
  assert.match(plan, /\["internal","public"\]\.includes\(x\.reachability\)/);
  assert.match(plan, /withReach&&p\.profile\.employeeType!=="AI"/);
  assert.match(n("Write Personnel").parameters.columns.value.reachability, /np\.reachability/);
  assert.ok(seed.tables.find((t) => t.name === "Personnel").columns.some((c) => c.name === "reachability"));
});

test("Autonomy Gate: Public agents never act externally without approval", () => {
  const wf = JSON.parse(text("n8n/workflows/autonomy-gate.json"));
  const code = wf.nodes.find((n) => n.name === "Decide").parameters.jsCode;
  const run = (effect, level, reachability) => {
    const data = {
      "Validate Call": [{ tool: "T", target: "wf1", effect, args: {}, canonical: "c", token: "t", display: null, approvalTtlDays: 7, defaultAgentLevel: 2 }],
      "Resolve Context": [{ context: { version: 1, callerWorkflowId: "w", agentName: "A", userContext: null } }],
      "Read Agent Personnel": [{ id: 1, workflowId: "w", name: "A", tools: '["T"]', profile: '{"employeeType":"AI"}', autonomy: level, contactPersonId: null, reachability }],
      "Read Task Run": [], "Read Email Allowlist": [],
    };
    const $ = (k) => ({ first: () => ({ json: data[k][0] }), all: () => data[k].map((json) => ({ json })) });
    return new Function("$", "$input", code)($, { all: () => [] })[0].json.route;
  };
  assert.equal(run("external", 5, null), "allow");
  assert.equal(run("external", 5, "public"), "approval");
  assert.equal(run("external", 1, "public"), "blocked");
  assert.equal(run("internal", 5, "public"), "allow", "internal work stays free");
  assert.equal(run("read", 1, "public"), "allow");
});
