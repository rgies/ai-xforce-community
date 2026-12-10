// Regression: the OpenAI Admin credential gets a purpose name; existing default names are renamed without touching the secret.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const installer = new URL("../ops/n8n-install.mjs", import.meta.url).pathname;
const NEW = "AI-XForce OpenAI Admin (Kosten, Read only)";

// Mock n8n API: answers the API-key check and credential calls, refuses everything after the credential step.
async function run({ stateCredentials, currentName }) {
  const calls = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      calls.push({ method: req.method, url: req.url, body: body ? JSON.parse(body) : undefined });
      const send = (code, data) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
      if (req.method === "GET" && req.url.startsWith("/api/v1/workflows")) return send(200, { data: [] });
      if (req.method === "GET" && req.url === "/api/v1/credentials/admin1") return send(200, { id: "admin1", name: currentName });
      if (req.method === "PATCH" && req.url === "/api/v1/credentials/admin1") return send(200, { id: "admin1" });
      if (req.method === "POST" && req.url === "/api/v1/credentials") return send(200, { id: "new-" + calls.length });
      send(400, { message: "stop after credentials" });
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const dir = mkdtempSync(join(tmpdir(), "n8n-install-"));
  const url = `http://127.0.0.1:${server.address().port}`;
  writeFileSync(join(dir, "instance.json"), JSON.stringify({
    n8nApiUrl: url, n8nApiKey: "k", publicN8nUrl: "https://n8n.example.com", internalN8nUrl: "http://n8n:5678",
    companyName: "Beispiel GmbH", ownerEmail: "admin@example.com", openAiApiKey: "not-configured",
    postgres: { host: "postgres", port: 5432, database: "n8n", user: "u", password: "p" },
  }));
  writeFileSync(join(dir, "instance.state.json"), JSON.stringify({ credentials: stateCredentials }));
  const child = spawn(process.execPath, [installer, join(dir, "instance.json"), "--state", join(dir, "instance.state.json")]);
  let out = "";
  child.stdout.on("data", (d) => (out += d)); child.stderr.on("data", (d) => (out += d));
  await new Promise((r) => child.on("close", r));
  server.close();
  return { calls, out };
}

test("an existing default-named OpenAI Admin credential is renamed by name only", async () => {
  const { calls, out } = await run({ stateCredentials: { "OpenAI Admin": "admin1" }, currentName: "AI-XForce OpenAI Admin" });
  const patch = calls.filter((c) => c.method === "PATCH");
  assert.deepEqual(patch, [{ method: "PATCH", url: "/api/v1/credentials/admin1", body: { name: NEW } }], out);
  assert.equal(calls.some((c) => c.method === "POST" && c.body?.type === "httpHeaderAuth" && /OpenAI Admin/.test(c.body.name)), false);
});

test("a user-chosen credential name stays", async () => {
  const { calls, out } = await run({ stateCredentials: { "OpenAI Admin": "admin1" }, currentName: "Mein Kosten-Key" });
  assert.equal(calls.some((c) => c.method === "PATCH"), false, out);
});

test("a new installation creates the credential under the purpose name", async () => {
  const { calls, out } = await run({ stateCredentials: {}, currentName: "" });
  const created = calls.filter((c) => c.method === "POST" && c.url === "/api/v1/credentials").map((c) => c.body.name);
  assert.ok(created.includes(NEW), out);
  assert.ok(created.includes("AI-XForce OpenAI"), out);
});
