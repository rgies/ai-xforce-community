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
const PLAN = { approach: "plan", approachReason: "Ablauf steht fest.", goal: "Ziel", criteria: ["Leser kann es direkt nutzen"], guardrails: [], packages: [P("P1"), P("P2", { assignee: "Berta", dependsOn: ["P1"] })] };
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
  assert.equal(build(request(startBody({ authorization: user })), [], TEAM.slice(0, 2)).status, 200, "Runtime-Mitarbeiter auch für Benutzer mit Teamfreigabe");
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
  const user = agent({ ...f, authorization: { ...AUTH, role: "user", teamIds: ["default"] } }); assert.deepEqual([user.problem, JSON.parse(user.userContext).role, JSON.parse(user.userContext).taskTeamIds], [null, "user", ["default"]]);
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
  const open = state(order("running")); assert.equal(open.route, "respond"); assert.deepEqual(open.body.sprint, { orderId: ORDER, status: "running", planning: false, pending: "plan", done: 1, total: 2, approach: "plan" });
  const agile = order("running"); Object.assign(agile.order.file, { approach: "agile", criteria: [{ state: "met" }, { state: "partial" }, { state: "waived" }] });
  assert.deepEqual([state(agile).body.sprint.done, state(agile).body.sprint.total, state(agile).body.sprint.approach], [2, 3, "agile"], "agil zählt der Stand am Ziel");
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
  const helpers = n => step.nodes.find(x => x.name === n).parameters.jsCode.match(/const callCost[\s\S]*?const answer.*\n/)[0]; assert.equal(helpers("Apply Plan"), helpers("Apply Review")); assert.equal(helpers("Apply Plan"), helpers("Apply Assessment"));
  for (const n of ["Create Plan", "Review Result", "Assess Progress", "Final Check"]) assert.equal(step.nodes.find(x => x.name === n).parameters.simplify, false, "nur die Rohantwort enthält den Verbrauch");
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
  for (const [node, id] of [["Assess Progress", "1:assess"], ["Compare Versions", "1:compare"], ["Final Check", "1:final"]]) assert.equal(JSON.parse(run(step, "Collect Review Usage", {}, { "Pick Order": { file }, [node]: USED })[0].call).id, id, "auch das agile Vorgehen zählt ins Limit");
  for (const n of ["Apply Plan", "Apply Review", "Apply Assessment"]) assert.ok(step.connections[n].main[0].some(x => x.node === "Collect Review Usage"), n);
});

// ---------- Agiles Vorgehen ----------
const AGILE = { approach: "agile", approachReason: "Der Weg ist offen.", goal: "Leitfaden", criteria: ["Beispiele sofort ausprobierbar", "Höchstens 400 Wörter", "Prüfschritt je Beispiel"], guardrails: [], results: [{ id: "E1", title: "Leitfaden" }], packages: [P("P1", { assignee: "Rudi", kind: "result", target: "E1" })] };
const answered = x => ({ ...USED, output: [REASONING, { content: [{ text: x }] }] });
const freshFile = () => JSON.parse(build(request(startBody())).row.file);
const agileFile = () => saved(act(plan(freshFile(), AGILE).file, { action: "reply", orderId: ORDER, actor, decision: "approve" }));
const K = (...states) => states.map((state, i) => ({ id: "K" + (i + 1), state, evidence: state === "open" ? "" : "Beleg " + (i + 1) }));
const STEP = { title: "Aufträge ergänzen", description: "Je Beispiel einen fertigen Auftrag an die KI", acceptance: "Drei Aufträge", assignee: "Rudi", dependsOn: ["P1"], kind: "result", target: "E1" };
const CHALLENGE = { kind: "challenge", title: "Ansatz angreifen", description: "Was ist austauschbar?", acceptance: "Höchstens drei Punkte", assignee: "Berta", dependsOn: ["P1"] };
/** Blindvergleich: Urteil über die gültige Fassung, unabhängig davon, ob sie als A oder B gezeigt wird. */
const judge = (...verdicts) => prep => ({ comparisons: prep.pairs.map((p, i) => ({ id: p.id, better: verdicts[i] === "equal" ? "equal" : (p.A === older(p)) === (verdicts[i] === "worse") ? "A" : "B", why: "Grund " + p.id })) });
const older = p => Number(p.A.slice(1)) < Number(p.B.slice(1)) ? p.A : p.B;
/** Ein Agentenlauf: Das Ergebnis liegt vor, ohne Paketprüfung. */
function worked(file, text = "Fassung") {
  const [o] = pick([row(file)]); assert.equal(o.action, "work"); const c = cfg(), f = JSON.parse(o.fileJson);
  const pr = run(step, "Collect Result", {}, { "Pick Order": { ...o, file: f }, Configuration: c, "Prepare Agent Task": { problem: null }, "Call Agent": { output: text, executionId: "9" } })[0];
  assert.equal(pr.mode, "accept");
  return run(step, "Apply Review", {}, { Configuration: c, "Pick Order": { ...o, file: f }, "Collect Result": pr, "Trace Agent Cost": { summary: { standardScenarioCostUsd: 0.05 } } })[0].file;
}
function assess(file, answer, people = TEAM, classes = [{ classKey: "fast", modelId: "klein" }]) {
  const [o] = pick([row(file)]), c = cfg(); assert.ok(["assess", "compare", "final"].includes(o.action), o.action);
  const prep = run(step, "Prepare Plan", {}, { "Pick Order": o, Configuration: c, "Read Plan Personnel": people, "Read Plan Team": { id: 1, name: "Team" }, "Resolve Model Classes": classes })[0];
  const node = { final: "Final Check", compare: "Compare Versions", assess: "Assess Progress" }[o.action];
  if (typeof answer === "function") answer = answer(prep);
  return { action: o.action, prep, payload: JSON.parse(prep.payload), ...run(step, "Apply Assessment", {}, { "Pick Order": o, Configuration: c, "Prepare Plan": prep, [node]: answered(answer), "Price Assessment": PRICES })[0] };
}
const E = (...steps) => steps.map((step, i) => ({ id: "E" + (i + 1), step }));
const go = (states, x = {}) => ({ results: E("P1"), criteria: K(...states), learned: "L", why: "W", decision: "work", step: STEP, ...x });

test("Agil: Freigabe von Ziel, Kriterien und Budget; geplant ist nur der erste Schritt", () => {
  const p = plan(freshFile(), AGILE).file;
  assert.equal(p.approach, "agile"); assert.match(p.pending.text, /agil, 1 Ergebnis und 3 Erfolgskriterien, höchstens 21 Läufe und 1 US\$/); assert.deepEqual(p.criteria[0], { id: "K1", text: AGILE.criteria[0], state: "open", evidence: "" });
  for (const bad of [{ packages: PLAN.packages }, { criteria: [] }, { approach: undefined }, { results: [] }, { results: [{ id: "E2", title: "x" }] }, { packages: [P("P1")] }]) assert.equal(plan(freshFile(), { ...AGILE, ...bad }).file.pending, null, "unbrauchbare Planung wird wiederholt");
  assert.equal(plan(freshFile(), PLAN).file.limits.maxCostUsd, 1); assert.equal(plan(freshFile(), { ...PLAN, packages: ["P1", "P2", "P3", "P4", "P5", "P6"].map(id => P(id)) }).file.limits.maxCostUsd, 1.5);
  assert.equal(plan(JSON.parse(build(request(startBody({ limits: { maxCostUsd: 3 } }))).row.file), AGILE).file.limits.maxCostUsd, 3, "eigene Vorgabe bleibt");
});

test("Umschalten der Vorgehensweise plant neu und gilt auch für weitere Änderungswünsche", () => {
  const p = plan(freshFile(), AGILE).file, reply = x => ({ action: "reply", orderId: ORDER, actor, ...x });
  assert.match(request(reply({ decision: "approve", approach: "plan" })).error, /Vorgehensweise/); assert.match(request(reply({ decision: "revise" })).error, /Text fehlt/);
  const f = saved(act(p, reply({ decision: "revise", approach: "plan" }))); assert.equal(f.planning.approach, "plan"); assert.deepEqual(f.planning.notes, []);
  assert.equal(JSON.parse(plan(structuredClone(f), PLAN).prep.payload).vorgehensweise, "plan");
  assert.match(plan(structuredClone(f), AGILE).file.planning.error, /nicht übernommen/);
  const q = plan(f, PLAN).file; assert.equal(q.approach, "plan"); assert.equal(q.packages.length, 2); assert.equal(q.limits.maxRuns, 12, "Budget passt zur neuen Vorgehensweise");
  assert.equal(saved(act(q, reply({ decision: "revise", text: "kürzer" }))).planning.approach, "plan");
});

test("Agile Schleife: messen, Gegenprüfung, Blindvergleich, unabhängige Endprüfung", () => {
  let f = worked(agileFile(), "Leitfaden Version eins"); assert.equal(f.packages[0].status, "passed"); assert.equal(f.packages[0].assessed, false);
  let a = assess(f, go(["met", "met", "met"], { decision: "finish" })); assert.match(a.file.assessing.error, /ohne Gegenprüfung/, "erfüllte Kriterien allein genügen nicht");
  assert.equal(a.payload.gegenpruefung, "fehlt noch"); assert.equal(a.payload.neueSchritte[0].inhalt, "Leitfaden Version eins"); assert.equal(a.payload.neueSchritte[0].woerter, 3);
  assert.match(assess(structuredClone(f), go(["met", "met", "met"], { step: { ...CHALLENGE, assignee: "Rudi" } })).file.assessing.error, /anderen Bearbeiter/);
  f = assess(a.file, go(["met", "met", "met"], { step: CHALLENGE })).file; assert.deepEqual([f.packages[1].kind, f.packages[1].assignee, f.results[0].step], ["challenge", "Berta", "P1"]);
  const task = id => run(step, "Prepare Agent Task", {}, { "Pick Order": { orderId: ORDER, packageId: id, file: f, test: false }, Configuration: cfg(), "Read Personnel": TEAM })[0].chatInput;
  assert.match(task("P2"), /Greife den Ansatz an/); assert.match(task("P2"), /Leitfaden Version eins/); assert.doesNotMatch(task("P1"), /Greife den Ansatz an/);
  f = worked(f, "Könnte jeder schreiben"); a = assess(f, go(["met", "met", "met"], { raise: "Zeigt je Beispiel die gesparte Zeit", step: STEP })); f = a.file;
  assert.equal(a.payload.gegenpruefung, "liegt vor"); assert.deepEqual(f.criteria.at(-1), { id: "K4", text: "Zeigt je Beispiel die gesparte Zeit", state: "open", evidence: "" }); assert.equal(f.stall, 0); assert.equal(f.packages.at(-1).id, "P3");
  f = worked(f, "Leitfaden Version zwei"); a = assess(f, go(["met", "met", "met", "met"], { results: E("P3") })); f = a.file;
  assert.equal(f.phase, "compare"); assert.equal(f.packages.length, 3); assert.equal(a.payload.ergebnisse[0].gueltigeFassung.inhalt, "Leitfaden Version eins"); assert.match(a.payload.fruehereSchritte[0].inhalt, /Könnte jeder/);
  a = assess(f, judge("better")); f = a.file; assert.equal(a.action, "compare"); assert.deepEqual([a.payload.vergleiche[0].A, a.payload.vergleiche[0].B].sort(), ["Leitfaden Version eins", "Leitfaden Version zwei"]);
  assert.doesNotMatch(JSON.stringify(a.payload), /Rudi|P1|P3|verlauf|Beleg/, "Der Vergleich ist blind"); assert.equal(f.comparison.pass, true); assert.equal(f.phase, "final");
  a = assess(f, { criteria: K("met", "met", "met", "met"), verdict: "pass", reason: "gut" });
  assert.equal(a.action, "final"); assert.deepEqual(a.payload.erfolgskriterien[0], { id: "K1", text: AGILE.criteria[0] }); assert.doesNotMatch(JSON.stringify(a.payload), /Beleg|verlauf|"L"/, "Endprüfung kennt die Einschätzung der Leitung nicht");
  assert.equal(a.status, "done"); assert.equal(act({ ...a.file, status: "done" }, { action: "get", orderId: ORDER }).body.order.result, "Leitfaden Version zwei");
});

test("Erkenntnisse: eine neue ersetzt überholte für alle weiteren Schritte, die Akte behält sie", () => {
  const turn = (f, learned, x = {}) => assess(worked(f), go(["met", "partial", "met"], { learned, step: { kind: "insight", title: "Recherche", description: "d", acceptance: "a", assignee: "Alex", dependsOn: [] }, ...x }));
  const task = f => run(step, "Prepare Agent Task", {}, { "Pick Order": { orderId: ORDER, packageId: f.packages.at(-1).id, file: f, test: false }, Configuration: cfg(), "Read Personnel": TEAM })[0].chatInput;
  const seen = f => assess(worked(structuredClone(f)), go(["met", "partial", "met"])).payload.erkenntnisse;
  let f = turn(agileFile(), "Zielgruppe sind Konzerne").file; f = turn(f, "Preis zählt nicht").file;
  assert.deepEqual(seen(f), [{ runde: 1, text: "Zielgruppe sind Konzerne" }, { runde: 2, text: "Preis zählt nicht" }]);
  const empty = turn(structuredClone(f), " ", { replaces: [1, 2] }).file; assert.equal(empty.rounds.some(r => r.replacedBy), false, "ohne neue Erkenntnis fällt nichts weg");
  const odd = turn(structuredClone(f), "neu", { replaces: [9, "1", null] }).file; assert.equal(odd.rounds.some(r => r.replacedBy), false, "unbekannte Runden schaden nicht");
  f = turn(f, "Zielgruppe sind Handwerker", { replaces: [1, 3] }).file;
  assert.deepEqual(f.rounds.map(r => [r.learned, r.replacedBy ?? null]), [["Zielgruppe sind Konzerne", 3], ["Preis zählt nicht", null], ["Zielgruppe sind Handwerker", null]]);
  assert.doesNotMatch(task(f), /Konzerne/); assert.match(task(f), /Preis zählt nicht/); assert.match(task(f), /Handwerker/);
  assert.deepEqual(seen(f).map(x => x.runde), [2, 3]);
  const many = { ...f, rounds: Array.from({ length: 14 }, (_, i) => ({ round: i + 1, learned: "Punkt " + (i + 1) + ".", ...(i > 1 && i < 6 ? { replacedBy: 7 } : {}) })) };
  assert.match(task(many), /Punkt 1\./, "gültige frühe Erkenntnisse bleiben sichtbar"); assert.doesNotMatch(task(many), /Punkt 4\./);
});

/** Stand nach Fassung eins, Gegenprüfung und Fassung zwei; alle Kriterien erfüllt. */
function revised() {
  let f = assess(worked(agileFile(), "eins"), go(["met", "partial", "met"], { step: CHALLENGE })).file;
  f = assess(worked(f, "Kritik"), go(["met", "partial", "met"], { step: { ...STEP, dependsOn: ["P1", "P2"] } })).file;
  return assess(worked(f, "zwei"), go(["met", "met", "met"], { results: E("P3") })).file;
}
test("Blindvergleich: ohne klaren Gewinn geht es mit neuem Ansatz weiter, erst ein besseres Ergebnis kommt zur Endprüfung", () => {
  for (const [verdict, text] of [["worse", /die erste Fassung überzeugt mehr \(P1\)\. Grund E1/], ["equal", /kein klarer Unterschied/]]) for (let i = 0; i < 6; i++) {
    const f = assess(revised(), judge(verdict)).file; assert.equal(f.phase, undefined); assert.equal(f.comparison.pass, false); assert.match(f.finalCheck.reason, text);
    const again = assess(structuredClone(f), go(["met", "met", "met"], { results: E("P3"), decision: "finish" })); assert.match(again.payload.endpruefung.befund, text); assert.match(again.file.assessing.error, /ohne neue Fassung/);
    assert.equal(assess(f, go(["met", "met", "met"], { results: E("P3"), step: { ...STEP, dependsOn: ["P1"] } })).file.packages.at(-1).id, "P4");
  }
  const bad = assess(revised(), { comparisons: [] }).file; assert.match(bad.assessing.error, /Vergleich unvollständig/); assert.equal(pick([row(bad)])[0].action, "compare");
  let g = assess(worked(agileFile(), "eins"), go(["met", "met", "met"], { step: CHALLENGE })).file; g = assess(worked(g, "hält stand"), go(["met", "met", "met"], { decision: "finish" })).file;
  assert.equal(g.phase, "final", "ohne Überarbeitung gibt es nichts zu vergleichen");
});

test("Mehrere Ergebnisse: jedes hat seine gültige Fassung, alle gehören zur Lieferung", () => {
  const big = { ...AGILE, results: [{ id: "E1", title: "Strategie" }, { id: "E2", title: "Mailfolge" }], packages: [P("P1", { assignee: "Rudi", kind: "insight" })] };
  const p = plan(freshFile(), big).file; assert.deepEqual([p.limits.maxRuns, p.limits.maxCostUsd], [27, 1.5]); assert.match(p.pending.text, /2 Ergebnisse/);
  let f = saved(act(p, { action: "reply", orderId: ORDER, actor, decision: "approve" })); assert.deepEqual(f.approvedPlan.results, big.results); assert.equal(f.approvedPlan.packages[0].kind, "insight");
  f = assess(worked(f, "Zielgruppe ist anders"), go(["open", "open", "open"], { results: E(null, null) })).file; assert.equal(f.stall, 1);
  assert.match(assess(worked(structuredClone(f), "S1"), go(["met", "open", "open"], { results: E("P2", "P2") })).file.assessing.error, /gehört zu einem anderen Ergebnis/);
  f = assess(worked(f, "Strategie eins"), go(["met", "met", "open"], { results: E("P2", null), step: { ...CHALLENGE, dependsOn: ["P2"] } })).file; assert.equal(f.stall, 0);
  f = assess(worked(f, "Kritik"), go(["met", "met", "open"], { results: E("P2", null), step: { ...STEP, target: "E2", assignee: "Alex", dependsOn: ["P2"] } })).file;
  const m = assess(worked(f, "Mail eins"), go(["met", "partial", "partial"], { results: E("P2", "P4"), step: { ...STEP, dependsOn: ["P2", "P4"] } })).file;
  assert.deepEqual(m.results.map(r => r.step), ["P2", "P4"], "ein neues Ergebnis bleibt, auch wenn es einen Widerspruch aufdeckt"); assert.equal(m.criteria[1].state, "partial"); assert.equal(m.stall, 0);
  assert.match(assess(worked(structuredClone(f), "Mail eins"), go(["met", "met", "met"], { results: E("P2", null), decision: "finish" })).file.assessing.error, /Ergebnisse offen/);
  const d = assess(worked(m, "Strategie zwei"), go(["met", "met", "met"], { results: E("P5", "P4") })).file; assert.equal(d.phase, "compare");
  const c = assess(d, judge("better")); assert.equal(c.payload.vergleiche.length, 1, "nur überarbeitete Ergebnisse"); assert.equal(c.file.phase, "final");
  const e = assess(c.file, { criteria: K("met", "met", "met"), verdict: "pass", reason: "" }); assert.deepEqual(e.payload.endergebnisse.map(x => [x.titel, x.inhalt]), [["Strategie", "Strategie zwei"], ["Mailfolge", "Mail eins"]]);
  assert.equal(act({ ...e.file, status: "done" }, { action: "get", orderId: ORDER }).body.order.result, "## Strategie\n\nStrategie zwei\n\n## Mailfolge\n\nMail eins");
});

test("Ein KI-Mitarbeiter reicht: Die Leitung rät vom Team ab, der Auftraggeber kann umschalten", () => {
  const solo = { ...AGILE, approach: "single", packages: [P("P1", { assignee: "Rudi" })] }, p = plan(freshFile(), solo).file;
  assert.equal(p.approach, "single"); assert.equal(p.results, undefined); assert.match(p.pending.text, /reicht Rudi allein/); assert.equal(p.packages[0].kind, undefined);
  assert.equal(plan(freshFile(), { ...solo, packages: PLAN.packages }).file.pending, null); assert.equal(plan(freshFile(), { ...PLAN, packages: [P("P1")] }).file.approach, "single", "ein Plan aus einem Paket ist Einzelarbeit");
  const reply = x => act(p, { action: "reply", orderId: ORDER, actor, ...x }), f = saved(reply({ decision: "approve" })); assert.equal(pick([row(f)])[0].action, "work"); assert.equal(f.approvedPlan.approach, "single");
  assert.equal(saved(reply({ decision: "revise", approach: "agile" })).planning.approach, "agile");
  const q = saved(reply({ decision: "revise", approach: "plan" })); assert.equal(plan(q, { ...PLAN, packages: [P("P1")] }).file.approach, "plan", "die Wahl des Auftraggebers gilt");
});

test("Messung: ohne Beleg offen, kein Rückschritt, Einwand der Endprüfung gilt an derselben Fassung weiter", () => {
  const one = worked(agileFile());
  const noProof = assess(structuredClone(one), go(["met", "met", "met"], { criteria: K("met", "met", "met").map(k => ({ ...k, evidence: "" })) })).file; assert.deepEqual(noProof.criteria.map(k => k.state), ["open", "open", "open"]); assert.equal(noProof.phase, undefined);
  assert.equal(assess(structuredClone(one), go(["waived", "met", "met"])).file.criteria[0].state, "open", "nur der Auftraggeber streicht Kriterien");
  assert.equal(assess(structuredClone(one), go(["met", "met", "open"], { raise: "höher" })).file.criteria.length, 3, "die Messlatte steigt nur nach einer Gegenprüfung");
  let f = assess(one, go(["met", "partial", "met"])).file; f = worked(f, "schwächer");
  const worse = assess(f, go(["open", "partial", "met"], { results: E("P2") })).file; assert.equal(worse.results[0].step, "P1"); assert.equal(worse.criteria[0].state, "met");
  f = assess(revised(), judge("better")).file;
  f = assess(f, { criteria: K("met", "partial", "met"), verdict: "fail", reason: "520 Wörter" }).file; assert.equal(f.finalCheck.pass, false); assert.equal(f.status, "running"); assert.equal(f.phase, undefined);
  const again = assess(structuredClone(f), go(["met", "met", "met"], { results: E("P3"), decision: "finish" })); assert.match(again.payload.endpruefung.befund, /520/); assert.match(again.file.assessing.error, /ohne neue Fassung/);
  const next = assess(f, go(["met", "met", "met"], { results: E("P3"), step: { ...STEP, dependsOn: ["P3"] } })).file; assert.equal(next.criteria[1].state, "partial"); assert.equal(next.packages.at(-1).id, "P4"); assert.equal(next.stall, 0, "ohne neues Ergebnis zählt keine Runde");
});

test("Stillstand, Rückfrage und Übernahme des Stands", () => {
  const answer = (f, x) => act(f, { action: "reply", orderId: ORDER, actor, ...x });
  let f = assess(worked(agileFile(), "Stand"), go(["met", "open", "open"])).file; for (let i = 0; i < 3; i++) f = assess(worked(f), go(["met", "open", "open"])).file; assert.equal(f.pending, null);
  f = assess(worked(f), go(["met", "open", "open"])).file; assert.equal(f.pending.kind, "stalled"); assert.match(f.pending.text, /4 Runden ohne Fortschritt: 1 von 3 Kriterien[\s\S]*Vorschlag der Auftragsleitung: Aufträge ergänzen \(Rudi\)/); assert.deepEqual(pick([row(f)]), []);
  const on = saved(answer(f, { decision: "answer", text: "K2 entfällt" })); assert.equal(on.stall, 0); assert.equal(on.pending, null);
  const w = assess(on, go(["met", "waived", "open"])); assert.deepEqual(w.payload.hinweiseDesAuftraggebers, ["K2 entfällt"]); assert.equal(w.file.criteria[1].state, "waived");
  const done = answer(f, { decision: "accept" }); assert.equal(done.status, 200); assert.equal(done.row.status, "done"); assert.equal(done.body.order.result, "Stand");
  assert.equal(answer(plan(freshFile(), AGILE).file, { decision: "accept" }).status, 409);
  const ask = assess(worked(agileFile()), go(["open", "open", "open"], { results: E(null), decision: "ask", question: "Für welche Branche?" })).file; assert.equal(ask.pending.kind, "lead"); assert.equal(answer(ask, { decision: "accept" }).status, 409, "ohne Fassung nichts zu übernehmen");
  const limit = { ...f, pending: { type: "limit", packageId: null, text: "x", at: "" }, status: "stopped" }; assert.equal(answer(limit, { decision: "accept" }).row.status, "done");
});

test("Ältere agile Akte mit nur einer besten Fassung läuft weiter", () => {
  const f = assess(worked(agileFile(), "alt"), go(["met", "open", "open"])).file; f.best = f.results[0].step; delete f.results; for (const p of f.packages) { delete p.kind; delete p.target; }
  const [o] = pick([row(f)]); assert.deepEqual(o.file.results, [{ id: "E1", title: "Newsletter", step: "P1" }]); assert.equal(o.file.packages[1].target, "E1");
  assert.equal(act({ ...f, status: "done" }, { action: "get", orderId: ORDER }).body.order.result, "alt");
});

test("Verbrauchslimit agil: Das fertige Ergebnis wird noch ausgewertet, der nächste Schritt wartet", () => {
  const block = { [ME]: { scope: "person", resetsAt: "2026-12-30T00:00:00Z" } }, f = worked(agileFile());
  assert.equal(pick([row(f)], {}, block)[0].action, "assess"); assert.deepEqual(pick([row(assess(f, go(["met", "open", "open"])).file)], {}, block), []);
});

test("Unbrauchbares Lagebild wird einmal wiederholt, dann entscheidet der Auftraggeber", () => {
  const f = worked(agileFile());
  for (const bad of ["kein json", go(["met", "met"]), go(["met", "open", "open"], { decision: "finish" }), go(["open", "open", "open"], { step: { ...STEP, assignee: "Fremd" } }), go(["open", "open", "open"], { step: { ...STEP, dependsOn: ["P9"] } }), go(["open", "open", "open"], { results: E("P7") }), go(["open", "open", "open"], { results: [] }), go(["open", "open", "open"], { step: { ...STEP, kind: "x" } }), go(["open", "open", "open"], { step: { ...STEP, target: "E2" } })]) {
    const one = assess(structuredClone(f), bad).file; assert.equal(one.pending, null); assert.equal(one.packages.length, 1); assert.equal(one.packages[0].assessed, false);
    const two = assess(one, bad); assert.ok(two.payload.fehlerImLetztenVersuch); assert.equal(two.file.pending.kind, "assess");
  }
});

test("Besetzung: Die Leitung sieht die Leistungsstufe; eigene Workflows ohne Modell gelten als stark", () => {
  const people = [{ ...TEAM[0], modelId: "klein" }, { ...TEAM[1], modelId: "gross" }, TEAM[2]];
  const p = assess(worked(agileFile()), go(["open", "open", "open"]), people).payload; assert.deepEqual(p.teammitglieder.map(m => [m.name, m.leistungsstufe]), [["Alex", "einfach"], ["Berta", "stark"], ["Rudi", "stark"]]);
  const dna = assess(worked(agileFile()), go(["open", "open", "open"]), [{ ...TEAM[2], dna: JSON.stringify({ team: { primary: "Erfinder", secondary: "Beobachter" } }), skills: '["Kampagnen"]' }]).payload.teammitglieder[0]; assert.deepEqual([dna.teamrolle, dna.zweitrolle, dna.faehigkeiten, dna.weitereWerkzeugeMoeglich], ["Erfinder", "Beobachter", ["Kampagnen"], true]);
  for (const n of ["Create Plan", "Assess Progress"]) assert.match(step.nodes.find(x => x.name === n).parameters.responses.values[0].content, /mindestens die Stufe des Autors/);
  assert.match(wf("agent-tools").nodes.find(n => n.name === "Task_Create").parameters.description, /keine KI-Mitarbeiter, die der Benutzer nicht selbst genannt hat/);
});

test("Wiederkehrender agiler Auftrag: Freigabe gilt weiter, Kriterien beginnen offen; Übersicht zählt Kriterien", () => {
  const f = agileFile(), earlier = [{ id: 1, orderId: ORDER, file: JSON.stringify({ ...f, criteria: K("met", "met", "met") }) }];
  const g = JSON.parse(build(request(startBody({ runId: "22345678-1234-4123-8123-123456789abc" })), earlier).row.file);
  assert.equal(g.approach, "agile"); assert.equal(g.planning, null); assert.equal(g.limits.maxCostUsd, 1); assert.deepEqual(g.criteria.map(k => k.state), ["open", "open", "open"]); assert.equal(pick([row(g)])[0].action, "work");
  const old = structuredClone(f); delete old.approvedPlan.maxCostUsd; delete old.approvedPlan.approach; assert.equal(JSON.parse(build(request(startBody({ runId: "22345678-1234-4123-8123-123456789abc" })), [{ id: 1, orderId: ORDER, file: JSON.stringify(old) }]).row.file).limits.maxCostUsd, 10, "ältere Freigaben behalten ihr Budget");
  const list = run(api, "Build List", [row({ ...f, criteria: K("met", "open", "waived") })], { Configuration: request({ action: "list", viewer: { personId: ME, role: "admin", teamIds: [] } }) })[0].body.rows[0]; assert.deepEqual([list.approach, list.progress], ["agile", { done: 2, total: 3 }]);
  const re = saved(act(assess(worked(f), go(["met", "open", "open"])).file, { action: "package", orderId: ORDER, actor, packageId: "P1", op: "restart" })); assert.equal(re.results[0].step, null); assert.equal(re.criteria[0].state, "open"); assert.deepEqual(g.results, [{ id: "E1", title: "Leitfaden", step: null }]);
});

// ---------- Gegenprüfung des Plans ----------
const CLASSES = m => [{ classKey: "reasoning", modelId: "gpt-6.2-sol" }, ...(m ? [{ classKey: "challenge", modelId: m }] : [])];
const readChallenge = (raw, model) => run(step, "Read Challenge", raw, { "Resolve Model Classes": CLASSES(model) })[0];
const checkPlan = (file, answer) => {
  const o = { orderId: ORDER, file, test: false }, c = cfg();
  const prep = run(step, "Prepare Plan", {}, { "Pick Order": o, Configuration: c, "Read Plan Personnel": TEAM, "Read Plan Team": { id: 1, name: "Team", mission: "M" } })[0];
  return { prep, ...run(step, "Apply Plan", {}, { "Pick Order": o, Configuration: c, "Prepare Plan": prep, "Read Challenge": readChallenge({ ...USED, output: [REASONING, { content: [{ text: answer }] }] }), "Price Plan": PRICES })[0] };
};
const fresh = x => JSON.parse(build(request(startBody(x))).row.file);
const NEEDED = { ...PLAN, planCheck: { needed: true, reason: "Zwei Pakete müssen zusammenpassen." } };

test("Gegenprüfung: Einstellung am Auftrag, Automatisch folgt der Auftragsleitung", () => {
  assert.match(request(startBody({ planCheck: "immer" })).error, /Gegenprüfung/);
  assert.equal(fresh().planCheck.mode, "auto"); assert.equal(fresh({ planCheck: "off" }).planCheck.mode, "off");
  const no = plan(fresh(), { ...PLAN, planCheck: { needed: false, reason: "Überschaubar." } }).file;
  assert.equal(no.pending.type, "plan"); assert.deepEqual(no.planCheck, { mode: "auto", reason: "Überschaubar." });
  assert.equal(plan(fresh(), PLAN).file.pending.type, "plan", "ohne Angabe der Leitung wird nicht geprüft");
  assert.equal(plan(fresh({ planCheck: "off" }), NEEDED).file.pending.type, "plan");
  for (const f of [plan(fresh(), NEEDED).file, plan(fresh({ planCheck: "on" }), PLAN).file]) {
    assert.equal(f.pending, null); assert.equal(f.planning.check, true);
    assert.equal(pick([row(f)])[0].action, "plan");
  }
});

test("Gegenprüfung: Mängel gehen einmal zurück, offene Punkte an den Auftraggeber, danach Freigabe", () => {
  const first = plan(fresh(), NEEDED).file, runs = first.usage.runs;
  const c = checkPlan(structuredClone(first), { fix: ["P1 und P2 bauen dasselbe Formular."], ask: ["Wann ist der Termin?"] });
  assert.equal(c.prep.route, "check");
  const seen = JSON.parse(c.prep.payload);
  assert.equal(seen.plan.packages.length, 2); assert.ok(seen.briefing.startsWith("Januar"));
  assert.equal(c.prep.payload.includes("Ablauf steht fest."), false, "Begründung der Leitung bleibt verborgen");
  assert.equal(c.file.pending, null); assert.equal(c.file.planning.check, undefined); assert.equal(c.file.usage.runs, runs + 1);
  assert.ok(Math.abs(c.file.usage.costUsd - 2 * CALL) < 1e-9);
  const again = plan(structuredClone(c.file), { ...NEEDED, goal: "Ziel 2" });
  assert.deepEqual(JSON.parse(again.prep.payload).aenderungswuensche, ["P1 und P2 bauen dasselbe Formular."]);
  assert.equal(again.file.pending.type, "plan", "keine zweite Prüfung"); assert.equal(again.file.goal, "Ziel 2");
  assert.deepEqual(again.file.planCheck.open, ["Wann ist der Termin?"]); assert.equal(again.file.planCheck.reason, "Zwei Pakete müssen zusammenpassen.");
  const clean = checkPlan(structuredClone(first), { fix: [], ask: [] }).file;
  assert.equal(clean.pending.type, "plan"); assert.match(clean.pending.text, /^Plan prüfen: 2 Arbeitspakete/); assert.equal(clean.planCheck.done, true);
  const broken = checkPlan(structuredClone(first), "kein JSON").file;
  assert.equal(broken.pending.type, "plan", "ein Ausfall der Prüfung hält den Plan nicht auf"); assert.equal(broken.planCheck.failed, true);
});

test("Gegenprüfung: aus der Planfreigabe anfordern, neue Vorgehensweise entscheidet neu, Freigabe merkt sich die Prüfung", () => {
  const file = plan(fresh(), PLAN).file, reply = x => ({ action: "reply", orderId: ORDER, actor, ...x });
  assert.match(request(reply({ decision: "approve", planCheck: true })).error, /Gegenprüfung/);
  assert.match(request(reply({ decision: "revise", planCheck: true, text: "kürzer" })).error, /Gegenprüfung/);
  const asked = saved(act(structuredClone(file), reply({ decision: "revise", planCheck: true })));
  assert.equal(asked.pending, null); assert.equal(asked.planning.check, true); assert.equal(asked.packages.length, 2);
  const done = checkPlan(asked, { fix: [], ask: ["Ein Angebot oder zwei?"] }).file;
  assert.equal(done.pending.type, "plan");
  const revised = saved(act(structuredClone(done), reply({ decision: "revise", text: "Zwei Angebote." })));
  assert.equal(revised.planCheck.done, true); assert.deepEqual(revised.planCheck.open, []); assert.equal(revised.planning.check, undefined);
  assert.equal(saved(act(structuredClone(done), reply({ decision: "revise", approach: "agile" }))).planCheck.done, undefined);
  const ok = saved(act(done, reply({ decision: "approve" }))), plain = saved(act(file, reply({ decision: "approve" })));
  assert.equal(ok.approvedPlan.checked, true); assert.equal(plain.approvedPlan.checked, false);
  const next = (f, planCheck) => JSON.parse(build(request(startBody({ runId: "22345678-1234-4123-8123-123456789abc", planCheck })), [row(f)]).row.file).planning;
  assert.equal(next(ok, "on"), null); assert.equal(next(plain, "auto"), null); assert.equal(next(plain, "on").open, true, "An verlangt einen geprüften Plan");
});

test("Gegenprüfung: Verdrahtung, Verbrauch und Weg vom Auftrag zum Sprint", () => {
  const rules = step.nodes.find(n => n.name === "Route Planning").parameters.rules.values.map(r => r.outputKey), to = step.connections["Route Planning"].main.map(x => x[0].node);
  assert.deepEqual(rules, ["plan", "assess", "final", "compare", "check"]);
  assert.deepEqual(to, ["Create Plan", "Assess Progress", "Final Check", "Compare Versions", "Route Challenge Model", "Apply Plan"]);
  const calls = step.connections["Route Challenge Model"].main.map(x => x[0].node);
  assert.deepEqual(calls, ["Challenge Plan Anthropic", "Challenge Plan Gemini", "Challenge Plan"]);
  for (const n of calls) assert.equal(step.connections[n].main[0][0].node, "Read Challenge");
  assert.equal(step.connections["Read Challenge"].main[0][0].node, "Price Plan");
  const booked = run(step, "Collect Review Usage", {}, { "Pick Order": { file: { authorization: AUTH } }, "Read Challenge": USED });
  assert.equal(JSON.parse(booked[0].call).agentName, "Team-Sprint Gegenprüfung");
  assert.match(tasks.nodes.find(n => n.name === "Prepare Launch").parameters.jsCode, /planCheck:readWork\(r\)\.planCheck/);
});

test("Gegenprüfung: Antworten von OpenAI, Claude und Gemini kommen in einer Form an, Ausfälle bleiben erkennbar", () => {
  const body = '{"fix":[],"ask":["Wann?"]}', textOf = r => r.output[0].content[0].text;
  const claude = readChallenge({ model: "claude-sonnet-5-6", content: [{ type: "thinking", thinking: "x" }, { type: "text", text: "```json\n" + body + "\n```" }], usage: { input_tokens: 900, cache_read_input_tokens: 100, output_tokens: 50, service_tier: "standard" } }, "claude-sonnet-5-6");
  assert.equal(textOf(claude), body); assert.equal(claude.model, "claude-sonnet-5-6"); assert.equal(claude.usage.input_tokens, 1000); assert.equal(claude.usage.input_tokens_details.cached_tokens, 100); assert.equal(claude.service_tier, "standard");
  const gemini = readChallenge({ modelVersion: "models/gemini-3.8-flash", candidates: [{ content: { parts: [{ text: "Gedanke", thought: true }, { text: body }] } }], usageMetadata: { promptTokenCount: 800, candidatesTokenCount: 40, thoughtsTokenCount: 60 } }, "gemini-3.8-flash");
  assert.equal(textOf(gemini), body); assert.equal(gemini.model, "gemini-3.8-flash"); assert.deepEqual(gemini.usage, { input_tokens: 800, output_tokens: 100 });
  const open = readChallenge({ ...USED, output: [REASONING, { content: [{ text: { fix: [], ask: ["Wann?"] } }] }] });
  assert.equal(textOf(open), body); assert.equal(open.chosen, "gpt-6.2-sol", "ohne Klasse gilt das Ersatzmodell");
  const first = plan(fresh(), NEEDED).file, o = { orderId: ORDER, file: first, test: false };
  const down = run(step, "Apply Plan", {}, { "Pick Order": o, Configuration: cfg(), "Prepare Plan": { route: "check", names: ["Alex"] }, "Read Challenge": readChallenge({ error: "401" }, "claude-sonnet-5-6"), "Price Plan": PRICES })[0].file;
  assert.equal(down.planCheck.failed, true); assert.equal(down.planCheck.model, "claude-sonnet-5-6"); assert.equal(down.pending.type, "plan"); assert.equal(down.usage.costUnknownRuns, 1);
});

// ---------- Prüfbare Kriterien und Übergabe ----------
const handover = (file, id, output, extra = {}) => {
  const o = { action: "work", orderId: ORDER, packageId: id, file, evidence: [], test: false }, c = cfg(); file.packages.find(p => p.id === id).running = { at: new Date().toISOString() };
  const task = run(step, "Prepare Agent Task", {}, { "Pick Order": o, Configuration: c, "Read Personnel": TEAM })[0];
  const r = run(step, "Collect Result", {}, { "Pick Order": o, Configuration: c, "Prepare Agent Task": task, "Call Agent": { output, executionId: "9" }, ...extra })[0];
  return { task, r, file: run(step, "Apply Review", {}, { Configuration: c, "Pick Order": o, "Collect Result": r, "Review Result": { output: [{ content: [{ text: '{"verdict":"pass","summary":"ok","reason":"ok"}' }] }] } })[0].file };
};
const built = () => handover(approved(), "P1", "Unterlagen von Alex").file;

test("Kriterien: Checkliste steht als Zeilen in der Akte, ein Text bleibt gültig, leere Listen nicht", () => {
  const f = plan(fresh(), { ...PLAN, packages: [P("P1", { acceptance: ["Termin steht im Text", "• Höchstens eine Seite"] }), P("P2", { assignee: "Berta" })] }).file;
  assert.equal(f.packages[0].acceptance, "- Termin steht im Text\n- Höchstens eine Seite"); assert.equal(f.packages[1].acceptance, "a");
  assert.match(plan(fresh(), { ...PLAN, packages: [P("P1", { acceptance: [] })] }).file.planning.error, /P1 unvollständig/);
});

test("Übergabe: kleine Fehler berichtigt der nächste Bearbeiter, sie stehen am Paket und nicht im Ergebnis", () => {
  const f = built(); assert.equal(f.packages[0].status, "passed");
  const { task, r, file } = handover(f, "P2", "Fertige Seite\n\n**KORREKTUREN AN VORARBEITEN**\n- P1: 5. Januar statt 6. Januar\n- P1: Name berichtigt");
  assert.deepEqual(task.returnable, ["P1"]); assert.match(task.chatInput, /Punkt für Punkt gegen ihr kriterium/); assert.match(task.chatInput, /RÜCKGABE P1:/); assert.match(task.chatInput, /"kriterium":"a"/);
  assert.equal(r.output, "Fertige Seite"); assert.match(r.payload, /korrekturenAnVorarbeiten/);
  assert.equal(file.packages[1].result.content, "Fertige Seite"); assert.deepEqual(file.packages[1].corrections, ["P1: 5. Januar statt 6. Januar", "P1: Name berichtigt"]);
  assert.equal(handover(built(), "P2", "Text\nKorrekturen an Vorarbeiten:\nkeine").file.packages[1].corrections, undefined);
  const more = "Text\n## Korrekturen an Vorarbeiten\n- x\n## Nächster Teil\nwichtig"; assert.equal(handover(built(), "P2", more).r.output, more, "nie Inhalt abschneiden");
  assert.doesNotMatch(run(step, "Prepare Agent Task", {}, { "Pick Order": { orderId: ORDER, packageId: "P1", file: approved(), test: false }, Configuration: cfg(), "Read Personnel": TEAM })[0].chatInput, /RÜCKGABE|KORREKTUREN/, "ohne Vorarbeit keine Regeln");
});

test("Übergabe: genau eine Rückgabe, danach entscheidet der Auftraggeber", () => {
  const { r, file } = handover(built(), "P2", "**RÜCKGABE P1:** Der Termin fehlt, ohne ihn ist die Seite wertlos.");
  assert.deepEqual(r.giveBack, { id: "P1", reason: "Der Termin fehlt, ohne ihn ist die Seite wertlos." });
  const [a, b] = file.packages;
  assert.equal(a.status, "open"); assert.equal(a.returned, true); assert.equal(a.attempts, 0); assert.equal(a.feedback.at(-1).by, "Berta"); assert.match(a.feedback.at(-1).text, /Termin fehlt/);
  assert.equal(b.status, "open"); assert.equal(b.attempts, 0, "kein Fehlversuch"); assert.equal(b.history.at(-1).verdict, "return"); assert.equal(file.pending, null);
  assert.equal(pick([row(file)])[0].packageId, "P1", "zuerst die Nachbesserung");
  const again = handover(handover(file, "P1", "Mit Termin").file, "P2", "RÜCKGABE P1: Immer noch falsch.");
  assert.deepEqual(again.task.returnable, []); assert.match(again.task.chatInput, /Nicht zurückgeben kannst du: P1/);
  assert.equal(again.r.giveBack, null); assert.equal(again.file.pending.type, "question"); assert.match(again.file.pending.text, /nicht noch einmal zurückgeben.*Immer noch falsch/); assert.equal(again.file.packages[0].status, "passed");
  assert.equal(saved(act(again.file, { action: "package", orderId: ORDER, actor, packageId: "P1", op: "restart" })).packages[0].returned, undefined, "Neustart durch den Auftraggeber gibt eine neue Rückgabe frei");
});

test("Übergabe: keine Rückgabe an sich selbst, nach Freigabe oder nach Aktionen; Gegenprüfungen bleiben Kritik", () => {
  const can = change => { const f = built(); change(f); return run(step, "Prepare Agent Task", {}, { "Pick Order": { orderId: ORDER, packageId: "P2", file: f, test: false }, Configuration: cfg(), "Read Personnel": TEAM })[0]; };
  assert.deepEqual(can(f => { f.packages[1].assignee = "Alex"; }).returnable, []);
  assert.deepEqual(can(f => { f.packages.push({ ...P("P3", { type: "approval", dependsOn: ["P1"] }), status: "passed", result: { content: "" }, history: [], hints: [], feedback: [] }); }).returnable, []);
  assert.deepEqual(can(f => { f.packages[0].history[0].approvals = [{ aktion: "E-Mail senden", status: "freigegeben und ausgeführt" }]; }).returnable, []);
  assert.doesNotMatch(can(f => { f.packages[1].kind = "challenge"; }).chatInput, /RÜCKGABE|KORREKTUREN/);
});

test("Gekürzte Quellen sind für den Prüfer erkennbar und kein Mangel", () => {
  const code = step.nodes.find(n => n.name === "Collect Result").parameters.jsCode;
  const cut = new Function("t", "return " + code.match(/ausgabe:(\(s=>.*?\)\(String\(t\.outputPreview\?\?''\)\))/)[1]);
  assert.equal(cut({ outputPreview: "kurz" }), "kurz");
  assert.equal(cut({ outputPreview: "x".repeat(600) + "… [truncated 9 chars]" }), "x".repeat(600) + " […gekürzt]");
  assert.equal(cut({}), "");
  const review = step.nodes.find(n => n.name === "Review Result").parameters.responses.values[0].content;
  assert.match(review, /Dass eine Quelle fehlt oder abbricht, ist nie ein Mangel/);
  assert.match(step.nodes.find(n => n.name === "Prepare Plan").parameters.jsCode, /Verlange deshalb nie einen Abgleich mit einem Dokument/);
});
