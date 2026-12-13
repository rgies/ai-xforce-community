import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("Nachricht zwischen Menschen geht nur mit Identität und Text an /human-log", () => {
  const moduleUrl = new URL("../src/lib/workforce-gateway.ts", import.meta.url).href;
  const run = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", [
    'import {createWorkforceGateway} from ' + JSON.stringify(moduleUrl) + ';',
    'let url,sent;globalThis.fetch=async(u,o)=>{url=String(u);sent=JSON.parse(o.body);return new Response("{}");};',
    'const g=createWorkforceGateway({version:2,directoryUrl:"https://example.test/webhook/ai-xforce/directory",headerToken:"t",updatedAt:""});',
    'await g.logHumanMessage({sessionId:"a".repeat(40),message:"  Raum 3  ",userContext:{personId:"portal:"+"b".repeat(40),displayName:"Lena",role:"user",type:"human",channel:"PortalChat",personalContext:{addressName:"Lena"},taskTeamIds:["x"]}});',
    'if(!url.endsWith("/webhook/ai-xforce/human-log"))throw Error(url);',
    'if(sent.message!=="Raum 3"||Object.keys(sent.userContext).sort().join()!=="channel,displayName,personId,role,type")throw Error(JSON.stringify(sent));',
    'let bad=false;try{await g.logHumanMessage({sessionId:"x",message:"a",userContext:{personId:"portal:"+"b".repeat(40)}})}catch{bad=true}if(!bad)throw Error("invalid session accepted");',
    'console.log("PASS");',
  ].join("\n")], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /PASS/);
});

test("Protokolleintrag erst nach gespeicherter Nachricht, optional und nur mit humanLogVersion", () => {
  const route = read("src/app/api/chat/conversations/[id]/messages/route.ts"), server = read("src/lib/human-log-server.ts");
  assert.ok(route.indexOf("await beginUserMessage(") < route.indexOf("logHumanMessageSoon("));
  assert.ok(route.indexOf('started === "duplicate"') < route.indexOf("logHumanMessageSoon("));
  assert.match(server, /humanLogVersion === 1/);
  assert.match(server, /catch \{ \/\* optional/);
  assert.match(server, /void \(async \(\) =>/);
});
