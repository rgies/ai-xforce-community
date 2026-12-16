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

test("concurrent identical facade reads share one request, later reads fetch fresh", () => {
  const code = [
    'import { createWorkforceGateway, shareRead } from ' + JSON.stringify(gatewayModule) + ';',
    'let calls = 0, fail = false;',
    'globalThis.fetch = async () => {',
    '  calls++; await new Promise(r => setTimeout(r, 20));',
    '  if (fail) return new Response("{}", {status: 500});',
    '  return new Response(JSON.stringify({version: 1, agents: [{id: "agent-mia", name: "Mia " + calls, email: "mia@example.test"}], experts: []}),',
    '    {status: 200, headers: {"Content-Type": "application/json"}});',
    '};',
    'const config = {version: 2, directoryUrl: "http://n8n:5678/webhook/ai-xforce/directory", headerToken: "long-test-webhook-token", updatedAt: ""};',
    'const [a, b, c] = await Promise.all([1, 2, 3].map(() => createWorkforceGateway(config).getDirectory()));',
    'if (calls !== 1) throw Error("concurrent reads not shared: " + calls);',
    'a.agents[0].name = "changed";',
    'if (b.agents[0].name !== "Mia 1" || c.agents[0].name !== "Mia 1") throw Error("callers share mutable data");',
    'const later = await createWorkforceGateway(config).getDirectory();',
    'if (calls !== 2 || later.agents[0].name !== "Mia 2") throw Error("finished read was reused");',
    'const other = createWorkforceGateway({...config, headerToken: "another-long-test-token"});',
    'await Promise.all([createWorkforceGateway(config).getDirectory(), other.getDirectory()]);',
    'if (calls !== 4) throw Error("different access shared a read");',
    'fail = true;',
    'const failed = await Promise.allSettled([createWorkforceGateway(config).getDirectory(), createWorkforceGateway(config).getDirectory()]);',
    'if (calls !== 5 || failed.some(r => r.status !== "rejected")) throw Error("failure not shared once");',
    'fail = false;',
    'await createWorkforceGateway(config).getDirectory();',
    'if (calls !== 6) throw Error("failure was kept");',
    'let n = 0; await Promise.all([shareRead("k", async () => ++n), shareRead("k", async () => ++n)]);',
    'if (n !== 1) throw Error("shareRead did not coalesce");',
    // Eine Abfrage, die nie endet, darf spätere Aufrufer nicht dauerhaft blockieren.
    'const stuck = await Promise.allSettled([shareRead("s", () => new Promise(() => {}), 50), shareRead("s", async () => "x", 50)]);',
    'if (stuck.some(r => r.status !== "rejected")) throw Error("stuck read did not time out");',
    'if (await shareRead("s", async () => "fresh", 50) !== "fresh") throw Error("stuck read was kept");',
    'console.log("pass");',
  ].join("\n");
  const run = spawnSync(process.execPath,
    ["--experimental-strip-types", "--input-type=module", "-e", code],
    { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /pass/);
});

test("page loads coalesce n8n reads and do not queue optional requests before the main data", () => {
  assert.match(read("src/lib/team-directory-gateway.ts"), /shareRead\(sharedReadKey\("teams"/);
  assert.match(read("src/lib/personnel-metadata.ts"), /shareRead\(sharedReadKey\("personnel"/);
  assert.match(read("src/lib/inbox-server.ts"), /return shareRead\("inbox\\n" \+ user\.id/);
  // Teams-Seite: Kataloge (Stakeholder, Experten, Skills) erst nach dem ersten Teamstand.
  const teams = read("src/components/teams-workspace.tsx");
  assert.match(teams, /if\(!admin\|\|!catalogsDue\)return;/);
  assert.match(teams, /setSyncing\(false\);setCatalogsDue\(true\);/);
  // Chat: Menschen parallel zum Agentenverzeichnis.
  const chat = read("src/components/chat-panel.tsx");
  assert.ok(chat.indexOf('const peopleRequest = api<{ people: Person[] }>("/api/chat/people")') < chat.indexOf('"/api/workforce/directory?include=jobTitle,portrait"'));
  const teamsRoute = read("src/app/api/workforce/teams/route.ts");
  assert.ok(teamsRoute.indexOf("const personnelRead = readPersonnelSnapshot(config);") < teamsRoute.indexOf("await createWorkforceGateway(config).getDirectory()"));
});

test("dashboard and activity page do not wait for personnel and directory one after another", () => {
  const visual = read("src/lib/dashboard-portraits.ts");
  assert.ok(visual.indexOf("const personnel = config ? readPersonnelRows(config)") < visual.indexOf("await dashboardDirectory(userId, role)"));
  const page = read("src/app/dashboard/activity/page.tsx");
  assert.match(page, /<Suspense fallback=\{<div className="mc-card mc-muted" role="status">Wird geladen …<\/div>\}><Monitor /);
  assert.ok(page.indexOf("redirect(\"/dashboard\")") < page.indexOf("<Suspense"));
});
