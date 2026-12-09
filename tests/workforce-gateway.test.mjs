import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const gatewayModule = new URL("../src/lib/workforce-gateway.ts", import.meta.url).href;

test("portal reads only the protected fachliche n8n directory facade", () => {
  const code = [
    'import { createWorkforceGateway } from ' + JSON.stringify(gatewayModule) + ';',
    'const calls = [];',
    'globalThis.fetch = async (url, opts) => {',
    '  calls.push({url: String(url), opts});',
    '  return new Response(JSON.stringify({version: 1, agents: [',
    '    {id: "agent-mia", name: "Mia", email: "mia@example.test"}',
    '  ], experts: [{name: "Anton", description: "Recht"}]}),',
    '    {status: 200, headers: {"Content-Type": "application/json"}});',
    '};',
    'const gateway = createWorkforceGateway({version: 2,',
    '  directoryUrl: "http://n8n:5678/webhook/ai-xforce/directory",',
    '  headerToken: "long-test-webhook-token", updatedAt: ""});',
    'const response = await gateway.getDirectory();',
    'if (response.agents.length !== 1 || response.agents[0].name !== "Mia"',
    ' || response.experts.length !== 1 || response.experts[0].name !== "Anton")',
    '  throw Error("Invalid directory output");',
    'if (calls.length !== 1 ||',
    '  calls[0].url !== "http://n8n:5678/webhook/ai-xforce/directory" ||',
    '  calls[0].opts.headers["X-Internal-Token"] !== "long-test-webhook-token" ||',
    '  calls[0].opts.method !== "GET") throw Error("Wrong endpoint or auth");',
    'console.log("pass");',
  ].join("\n");
  const run = spawnSync(process.execPath,
    ["--experimental-strip-types", "--input-type=module", "-e", code],
    { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /pass/);
});

test("invalid facade responses and HTTP auth failures are rejected", () => {
  const code = [
    'import { createWorkforceGateway } from ' + JSON.stringify(gatewayModule) + ';',
    'let count = 0;',
    'globalThis.fetch = async () => {',
    '  count++;',
    '  if (count === 1) return new Response("Unauthorized", {status:401});',
    '  return new Response(JSON.stringify({data: [{id:"workflow"}]}), {status:200});',
    '};',
    'const gateway = createWorkforceGateway({version:2,',
    '  directoryUrl:"https://example.test/webhook/directory",',
    '  headerToken:"long-test-webhook-token", updatedAt:""});',
    'for (const expectation of ["HTTP 401", "Ungültiges Verzeichnisformat"]) {',
    '  try { await gateway.getDirectory(); throw Error("Unexpected success"); }',
    '  catch(e) { if (!String(e.message).includes(expectation)) throw e; }',
    '}',
    'console.log("pass");',
  ].join("\n");
  const run = spawnSync(process.execPath,
    ["--experimental-strip-types", "--input-type=module", "-e", code],
    { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /pass/);
});

test("direct n8n REST code and manual workflow allowlisting were removed", () => {
  const gateway = read("src/lib/workforce-gateway.ts");
  const config = read("src/lib/workforce-config.ts");
  const form = read("src/components/workforce-settings.tsx");
  const output = read("src/components/agents-overview.tsx");
  const guard = read("src/lib/workforce-auth.ts");
  assert.match(gateway, /method: "GET"/);
  assert.match(gateway, /X-Internal-Token/);
  assert.doesNotMatch(gateway + form + output, /api\/v1\/workflows|X-N8N-API-KEY|agentWorkflowIds/);
  assert.match(config, /if \(value\.version === 1\) return null/);
  assert.match(config, /version: 2/);
  assert.match(config, /mode: 0o600/);
  assert.doesNotMatch(config.match(/export function publicWorkforceConfig[\s\S]*/)?.[0] || "",
    /headerToken:/);
  assert.match(guard, /getSession/);
  assert.match(read("src/app/api/workforce/config/route.ts"), /admin: true, system: true, write: true/);
  assert.match(read("src/app/api/workforce/directory/route.ts"), /guardWorkforceRequest/);
  assert.match(output, /experts\.map/);
});

test("optional n8n version uses the protected sibling endpoint and tolerates older facades", () => {
  const code = [
    'import { createWorkforceGateway } from ' + JSON.stringify(gatewayModule) + ';',
    'const calls = [];',
    'const replies = [{version:1,n8nVersion:"v2.49.9"}, {version:1,n8nVersion:"2.50.0-beta.1"}, {version:1,n8nVersion:"https://bad.test"}, {version:2,n8nVersion:"v2.49.9"}, {version:1,n8nVersion:null}];',
    'globalThis.fetch = async (url, opts) => {',
    '  calls.push({url:String(url),opts});',
    '  if (replies.length) return new Response(JSON.stringify(replies.shift()));',
    '  if(calls.length===6) return new Response("Not found",{status:404});',
    '  throw Error("unreachable");',
    '};',
    'const gateway = createWorkforceGateway({version:2,directoryUrl:"http://n8n:5678/webhook/ai-xforce/directory",headerToken:"test-token",updatedAt:""});',
    'for (const expected of ["v2.49.9","2.50.0-beta.1",null,null,null,null,null]) {',
    '  if(await gateway.getN8nVersion()!==expected) throw Error("Unexpected version");',
    '}',
    'if(calls.length!==7 || calls.some(c=>c.url!=="http://n8n:5678/webhook/ai-xforce/system-version" || c.opts.headers["X-Internal-Token"]!=="test-token" || c.opts.redirect!=="error")) throw Error("Wrong endpoint/auth");',
  ].join("\n");
  const run = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", code], {encoding:"utf8"});
  assert.equal(run.status, 0, run.stderr);
  assert.match(read("src/app/api/workforce/test/route.ts"), /admin: true, system: true/);
});
