import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const wf = slug => JSON.parse(read(`n8n/workflows/${slug}.json`));
const node = (w, name) => w.nodes.find(n => n.name === name);
const out = await build({ entryPoints: ["src/lib/usage-policy.ts"], bundle: true, write: false, platform: "node", format: "esm" });
const u = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const P = "portal:" + "a".repeat(40), reset = "2026-12-23T17:00:00.000Z";
const base = { version: 1, mode: "measure", defaultPreset: "normal", presets: u.DEFAULT_PRESETS };

// Verbrauch je Benutzer (Entscheidung 2026-12-23): messen, anzeigen, bei mode „enforce“ neue Arbeit bis zum Reset pausieren.
test("Prozent werden abgerundet, der Browser des Benutzers bekommt keine Credits", () => {
  assert.equal(u.usagePercent(399.9, 400), 99); assert.equal(u.usagePercent(400, 400), 100); assert.equal(u.usagePercent(9999, 400), 100); assert.equal(u.usagePercent(0, 400), 0);
  const card = u.usageCard("normal", u.DEFAULT_PRESETS, { h4: { credits: 248, resetsAt: reset }, d7: null });
  assert.deepEqual(card, { preset: "normal", h4: { percent: 62, resetsAt: reset }, d7: { percent: 0, resetsAt: null } });
  assert.deepEqual(u.usageCard("none", u.DEFAULT_PRESETS, { h4: { credits: 5, resetsAt: reset }, d7: null }), { preset: "none", h4: null, d7: null });
  assert.match(read("src/app/api/usage/route.ts"), /usage: usageCard\(/);
  assert.doesNotMatch(read("src/app/api/usage/route.ts"), /credits/);
});

test("Antworten der Fassade werden streng geprüft, die Sperre kommt an", () => {
  const person = { personId: P, preset: null, windows: { h4: { credits: 1, startedAt: reset, resetsAt: reset }, d7: null } };
  assert.equal(u.parseUsageMe({ ...base, person, installation: { limit: null, d7: null } }).person.windows.h4.credits, 1);
  for (const bad of [{ ...base, version: 2 }, { ...base, mode: "block" }, { ...base, defaultPreset: "gold" }, { ...base, presets: { normal: { h4: 1, d7: 1 } } }])
    assert.throws(() => u.parseUsageMe({ ...bad, person, installation: { limit: null, d7: null } }));
  assert.throws(() => u.parseUsageMe({ ...base, person: { ...person, personId: "x" }, installation: { limit: null, d7: null } }));
  const blocked = u.parseUsageMe({ ...base, mode: "enforce", person: { ...person, block: { scope: "person", kind: "h4", resetsAt: reset } }, installation: { limit: null, d7: null } });
  assert.equal(blocked.mode, "enforce"); assert.deepEqual(blocked.person.block, { scope: "person", resetsAt: reset });
  assert.throws(() => u.parseBlock({ scope: "team", resetsAt: reset }));
  assert.throws(() => u.parsePresets({ ...u.DEFAULT_PRESETS, pro: { h4: 20, d7: 10 } }));
  assert.throws(() => u.parseModelTiers({ "gpt-x": "huge" }));
});

test("Eingaben mit Tausenderpunkten", () => {
  assert.equal(u.readCreditInput("2.000"), 2000); assert.equal(u.readCreditInput("40000"), 40000); assert.equal(u.readCreditInput("1.000.000"), 1000000);
  for (const bad of ["", "0", "2.00", "1,5", "-3", "abc", "99.999.999"]) assert.equal(u.readCreditInput(bad), null, bad);
});

test("Preis: Rechnung ÷ Credits nur aus genug vollen Tagen, sonst Startwert", () => {
  const now = new Date("2026-12-31T12:00:00Z"), since = "2026-12-20T09:00:00Z";
  const days = Array.from({ length: 12 }, (_, i) => `2026-12-${20 + i}`);
  const credits = days.map(day => ({ day, credits: 100 })), costs = days.map(day => ({ day, amountUsd: 0.3 }));
  const basis = u.priceBasis(credits, costs, since, now);
  assert.equal(basis.source, "invoice"); assert.equal(basis.days, 10, "erster und laufender Tag sind unvollständig"); assert.ok(Math.abs(basis.usdPer1000 - 3) < 1e-9);
  assert.deepEqual(u.priceBasis(credits, null, since, now), { usdPer1000: 2.2, source: "start", days: 0 });
  assert.equal(u.priceBasis(credits.slice(0, 6), costs, since, now).source, "start");
  assert.equal(u.priceBasis(credits, costs.map(c => ({ ...c, amountUsd: null })), since, now).source, "start", "offene Tage zählen nicht als 0 $");
});

const collect = wf("usage-collect"), code = node(collect, "Collect Trace").parameters.jsCode;
const config = Object.fromEntries(node(collect, "Configuration").parameters.assignments.assignments.map(a => [a.name, a.value]));
const root = { executionId: "10", agentName: "Alex", channel: "PortalChat", personId: P, at: new Date().toISOString(), modelTiers: { "gpt-6-luna": "small", "claude-sonnet-5-5": "medium" }, tierWeights: { small: 1, medium: 5, large: 20 } };
/** Spielt die Schleife des Workflows mit vorbereiteten Traces durch. */
function measure(traces, rows = [root]) {
  const start = new Function("$input", node(collect, "Start Queue").parameters.jsCode)({ all: () => rows.map(json => ({ json })) });
  if (!start.length) return null;
  let state = start[0].json, run = 0;
  while (state.current) {
    const $ = name => ({ Configuration: { first: () => ({ json: config }) }, "Start Queue": { first: () => ({ json: state }) }, "More Traces?": { first: () => ({ json: state }) } })[name];
    state = new Function("$", "$input", "$runIndex", code)($, { first: () => ({ json: traces[state.current.executionId] ?? { error: "x" } }) }, run++)[0].json;
    assert.ok(run < 200, "Schleife endet");
  }
  return state;
}
const trace = (id, calls, children = [], extra = {}) => ({ execution: { executionId: id, status: "success" }, modelUsage: { llmCalls: calls.map(([model, inputTokens, outputTokens]) => ({ model, inputTokens, outputTokens })), webSearch: [] },
  taskLinks: { snapshotComplete: true, children: children.map(executionId => ({ executionId, workflowId: "w" })), missingChildRefs: 0, unlinkedToolRuns: 0 }, summary: {}, ...extra });

test("Sammler: Tokens × Stufe, unbekannte Modelle zählen als groß, Unterläufe gehören der auslösenden Person", () => {
  const s = measure({ 10: trace("10", [["gpt-6-luna", 40000, 10000], ["claude-sonnet-5-5-2026-10-01", 50000, 0]], ["11"]), 11: trace("11", [["models/gemini-neu", 25000, 0]]) });
  const [a, b] = s.booked;
  assert.equal(a.credits, 6); assert.equal(a.tokens, 100000); assert.equal(a.status, "measured");
  assert.equal(b.credits, 10); assert.equal(b.person_id, P); assert.equal(b.root_execution_id, "10"); assert.deepEqual(Object.keys(b.models), ["gemini-neu"]);
});
test("Sammler: Lücken werden gekennzeichnet, nie als 0 behauptet; nicht lesbare Läufe kommen erst nach der Frist", () => {
  assert.equal(measure({ 10: trace("10", [["gpt-6-luna", 1, 0]], [], { taskLinks: { snapshotComplete: true, children: [], missingChildRefs: 0, unlinkedToolRuns: 1 } }) }).booked[0].status, "partial");
  const fresh = measure({}); assert.equal(fresh.booked.length, 0); assert.deepEqual(fresh.failed, ["10"]);
  const old = measure({}, [{ ...root, at: new Date(Date.now() - 3600_000).toISOString() }]); assert.equal(old.booked[0].status, "unavailable");
  assert.equal(measure({ 10: { ...trace("10", [["gpt-6-luna", 1, 0]]), execution: { executionId: "10", status: "running" } } }).booked.length, 0);
  assert.equal(measure({}, []), null);
});
test("Sammler: ein nicht lesbarer Unterlauf macht den Hauptlauf teilweise gemessen, die übrigen zählen weiter", () => {
  const s = measure({ 10: trace("10", [["gpt-6-luna", 50000, 0]], ["11", "12"]), 12: trace("12", [["gpt-6-luna", 50000, 0]]) });
  assert.deepEqual(s.booked.map(b => [b.execution_id, b.status, b.credits]), [["10", "partial", 1], ["12", "measured", 1], ["11", "unavailable", 0]]);
  assert.deepEqual(s.failed, []);
});
test("Sammler: Kreisverweise, Tiefe und Menge sind begrenzt; Web Search zählt nur im Hauptlauf", () => {
  const loop = measure({ 10: trace("10", [], ["11"]), 11: trace("11", [], ["10", "11"]) });
  assert.deepEqual(loop.booked.map(b => b.execution_id), ["10", "11"]);
  const chain = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(10 + i), trace(String(10 + i), [], [String(11 + i)])]));
  const deep = measure(chain); assert.equal(deep.booked.length, config.maxDepth + 1); assert.equal(deep.booked.at(-1).status, "partial");
  const wide = measure({ 10: trace("10", [], Array.from({ length: 100 }, (_, i) => String(100 + i))), ...Object.fromEntries(Array.from({ length: 100 }, (_, i) => [String(100 + i), trace(String(100 + i), [])])) });
  assert.ok(wide.visited <= config.maxTracesPerTick * 2); assert.equal(wide.booked[0].status, "partial");
  const web = { modelUsage: { llmCalls: [], webSearch: [{ model: "gpt-6-luna", usage: { inputTokens: 50000, outputTokens: 0 } }] } };
  const w = measure({ 10: trace("10", [], ["11"], web), 11: trace("11", [], [], web) });
  assert.deepEqual(w.booked.map(b => b.credits), [1, 0]);
});

test("Sammler: ohne Modellaufruf und Sperre, gleiches Schema wie der Installer, Person nur aus dem Protokoll", () => {
  assert.ok(!collect.nodes.some(n => /langchain|httpRequest/.test(n.type)));
  assert.equal(node(collect, "Ensure Schema").parameters.query, read("n8n/seed/usage.sql"));
  assert.ok(JSON.parse(read("n8n/install/install.json")).schemaFiles.includes("usage.sql"));
  assert.match(node(collect, "Read Pending Runs").parameters.query, /measuring_since/);
  assert.match(node(collect, "Read Pending Runs").parameters.query, /left\(l\.person_id,47\)/);
  assert.match(read("n8n/seed/usage.sql"), /ON CONFLICT \(execution_id\) DO NOTHING/);
  assert.match(read("n8n/seed/usage.sql"), /CHECK \(mode IN \('measure','enforce'\)\)/);
  assert.match(read("n8n/seed/usage.sql"), /mode text NOT NULL DEFAULT 'measure'/, "nach der Installation wird nur gemessen");
});

const api = wf("usage-api"), validate = body => new Function("$", node(api, "Validate Request").parameters.jsCode)(name => ({
  Configuration: { first: () => ({ json: Object.fromEntries(node(api, "Configuration").parameters.assignments.assignments.map(a => [a.name, a.value])) }) }, "POST Usage": { isExecuted: true, first: () => ({ json: { body } }) } })[name])[0].json;
test("Usage API: Rollen, Bereiche und Stand werden in n8n erneut geprüft", () => {
  const hook = api.nodes.find(n => n.type === "n8n-nodes-base.webhook"); assert.equal(hook.parameters.authentication, "headerAuth");
  const admin = { name: "Anna", role: "admin" }, operator = { name: "Ben", role: "operator" };
  const settings = { action: "saveSettings", expectedRevision: 1, presets: u.DEFAULT_PRESETS, defaultPreset: "normal", installLimit: null };
  assert.equal(validate({ ...settings, actor: admin }).route, "change");
  assert.equal(validate({ ...settings, actor: operator }).status, 403);
  assert.equal(validate({ ...settings }).status, 403);
  assert.equal(validate({ ...settings, installLimit: 0, actor: admin }).status, 400);
  assert.equal(validate({ ...settings, presets: { ...u.DEFAULT_PRESETS, max: { h4: 9, d7: 8 } }, actor: admin }).status, 400);
  assert.equal(validate({ action: "saveTiers", expectedRevision: 1, modelTiers: { "gpt-6-luna": "small" }, actor: operator }).status, 403);
  const assign = { action: "assign", personId: P, preset: "none", expectedPreset: null };
  assert.equal(validate({ ...assign, actor: operator }).route, "change");
  assert.equal(validate({ ...assign, actor: { name: "Lena", role: "user" } }).status, 403);
  assert.equal(validate({ ...assign, personId: "portal:x", actor: admin }).status, 400);
  assert.equal(validate({ action: "users", personIds: Array(51).fill(P) }).status, 400);
  assert.equal(validate({ action: "me" }).status, 400);
});

test("Portal: Person und Rolle aus der Sitzung, Schreiben nur mit Berechtigung", () => {
  const settings = read("src/app/api/usage/settings/route.ts"), users = read("src/app/api/usage/users/route.ts"), me = read("src/app/api/usage/route.ts");
  assert.match(settings, /export async function GET[^]*?guardWorkforceRequest\(request, \{ system: true \}\)/);
  assert.match(settings, /guardWorkforceRequest\(request, \{ system: true, write: true \}\)/);
  assert.match(users, /guardWorkforceRequest\(request, \{ admin: true, write: true \}\)/);
  assert.match(users, /!isSystemAdministrator\(session\.user\.role\) && \(body\.userId === session\.user\.id \|\| isSystemAdministrator\(target\.role\)\)/, "Systembetreuer: nicht sich selbst, nicht Administratoren");
  assert.match(me, /personId: portalPersonId\(session\.user\.id\)/);
  for (const route of [settings, users]) assert.match(route, /actor: usageActor\(session\.user\)/);
  assert.doesNotMatch(read("src/lib/usage-server.ts"), /\b(INSERT|UPDATE|DELETE|CREATE)\b/, "das Portal speichert keine Verbrauchsdaten");
  assert.match(read("src/components/mission-control.tsx"), /<UsageCard\/>/);
  assert.match(read("src/app/dashboard/limits/page.tsx"), /<UsageSettingsPanel \/>/);
});

const RESET = "2026-12-30T10:00:00.000Z", person = { scope: "person", kind: "h4", resetsAt: RESET };
const DateTime = { fromISO: () => ({ setZone: () => ({ toFormat: () => "30.12.2026 11:00" }) }) };
test("Runtime: neue Anfragen pausieren, laufende Arbeit und eine fehlende Messung nicht", () => {
  const rt = wf("agent-master-runtime"), js = node(rt, "Stop If Limit Reached").parameters.jsCode;
  const stop = (block, request, start = {}) => new Function("$input", "$", "$now", "DateTime", js)({ first: () => ({ json: block === undefined ? { error: "x" } : { block } }) },
    n => ({ all: () => [{ json: request, binary: { a: 1 } }], first: () => ({ json: start }) }), { zoneName: "Europe/Berlin" }, DateTime);
  const chat = { sourceChannel: "PortalChat", sessionId: "portal_chat_" + "a".repeat(40) };
  assert.throws(() => stop(person, chat), /Verbrauchslimit ist erreicht\. Neue Anfragen sind ab 30\.12\.2026 11:00/);
  assert.throws(() => stop({ ...person, scope: "installation" }, { sourceChannel: "Email", sessionId: "" }), /Oberlimit der Installation/);
  assert.equal(stop(null, chat)[0].binary.a, 1, "Anhänge bleiben erhalten"); assert.equal(stop(undefined, chat).length, 1, "ohne Messung frei");
  assert.equal(stop(person, { ...chat, sourceChannel: "TeamDelegation" }).length, 1); assert.equal(stop(person, chat, { continuation: true }).length, 1);
  assert.equal(stop(person, { ...chat, sessionId: "portal_chat_00000000" + "a".repeat(32) }).length, 1, "Auftragslauf wurde vor dem Start geprüft");
  assert.deepEqual(rt.connections["Stop If Limit Reached"].main[0].map(c => c.node), ["Email Request?"]);
  assert.equal(node(rt, "Check Usage Limit").onError, "continueRegularOutput"); assert.equal(node(rt, "Read System Halt").onError, undefined, "der Notaus bleibt streng");
  assert.equal(node(wf("autonomy-continue"), "Call Agent").parameters.workflowInputs.value.continuation, true);
});
test("Aufträge: Start wartet mit 429, Zeitplan lässt gesperrte Personen aus und blockiert andere nicht", () => {
  const tasks = wf("tasks-api"), apply = (block, p) => new Function("$", "$input", node(tasks, "Apply Usage Limit").parameters.jsCode)(() => ({ first: () => ({ json: p }) }), { first: () => ({ json: { block } }) })[0].json;
  const r = apply(person, { kind: "agent" }); assert.equal(r.limited, true); assert.equal(r.status, 429); assert.deepEqual(r.body.block, { scope: "person", resetsAt: RESET });
  assert.equal(apply(person, { kind: "review" }).limited, false); assert.equal(apply(null, { kind: "agent" }).kind, "agent");
  assert.deepEqual(tasks.connections["Limit Reached?"].main.map(o => o.map(c => c.node)), [["Respond Task JSON"], ["Claim Task"]]);
  assert.match(read("src/lib/task-gateway.ts"), /status===429/);
  const s = wf("tasks-schedule"), Q = "portal:" + "b".repeat(40), due = [...Array(12)].map((_, id) => ({ json: { id, createdBy: P, taskAuthorization: "" } })).concat({ json: { id: 99, createdBy: P, taskAuthorization: JSON.stringify({ delegation: { personId: Q } }) } });
  const list = new Function("$input", node(s, "List Task Owners").parameters.jsCode)({ all: () => due })[0].json; assert.deepEqual(JSON.parse(list.persons), [P, Q]);
  const skip = blocked => new Function("$", "$input", node(s, "Skip Paused Tasks").parameters.jsCode)(n => n === "Configuration" ? { first: () => ({ json: { batchLimit: 10 } }) } : { all: () => due }, { first: () => ({ json: { blocked } }) }).map(i => i.json.id);
  assert.deepEqual(skip({ [P]: person }), [99]); assert.equal(skip({}).length, 10); assert.equal(skip(undefined).length, 10);
});
test("Vorschlag: Budget wird nie überschritten, ohne Budget bleiben die Standardwerte", () => {
  const intent = (people, monthlyUsd = null) => ({ people: { limited: 0, normal: 0, pro: 0, max: 0, none: 0, ...people }, monthlyUsd, note: "" }), price = { usdPer1000: 2.2 };
  const p = u.proposeLimits(intent({ normal: 8, pro: 2 }, 300), price);
  assert.ok(u.creditsUsd(p.installLimit, price) * u.WEEKS_PER_MONTH <= 300); assert.ok(p.userCredits <= p.installLimit * 0.87, `${p.userCredits} ${p.installLimit}`);
  assert.equal(p.userCredits, 8 * p.presets.normal.d7 + 2 * p.presets.pro.d7);
  for (const usd of [1, 5, 20, 77, 1000, 1e6]) { const q = u.proposeLimits(intent({ limited: 3, normal: 40, max: 1, none: 1 }, usd), price); u.parsePresets(q.presets); assert.ok(u.creditsUsd(q.installLimit, price) * u.WEEKS_PER_MONTH <= Math.max(usd, 0.01), String(usd)); for (const k of u.USAGE_PRESETS) assert.ok(q.presets[k].d7 <= u.DEFAULT_PRESETS[k].d7); }
  const free = u.proposeLimits(intent({ normal: 5 }), price); assert.deepEqual(free.presets, u.DEFAULT_PRESETS); assert.ok(free.installLimit >= 10000 / 0.85);
  assert.equal(u.proposeLimits(intent({ normal: 100 }, 20), price).tight, true);
  assert.throws(() => u.parseUsageIntent({ version: 1, people: { normal: -1 }, monthlyUsd: null })); assert.throws(() => u.parseUsageIntent({ version: 1, people: { limited: 0, normal: 0, pro: 0, max: 0, none: 0 }, monthlyUsd: null }));
});
test("Vorschlag in n8n: nur Administratoren, Modellantwort streng geprüft, gespeichert wird nichts", () => {
  const ask = { action: "suggest", text: "Zehn Leute", people: 10 };
  assert.equal(validate({ ...ask, actor: { name: "Anna", role: "admin" } }).route, "suggest");
  assert.equal(validate({ ...ask, actor: { name: "Ben", role: "operator" } }).status, 403); assert.equal(validate({ ...ask, text: " ", actor: { name: "Anna", role: "admin" } }).status, 400);
  const check = text => new Function("$input", node(api, "Check Intent").parameters.jsCode)({ first: () => ({ json: { output: [{ content: [{ text }] }] } }) })[0].json;
  assert.equal(check('{"people":{"normal":8,"pro":2},"monthlyUsd":300,"note":"ok"}').body.people.max, 0);
  for (const bad of ["kein json", '{"people":{"normal":"8"}}', '{"people":{}}', '{"people":{"normal":1},"monthlyUsd":-5}']) assert.equal(check(bad).status, 502, bad);
  const save = { action: "saveSettings", expectedRevision: 1, presets: u.DEFAULT_PRESETS, defaultPreset: "normal", installLimit: null, actor: { name: "Anna", role: "admin" } };
  assert.equal(JSON.parse(validate({ ...save, mode: "enforce" }).change).mode, "enforce"); assert.equal(JSON.parse(validate(save).change).mode, undefined); assert.equal(validate({ ...save, mode: "x" }).status, 400);
});
test("Hinweis an Administratoren ab 80 % des Oberlimits, je Stufe einmal", () => {
  const n = (credits, mode = "enforce", limit = 1000) => u.installationNotice({ mode, installation: { limit, d7: { credits, resetsAt: reset } } });
  assert.deepEqual(n(799), []); assert.deepEqual(n(5000, "enforce", null), []);
  assert.equal(n(800)[0].id, n(950)[0].id); assert.notEqual(n(950)[0].id, n(1000)[0].id); assert.match(n(1000)[0].context, /pausieren bis zum Reset/); assert.match(n(1000, "measure")[0].context, /nur gemessen/);
  assert.match(read("src/lib/inbox-server.ts"), /isSystemAdministrator\(user\.role\) \? callUsage/);
});
test("Chat: die Sperre greift vor dem Speichern der Nachricht", () => {
  const chat = read("src/app/api/workforce/chat/route.ts"); assert.ok(chat.indexOf("readUsageBlock(") > 0 && chat.indexOf("readUsageBlock(session.user.id)") < chat.indexOf("await beginUserMessage("));
  assert.match(read("src/app/dashboard/layout.tsx"), /<UsageBanner \/>/);
  assert.match(read("src/app/api/usage/suggest/route.ts"), /guardWorkforceRequest\(request, \{ system: true, write: true \}\)/);
});
