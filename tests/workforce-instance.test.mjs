// Regression: create() sets umask 077 for secrets; the Caddy site file must still be readable by user caddy.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = new URL("../ops/workforce-instance.sh", import.meta.url).pathname;

test("write_caddy creates a world-readable site file under umask 077", () => {
  const sites = mkdtempSync(join(tmpdir(), "caddy-"));
  execFileSync("bash", ["-c", `
    set -e
    systemctl() { :; }; log() { :; }
    eval "$(sed -n '/^write_caddy()/,/reload caddy/p' "$1"; echo '}')"
    umask 077; CADDY_SITES="$2"; name=ws1
    write_caddy portal.example.com 3100 n8n.example.com 5700`, "_", script, sites]);
  assert.equal(statSync(join(sites, "ws1.caddy")).mode & 0o777, 0o644);
});
