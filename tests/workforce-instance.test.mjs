// Regression: create() sets umask 077 for secrets; the Caddy site file must still be readable by user caddy.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = new URL("../ops/workforce-instance.sh", import.meta.url).pathname;

test("write_caddy creates a world-readable site file under umask 077", () => {
  const sites = mkdtempSync(join(tmpdir(), "caddy-"));
  execFileSync("bash", ["-c", `
    set -e
    systemctl() { :; }; log() { :; }
    eval "$(sed -n '/^write_caddy()/,/reload caddy/p' "$1"; echo '}')"
    umask 077; CADDY_SITES="$2"; REPO="$3"; name=ws1
    write_caddy portal.example.com 3100 n8n.example.com 5700`, "_", script, sites, new URL("..", import.meta.url).pathname]);
  assert.equal(statSync(join(sites, "ws1.caddy")).mode & 0o777, 0o644);
  // Maintenance page while the portal is down: readable by Caddy, portal site only, page views only (API clients keep the 502).
  assert.equal(statSync(join(sites, "maintenance.html")).mode & 0o777, 0o644);
  const [portal, n8n] = readFileSync(join(sites, "ws1.caddy"), "utf8").split("n8n.example.com {");
  assert.match(portal, /handle_errors \{[\s\S]*\{err\.status_code\} == 502\n\s*method GET HEAD\n\s*header Accept \*text\/html\*/);
  assert.ok(portal.includes(`root * ${sites}\n`) && portal.includes("rewrite * /maintenance.html"));
  assert.doesNotMatch(n8n, /handle_errors/);
});

test("maintenance page is self-contained: the portal cannot serve any file while it is down", () => {
  const html = readFileSync(new URL("../ops/maintenance.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /\b(?:src|href)=|url\(|@import/);
  assert.match(html, /fetch\("\/api\/health"/);
});

test("reset aborts on a wrong confirmation without touching Docker or files", () => {
  const home = mkdtempSync(join(tmpdir(), "xforce-"));
  const dir = join(home, "ws1");
  mkdirSync(dir);
  for (const f of [".env", "zugang.txt", "instance.json", "instance.state.json"]) writeFileSync(join(dir, f), f === "instance.json" ? "{}" : "x");
  const bin = mkdtempSync(join(tmpdir(), "bin-"));
  writeFileSync(join(bin, "docker"), `#!/bin/sh\ntouch "${join(home, "docker-called")}"\n`);
  chmodSync(join(bin, "docker"), 0o755);
  const r = spawnSync("bash", [script, "reset", "ws1"], {
    input: "ws2\n",
    env: { ...process.env, XFORCE_HOME: home, PATH: `${bin}:${process.env.PATH}` },
  });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr.toString(), /Abgebrochen, nichts geändert/);
  assert.equal(existsSync(join(home, "docker-called")), false);
  assert.equal(readFileSync(join(dir, "instance.state.json"), "utf8"), "x");
});

test("reset_instance_json keeps only the create() fields and clears the n8n API key", () => {
  const dir = mkdtempSync(join(tmpdir(), "inst-"));
  const before = {
    n8nApiUrl: "http://127.0.0.1:5700", n8nApiKey: "old", publicN8nUrl: "https://n8n.example.com",
    internalN8nUrl: "http://n8n:5678", companyName: "Beispiel GmbH", companyDescription: "", ownerEmail: "admin@example.com",
    openAiApiKey: "not-configured", postgres: { host: "postgres" }, openAiKeyConfigured: true, emailSender: "a@example.com",
  };
  writeFileSync(join(dir, "instance.json"), JSON.stringify(before));
  execFileSync("bash", ["-c", `
    set -e
    eval "$(sed -n '/^reset_instance_json()/,/^}/p' "$1")"
    DIR="$2"; reset_instance_json`, "_", script, dir]);
  const after = JSON.parse(readFileSync(join(dir, "instance.json"), "utf8"));
  const { openAiKeyConfigured, emailSender, n8nApiKey, ...kept } = before;
  assert.deepEqual(after, { ...kept, n8nApiKey: "" });
});

test("brand_label writes the company name once, literal and single-quoted", () => {
  const dir = mkdtempSync(join(tmpdir(), "inst-"));
  writeFileSync(join(dir, ".env"), "XFORCE_PROJECT=xforce-ws1\n");
  writeFileSync(join(dir, "instance.json"), JSON.stringify({ companyName: "Müller's $HOME GmbH" }));
  const run = () => execFileSync("bash", ["-c", `
    set -euo pipefail
    eval "$(sed -n '/^json_get()/p;/^brand_label()/,/^}/p' "$1")"
    DIR="$2"; brand_label`, "_", script, dir]);
  run(); run();
  assert.equal(readFileSync(join(dir, ".env"), "utf8"), "XFORCE_PROJECT=xforce-ws1\nPORTAL_BRAND_LABEL='Müller’s $HOME GmbH'\n");
});

test("brand_label keeps an existing PORTAL_BRAND_LABEL", () => {
  const dir = mkdtempSync(join(tmpdir(), "inst-"));
  writeFileSync(join(dir, ".env"), "PORTAL_BRAND_LABEL='Eigenes Label'\n");
  writeFileSync(join(dir, "instance.json"), JSON.stringify({ companyName: "Beispiel GmbH" }));
  execFileSync("bash", ["-c", `
    set -euo pipefail
    eval "$(sed -n '/^json_get()/p;/^brand_label()/,/^}/p' "$1")"
    DIR="$2"; brand_label`, "_", script, dir]);
  assert.equal(readFileSync(join(dir, ".env"), "utf8"), "PORTAL_BRAND_LABEL='Eigenes Label'\n");
});

const adminKeyEnv = (dir, bin, openAiCode) => {
  writeFileSync(join(dir, ".env"), "N8N_HOST_PORT=5700\n");
  writeFileSync(join(dir, "instance.json"), JSON.stringify({ n8nApiKey: "api" }));
  writeFileSync(join(dir, "instance.state.json"), JSON.stringify({ credentials: { "OpenAI Admin": "cred1" } }));
  // Fake curl: OpenAI check answers with the given code; the n8n PATCH body and all argv are recorded.
  writeFileSync(join(bin, "curl"), `#!/bin/sh
echo "$@" >> "${join(dir, "argv")}"
case "$*" in *api.openai.com*) cat > "${join(dir, "openai-stdin")}"; printf '${openAiCode}';; *) cat > "${join(dir, "patch")}";; esac
`);
  chmodSync(join(bin, "curl"), 0o755);
};
const runAdminKey = (dir, bin, key) => spawnSync("bash", ["-c", `
  set -Eeuo pipefail
  die() { echo "FEHLER: $*" >&2; exit 1; }; log() { echo "==> $*"; }
  eval "$(sed -n '/^json_get()/p;/^envval()/p;/^set_openai_admin_key()/,/^}/p' "$1")"
  DIR="$2"; set_openai_admin_key "$3"`, "_", script, dir, key], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });

test("set_openai_admin_key checks the key, sets the header credential and never puts the key in argv", () => {
  const dir = mkdtempSync(join(tmpdir(), "inst-")), bin = mkdtempSync(join(tmpdir(), "bin-"));
  adminKeyEnv(dir, bin, "200");
  const key = "sk-admin-" + "a".repeat(30);
  const r = runAdminKey(dir, bin, key);
  assert.equal(r.status, 0, r.stderr.toString());
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "patch"), "utf8")), { data: { name: "Authorization", value: "Bearer " + key } });
  assert.match(readFileSync(join(dir, "openai-stdin"), "utf8"), new RegExp(`^Authorization: Bearer ${key}\\n$`));
  assert.doesNotMatch(readFileSync(join(dir, "argv"), "utf8"), /sk-admin-/);
  assert.match(readFileSync(join(dir, "argv"), "utf8"), /credentials\/cred1/);
  assert.equal(JSON.parse(readFileSync(join(dir, "instance.json"), "utf8")).openAiAdminKeyConfigured, true);
});

test("set_openai_admin_key rejects project keys and keys OpenAI refuses, without changing n8n", () => {
  for (const [key, code] of [["sk-proj-" + "a".repeat(30), "200"], ["sk-admin-" + "a".repeat(30), "401"]]) {
    const dir = mkdtempSync(join(tmpdir(), "inst-")), bin = mkdtempSync(join(tmpdir(), "bin-"));
    adminKeyEnv(dir, bin, code);
    const r = runAdminKey(dir, bin, key);
    assert.notEqual(r.status, 0);
    assert.equal(existsSync(join(dir, "patch")), false);
    assert.equal(JSON.parse(readFileSync(join(dir, "instance.json"), "utf8")).openAiAdminKeyConfigured, undefined);
  }
});

test("read_openai_admin_key returns the key without the Bearer prefix", () => {
  const dir = mkdtempSync(join(tmpdir(), "inst-"));
  writeFileSync(join(dir, "instance.state.json"), JSON.stringify({ credentials: { "OpenAI Admin": "cred1" } }));
  const out = execFileSync("bash", ["-c", `
    set -euo pipefail
    compose() { echo '[{"id":"cred1","data":{"name":"Authorization","value":"Bearer sk-admin-xyz"}}]'; }
    eval "$(sed -n '/^json_get()/p;/^read_credential()/,/^}/p;/^read_openai_admin_key()/p' "$1")"
    DIR="$2"; read_openai_admin_key`, "_", script, dir]).toString();
  assert.equal(out, "sk-admin-xyz\n");
});

// n8n-update: fake docker records calls; "up" fails for the version in FAIL_VERSION, pg_dump fails with FAIL_DUMP.
const n8nUpdate = (args, { env = {}, latest = "2.50.23", current = "n8nio/n8n:2.49.9" } = {}) => {
  const home = mkdtempSync(join(tmpdir(), "xforce-")), bin = mkdtempSync(join(tmpdir(), "bin-")), dir = join(home, "ws1");
  mkdirSync(dir);
  writeFileSync(join(dir, ".env"), `N8N_HOST_PORT=5700\nN8N_IMAGE=${current}\nPORTAL_HOST_PORT=3100\n`);
  writeFileSync(join(bin, "docker"), `#!/bin/bash
echo "$*" >> "${home}/calls"
case "$*" in
  run*) image="$5"; echo "\${IMAGE_VERSION:-\${image##*:}}";;
  *pg_dump*) echo dump; [[ -z "$FAIL_DUMP" ]];;
  *pg_restore*) cat > "${home}/restored";;
  *"up -d --no-deps n8n") echo "started \${N8N_IMAGE:-$(sed -n 's/^N8N_IMAGE=//p' "${dir}/.env")}" >> "${home}/calls"; ! grep -q "^N8N_IMAGE=.*:$FAIL_VERSION\\$" "${dir}/.env";;
esac
`);
  writeFileSync(join(bin, "curl"), `#!/bin/bash\ncase "$*" in *registry.npmjs.org*) echo '${JSON.stringify({ latest: "3.5.4", stable: "3.5.4", "release-v2": latest })}';; esac\n`);
  for (const f of ["docker", "curl"]) chmodSync(join(bin, f), 0o755);
  // Only the update itself; check() has its own network calls.
  const r = spawnSync("bash", ["-c", `
    script="$1"; shift
    eval "$(sed '/^case "\\$cmd" in/,$d; s|^REPO=.*|REPO=/repo|' "$script")"
    n8n_update "$@"`, script, script, "n8n-update", "ws1", ...args], {
    env: { ...process.env, FAIL_VERSION: "none", ...env, XFORCE_HOME: home, PATH: `${bin}:${process.env.PATH}` },
  });
  const file = (f) => existsSync(join(home, f)) ? readFileSync(join(home, f), "utf8") : "";
  const backups = existsSync(join(dir, "backups")) ? readdirSync(join(dir, "backups")) : [];
  return { status: r.status, err: r.stderr.toString(), calls: file("calls"), restored: file("restored"), backups, dir,
    image: readFileSync(join(dir, ".env"), "utf8").match(/^N8N_IMAGE=(.*)$/m)[1] };
};

test("n8n-update backs up, then moves to the newest 2.x and ignores an exported N8N_IMAGE", () => {
  const r = n8nUpdate([], { env: { N8N_IMAGE: "n8nio/n8n:3.5.4" } });
  assert.equal(r.status, 0, r.err);
  assert.equal(r.image, "n8nio/n8n:2.50.23");
  assert.match(r.calls, /started n8nio\/n8n:2\.50\.23/);
  assert.equal(r.backups.length, 1);
  assert.equal(statSync(join(r.dir, "backups", r.backups[0])).mode & 0o777, 0o600);
  const order = ["pull -q n8nio/n8n:2.50.23", "stop n8n", "pg_dump", "up -d --no-deps n8n"].map((s) => r.calls.indexOf(s));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(order[0] >= 0);
});

test("n8n-update never leaves version 2 and never goes back, without touching the installation", () => {
  const cases = [[["3.5.4"]], [["latest"]], [["stable"]], [["2"]], [["2.49.8"]], [[], { latest: "3.5.4" }],
    [["2.50.23"], { env: { IMAGE_VERSION: "3.5.4" } }], [["2.50.23"], { current: "n8nio/n8n:3.5.4" }], [["2.50.23"], { current: "n8nio/n8n:latest" }]];
  for (const [args, options] of cases) {
    const r = n8nUpdate(args, options);
    assert.notEqual(r.status, 0, JSON.stringify([args, options]));
    assert.equal(r.image, options?.current ?? "n8nio/n8n:2.49.9");
    assert.doesNotMatch(r.calls, /stop n8n|started/);
  }
});

test("n8n-update keeps the old version when the backup fails", () => {
  const r = n8nUpdate([], { env: { FAIL_DUMP: "1" } });
  assert.notEqual(r.status, 0);
  assert.match(r.err, /Sicherung fehlgeschlagen/);
  assert.deepEqual(r.backups, []);
  assert.match(r.calls, /started n8nio\/n8n:2\.49\.9/);
  assert.equal(r.image, "n8nio/n8n:2.49.9");
});

test("n8n-update restores database and version when the new version does not start", () => {
  const r = n8nUpdate([], { env: { FAIL_VERSION: "2.50.23" } });
  assert.notEqual(r.status, 0);
  assert.match(r.err, /läuft wieder mit 2\.49\.9/);
  assert.equal(r.restored, "dump\n");
  assert.ok(r.calls.indexOf("DROP DATABASE n8n") > r.calls.indexOf("pg_restore"));
  assert.match(r.calls, /started n8nio\/n8n:2\.49\.9\n$/);
  assert.equal(r.image, "n8nio/n8n:2.49.9");
  assert.equal(r.backups.length, 1);
});
