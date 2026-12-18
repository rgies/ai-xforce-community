import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
const out = await build({ entryPoints: ["src/lib/portal-limits-policy.ts"], bundle: true, write: false, platform: "node", format: "esm" });
const { DEFAULT_LIMITS, parsePortalLimits, mergeStoredLimits, limitViolation, sameLimits } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

test("defaults match the agreed initial limits", () => {
  assert.deepEqual(DEFAULT_LIMITS, { teams: 5, agents: 10, stakeholders: 5, experts: 5, skills: 10, users: 10, plugins: 10 });
});
test("limits are exact, integral and bounded", () => {
  assert.deepEqual(parsePortalLimits({ ...DEFAULT_LIMITS, teams: 0 }), { ...DEFAULT_LIMITS, teams: 0 });
  for (const bad of [null, [], { ...DEFAULT_LIMITS, teams: -1 }, { ...DEFAULT_LIMITS, teams: 1.5 }, { ...DEFAULT_LIMITS, teams: "5" },
    { ...DEFAULT_LIMITS, teams: 10001 }, { ...DEFAULT_LIMITS, extra: 1 }, (({ users, ...rest }) => rest)(DEFAULT_LIMITS)])
    assert.throws(() => parsePortalLimits(bad));
});
test("stored rows override defaults; unknown or invalid rows are ignored", () => {
  const merged = mergeStoredLimits([{ kind: "teams", max_count: 7 }, { kind: "unknown", max_count: 1 }, { kind: "users", max_count: -3 }]);
  assert.deepEqual(merged, { ...DEFAULT_LIMITS, teams: 7 });
  assert.ok(sameLimits(mergeStoredLimits([]), DEFAULT_LIMITS));
});
test("creation is blocked once the current count reaches the limit", () => {
  assert.equal(limitViolation("teams", 4, DEFAULT_LIMITS), null);
  assert.match(limitViolation("teams", 5, DEFAULT_LIMITS), /höchstens 5 Teams/);
  assert.match(limitViolation("users", 12, DEFAULT_LIMITS), /höchstens 10 Benutzer.*Einstellungen → Limits/);
  assert.match(limitViolation("skills", 0, { ...DEFAULT_LIMITS, skills: 0 }), /höchstens 0 Skills/);
});
test("Plugin-Limit: ein Plugin zählt als Einheit und wird nur vor einer Neuinstallation geprüft", async () => {
  const { readFileSync } = await import("node:fs");
  assert.match(limitViolation("plugins", 10, DEFAULT_LIMITS), /höchstens 10 Plugins/);
  const route = readFileSync("src/app/api/workforce/plugins/route.ts", "utf8");
  assert.match(route, /if\(req\.action==="install"\)\{const limit=await checkPortalLimit\("plugins",await readInstalledPluginCount\(\)\)/);
  assert.match(readFileSync("src/app/api/limits/route.ts", "utf8"), /readInstalledPluginCount\(\)/);
});
