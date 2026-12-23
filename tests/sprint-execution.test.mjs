import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// Fachlogik der Team-Sprints direkt aus den Vorlagen: jeder Code-Node läuft mit nachgebildeten Vorgängern, ohne n8n und ohne Modell.
const wf = f => JSON.parse(readFileSync(new URL("../n8n/workflows/" + f + ".json", import.meta.url), "utf8"));
const api = wf("order-api"), step = wf("order-step"), tasks = wf("tasks-api"), schedule = wf("tasks-schedule");
const items = v => (Array.isArray(v) ? v : [v]).map(json => ({ json }));
function run(w, name, input, nodes = {}) {
  const n = w.nodes.find(x => x.name === name); assert.ok(n, name);
  const wrap = v => ({ all: () => items(v), first: () => items(v)[0], isExecuted: true });
  const $ = k => k in nodes ? wrap(nodes[k]) : { isExecuted: false, all() { throw Error(k + " lief nicht"); }, first() { throw Error(k + " lief nicht"); } };
  return new Function("$json", "$input", "$", "$execution", "$workflow", n.parameters.jsCode)(items(input)[0]?.json, wrap(input), $, { id: "1" }, { id: "w" }).map(x => x.json);
}
const ME = "portal:" + "a".repeat(40), AUTH = { personId: ME, displayName: "Ada", role: "admin", teamIds: [] }, RUNTIME = "{{WORKFLOW:Agent Master Runtime}}";
const person = (id, name, workflowId, teams = ["default"]) => ({ id, name, workflowId, profile: JSON.stringify({ employeeType: "AI", jobTitle: name }), teamIds: JSON.stringify(teams), tools: '["Email_Send"]', dna: "" });
const TEAM = [person(1, "Alex", "runtime-1"), person(2, "Berta", "runtime-2"), person(3, "Rudi", "AbCdEfGh"), person(4, "Fremd", "runtime-9", [])];
const RUN = "12345678-1234-4123-8123-123456789abc", ORDER = "O" + RUN.replace(/-/g, "");
const request = body => run(api, "Configuration", { body })[0];
const startBody = x => ({ action: "start", title: "Newsletter", briefing: "Januar", teamId: "default", authorization: AUTH, runId: RUN, taskId: 7, ...x });
const build = (q, rows = [], people = TEAM) => run(api, "Build Order File", {}, { Configuration: q, "Read Same Title": rows, "Read Personnel": people })[0];
const act = (file, body, row = {}) => { const q = request(body); assert.equal(q.error, undefined); return run(api, "Apply Request", TEAM, { Configuration: q, "Read Order": { id: 1, orderId: ORDER, status: file.status, steps: 1, lockUntilMs: 0, file: JSON.stringify(file), ...row } })[0]; };
const actor = { personId: ME, role: "admin" };
const saved = r => JSON.parse(r.row.file);
const cfg = () => run(step, "Configuration", {})[0];
const P = (id, x = {}) => ({ id, title: "T " + id, description: "d", acceptance: "a", type: "work", assignee: "Alex", dependsOn: [], ...x });
const PLAN = { goal: "Ziel", guardrails: [], packages: [P("P1"), P("P2", { assignee: "Berta", dependsOn: ["P1"] })] };
// Rohantwort des Modells: Verbrauch und Tarif stehen neben der Nachricht, davor kann ein Reasoning-Eintrag liegen.
const REASONING = { type: "reasoning", content: [] }, USED = { model: "gpt-6.2-sol", service_tier: "default", usage: { input_tokens: 2000, output_tokens: 500, input_tokens_details: { cached_tokens: 1000 } } };
const PRICES = { modelResolution: { "gpt-6.2-sol": "gpt-6.2-sol" }, modelPricing: { "gpt-6.2-sol": { short: { input: 2, cached: 0.1, cacheWrite: 2.5, output: 10 }, long: null, threshold: 272000 } } }, CALL = 0.0071;
function plan(file, answer) {
  const o = { orderId: ORDER, file, test: false }, c = cfg();
  const prep = run(step, "Prepare Plan", {}, { "Pick Order": o, Configuration: c, "Read Plan Personnel": TEAM, "Read Plan Team": { id: 1, name: "Team", mission: "M" } })[0];
  return { prep, ...run(step, "Apply Plan", {}, { "Pick Order": o, Configuration: c, "Prepare Plan": prep, "Create Plan": { ...USED, output: [REASONING, { content: [{ text: answer }] }] }, "Price Plan": PRICES })[0] };
}
const approved = () => { const f = build(request(startBody())).row; const p = plan(JSON.parse(f.file), PLAN).file; return saved(act(p, { action: "reply", orderId: ORDER, actor, decision: "approve" })); };
const pick = (rows, db = {}, blocked = {}) => run(step, "Pick Order", { blocked }, { Configuration: cfg(), "Read Halt and Approvals": { halted: false, approvals: [], ...db }, "Read Active Orders": rows, "List Package Sessions": run(step, "List Package Sessions", rows, { Configuration: cfg() })[0] ?? { sessions: {} } });
const row = (file, x = {}) => ({ id: 1, orderId: ORDER, status: file.status, steps: 1, lockUntilMs: 0, updatedAt: "1", file: JSON.stringify(file), ...x });

test("Start: geprüfte Identität ist Pflicht, gleiche Lauf-ID legt keinen zweiten Sprint an", () => {
  assert.match(request(startBody({ authorization: undefined })).error, /Identität/);
  assert.match(request(startBody({ authorization: { ...AUTH, role: "operator" } })).error, /Identität/);
  assert.match(request(startBody({ authorization: { ...AUTH, role: "user", teamIds: [] } })).error, /nicht freigegeben/);
  assert.match(request(startBody({ packages: [] })).error, /Testmodus/);
  const first = build(request(startBody()));
  assert.equal(first.body.order.orderId, ORDER);
  assert.equal(JSON.stringify(first.body).includes("authorization"), false, "Identität verlässt n8n nicht");
  assert.equal(JSON.parse(first.row.file).authorization.personId, ME);
  const again = build(request(startBody()), [{ id: 1, orderId: ORDER, file: first.row.file }]);
  assert.equal(again.row, undefined); assert.equal(again.body.order.orderId, ORDER);
  const user = { ...AUTH, role: "user", teamIds: ["default"] };
  assert.equal(build(request(startBody({ authorization: user })), [], TEAM.slice(0, 2)).status, 409, "Runtime-Mitarbeiter nur für Administratoren");
  assert.equal(build(request(startBody({ authorization: user }))).status, 200);
});

test("Plan: nur Teammitglieder, auch ein einzelnes Paket, Budget aus dem Plan, danach Planfreigabe", () => {
  const file = () => JSON.parse(build(request(startBody())).row.file);
  const ok = plan(file(), PLAN);
  assert.deepEqual(ok.prep.names, ["Alex", "Berta", "Rudi"]);
  assert.equal(ok.file.pending.type, "plan"); assert.equal(ok.file.limits.maxRuns, 11); assert.equal(ok.file.planning.open, false);
  assert.equal(plan(file(), { ...PLAN, packages: [P("P1")] }).file.packages.length, 1);
  for (const packages of [[P("P1", { assignee: "Fremd" })], [P("P1", { type: "action" })], [P("P1", { dependsOn: ["P2"] }), P("P2")], [], [P("P2")]]) {
    const one = plan(file(), { ...PLAN, packages }).file; assert.equal(one.pending, null); assert.equal(one.planning.open, true, "erster Fehlversuch plant neu");
    assert.equal(plan(one, { ...PLAN, packages }).file.pending.kind, "planning", "zweiter Fehlversuch fragt nach");
  }
  assert.deepEqual(pick([row(ok.file)]), [], "vor der Freigabe startet nichts");
});

test("Freigegebener Plan gilt für weitere Läufe, bis sich Auftrag oder Team ändern", () => {
  const f = approved(), earlier = [{ id: 1, orderId: ORDER, file: JSON.stringify(f) }], next = { runId: "22345678-1234-4123-8123-123456789abc" };
  const again = JSON.parse(build(request(startBody(next)), earlier).row.file);
  assert.equal(again.planning, null); assert.deepEqual(again.packages.map(p => [p.id, p.status, p.attempts]), [["P1", "open", 0], ["P2", "open", 0]]);
  for (const [x, people] of [[{ briefing: "Februar" }, TEAM], [{ taskId: 8 }, TEAM], [{}, TEAM.filter(p => p.name !== "Berta")]])
    assert.equal(JSON.parse(build(request(startBody({ ...next, ...x })), earlier, people).row.file).planning.open, true);
  const pending = plan(JSON.parse(build(request(startBody())).row.file), PLAN).file;
  const dropped = saved(act(pending, { action: "package", orderId: ORDER, actor, packageId: "P1", op: "drop" }));
  assert.deepEqual(dropped.packages.map(p => [p.id, p.dependsOn]), [["P2", []]]);
  const revise = saved(act(pending, { action: "reply", orderId: ORDER, actor, decision: "revise", text: "kürzer" }));
  assert.equal(revise.planning.open, true); assert.equal(revise.planning.notes[0].text, "kürzer");
});

test("Arbeitsschleife: Notaus, Sperre, Reihenfolge und abgerissener Lauf", () => {
  const f = approved();
  const [o] = pick([row(f)]); assert.equal(o.action, "work"); assert.equal(o.packageId, "P1"); assert.ok(JSON.parse(o.fileJson).packages[0].running, "Lauf ist vor dem Start vermerkt");
  assert.deepEqual(pick([row(f)], { halted: true }), []);
  assert.deepEqual(pick([row(f, { lockUntilMs: Date.now() + 60000 })]), []);
  assert.equal(pick([row(JSON.parse(o.fileJson))])[0].action, "interrupted", "nie von selbst wiederholen");
  assert.equal(pick([row({ ...f, usage: { runs: 11, costUsd: 0, costUnknownRuns: 0 } })])[0].action, "limit");
  assert.equal(pick([row({ ...f, packages: f.packages.map(p => ({ ...p, status: "passed" })) })])[0].action, "finish");
});

test("KI-Mitarbeiter laufen mit der Identität des Auftraggebers, im echten Team und als Automatik protokolliert", () => {
  const f = approved(), c = cfg(), agent = (file, people = TEAM) => run(step, "Prepare Agent Task", {}, { "Pick Order": { orderId: ORDER, packageId: "P1", file, test: false }, Configuration: c, "Read Personnel": people })[0];
  const a = agent(f);
  assert.equal(a.mode, "live"); assert.equal(a.agentId, RUNTIME); assert.equal(a.teamId, "default");
  assert.match(a.sessionId, /^portal_chat_0{8}[a-f0-9]{32}$/);
  assert.deepEqual(JSON.parse(a.userContext), { personId: ME, displayName: "Ada", role: "admin", type: "human", channel: "PortalChat", taskTeamIds: [] });
  assert.equal(Object.keys(run(step, "List Package Sessions", [row({ ...f, packages: [{ ...f.packages[0], awaiting: { ids: [1] } }] })], { Configuration: c })[0].sessions)[0], a.session, "Freigaben werden über dieselbe Sitzung gefunden");
  assert.match(agent(f, TEAM.slice(1)).problem, /kein KI-Mitglied/);
  assert.match(agent({ ...f, authorization: { ...AUTH, role: "user" } }).problem, /nur für Administratoren/);
  const call = step.nodes.find(n => n.name === "Call Agent").parameters.workflowInputs.value;
  assert.equal(call.sourceChannel, "PortalChat"); assert.match(call.userContext, /userContext/); assert.match(call.teamId, /teamId/);
  assert.equal(step.nodes.some(n => /LinkedIn|Landingpage/i.test(n.name)), false, "keine Wirkung nach außen am Gate vorbei");
});

test("Freigabe im Paket: warten, Fortsetzung abwarten, mit Beleg prüfen", () => {
  const f = approved(), at = new Date(Date.now() - 1000).toISOString(); f.packages[0].running = { at };
  const o = { action: "work", orderId: ORDER, packageId: "P1", file: f, evidence: [], test: false }, c = cfg();
  const base = { "Pick Order": o, "Prepare Agent Task": { problem: null }, "Call Agent": { output: "Freigabe steht aus", executionId: "9" } };
  const a = { id: 5, session: "s", tool: "Email_Send", action: "E-Mail senden", status: "pending", createdAt: new Date().toISOString(), decidedAt: null, followup: null };
  const waiting = run(step, "Collect Result", {}, { ...base, Configuration: c, "Read Run Approvals": { approvals: [a] } })[0];
  assert.equal(waiting.mode, "wait");
  const g = run(step, "Apply Review", waiting, { Configuration: c, "Pick Order": o, "Collect Result": waiting })[0].file;
  assert.deepEqual(g.packages[0].awaiting.actions, ["E-Mail senden"]); assert.equal(g.pending, null); assert.equal(g.packages[0].running, undefined);
  const sessions = run(step, "List Package Sessions", [row(g)], { Configuration: c })[0].sessions, session = Object.keys(sessions)[0];
  const db = x => ({ approvals: [{ ...a, session, ...x }] });
  assert.deepEqual(pick([row(g)], db({})), []);
  assert.deepEqual(pick([row(g)], db({ status: "executed", decidedAt: new Date().toISOString(), followup: { status: "running" } })), []);
  const [s] = pick([row(g)], db({ status: "executed", decidedAt: new Date().toISOString(), followup: { status: "done", reply: "Versendet." } }));
  assert.equal(s.action, "settle");
  const r = run(step, "Collect Result", {}, { "Pick Order": s, Configuration: c })[0];
  assert.equal(r.mode, "review"); assert.match(r.output, /E-Mail senden: freigegeben und ausgeführt[\s\S]*Versendet\./); assert.match(r.payload, /freigabepflichtigeAktionen/);
  const done = run(step, "Apply Review", {}, { Configuration: c, "Pick Order": s, "Collect Result": r, "Review Result": { output: [{ content: [{ text: '{"verdict":"pass","summary":"ok","reason":"ok"}' }] }] } })[0].file;
  assert.equal(done.packages[0].status, "passed"); assert.equal(done.packages[0].awaiting, undefined);
  assert.equal(act(g, { action: "package", orderId: ORDER, actor, packageId: "P1", op: "restart" }).status, 409);
  // Gleiche, noch offene Aktion eines anderen Laufs: Das Gate verweist auf dessen Freigabe, das Paket wartet trotzdem.
  const trace = { toolAnalysis: { toolRuns: [{ nodeName: "Tools", outputPreview: '{"text":"[{\\"status\\": \\"approval_requested\\",\\n \\"approvalId\\": 41}]"}' }] } };
  assert.deepEqual(run(step, "List Run Approvals", {}, { "Trace Agent Cost": trace, "Prepare Agent Task": { session: "s1" } })[0], { sessions: { s1: true }, ids: [41] });
  g.packages[0].awaiting.ids = [41];
  assert.deepEqual(pick([row(g)], { approvals: [{ ...a, id: 41, session: null }] }), []);
  assert.equal(pick([row(g)], { approvals: [{ ...a, id: 41, session: null, status: "rejected", decidedAt: new Date().toISOString(), followup: { status: "done" } }] })[0].action, "settle");
});

test("Stopp und Abbruch wirken auch während eines Laufs, fremde Sperren werden nicht überschrieben", () => {
  const f = approved(), lock = Date.now() + 60000, locked = { lockUntilMs: lock };
  const stop = act(f, { action: "stop", orderId: ORDER, actor }, locked);
  assert.equal(stop.status, 200); assert.equal(stop.row.status, "stopped"); assert.equal(stop.row.lockUntilMs, lock); assert.equal(stop.row.file, JSON.stringify(f));
  assert.equal(act(f, { action: "budget", orderId: ORDER, actor, addRuns: 1 }, locked).status, 409);
  const merge = (status, x = {}) => run(step, "Merge State", { orderId: ORDER, status, lockUntilMs: lock, ...x }, { "Pick Order": { orderId: ORDER, lockUntilMs: lock }, "Apply Review": { orderId: ORDER, status: "running", file: structuredClone(f) } });
  assert.equal(merge("running")[0].status, "running"); assert.equal(merge("stopped")[0].status, "stopped");
  const c = JSON.parse(merge("cancelled")[0].file); assert.equal(c.status, "cancelled"); assert.ok(c.packages.every(p => p.status === "dropped"));
  assert.deepEqual(merge("running", { lockUntilMs: 1 }), []);
  assert.equal(act(f, { action: "stop", orderId: ORDER, actor: { personId: "portal:" + "b".repeat(40), role: "member" } }).status, 403);
});

test("Tasks API: Teamauftrag startet den Sprint und übernimmt Stand und Ergebnis", () => {
  const src = n => tasks.nodes.find(x => x.name === n).parameters;
  assert.match(src("Call Existing Execution API").url, /'\/order'/); assert.match(src("Read Team Run").url, /\/order/);
  assert.doesNotMatch(src("Validate Assignment").jsCode, /noch nicht für Teamplan/);
  assert.match(schedule.nodes.find(n => n.name === "Read Running Teams").parameters.limit, /teamLimit/);
  const r = { id: 7, revision: 3, status: "running", runId: RUN, assigneeType: "team", assigneeId: "default", title: "T", createdBy: ME, completionMode: "auto", triggerType: "manualRepeat", result: "", runHistory: "[]", tags: "[]" };
  const state = order => run(tasks, "Prepare Team State", order, { "Prepare Action": { row: r }, Configuration: { taskAccess: { source: "portal" }, owner: ME, userContext: { role: "admin" } } })[0];
  const order = (status, x = {}) => ({ ok: true, order: { orderId: ORDER, status, file: { packages: [{ status: "passed" }, { status: "open" }], pending: { type: "plan" } }, ...x } });
  const open = state(order("running")); assert.equal(open.route, "respond"); assert.deepEqual(open.body.sprint, { orderId: ORDER, status: "running", planning: false, pending: "plan", done: 1, total: 2 });
  const done = state(order("done", { result: "Fertig" })); assert.equal(done.row.status, "open"); assert.equal(JSON.parse(done.row.runHistory)[0].resultPreview, "Fertig");
  assert.equal(state(order("cancelled")).row.status, "waiting"); assert.equal(state({ ok: false, error: "x" }).status, 409);
  const out = a => run(tasks, "Prepare Outcome", a, { "Prepare Launch": { kind: "team", row: r } })[0].row;
  assert.equal(out(order("running")).status, "running"); assert.match(out({ ok: false, error: "Kein Team" }).result, /Kein Team/); assert.equal(out({ ok: false, error: "x" }).status, "waiting"); assert.equal(out({ message: "Error" }).status, "uncertain");
});

test("Endergebnis: Pakete, auf denen nichts mehr aufbaut", () => {
  const f = approved(); f.status = "done"; f.packages = f.packages.map(p => ({ ...p, status: "passed", result: { summary: "", content: "Ergebnis " + p.id } }));
  assert.equal(act(f, { action: "get", orderId: ORDER }).body.order.result, "Ergebnis P2");
});

test("Kosten: Planung, KI-Mitarbeiter und Prüfung zählen sofort ins Budget, Unbestimmbares bleibt sichtbar", () => {
  const f = approved(), c = cfg(); assert.deepEqual(f.usage, { runs: 1, costUsd: CALL, costUnknownRuns: 0 });
  const review = (trace, used, prices) => { const file = structuredClone(f); file.packages[0].running = { at: "2026-01-01" };
    const o = { action: "work", orderId: ORDER, packageId: "P1", file, evidence: [] }, pr = run(step, "Collect Result", {}, { "Pick Order": o, Configuration: c, "Prepare Agent Task": { problem: null }, "Call Agent": { output: "Text", executionId: "9" } })[0];
    return run(step, "Apply Review", {}, { Configuration: c, "Pick Order": o, "Collect Result": pr, "Trace Agent Cost": { summary: trace }, "Review Result": { ...used, output: [REASONING, { content: [{ text: { verdict: "pass", summary: "s", reason: "r" } }] }] }, "Price Review": prices })[0].file; };
  const fresh = review({ bestAvailableCostUsd: null, standardScenarioCostUsd: 0.05 }, USED, PRICES);
  assert.deepEqual(fresh.usage, { runs: 3, costUsd: 0.0642, costUnknownRuns: 0 }); assert.equal(fresh.packages[0].history[0].costUsd, 0.05); assert.equal(fresh.packages[0].status, "passed");
  assert.equal(review({ bestAvailableCostUsd: 0.02, standardScenarioCostUsd: null }, USED, PRICES).usage.costUsd, 0.0342, "bestätigter Wert geht vor");
  assert.equal(review({ bestAvailableCostUsd: null }, { ...USED, service_tier: "priority" }, PRICES).usage.costUnknownRuns, 2, "anderer Tarif wird nicht geraten");
  assert.equal(review({ bestAvailableCostUsd: 0.02 }, USED, { error: "x" }).usage.costUnknownRuns, 1);
  const spent = { ...f, usage: { runs: 3, costUsd: 10.01, costUnknownRuns: 0 } }; assert.equal(pick([row(spent)])[0].action, "limit"); assert.match(pick([row(spent)])[0].limitReason, /Kostenbudget/);
  const helpers = n => step.nodes.find(x => x.name === n).parameters.jsCode.match(/const callCost[\s\S]*?const answer.*\n/)[0]; assert.equal(helpers("Apply Plan"), helpers("Apply Review"));
  for (const n of ["Create Plan", "Review Result"]) assert.equal(step.nodes.find(x => x.name === n).parameters.simplify, false, "nur die Rohantwort enthält den Verbrauch");
});

test("Prüfer sieht Leitplanken, Hinweise und Vorarbeiten", () => {
  const f = approved(); f.guardrails = ["Höchstens 400 Wörter"]; f.rules = [{ text: "Betriebe sind erfunden" }]; f.decisions.push({ text: "Du-Form" });
  f.packages[0].status = "passed"; f.packages[0].result = { summary: "", content: "Entwurf von Alex" }; f.packages[1].hints = [{ text: "Kürzer" }]; f.packages[1].running = { at: "2026-01-01" };
  const look = id => JSON.parse(run(step, "Collect Result", {}, { "Pick Order": { action: "work", orderId: ORDER, packageId: id, file: f, evidence: [] }, Configuration: cfg(), "Prepare Agent Task": { problem: null }, "Call Agent": { output: "Fassung von Berta" } })[0].payload);
  const p = look("P2"); assert.deepEqual(p.leitplanken, ["Höchstens 400 Wörter"]); assert.deepEqual(p.hinweiseDesAuftraggebers, ["Betriebe sind erfunden", "Du-Form", "Kürzer"]);
  assert.deepEqual(p.vorarbeiten, [{ paket: "P1", titel: "T P1", von: "Alex", ergebnis: "Entwurf von Alex" }]); assert.equal(p.ergebnis, "Fassung von Berta");
  f.packages[0].running = { at: "2026-01-01" }; assert.equal("vorarbeiten" in look("P1"), false);
});

test("Execution - Trace: Szenariowert zum Standardtarif, solange der Anbieter noch keinen Tarif meldet", () => {
  const code = (n) => wf("execution-trace").nodes.find(x => x.name === n).parameters.jsCode, now = Date.now();
  const exec = { id: "1", workflowId: "w", status: "success", startedAt: new Date(now - 9000).toISOString(), stoppedAt: new Date(now - 1000).toISOString(), workflowData: { nodes: [{ name: "Modell", type: "@n8n/n8n-nodes-langchain.lmChatOpenAi", parameters: { model: "gpt-6.2-sol" } }] },
    data: { resultData: { runData: { Modell: [{ startTime: now - 8000, executionTime: 5000, executionStatus: "success", data: { ai_languageModel: [[{ json: { response: { generations: [[{ text: "x", generationInfo: { model_name: "gpt-6.2-sol" } }]] }, tokenUsage: { promptTokens: 20000, completionTokens: 1000, totalTokens: 21000 } } }]] } }] } } } };
  const nodes = { "Resolve Model Prices": { ...PRICES, pricingMeta: {} }, "Validate Trace Request": { executionId: "1", previewChars: 200, includePayloads: false, nodeName: "" }, "Read Execution Trace": exec, "Read Agent Log": {}, Configuration: { openAiUsageEnrichmentEnabled: true, usageMinAgeSeconds: 60 } };
  const $ = (n, x = nodes) => ({ isExecuted: n in x, first: () => ({ json: x[n] }) }), ask = x => new Function("$", code("Prepare OpenAI Usage Query"))(n => $(n, x))[0].json.shouldFetchUsage;
  const s = new Function("$", code("Analyze Execution Trace"))($)[0].json.summary;
  assert.equal(s.llmCallCount, 1); assert.equal(s.bestAvailableCostUsd, null, "kein Ist-Wert ohne bestätigten Tarif"); assert.equal(s.standardScenarioCostUsd, 0.06);
  assert.equal(ask(nodes), false, "frische Läufe warten nicht auf leere Verbrauchsdaten");
  assert.equal(ask({ ...nodes, "Read Execution Trace": { ...exec, stoppedAt: new Date(now - 120000).toISOString() } }), true);
});

test("Verbrauchslimit: Planung und neue Pakete pausieren, begonnene Arbeit wird abgeschlossen", () => {
  const planning = JSON.parse(build(request(startBody())).row.file), work = approved(), block = { [ME]: { scope: "person", resetsAt: "2026-12-30T00:00:00Z" } };
  assert.equal(pick([row(planning)])[0].action, "plan"); assert.deepEqual(pick([row(planning)], {}, block), []);
  assert.equal(pick([row(work)])[0].action, "work"); assert.deepEqual(pick([row(work)], {}, block), []);
  assert.equal(pick([row(work)], {}, { ["portal:" + "b".repeat(40)]: block[ME] })[0].action, "work", "fremdes Limit sperrt nicht");
  const broken = structuredClone(work); broken.packages[0].running = { at: "2026-12-23T00:00:00Z" };
  assert.equal(pick([row(broken)], {}, block)[0].action, "interrupted");
  // Ein pausierter Sprint hält Sprints anderer Auftraggeber nicht auf.
  const other = structuredClone(work); other.authorization.personId = "portal:" + "b".repeat(40);
  assert.equal(pick([row(work), row(other, { orderId: "OTHER", updatedAt: "2" })], {}, block)[0].orderId, "OTHER");
});
test("Planung und Prüfung buchen ihren Verbrauch auf den Auftraggeber", () => {
  const file = approved(), booked = run(step, "Collect Review Usage", {}, { "Pick Order": { file }, "Review Result": USED });
  assert.equal(booked.length, 1);
  const c = JSON.parse(booked[0].call); assert.deepEqual([c.id, c.personId, c.model, c.tokens], ["1:review", ME, "gpt-6.2-sol", 2500]);
  assert.deepEqual(run(step, "Collect Review Usage", {}, { "Pick Order": { file } }), [], "Testlauf ohne Modell bucht nichts");
});
