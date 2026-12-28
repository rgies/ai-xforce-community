import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFileSync, readdirSync } from "node:fs";
const out = await build({ entryPoints: ["src/lib/system-models.ts"], bundle: true, write: false, platform: "node", format: "esm", alias: { "@": "./src" } });
const { parseSystemModelsView, parseSystemModelsClient, readSystemModelsChange, usageCounts, fixedUsage, suggestClass, priceFor, classChoices } =
  await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

const cls = (classKey, modelId, kind = "chat", locked = false) => ({ classKey, label: classKey, purpose: "", kind, provider: "openai", modelId, locked });
const view = {
  version: 1,
  classes: [cls("fast", "gpt-6-luna"), cls("reasoning", "gpt-6.2-sol"), cls("image", "gpt-image-2.5-flare", "image"), cls("embedding", "text-embedding-3-small", "embedding", true)],
  usage: [
    { workflowId: "a", workflowName: "Manual Ask", nodeName: "Answer", classKey: "fast", modelId: null },
    { workflowId: "a", workflowName: "Manual Ask", nodeName: "Select", classKey: "fast", modelId: null },
    { workflowId: "b", workflowName: "Experts", nodeName: "Chat", classKey: null, modelId: "gpt-6.1-sol" },
    { workflowId: "c", workflowName: "Brain", nodeName: "Embeddings", classKey: null, modelId: null },
  ],
  prices: [{ modelId: "gpt-6-luna", inputUsd: 0.1, outputUsd: 0.5 }, { modelId: "text-embedding-3-small", inputUsd: 0.02, outputUsd: null }],
  scannedAt: "2026-12-21T08:00:00.000Z",
};

test("facade response is strict", () => {
  const v = parseSystemModelsView(view, "rev");
  assert.equal(v.classes.length, 4);
  assert.equal(v.connectionRevision, "rev");
  for (const bad of [
    { ...view, version: 2 }, { ...view, extra: 1 }, { ...view, scannedAt: "nie" },
    { ...view, classes: [...view.classes, cls("fast", "gpt-6-luna")] },
    { ...view, classes: [{ ...cls("fast", "gpt-6-luna"), provider: "google" }] },
    { ...view, classes: [{ ...cls("fast", "gpt-6-luna"), kind: "audio" }] },
    { ...view, usage: [{ ...view.usage[0], classKey: "unknown" }] },
    { ...view, prices: [{ modelId: "x", inputUsd: -1, outputUsd: null }] },
  ]) assert.throws(() => parseSystemModelsView(bad, "rev"));
  assert.throws(() => parseSystemModelsView(view, ""));
});

test("the browser accepts exactly what the route returns", () => {
  // Route: json(parseSystemModelsView(facade, config.updatedAt)) – ohne version, mit connectionRevision.
  const routeBody = JSON.parse(JSON.stringify(parseSystemModelsView(view, "rev")));
  const v = parseSystemModelsClient(routeBody);
  assert.equal(v.connectionRevision, "rev");
  assert.equal(v.classes.length, 4);
  assert.throws(() => parseSystemModelsClient({ ...routeBody, version: 1 }));
  assert.throws(() => parseSystemModelsClient({ ...routeBody, connectionRevision: 1 }));
});

test("a change names one class, the expected and a different new model", () => {
  const x = { connectionRevision: "rev", expected: { classKey: "fast", modelId: "gpt-6-luna" }, changes: { classKey: "fast", modelId: "gpt-6.1-terra" } };
  assert.deepEqual(readSystemModelsChange(x), x);
  for (const bad of [
    { ...x, changes: { classKey: "reasoning", modelId: "gpt-6.1-terra" } },
    { ...x, changes: { classKey: "fast", modelId: "gpt-6-luna" } },
    { ...x, changes: { classKey: "fast", modelId: "bad id" } },
    { ...x, connectionRevision: "" }, { ...x, action: "x" },
  ]) assert.throws(() => readSystemModelsChange(bad));
});

test("usage counts, fixed list, suggested class and prices", () => {
  const v = parseSystemModelsView(view, "rev");
  assert.deepEqual(usageCounts(v.usage, "fast"), { workflows: 1, nodes: 2 });
  assert.deepEqual(fixedUsage(v.usage).map(u => u.workflowName), ["Brain", "Experts"]);
  assert.equal(suggestClass(v.classes, "gpt-6.1-sol")?.classKey, "reasoning");
  assert.equal(suggestClass(v.classes, "gpt-6-luna")?.classKey, "fast");
  assert.equal(suggestClass(v.classes, null), null);
  assert.equal(priceFor(v.prices, "gpt-6-luna").outputUsd, 0.5);
  assert.equal(priceFor(v.prices, "gpt-6.2-sol"), null);
});

test("classes live in n8n: admin-only route through the personnel facade, shown in KI-Modelle", () => {
  const r = readFileSync("src/app/api/workforce/system-models/route.ts", "utf8"), s = readFileSync("src/components/workforce-settings.tsx", "utf8");
  const p = readFileSync("src/components/system-models-panel.tsx", "utf8");
  assert.match(r, /guardWorkforceRequest\(req, \{ system: true \}\)/);
  assert.match(r, /guardWorkforceRequest\(req, \{ system: true, write: true \}\)/);
  assert.match(r, /view", "system-models"/);
  assert.match(r, /action: "publishSystemModels"/);
  assert.match(r, /config.updatedAt !== input.connectionRevision/);
  assert.doesNotMatch(r, /portal_limits|portalDataPool/);
  assert.match(s, /<SystemModelsPanel /);
  assert.match(p, /Fest eingetragene Modelle/);
  assert.doesNotMatch(p, /window\.confirm|alert\(/);
});

test("Kernvorlagen binden Modelle an Systemmodell-Klassen und der Installer legt die Klassen an", () => {
  const seed = JSON.parse(readFileSync("n8n/seed/data-tables.json", "utf8"));
  const t = seed.tables.find((x) => x.key === "System Model Classes");
  assert.equal(t.seedKey, "classKey");
  assert.deepEqual(t.rows.map((r) => [r.classKey, r.locked]), [["fast", false], ["reasoning", false], ["image", false], ["embedding", true], ["transcription", false], ["challenge", false]]);
  assert.ok(seed.tables.some((x) => x.key === "Model Pricing" && x.name === "ModelPricing" && x.rows.length === 0));
  const bound = /Resolve Model Classes'\)\.all\(\)\.find\(i => i\.json\.classKey === '(fast|reasoning|image|embedding|transcription|challenge)'\)\?\.json\.modelId \|\| '[a-z0-9.-]+'/;
  let n = 0;
  for (const f of readdirSync("n8n/workflows")) {
    const w = JSON.parse(readFileSync("n8n/workflows/" + f, "utf8"));
    const uses = w.nodes.filter((x) => bound.test(JSON.stringify(x.parameters)));
    if (!uses.length) continue;
    n++;
    const resolve = w.nodes.find((x) => x.name === "Resolve Model Classes");
    assert.ok(resolve, f + ": Resolve Model Classes fehlt");
    assert.equal(resolve.parameters.dataTableId.value, "{{TABLE:System Model Classes}}", f);
    assert.equal(resolve.executeOnce, true, f);
    assert.equal(resolve.onError, "continueRegularOutput", f);
    // Der Vorlauf ersetzt die Items nicht dauerhaft: Restore Input folgt direkt.
    assert.deepEqual(w.connections["Resolve Model Classes"].main[0].map((c) => c.node), ["Restore Input"], f);
  }
  assert.ok(n >= 20, "zu wenige Vorlagen mit Systemmodellen: " + n);
});

test("nur die Klasse Gegenprüfung nimmt Modelle anderer Anbieter, Standard bleibt OpenAI", () => {
  const seed = JSON.parse(readFileSync("n8n/seed/data-tables.json", "utf8")).tables.find((x) => x.key === "System Model Classes").rows.find((r) => r.classKey === "challenge");
  assert.deepEqual([seed.provider, seed.modelId, seed.kind], ["openai", "gpt-6.2-sol", "chat"]);
  const other = { ...cls("challenge", "claude-sonnet-5-6"), provider: "anthropic" }, parse = (c) => parseSystemModelsView({ ...view, classes: [...view.classes, c] }, "rev").classes.at(-1);
  assert.equal(parse(other).provider, "anthropic");
  assert.throws(() => parse({ ...other, provider: "google" }), "Anbieter passt nicht zum Modell");
  const catalog = ["gpt-6.2-sol", "gpt-6-luna", "claude-sonnet-5-6", "gemini-3.8-flash"], c = { classKey: "challenge", modelId: "gpt-6.2-sol" };
  assert.deepEqual(classChoices(c, catalog, () => true), catalog);
  assert.deepEqual(classChoices(c, catalog, (p) => p === "anthropic"), catalog.slice(0, 3), "ohne Schlüssel kein Angebot");
  assert.deepEqual(classChoices({ ...c, classKey: "reasoning" }, catalog, () => true), catalog.slice(0, 2));

  const api = JSON.parse(readFileSync("n8n/workflows/personnel-api.json", "utf8")).nodes, code = (n) => api.find((x) => x.name === n).parameters;
  const plan = (classKey, modelId) => new Function("$", "$input", code("Plan System Model Change").jsCode)(() => ({ first: () => ({ json: { body: { action: "publishSystemModels", expected: { classKey, modelId: "gpt-6.2-sol" }, changes: { classKey, modelId } } } }) }), { all: () => [{ json: { id: 6, classKey, kind: "chat", modelId: "gpt-6.2-sol", locked: false } }] })[0].json;
  assert.deepEqual([plan("challenge", "claude-sonnet-5-6").provider, plan("challenge", "gemini-3.8-flash").provider, plan("challenge", "gpt-6-luna").provider], ["anthropic", "google", "openai"]);
  assert.equal(plan("reasoning", "claude-sonnet-5-6").status, 400);
  assert.equal(code("Write System Model Class").columns.value.provider, "={{ $json.provider }}");
  const nodes = { "Read System Model Classes": [{ id: 1, ...other }], "Read Model Pricing": [{ provider: "anthropic", service_tier: "standard", model: "claude-sonnet-5-6", input_usd: 2, output_usd: 10, unit_tokens: 1000000 }], "List Active Workflows": [{ data: [] }], "Read Personnel Agents": [] };
  const body = (n) => new Function("$", code("Format System Models").jsCode)((k) => ({ isExecuted: k in n, all: () => (n[k] ?? []).map((json) => ({ json })), first: () => ({ json: n[k][0] }) }))[0].json;
  const ok = body(nodes); assert.equal(ok.status, 200);
  const shown = parseSystemModelsView(ok.body, "rev"); assert.equal(shown.classes[0].provider, "anthropic"); assert.equal(shown.prices[0].outputUsd, 10);
  assert.equal(body({ ...nodes, "Read System Model Classes": [{ id: 1, ...other, classKey: "reasoning" }] }).status, 409);
});
