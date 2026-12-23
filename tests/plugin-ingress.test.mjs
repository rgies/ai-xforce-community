// Plugin-Vertrag 6: Plugin Ingress (Auslöser aus Plugins) und Plugin-Kanäle in Runtime und Autonomy Gate.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const wf = (f) => JSON.parse(readFileSync(new URL("../n8n/workflows/" + f + ".json", import.meta.url), "utf8"));
const ing = wf("plugin-ingress"), rt = wf("agent-master-runtime"), gate = wf("autonomy-gate");
const node = (w, n) => w.nodes.find((x) => x.name === n);
const run = (w, name, data, input = []) => {
  const $ = (k) => ({ first: () => (data[k] ? data[k][0] : undefined), all: () => data[k] || [], isExecuted: !!data[k] });
  return new Function("$", "$input", "$workflow", "$execution", node(w, name).parameters.jsCode)($, { all: () => input, first: () => input[0] }, { id: "wf" }, { id: "4711" });
};
const cfg = { json: { maxRunsPerHour: 120, maxRunsPerSender: 60, maxTextChars: 6000, maxAttachments: 3, maxAttachmentBytes: 20971520 } };
const people = [{ json: { id: 1, memberId: 21, name: "Eva", workflowId: "runtime-21", profile: '{"employeeType":"AI"}' } },
  { json: { id: 2, memberId: 22, name: "Pia", workflowId: "CustomPia", profile: '{"employeeType":"AI"}' } }];
const trig = (over = {}) => ({ json: { id: 7, memberId: 21, type: "whatsapp", workflowId: "WaHook1", routeKey: "1592260437299469", status: "active", ...over } });
const allow = [{ json: { id: 1, pattern: "+4917012345678", kind: "internal", use: "sender" } }, { json: { id: 2, pattern: "+4915100000000", kind: "external", use: "both" } }];
const msg = (over = {}) => ({ json: { triggerWorkflowId: "WaHook1", routeKey: "1592260437299469", externalId: "wamid.ABC", sender: "+4917012345678", text: "Hallo Eva", ...over } });
const plugins = [{ json: { id: 1, pluginId: "whatsapp", status: "ready", state: JSON.stringify({ triggers: [{ type: "whatsapp", label: "WhatsApp", workflowId: "WaHook1" }] }) } }];
const classify = (m = msg(), t = [trig()], a = allow, p = plugins) => run(ing, "Classify Message", { Configuration: [cfg], "Receive Message": [m], "Read Triggers": t, "Read Personnel": people, "Read Allowlist": a, "Read Plugins": p })[0].json;

test("Plugin Ingress: Zuordnung nur über Agent Triggers, nur interne Absender, Kanal = Auslöser-Art", () => {
  const ok = classify();
  assert.equal(ok.status, "accepted"); assert.equal(ok.channel, "whatsapp"); assert.equal(ok.agent.name, "Eva");
  assert.deepEqual(ok.params.slice(0, 9), [7, 21, "wamid.ABC", "+4917012345678", "internal", "plugin", "", "accepted", ""]);
  assert.equal(ok.params[11], "whatsapp");
  assert.equal(classify(msg({ sender: "+4915100000000" })).reason, "not_allowed", "externe Whitelist reicht in Stufe 1 nicht");
  assert.equal(classify(msg({ sender: "4917012345678" })).reason, "no_sender");
  assert.equal(classify(msg({ text: "  " })).reason, "empty");
  assert.equal(classify(msg(), [trig({ status: "paused" })]).reason, "paused");
  assert.throws(() => classify(msg({ routeKey: "999" })), /nicht eindeutig/);
  assert.throws(() => classify(msg(), [trig({ type: "email" })]), /nicht eindeutig/, "E-Mail-Zeilen nie über Plugin Ingress");
  assert.throws(() => classify(msg(), [trig({ workflowId: "Other" })]), /nicht eindeutig/, "nur der eigene Auslöser-Workflow");
  assert.throws(() => classify(msg(), [trig({ memberId: 22 })]), /gemeinsamen Runtime/);
  assert.equal(classify(msg({ externalId: "x" })).hasMessageId, false);
  assert.throws(() => classify(msg(), [trig()], allow, []), /nicht eindeutig/, "Art muss von einem installierten Plugin stammen");
  assert.throws(() => classify(msg(), [trig()], allow, [{ json: { ...plugins[0].json, status: "removed" } }]), /nicht eindeutig/);
  const res = [{ json: { id: 1, pluginId: "x", status: "ready", state: JSON.stringify({ triggers: [{ type: "internalchat", workflowId: "WaHook1" }] }) } }];
  assert.throws(() => classify(msg(), [trig({ type: "internalchat" })], allow, res), /nicht eindeutig/, "reservierte Kanalnamen");
});

test("Plugin Ingress: Beleg mit Kanal, Auftrag an die Runtime und Antwort zurück an das Plugin", () => {
  const q = node(ing, "Record Receipt").parameters.query;
  assert.match(q, /SELECT \$1::int,\$2::int,\$12,\$3/); assert.doesNotMatch(q, /'Email'/);
  const k = classify();
  const b = run(ing, "Build Agent Request", { Configuration: [cfg], "Classify Message": [{ json: k }], "Receive Message": [{ json: {}, binary: { a: { mimeType: "image/png", fileName: "x.png", fileSize: "10 kB" }, b: { mimeType: "audio/ogg" } } }] }, [{ json: { ingressId: 5 } }])[0];
  assert.equal(b.json.sourceChannel, "whatsapp"); assert.equal(b.json.ingressId, 5); assert.ok(b.binary.attachment_0); assert.equal(Object.keys(b.binary).length, 1); assert.equal(b.json.hasAudio, false);
  const fin = run(ing, "Finish Agent Request", { "Build Agent Request": [b], "Transcribe Audio": undefined }, [])[0];
  assert.ok(fin.binary.attachment_0);
  assert.match(fin.json.chatInput, /^Eingegangene Nachricht \(whatsapp\)\nVon: \+4917012345678\nAnhänge: x\.png, 1 weitere nicht übernommen\n\nHallo Eva$/);
  const done = run(ing, "Run Done", { "Finish Agent Request": [{ json: fin.json }] }, [{ json: { output: "Hallo Robert", executionId: "9" } }])[0].json;
  assert.equal(done.status, "done"); assert.equal(done.output, "Hallo Robert");
  assert.equal(ing.settings.saveDataErrorExecution, "none"); assert.equal(ing.settings.saveDataSuccessExecution, "none"); assert.equal(ing.settings.callerPolicy, "workflowsFromSameOwner");
  assert.equal(node(ing, "Run Agent").parameters.workflowId.value, "{{WORKFLOW:Agent Master Runtime}}");
});

test("Runtime: Plugin-Kanal wie E-Mail-Lauf, nur interner Absender, Memory-Person darf die Bezugsperson sein", () => {
  const v = run(rt, "Validate Request", { "Agent Request": [{ json: {} }] }, [{ json: { agentName: "Eva", sourceChannel: "whatsapp", ingressId: 5, chatInput: "Hallo", teamId: "global" } }])[0].json;
  assert.equal(v.sourceChannel, "whatsapp"); assert.equal(v.testUserId, "whatsapp"); assert.equal(v.userContext, "");
  assert.throws(() => run(rt, "Validate Request", { "Agent Request": [{ json: {} }] }, [{ json: { agentName: "Eva", sourceChannel: "whatsapp", chatInput: "Hallo" } }]), /Plugin-Auftrag/);
  assert.throws(() => run(rt, "Validate Request", { "Agent Request": [{ json: {} }] }, [{ json: { agentName: "Eva", sourceChannel: "WhatsApp", ingressId: 5, chatInput: "Hallo" } }]), /Runtime-Auftrag|Admin/, "Großschreibung ist kein Plugin-Kanal");
  assert.match(node(rt, "Claim Ingress").parameters.query, /channel=\$3/);
  const row = { json: { name: "Eva", memberId: 21, profile: '{"employeeType":"AI"}', workflowId: "runtime-21", email: "", modelId: "" } };
  const settings = [{ json: { allowedModelIds: '["gpt-6.2-sol"]', defaultModelId: "gpt-6.2-sol", maxIterations: 10 } }];
  const claim = (o = {}) => [{ json: { id: 5, member_id: 21, sender: "+4917012345678", sender_class: "internal", subject: "", external_id: "wamid.ABC", ...o } }];
  const resolve = (c) => run(rt, "Resolve Agent Identity", { "Validate Request": [{ json: v }], "Read Model Settings": settings, Configuration: [{ json: { maxIterations: 10 } }], "Claim Ingress": c }, [row])[0].json;
  const r = resolve(claim());
  assert.equal(r.sessionId, "dialog_whatsapp_+4917012345678");
  const uc = JSON.parse(r.userContext); assert.equal(uc.kind, "verified-plugin-inbound-v1"); assert.equal(uc.channel, "whatsapp");
  assert.throws(() => resolve(claim({ sender_class: "allowlist" })), /nicht intern/);
  assert.throws(() => resolve(claim({ member_id: 22 })), /Plugin-Eingangsbeleg/);
  const ctx = { agentName: "Eva", systemPrompt: "SYS", capabilityPolicy: { version: 1, groups: { Tools: [], Skills: [], Stakeholder: [], Experts: [] } }, personId: "{{CONFIG:Owner Person ID}}", teamId: "global", agentWorkflowId: "runtime-21", sourceChannel: "whatsapp", portalUser: null, sessionId: "Eva_dialog_whatsapp_+4917012345678", promptVersion: "1" };
  const prep = (j) => run(rt, "Prepare Agent", { "Resolve Agent Identity": [{ json: r }], "Read Email Settings": [{ json: { mode: 4 } }] }, [{ json: j }])[0].json;
  const p = prep(ctx);
  assert.equal(p.emailRun, true, "eingeschränkter Auslöserlauf"); assert.equal(p.mailIdentityConfigured, false);
  assert.match(p.systemPrompt, /Kanal whatsapp/); assert.match(p.systemPrompt, /automatisch über denselben Kanal zugestellt/);
  assert.throws(() => prep({ ...ctx, personId: "portal:" + "a".repeat(40) + ":admin" }), /Runtime-Kontext/, "nie Admin-Identität");
  assert.throws(() => prep({ ...ctx, personId: "portal:" + "b".repeat(40) }), /Runtime-Kontext/, "nur die konfigurierte Bezugsperson");
  assert.equal(prep({ ...ctx, personId: "whatsapp:4917012345678" }).emailRun, true);
  const stk = node(rt, "Stakeholder").parameters.includeTools.slice(3, -2);
  const sc = (ch) => new Function("$", "return " + stk)(() => ({ first: () => ({ json: { sourceChannel: ch, capabilityPolicy: { groups: { Stakeholder: ["X"] } } } }) }));
  assert.deepEqual(sc("whatsapp"), ["Capability_Status"]); assert.deepEqual(sc("Email"), ["Capability_Status"]); assert.deepEqual(sc("PortalChat"), ["X"]);
});

test("Autonomy Gate: Plugin-Kanäle sind Auslöserläufe, Absenderklasse aus dem Beleg des Kanals", () => {
  const q = node(gate, "Resolve Context").parameters.query;
  assert.match(q, /i\.channel=c\.context->>'sourceChannel'/); assert.match(q, /_dialog_\[a-z0-9-\]\+_\(\.\+\)\$/);
  assert.match(node(gate, "Decide").parameters.jsCode, /const triggerRun=\(ctx\.sourceChannel==='Email'\|\|\/\^\[a-z\]\[a-z0-9-\]\{1,30\}\$\/\.test/);
});

test("Plugin Ingress: Sprachnachricht erst nach den Prüfungen transkribieren, nur Audio an Model Transcribe", () => {
  const k = classify(msg({ text: "" }));
  const src = { json: {}, binary: { audio: { mimeType: "audio/ogg" }, a: { mimeType: "image/jpeg", fileName: "p.jpg", fileSize: "1 kB" } } };
  assert.equal(classify(msg({ text: "" })).status, "ignored", "ohne Binärdaten im Test leer");
  const b = run(ing, "Build Agent Request", { Configuration: [cfg], "Classify Message": [{ json: { ...k, status: "accepted" } }], "Receive Message": [src] }, [{ json: { ingressId: 6 } }])[0];
  assert.equal(b.json.hasAudio, true); assert.ok(b.binary.data && b.binary.attachment_0);
  const a = run(ing, "Audio Only", {}, [b])[0];
  assert.deepEqual(Object.keys(a.binary), ["data"]); assert.equal(a.json.operation, "transcribe");
  const fin = (t) => run(ing, "Finish Agent Request", { "Build Agent Request": [b], "Transcribe Audio": t ? [{ json: t }] : undefined }, [])[0];
  const f = fin({ text: "Bitte ruf mich an" });
  assert.match(f.json.chatInput, /\n\n\[Sprachnachricht\] Bitte ruf mich an$/); assert.deepEqual(Object.keys(f.binary), ["attachment_0"]);
  assert.match(fin({ error: { message: "x" } }).json.chatInput, /Sprachnachricht, nicht verständlich/);
  assert.equal(node(ing, "Transcribe Audio").parameters.workflowId.value, "{{WORKFLOW:Model Transcribe}}");
  assert.deepEqual(ing.connections["Accepted?"].main[0].map((c) => c.node), ["Build Agent Request"]);
});

test("Plugin Ingress: Vorprüfung (check) ohne Beleg und Lauf, älterer Aufruf ohne Nachrichten-ID unverändert", () => {
  const check = (over = {}, ...rest) => { const k = classify(msg({ operation: "check", externalId: "", text: "", ...over }), ...rest); assert.equal(k.hasMessageId, false); return run(ing, "No Message Id", { "Classify Message": [{ json: k }] })[0].json; };
  assert.deepEqual(check(), { status: "allowed", reason: "", ingressId: null, output: "" });
  assert.deepEqual([check({ sender: "+491600000000" }).status, check({ sender: "+491600000000" }).reason], ["ignored", "not_allowed"]);
  assert.equal(check({}, [trig({ status: "paused" })]).reason, "paused");
  assert.equal(check({ externalId: "wamid.ABC" }).status, "allowed", "auch mit Nachrichten-ID nie ein Beleg");
  assert.throws(() => check({ routeKey: "1" }), /nicht eindeutig zugeordnet/);
  const old = classify(msg({ externalId: "" }));
  assert.deepEqual(run(ing, "No Message Id", { "Classify Message": [{ json: old }] })[0].json, { status: "ignored", reason: "no_message_id", ingressId: null, output: "" });
  assert.deepEqual(ing.connections["Has Message Id?"].main[1].map((c) => c.node), ["No Message Id"]);
});

test("Plugin Ingress: abgebrochene Eingänge nur für eigene Auslöser schließen und einmal melden", () => {
  const c2 = { json: Object.fromEntries(node(ing, "Configuration").parameters.assignments.assignments.map((a) => [a.name, a.value])) };
  const plan = (before, t, wfId = "WaHook1", p = plugins, c = c2) => run(ing, "Plan Interrupted", { Configuration: [c], "Receive Message": [{ json: { triggerWorkflowId: wfId, operation: "interrupted", before } }], "Read Triggers": t, "Read Plugins": p })[0].json.params;
  const start = "2026-12-23T01:00:00.000Z", age = (p) => Math.round((Date.now() - Date.parse(p[1])) / 1000);
  assert.deepEqual(plan(start, [trig(), trig({ id: 8, routeKey: "2" })]), ["{7,8}", start]);
  assert.ok(Math.abs(age(plan("2999-01-01T00:00:00.000Z", [trig()]))) <= 2, "nie in der Zukunft"); assert.equal(age(plan("quatsch", [trig()])), 3600);
  assert.equal(age(plan(start, [trig()], "WaHook1", plugins, { json: { ...c2.json, restartDetection: false } })), 3600, "mit Workern nur die Zeitgrenze");
  assert.equal(plan(undefined, [trig({ status: "paused" })])[0], "{7}"); assert.equal(age(plan(undefined, [trig()])), 3600);
  for (const args of [[[trig()], "Other"], [[trig()], ""], [[trig()], "WaHook1", []], [[trig({ type: "email" })]], [[]]]) assert.equal(plan(start, ...args)[0], "{}", JSON.stringify(args));
  const q = node(ing, "Close Interrupted").parameters.query;
  assert.match(q, /trigger_id=ANY\(\$1::int\[\]\) AND status IN \('accepted','processing'\) AND received_at</); assert.doesNotMatch(q, /subject/);
  const out = run(ing, "Interrupted Result", { "Read Triggers": [trig()] }, [{ json: { id: "5", trigger_id: 7, sender: "+4917012345678", external_id: "wamid.A", received_at: "2026-12-23T01:00:00.000Z", recent: true } }, { json: { id: "4", trigger_id: 7, sender: "+4917012345678", external_id: "wamid.0", received_at: "2026-12-20T01:00:00.000Z", recent: false } }])[0].json;
  assert.equal(out.closed, 2); assert.deepEqual(out.entries, [{ routeKey: "1592260437299469", sender: "+4917012345678", externalId: "wamid.A", receivedAt: "2026-12-23T01:00:00.000Z" }]);
  assert.deepEqual(run(ing, "Interrupted Result", { "Read Triggers": [trig()] }, [{ json: {} }])[0].json.entries, []);
  assert.deepEqual(ing.connections["Interrupted?"].main.map((o) => o[0].node), ["Plan Interrupted", "Classify Message"]);
});
