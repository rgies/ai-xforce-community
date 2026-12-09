import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("Dashboard is authenticated, uses filtered directory and admin-only prompt data",()=>{
 const page=read("src/app/dashboard/page.tsx"),data=read("src/lib/dashboard-data.ts"),ui=read("src/components/mission-control.tsx");
 assert.match(page,/if \(!session\) redirect\("\/login"\)/);
 assert.match(data,/getDirectoryAccess\(userId,role,config.directoryUrl/);
 assert.match(data,/filterAgents\(directory.agents, grants\)/);
 assert.match(data,/if \(!isSystemAdministrator\(role\)\)/);
 assert.match(data,/return \{ status: "access-unavailable", agents: \[\] \}/);
 assert.match(ui,/admin&&<DashboardCostMetric\/>/);
 assert.doesNotMatch(ui,/PromptMetric|Prompt API/);
 assert.match(ui,/\["Master Prompt","Version "\+p.version,true\]/);
 assert.ok(ui.includes('{admin&&<Suspense fallback={<Loading/>}><Health {...identity}/></Suspense>}'));
 assert.doesNotMatch(data,/X-N8N-API-KEY|\/api\/v1\/|execution_trace/);
});
test("Personal dashboard only aggregates owned chat records without reading message bodies",()=>{
 const data=read("src/lib/dashboard-data.ts");
 assert.equal((data.match(/WHERE (?:c\.)?user_id = \$1/g)||[]).length,3);
 assert.doesNotMatch(data,/m\.content|SELECT \*/);
 assert.match(data,/AT TIME ZONE 'UTC'/);
 assert.match(data,/m.role = 'agent' AND m.status = 'completed'/);
 assert.match(data,/catch \{ return null; \}/);
});
test("Agent deep link is restricted to the live filtered list and does not auto-send",()=>{
 const page=read("src/app/dashboard/chat/page.tsx"),chat=read("src/components/chat-panel.tsx");
 assert.match(page,/initialAgentId=\{initialAgentId\}/);
 assert.match(chat,/const realAgents = directoryResult\.value\.agents \?\? \[\]/);
 assert.match(chat,/realAgents\.find\(a => a.id === initialAgentId\)/);
 assert.match(chat,/const first = initialAgentId \? null/);
});

test("Dashboard cost metric uses the existing admin activity provider and does not request executions",()=>{
 const monitor=read("src/components/activity-monitor.tsx"),provider=read("src/components/activity-provider.tsx");
 const metric=monitor.slice(monitor.indexOf("export function DashboardCostMetric"),monitor.indexOf("export function ActivityBlock"));
 assert.match(metric,/useActivity\(\)/);
 assert.match(metric,/dashboardCostMetric\(providerCosts,providerError/);
 assert.match(metric,/href="\/dashboard\/activity"/);
 assert.doesNotMatch(metric,/fetch\(|requestCost\(|readCost\(/);
 assert.match(provider,/if\(stopped\|\|!admin\|\|document.hidden\|\|providerBusy/);
});
