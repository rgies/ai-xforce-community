import { test } from "node:test";
import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const moduleUrl = new URL("../src/lib/setup-config.ts", import.meta.url).href;

test("first-run state, token, persistence and outage-safe completion", () => {
  const dir = mkdtempSync(join(tmpdir(), "ai-xforce-test-"));
  try {
    const code = `
      import { isPortalConfigured, ensureSetupToken, validateSetupToken,
        savePortalConfig, readPortalConfig, revokeSetupToken } from ${JSON.stringify(moduleUrl)};
      console.info = () => {};
      if (isPortalConfigured()) throw Error('Fresh instance must be unconfigured');
      const token = ensureSetupToken();
      if (!token || !validateSetupToken(token) || validateSetupToken('wrong')) throw Error('Token test failed');
      const config = { version: 1, stage: 'pending', databaseUrl: 'postgresql://user:test@localhost:5432/db',
        authSecret: 'x'.repeat(48), adminEmail:'admin@example.com', startedAt:new Date().toISOString() };
      savePortalConfig(config);
      if (isPortalConfigured()) throw Error('Pending is not complete');
      savePortalConfig({ ...config, stage:'complete', completedAt:new Date().toISOString() });
      revokeSetupToken();
      if (!isPortalConfigured() || ensureSetupToken() !== null || validateSetupToken(token)) throw Error('Setup must be locked');
      console.log('pass');
    `;
    const result = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", code],
      { env: { ...process.env, PORTAL_DATA_DIR: dir }, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /pass/);
    assert.equal(JSON.parse(readFileSync(join(dir, "portal-config.json"), "utf8")).stage, "complete");
    const badCode = `import { isPortalConfigured } from ${JSON.stringify(moduleUrl)}; isPortalConfigured();`;
    writeFileSync(join(dir, "portal-config.json"), "{bad-json", { mode: 0o600 });
    const corrupted = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", badCode],
      { env: { ...process.env, PORTAL_DATA_DIR: dir }, encoding: "utf8" });
    assert.notEqual(corrupted.status, 0, "A corrupt config must NOT reopen setup");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
