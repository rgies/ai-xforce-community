import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
const out = await build({ entryPoints: ["src/lib/system-models.ts"], bundle: true, write: false, platform: "node", format: "esm", alias: { "@": "./src" } });
const { parseSystemModelsView, parseSystemModelsClient, readSystemModelsChange, usageCounts, fixedUsage, suggestClass, priceFor } =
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
  assert.match(p, /Fest integrierte Modelle/);
  assert.doesNotMatch(p, /window\.confirm|alert\(/);
});
