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

// Verbrauch je Benutzer, Stufe 1 (Entscheidung 2026-12-23): messen und anzeigen, keine Sperre.
test("Prozent werden abgerundet, der Browser des Benutzers bekommt keine Credits", () => {
  assert.equal(u.usagePercent(399.9, 400), 99); assert.equal(u.usagePercent(400, 400), 100); assert.equal(u.usagePercent(9999, 400), 100); assert.equal(u.usagePercent(0, 400), 0);
  const card = u.usageCard("normal", u.DEFAULT_PRESETS, { h4: { credits: 248, resetsAt: reset }, d7: null });
  assert.deepEqual(card, { preset: "normal", h4: { percent: 62, resetsAt: reset }, d7: { percent: 0, resetsAt: null } });
  assert.deepEqual(u.usageCard("none", u.DEFAULT_PRESETS, { h4: { credits: 5, resetsAt: reset }, d7: null }), { preset: "none", h4: null, d7: null });
  assert.match(read("src/app/api/usage/route.ts"), /usage: usageCard\(/);
  assert.doesNotMatch(read("src/app/api/usage/route.ts"), /credits/);
});

test("Antworten der Fassade werden streng geprüft; eine Fassade mit Sperre wird nicht als Messung gezeigt", () => {
  const person = { personId: P, preset: null, windows: { h4: { credits: 1, startedAt: reset, resetsAt: reset }, d7: null } };
  assert.equal(u.parseUsageMe({ ...base, person, installation: { limit: null, d7: null } }).person.windows.h4.credits, 1);
  for (const bad of [{ ...base, version: 2 }, { ...base, mode: "enforce" }, { ...base, defaultPreset: "gold" }, { ...base, presets: { normal: { h4: 1, d7: 1 } } }])
    assert.throws(() => u.parseUsageMe({ ...bad, person, installation: { limit: null, d7: null } }));
  assert.throws(() => u.parseUsageMe({ ...base, person: { ...person, personId: "x" }, installation: { limit: null, d7: null } }));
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
  assert.match(read("n8n/seed/usage.sql"), /CHECK \(mode IN \('measure'\)\)/);
  for (const slug of ["agent-master-runtime", "autonomy-gate", "order-step"]) assert.doesNotMatch(read(`n8n/workflows/${slug}.json`), /ai_xforce_usage/, "Stufe 1 ändert keinen bestehenden Workflow");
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
