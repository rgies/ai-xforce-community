import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
const out=await build({entryPoints:["src/lib/dashboard-portrait-policy.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {projectPortraits,safePortrait,projectJobTitles}=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
const agents=[{id:"allowed-a",name:"A",email:"a@example.com"},{id:"allowed-b",name:"B",email:"b@example.com"}];
const wire=(workflowId,image)=>({memberId:1,profile:JSON.stringify({workflowId,profile:{image,email:"secret",summary:"private"},promptSuffix:"private"})});
test("Use the existing serialized personnel response, match stable workflow ID and project only granted images",()=>{
  const result=projectPortraits(agents,[wire("allowed-a","https://example.com/a.png"),wire("hidden","https://example.com/hidden.png")]);
  assert.deepEqual(result,[{...agents[0],image:"https://example.com/a.png"},{...agents[1],image:undefined}]);
  assert.doesNotMatch(JSON.stringify(result),/hidden|private|secret/);
});
test("Reject unsafe or malformed portraits and ambiguous duplicate records",()=>{
  for(const url of ["http://example.com/a.png","javascript:alert(1)","https://user:pass@example.com/a.png","data:image/svg+xml;base64,AAAA"])assert.equal(safePortrait(url),undefined);
  assert.equal(safePortrait("data:image/png;base64,AAAA"),"data:image/png;base64,AAAA");
  assert.equal(projectPortraits(agents,[wire("allowed-a","https://example.com/a.png"),wire("allowed-a","https://example.com/b.png")])[0].image,undefined);
  assert.equal(projectPortraits(agents,[{profile:"bad json"}])[0].image,undefined);
});
test("Dashboard presence is read-only and personal fallback is owner-scoped",()=>{
  const route=readFileSync("src/app/api/workforce/network-activity/route.ts","utf8");
  assert.match(route,/isAdministrator\(session.user.role\)/);
  assert.match(route,/d.complete !== true/);
  assert.match(route,/c.user_id=\$1/);
  assert.match(route,/canUseAgent\(grants,r.agentId\)/);
  assert.doesNotMatch(route,/export async function POST|X-N8N-API-KEY|\/api\/v1\//);
  const ui=readFileSync("src/components/dashboard-live-network.tsx","utf8");
  assert.match(ui,/prefers-reduced-motion/);
  assert.match(ui,/cancelAnimationFrame/);
  assert.match(ui,/document.hidden/);
  assert.match(ui,/teamMemberSummary\(agentList,people\)/);
  assert.match(ui,/referrerPolicy="no-referrer"/);
});

test("Chat projects only permitted job titles, not other personnel data; duplicates and missing values stay empty",()=>{
  const title=(workflowId,jobTitle)=>({profile:JSON.stringify({workflowId,profile:{jobTitle,image:"private",summary:"private"},promptSuffix:"secret"})});
  const result=projectJobTitles(agents,[title("allowed-a"," Personal-Assistant "),title("hidden","Hidden role")]);
  assert.deepEqual(result,[{...agents[0],jobTitle:"Personal-Assistant"},{...agents[1],jobTitle:undefined}]);
  assert.doesNotMatch(JSON.stringify(result),/hidden|private|secret/i);
  assert.equal(projectJobTitles(agents,[title("allowed-a","First"),title("allowed-a","Second")])[0].jobTitle,undefined);
  assert.equal(projectJobTitles(agents,[title("allowed-a",42)])[0].jobTitle,undefined);
  assert.equal(projectJobTitles(agents,[])[0].jobTitle,undefined);
  const panel=readFileSync("src/components/chat-panel.tsx","utf8");
  assert.match(panel,/include=jobTitle/);
  assert.match(panel,/<small>\{agent\.jobTitle\}<\/small>/);
  assert.doesNotMatch(panel,/<small>\{agent\.email\}<\/small>/);
  const route=readFileSync("src/app/api/workforce/directory/route.ts","utf8");
  assert.match(route,/projectJobTitles\(permitted, rows\)/);
});

test("Activity Focus is driven by confirmed running status and preserves synchronized geometry",()=>{
  const ui=readFileSync("src/components/dashboard-live-network.tsx","utf8");
  const css=readFileSync("src/components/dashboard-live-network.css","utf8");
  for(const name of ["mc-live-focus-halo","mc-live-ring-primary","mc-live-ring-secondary","mc-live-orbit-track","mc-live-energy-orbit","mc-live-flow","mc-live-work-label"])assert.ok(ui.includes(name),name);
  assert.match(ui,/visualStatus\(a\)==="running"&&<g className="mc-live-work-label"/);
  assert.match(ui,/flows\[i\]\?\.setAttribute\("x2",String\(x\)\);flows\[i\]\?\.setAttribute\("y2",String\(y\)\)/);
  assert.match(ui,/y\/graphHeight\*100/);
  assert.match(css,/\.mc-live-node\.running \.mc-live-ring-secondary\{animation-delay:1\.3s\}/);
  assert.match(css,/\.mc-live-avatar\.running\{transform:translate\(-50%,-50%\) scale\(1\.13\)/);
  assert.match(css,/\.mc-live-node\.running \.mc-live-node-portrait\{transform:scale\(1\.13\)/);
  assert.match(css,/\.mc-live-flow\.running\{[^}]*animation:mc-live-travel/);
  assert.match(css,/@media\(prefers-reduced-motion:reduce\)\{[\s\S]*\.mc-live-flow\.running\{animation:none\}/);
  assert.doesNotMatch(css,/\.(?:waiting|pending)[^{]*\{[^}]*animation:/);
  assert.match(readFileSync("src/components/activity-provider.tsx","utf8"),/nextPollDelay\(value\)/);
});

test("Chat portraits share the authorized directory metadata read and follow the actual message/recipient ID",()=>{
  const row={profile:JSON.stringify({workflowId:"allowed-a",profile:{image:"https://example.com/a.png",jobTitle:"Scout",summary:"private"}})};
  const result=projectPortraits(projectJobTitles(agents,[row]),[row]);
  assert.equal(result[0].image,"https://example.com/a.png");
  assert.equal(result[0].jobTitle,"Scout");
  assert.equal(result[1].image,undefined);
  assert.doesNotMatch(JSON.stringify(result),/private/);
  const route=readFileSync("src/app/api/workforce/directory/route.ts","utf8");
  // Personalakten werden parallel zum Verzeichnis gelesen, aber erst nach der Rechteprüfung ausgewertet.
  assert.equal((route.match(/readPersonnelRows\(config\)/g)||[]).length,1);
  assert.ok(route.indexOf("filterAgents(directory.agents, grants)")<route.indexOf("await personnel"));
  assert.match(route,/const titled = include\.has\("jobTitle"\) \? projectJobTitles\(permitted, rows\)/);
  assert.match(route,/projectPortraits\(titled, rows\)/);
  const panel=readFileSync("src/components/chat-panel.tsx","utf8");
  assert.match(panel,/include=jobTitle,portrait/);
  assert.match(panel,/item\.role === "agent" && <ChatPortrait/);
  assert.match(panel,/agents\.find\(a => a\.id === item\.agentId\)\?\.image/);
  assert.match(panel,/setWaitingAgent\(agent\)/);
  assert.match(panel,/image=\{waitingAgent\?\.image\} thinking/);
  assert.match(panel,/referrerPolicy="no-referrer"/);
  assert.match(panel,/if \(!thinking && !name && \(!image \|\| failed\)\) return null/);
  assert.match(panel,/<span className="chat-sender-initials">\{initials\(name \?\? ""\)\}<\/span>/);
  assert.match(panel,/name=\{item\.agentId !== TEAM_RECIPIENT_ID \? agents\.find/);
  assert.match(panel,/onError=\{\(\) => setFailed\(true\)\}/);
});
