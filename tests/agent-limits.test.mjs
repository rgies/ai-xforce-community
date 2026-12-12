import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
const out = await build({ entryPoints: ["src/lib/agent-limits.ts"], bundle: true, write: false, platform: "node", format: "esm" });
const { parseAgentLimitsView, readAgentLimitsChange, validIterations } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const view = { version: 1, maxIterations: 10, minIterations: 1, maxAllowedIterations: 50 };

test("iteration limit is an integer from 1 to 50", () => {
  for (const ok of [1, 10, 50]) assert.ok(validIterations(ok));
  for (const bad of [0, 51, 1.5, "10", null, -1]) assert.ok(!validIterations(bad));
});
test("facade response is strict; null means runtime default", () => {
  assert.deepEqual(parseAgentLimitsView(view, "rev"), { maxIterations: 10, connectionRevision: "rev" });
  assert.equal(parseAgentLimitsView({ ...view, maxIterations: null }, "rev").maxIterations, null);
  for (const bad of [{ ...view, maxIterations: 0 }, { ...view, maxIterations: 51 }, { ...view, version: 2 }, { ...view, extra: 1 }, { ...view, maxAllowedIterations: 100 }])
    assert.throws(() => parseAgentLimitsView(bad, "rev"));
  assert.throws(() => parseAgentLimitsView(view, ""));
});
test("changes carry the expected state and a fixed new value", () => {
  const x = { connectionRevision: "rev", expected: { maxIterations: null }, changes: { maxIterations: 12 } };
  assert.deepEqual(readAgentLimitsChange(x), x);
  for (const bad of [{ ...x, changes: { maxIterations: null } }, { ...x, changes: { maxIterations: 60 } }, { ...x, expected: {} }, { ...x, action: "x" }, { ...x, connectionRevision: "" }])
    assert.throws(() => readAgentLimitsChange(bad));
});
test("limit lives in n8n: admin-only route through the personnel facade, no portal table", () => {
  const r = readFileSync("src/app/api/workforce/agent-limits/route.ts", "utf8"), page = readFileSync("src/app/dashboard/limits/page.tsx", "utf8");
  assert.match(r, /guardWorkforceRequest\(req, \{ system: true \}\)/);
  assert.match(r, /guardWorkforceRequest\(req, \{ system: true, write: true \}\)/);
  assert.match(r, /view", "agent-limits"/);
  assert.match(r, /action: "publishAgentLimits"/);
  assert.match(r, /config.updatedAt !== input.connectionRevision/);
  assert.doesNotMatch(r, /portal_limits|portalDataPool/);
  assert.match(page, /<AgentLimitsPanel \/>/);
});
