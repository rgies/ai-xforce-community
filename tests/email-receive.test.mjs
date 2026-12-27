import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const text = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const wf = JSON.parse(text("n8n/workflows/email-receive.json"));
const node = (name) => wf.nodes.find((n) => n.name === name);
const seed = JSON.parse(text("n8n/seed/data-tables.json"));

const account = { id: 1, memberId: 13, address: "lena@example.com", imapAuthservId: "mx.example.com" };
const trigger = { id: 7, memberId: 13, type: "email", workflowId: "trig-13", routeKey: "lena@example.com", status: "active", resumedAt: "", settings: '{}' };
const people = [
  { id: 1, memberId: 13, name: "Lena", workflowId: "runtime-13", email: "lena@example.com", emailAliases: "[]", profile: '{"employeeType":"AI"}', reachability: "internal" },
  { id: 2, memberId: 14, name: "Otto", workflowId: "{{WORKFLOW:Agent Master Runtime}}", email: "otto@example.com", emailAliases: '["info@example.com"]', profile: '{"employeeType":"AI"}', reachability: "internal" },
];
const allow = [
  { id: 1, pattern: "*@partner.de", kind: "external", use: "sender" },
  { id: 2, pattern: "chef@firma.de", kind: "internal", use: "both" },
  { id: 9, pattern: "admin@example.com", kind: "internal", use: "both" },
  { id: 3, pattern: "*@nurempf.de", kind: "external", use: "recipient" },
];
const ar = (d) => `mx.example.com; spf=pass smtp.mailfrom=${d}; dmarc=pass (p=reject) header.from=${d}`;
const mail = (from, meta = {}, extra = {}) => {
  const d = from.replace(/.*@/, "").replace(/>$/, "");
  return { from, subject: "Hallo", date: "Mon, 14 Dec 2026 10:00:00 +0100", textPlain: "Text", metadata: { "message-id": "<1@x>", "authentication-results": ar(d), ...meta }, ...extra };
};

function classify(m, { acc = account, per = people, input = {}, trg = [trigger] } = {}) {
  const data = {
    Configuration: [{ maxRunsPerHour: 20, maxRunsPerSender: 5 }],
    "Receive Mail": [{ triggerWorkflowId: "trig-13", mail: m, ...input }],
    "Read Triggers": trg,
    "Read Account": Array.isArray(acc) ? acc : [acc], "Read Personnel": per, "Read Allowlist": allow,
  };
  const $ = (n) => ({ first: () => ({ json: data[n][0] }), all: () => data[n].map((json) => ({ json })) });
  return new Function("$", node("Classify Mail").parameters.jsCode)($)[0].json;
}
const verdict = (m, o) => { const r = classify(m, o); return r.status === "accepted" ? "accepted" : r.reason; };

test("Email Receive: internal senders and allowlisted senders of public agents only", () => {
  assert.equal(verdict(mail('"Admin" <admin@example.com>')), "accepted");
  assert.equal(verdict(mail("chef@firma.de")), "accepted");
  assert.equal(verdict(mail("kunde@partner.de")), "not_public");
  const pub = people.map((p) => (p.memberId === 13 ? { ...p, reachability: "public" } : p));
  assert.equal(verdict(mail("kunde@partner.de"), { per: pub }), "accepted");
  assert.equal(verdict(mail("x@nurempf.de"), { per: pub }), "not_allowed", "recipient-only entries never admit senders");
  assert.equal(verdict(mail("kunde+x@partner.de".replace("+x", "")), { per: pub }), "accepted");
  assert.equal(verdict(mail("a@sub.partner.de"), { per: pub }), "not_allowed", "no subdomains");
  assert.equal(verdict(mail("fremd@other.org")), "not_allowed");
});

test("Email Receive: only agents of the shared runtime, custom agents read their mailbox themselves", () => {
  const own = people.map((p) => (p.memberId === 13 ? { ...p, workflowId: "CustomWf13" } : p));
  assert.throws(() => classify(mail("admin@example.com"), { per: own }), /gemeinsamen Runtime/);
  assert.equal(verdict(mail("admin@example.com")), "accepted");
});

test("Email Receive: loops, own addresses and automated mail are never processed", () => {
  assert.equal(verdict(mail("admin@example.com", { "auto-submitted": "auto-replied" })), "automated");
  assert.equal(verdict(mail("admin@example.com", { "auto-submitted": "no" })), "accepted");
  assert.equal(verdict(mail("admin@example.com", { precedence: "bulk" })), "automated");
  assert.equal(verdict(mail("admin@example.com", { "list-id": "<l.example.com>" })), "automated");
  assert.equal(verdict(mail("admin@example.com", { "return-path": "<>" })), "automated");
  assert.equal(verdict(mail("MAILER-DAEMON@example.com")), "automated");
  assert.equal(verdict(mail("otto@example.com")), "own_agent");
  assert.equal(verdict(mail("info@example.com")), "own_agent", "aliases count as own addresses");
});

test("Email Receive: authenticity only from the configured authserv-id with DMARC pass and matching domain", () => {
  assert.equal(verdict(mail("admin@example.com", { "authentication-results": "mx.example.com; dmarc=fail header.from=example.com" })), "auth_failed");
  assert.equal(verdict(mail("admin@example.com", { "authentication-results": "evil.org; dmarc=pass header.from=example.com" })), "auth_failed");
  assert.equal(verdict(mail("admin@example.com", { "authentication-results": "mx.example.com; dmarc=pass header.from=other.org" })), "auth_failed");
  assert.equal(verdict(mail("admin@example.com", { "authentication-results": "" })), "auth_failed");
  assert.equal(verdict(mail("admin@example.com"), { acc: { ...account, imapAuthservId: "" }, trg: [{ ...trigger, settings: '{"authservId":"mx.example.com"}' }] }), "auth_unconfigured", "only the mail account counts");
});

test("Email Receive: pause, resume and trigger binding", () => {
  assert.equal(verdict(mail("admin@example.com"), { trg: [{ ...trigger, status: "paused" }] }), "paused");
  assert.equal(verdict(mail("admin@example.com"), { trg: [{ ...trigger, status: "error" }] }), "accepted", "status error (listener failure) keeps processing");
  const resumed = [{ ...trigger, resumedAt: "2026-12-14T12:00:00Z" }];
  assert.equal(verdict(mail("admin@example.com"), { trg: resumed }), "paused", "mail from before resuming is only logged");
  assert.equal(verdict(mail("admin@example.com", {}, { date: "Mon, 14 Dec 2026 14:00:00 +0100" }), { trg: resumed }), "accepted");
  assert.throws(() => classify(mail("admin@example.com"), { input: { triggerWorkflowId: "other" } }), /Auslöser/);
  assert.throws(() => classify(mail("admin@example.com"), { acc: { ...account, address: "x@example.com" } }), /Postfach/);
  const otto = { ...trigger, id: 8, memberId: 14, routeKey: "otto@example.com" };
  const accs = [account, { id: 2, memberId: 14, address: "otto@example.com" }];
  const shared = (to) => { const data = { m: mail("admin@example.com", {}, { to }) }; return classify(data.m, { trg: [trigger, otto], acc: accs }); };
  assert.equal(shared("Otto <otto@example.com>").agent.name, "Otto", "a shared workflow routes by recipient");
  assert.throws(() => shared("x@example.com"), /nicht eindeutig/);
  assert.equal(classify(mail("admin@example.com")).params[0], 7, "receipt belongs to the trigger row");
  const r = classify(mail("admin@example.com", { "message-id": "" }));
  assert.equal(r.hasMessageId, false);
});

test("Email Receive: receipt is unique per trigger and Message-ID, limits count only processed mail", () => {
  const q = node("Record Receipt").parameters.query;
  assert.match(q, /ON CONFLICT \(trigger_id,external_id\) DO NOTHING/);
  assert.match(q, /trigger_id=\$1::int AND status<>'ignored' AND received_at>now\(\)-interval '1 hour'/);
  assert.match(q, /'rate_limit_sender'/);
  assert.match(q, /'rate_limit'/);
  assert.equal(node("Record Receipt").parameters.options.queryReplacement, "={{ $json.params }}");
  const sql = text("n8n/seed/postgres.sql");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.ai_xforce_ingress/);
  assert.match(sql, /UNIQUE \(trigger_id, external_id\)/);
  assert.match(sql, /EXECUTE 'SELECT count\(\*\) FROM public\.ai_xforce_email_ingress' INTO n; IF n = 0 THEN EXECUTE 'DROP TABLE/, "the unused predecessor is only dropped when empty, without referencing a missing table statically");
  assert.equal(wf.settings.saveDataSuccessExecution, "none");
});

test("Email Receive: at most three allowed attachments are passed on", () => {
  const bin = (name, mimeType) => ({ fileName: name, mimeType, fileSize: "10 B", data: "eA==" });
  const data = {
    Configuration: [{ maxAttachments: 3, maxAttachmentBytes: 20971520, maxTextChars: 20000 }],
    "Classify Mail": [{ agent: { memberId: 13 }, sender: "admin@example.com", subject: "S" }],
  };
  const item = { json: { mail: { textPlain: "", textHtml: "<p>Hi <b>du</b></p><script>x()</script>" } }, binary: {
    attachment_0: bin("a.pdf", "application/pdf"), attachment_1: bin("x.exe", "application/x-msdownload"),
    attachment_2: bin("b.txt", "text/plain"), attachment_3: bin("c.png", "image/png"), attachment_4: bin("d.csv", "text/csv"),
  } };
  const $ = (n) => ({ first: () => (n === "Receive Mail" ? item : { json: data[n][0] }) });
  const run = (status) => new Function("$", "$input", node("Prepare Request").parameters.jsCode)($, { first: () => ({ json: { status, ingressId: 7 } }) })[0];
  const r = run("accepted");
  assert.deepEqual(r.json.attachmentNames, ["a.pdf", "b.txt", "c.png"]);
  assert.equal(r.json.skippedAttachments, 2);
  assert.equal(r.json.text, "Hi du");
  assert.deepEqual(Object.keys(r.binary), ["attachment_0", "attachment_1", "attachment_2"]);
  assert.equal(run("ignored").binary, undefined, "ignored mail carries no content");
});

test("Email Receive: registered as a community core workflow, triggers in their own table", () => {
  const t = seed.tables.find((x) => x.key === "Agent Triggers");
  assert.deepEqual(t.columns.map((c) => c.name), ["memberId", "type", "name", "workflowId", "routeKey", "status", "statusDetail", "resumedAt", "settings", "checkedAt"]);
  const acc = seed.tables.find((x) => x.key === "Email Accounts");
  assert.ok(!acc.columns.some((c) => c.name.startsWith("receive")));
  assert.deepEqual(acc.retiredColumns, ["receiveResumedAt", "receiveStatus", "receiveWorkflowId"]);
  assert.ok(text("n8n/install/install.json").includes('"slug": "email-receive"'));
  assert.ok(JSON.parse(text("n8n/core-manifest.json")).workflows?.includes?.("email-receive") ?? text("n8n/core-manifest.json").includes('"email-receive"'));
  assert.equal(node("Receive Mail").type, "n8n-nodes-base.executeWorkflowTrigger");
});

async function buildRequest(json, files = {}) {
  const binary = Object.fromEntries(Object.entries(files).map(([k, f]) => [k, { mimeType: f.mime }]));
  const item = { json: { status: "accepted", ingressId: 42, agent: { name: "Lena" }, sender: "chef@firma.de", subject: "Termin", date: "Mon, 14 Dec 2026", text: "Hallo", attachmentNames: [], skippedAttachments: 0, ...json }, binary };
  const $input = { first: () => item };
  const ctx = { helpers: { getBinaryDataBuffer: async (_i, k) => Buffer.from(files[k].text) } };
  const run = new Function("$input", `return (async function(){${node("Build Agent Request").parameters.jsCode}}).call(this)`);
  return (await run.call(ctx, $input))[0];
}

test("Email Receive: accepted mail starts the runtime in channel Email with the receipt", async () => {
  assert.equal(wf.connections["Prepare Request"].main[0][0].node, "Accepted?");
  assert.equal(wf.connections["Accepted?"].main[1][0].node, "Not Accepted");
  const run = node("Run Agent");
  assert.equal(run.parameters.workflowId.value, "{{WORKFLOW:Agent Master Runtime}}");
  assert.equal(run.parameters.workflowInputs.value.ingressId, "={{ $json.ingressId }}");
  assert.equal(run.parameters.workflowInputs.value.sourceChannel, "={{ $json.sourceChannel }}");
  assert.equal(run.parameters.workflowInputs.value.userContext, undefined);
  assert.equal(run.parameters.workflowInputs.value.sessionId, undefined);
  assert.equal(run.onError, "continueErrorOutput");
  const r = await buildRequest({});
  assert.deepEqual({ ...r.json, chatInput: undefined }, { agentName: "Lena", chatInput: undefined, ingressId: 42, sourceChannel: "Email", teamId: "global" });
  assert.match(r.json.chatInput, /^Eingegangene E-Mail\nVon: chef@firma\.de\nBetreff: Termin\nDatum: Mon, 14 Dec 2026\n\nHallo$/);
});

test("Email Receive: runtime gets readable attachments, text attachments inline, at most 8000 characters", async () => {
  const files = { attachment_0: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", text: "PK" }, attachment_1: { mime: "application/pdf", text: "%PDF" }, attachment_2: { mime: "text/csv", text: "a;b" } };
  const r = await buildRequest({ attachmentNames: ["c.docx", "a.pdf", "t.csv"], skippedAttachments: 2 }, files);
  assert.deepEqual(Object.keys(r.binary), ["attachment_0"]);
  assert.equal(r.binary.attachment_0.mimeType, "application/pdf");
  assert.match(r.json.chatInput, /Anhänge: c\.docx \(nicht lesbar\), a\.pdf, t\.csv \(Text unten\), 2 weitere nicht übernommen/);
  assert.match(r.json.chatInput, /--- Anhang t\.csv ---\na;b$/);
  const long = await buildRequest({ text: "x".repeat(9000), subject: "a\u0007b" });
  assert.ok(long.json.chatInput.length <= 8000);
  assert.match(long.json.chatInput, /\[Text gekürzt\]$/);
  assert.match(long.json.chatInput, /Betreff: ab\n/);
  assert.equal((await buildRequest({ text: "" })).json.chatInput.endsWith("(kein Text)"), true);
});

test("Email Receive: runtime errors mark the receipt failed instead of failing the trigger", () => {
  assert.deepEqual(wf.connections["Run Agent"].main.map((o) => o[0].node), ["Run Done", "Mark Failed"]);
  const q = node("Mark Failed").parameters.query;
  assert.match(q, /SET status='failed', reason='run_failed', done_at=now\(\)/);
  assert.match(q, /status IN \('accepted','processing'\)/);
  assert.match(node("Run Failed").parameters.jsCode, /status:'failed'/);
  assert.match(node("Run Done").parameters.jsCode, /status:'done'/);
});

test("Nightly Learn: runs from triggers with a non-internal sender never feed the Company Brain", () => {
  const nl = JSON.parse(text("n8n/workflows/company-brain-nightly-learn.json"));
  const q = nl.nodes.find((n) => n.name === "Load Unprocessed Logs").parameters.query;
  assert.match(q, /AND NOT EXISTS \(SELECT 1 FROM public\.ai_xforce_ingress i WHERE i\.execution_id = agent_logs\.workflow_execution_id AND i\.sender_class <> 'internal'\)/);
  assert.match(q, /<> 'PortalChatRestricted'/);
});
