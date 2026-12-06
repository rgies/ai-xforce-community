import { test } from "node:test";
import { strict as assert } from "node:assert";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const installer = new URL("../ops/install.sh", import.meta.url);
const read = file => import("node:fs").then(fs => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));

test("installer supports guided dry-run without touching live resources", () => {
  const input = [
    "https://portal.customer.example",
    "customer-demo",
    "ghcr.io/rgies/ai-xforce-community",
    "j",
    "customer_db_network",
    "1",
    "customer_db_network",
    "customer-web"
  ].join("\n") + "\n";
  const run = spawnSync("bash", [installer.pathname, "--dry-run", "--tag", "sha-abcdef0"], {
    input, encoding: "utf8"
  });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /DRY RUN/);
  assert.match(run.stdout, /compose.shared-network.yaml/);
  assert.match(run.stdout, /customer_db_network/);
});

test("installer supports remote database and host-based proxy in dry-run", () => {
  const input = [
    "https://portal.other.example",
    "customer-remote",
    "ghcr.io/rgies/ai-xforce-community",
    "n",
    "2",
    "3199",
    "customer-remote-web"
  ].join("\n") + "\n";
  const run = spawnSync("bash", [installer.pathname, "--dry-run", "--tag", "sha-abcdef0"], {
    input, encoding: "utf8"
  });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /compose.host-port.yaml/);
  assert.match(run.stdout, /3199/);
});

test("installer refuses non-HTTPS setup and never attempts deployment", () => {
  const run = spawnSync("bash", [installer.pathname, "--dry-run", "--tag", "sha-abcdef0"], {
    input: "http://insecure.example\n", encoding: "utf8"
  });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /HTTPS-Domain/);
});

test("installer never rewrites an existing local env file", async () => {
  const text = await read("ops/install.sh");
  assert.match(text, /\[\[ ! -e \.env \]\]/);
  assert.match(text, /ln "\$tmp_file" \.env/);
  assert.match(text, /--dry-run/);
  assert.doesNotMatch(text, /docker compose down/);
});

test("installer defaults to latest without requiring --tag", () => {
  const input = [
    "https://portal.latest.example",
    "customer-latest",
    "ghcr.io/rgies/ai-xforce-community",
    "n",
    "2",
    "3199",
    "customer-latest-web"
  ].join("\n") + "\n";
  const run = spawnSync("bash", [installer.pathname, "--dry-run"], { input, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /ghcr\.io\/rgies\/ai-xforce-community:latest/);
  assert.match(run.stdout, /DRY RUN/);
});

test("installer still supports an explicit immutable image tag", () => {
  const input = [
    "https://portal.pinned.example",
    "customer-pinned",
    "ghcr.io/rgies/ai-xforce-community",
    "n",
    "2",
    "3199",
    "customer-pinned-web"
  ].join("\n") + "\n";
  const run = spawnSync("bash", [installer.pathname, "--dry-run", "--tag", "sha-abcdef0"], {
    input, encoding: "utf8"
  });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /ghcr\.io\/rgies\/ai-xforce-community:sha-abcdef0/);
});
