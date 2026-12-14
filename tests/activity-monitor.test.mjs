import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
const out=await build({entryPoints:["src/lib/activity-policy.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {executionCostPrefix,executionCostQuality,parseExecutionRows,parseCost,parseHistory,parseCatalog,activityKind,matchesActivityKind,parseWorkLog,classifyWorkRows,workMetrics,activityStamp,mergeExecutionRows,summarizeActivity,durationMs,parseTrace,reconcileLiveHistory,selectCostBatch,parseCostBatch,visibleCostTotal}=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
const base={executionId:"123",workflowId:"workflow-1",status:"success",mode:"webhook",startedAt:"2026-11-29T12:00:00.000Z",stoppedAt:"2026-11-29T12:00:01.000Z",waitTill:null,diagnostic:false};
test("execution metadata is bounded and payloads are never forwarded",()=>{
 const [r]=parseExecutionRows([{...base,payload:{secret:"private"},userInput:"private"}],50);
 assert.deepEqual(r,base);
 assert.throws(()=>parseExecutionRows([{...base,executionId:"https://bad"}],50));
 assert.throws(()=>parseExecutionRows(Array(51).fill(base),50));
 assert.equal(parseHistory({version:1,rows:[base],nextCursor:"opaque",asOf:base.stoppedAt}).nextCursor,"opaque");
});
test("same execution dedupes; completed status wins over racing live snapshot",()=>{
 const running={...base,status:"running",stoppedAt:null};
 assert.deepEqual(mergeExecutionRows([base],[running]),[base]);
 assert.equal(mergeExecutionRows([base],[{...base,executionId:"124"}]).length,2);
 assert.equal(durationMs(running,Date.parse(base.startedAt)+1500),1500);
 assert.equal(durationMs(base,0),1000);
});
test("missing costs never become zero and summaries expose coverage",()=>{
 const cost=parseCost({version:1,executionId:"123",costEur:0,coverageComplete:false},"123");
 assert.equal(cost.costEur,null);
 const priced=parseCost({version:1,executionId:"123",costEur:.04,coverageComplete:true,quality:"exact",models:["model"],tokens:100},"123");
 const other={...base,executionId:"124"},diagnostic={...base,executionId:"125",diagnostic:true};
 const rows=[base,base,other,diagnostic];
 const s=summarizeActivity(rows,new Map([["123",priced]]),false,base.stoppedAt,"Europe/Berlin",true);
 assert.equal(s.count,3);assert.equal(s.costEur,.04);assert.equal(s.costCount,1);assert.equal(s.costEligibleCount,2);assert.equal(s.diagnosticCount,1);assert.equal(s.complete,false);assert.equal(s.candidateId,"124");
 assert.equal(summarizeActivity([other],new Map(),true,base.stoppedAt,"UTC",false).costEur,null);
 assert.equal(summarizeActivity([other],new Map(),true,base.stoppedAt,"UTC",false,new Set(["124"])).candidateId,null);
});
test("history, summary, cost routes are admin-gated and share a single browser polling scheduler",()=>{
 const route=readFileSync("src/app/api/workforce/network-activity/route.ts","utf8");
 const provider=readFileSync("src/components/activity-provider.tsx","utf8");
 const network=readFileSync("src/components/dashboard-live-network.tsx","utf8");
 const page=readFileSync("src/app/dashboard/activity/page.tsx","utf8");
 assert.match(route,/if\(view!=="live"&&!isAdministrator\(session.user.role\)\)/);
 assert.match(page,/if\(!isAdministrator\(session.user.role\)\)redirect/);
 assert.match(provider,/lastRecent.current<30_000/);
 assert.match(provider,/summaryDue=Date.now\(\)\+60_000/);
 assert.doesNotMatch(provider,/void requestCost\(data.candidateId/);
 assert.match(network,/useActivity\(\)/);assert.doesNotMatch(network,/fetch\(/);
 assert.match(readFileSync("src/components/dashboard-activity-chart.tsx","utf8"),/Meine Anfragen/);
});

test("Trace projection strips raw messages and payloads and is bounded",()=>{
 const t=parseTrace({version:1,executionId:"123",calls:[{nodeName:"Model",model:"m",inputTokens:10,outputTokens:20,payloadPreview:"secret"}],errorNodes:["Node"],userInputPreview:"secret"},"123");
 assert.equal(t.calls[0].inputTokens,10);
 assert.doesNotMatch(JSON.stringify(t),/secret|payloadPreview/);
 assert.throws(()=>parseTrace({version:1,executionId:"123",calls:Array(51).fill({}),errorNodes:[]},"123"));
});

test("confirmed live snapshot never continues a stopped execution's stale running timer",()=>{
 const running={...base,status:"running",stoppedAt:null};
 assert.equal(reconcileLiveHistory([running],[],true)[0].status,"unknown");
 assert.equal(reconcileLiveHistory([running],[],false)[0].status,"running");
 assert.equal(reconcileLiveHistory([running],[running],true)[0].status,"running");
 assert.equal(reconcileLiveHistory([base],[running],true)[0].status,"success");
});

test("batch prioritizes model hints without assuming nonbillable workflows cost zero",()=>{
 const a={...base,executionId:"124",workflowId:"model"},b={...base,executionId:"125",workflowId:"unknown"},d={...base,executionId:"126",diagnostic:true};
 assert.deepEqual(selectCostBatch([base,b,a,d],new Set(),[{id:"model",name:"Model",modelHint:true},{id:base.workflowId,name:"Other",modelHint:false}]),["124","125","123"]);
 assert.deepEqual(selectCostBatch([a,b],new Set(["124"]),[]),["125"]);
 assert.equal(selectCostBatch(Array.from({length:20},(_,i)=>({...base,executionId:String(i+1)})),new Set(),[]).length,12);
 assert.deepEqual(parseCostBatch({version:1,results:[{version:1,executionId:"123",costEur:0,coverageComplete:true}]},["123","124"]).map(c=>c.costEur),[0]);
 assert.throws(()=>parseCostBatch({version:1,results:[{version:1,executionId:"999",costEur:0,coverageComplete:true}]},["123"]));
});
test("zero partial cost is unknown, positive partial remains visible",()=>{
 assert.equal(visibleCostTotal([0],false),null);
 assert.equal(visibleCostTotal([0],true),0);
 assert.equal(visibleCostTotal([.02],false),.02);
 const c=parseCost({version:1,executionId:"123",costEur:0,coverageComplete:true},"123");
 assert.equal(summarizeActivity([base,{...base,executionId:"124"}],new Map([["123",c]]),true,base.stoppedAt,"UTC",false).costEur,null);
});

const trendOut=await build({entryPoints:["src/lib/activity-trend-policy.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {trendRanges,combineTrend,selectTrendDays}=await import("data:text/javascript;base64,"+Buffer.from(trendOut.outputFiles[0].text).toString("base64"));
test("trend uses local calendar days and 12 calendar months, including DST",()=>{
 const now=Date.parse("2026-03-30T12:00:00Z"),days=trendRanges("days","Europe/Berlin",now);
 assert.equal(days.length,30);
 assert.equal(days.at(-1).key,"2026-03-30");
 const dst=days.find(d=>d.key==="2026-03-29");
 assert.equal(Date.parse(dst.until)-Date.parse(dst.since),23*3600000);
 const months=trendRanges("months","Europe/Berlin",now);
 assert.equal(months[0].key,"2025-04-01");
 assert.equal(combineTrend("months",months,new Map()).buckets.length,12);
});
test("unread days and incomplete zero cost never become zero totals",()=>{
 const ranges=trendRanges("days","UTC",Date.parse("2026-11-29T12:00:00Z")),key=ranges.at(-1).key;
 const day={count:2,complete:true,costEur:0,costCount:1,eligible:2,costCompleteCount:1,pending:1,unfinished:0,asOf:"2026-11-29T12:00:00Z"};
 const trend=combineTrend("days",ranges,new Map([[key,day]]));
 assert.equal(trend.costEur,null);assert.equal(trend.buckets.at(-1).costEur,null);assert.equal(trend.buckets[0].count,null);assert.equal(trend.loadedDays,1);assert.equal(trend.complete,false);
 assert.equal(selectTrendDays(ranges,new Map(),Date.parse(day.asOf)).length,3);
});
test("agent filter fetches workflow-scoped history instead of scanning unrelated executions",()=>{
 const server=readFileSync("src/lib/activity-server.ts","utf8"),monitor=readFileSync("src/components/activity-monitor.tsx","utf8"),route=readFileSync("src/app/api/workforce/network-activity/route.ts","utf8");
 assert.match(server,/readHistory\(config,c,since,until,id\)/);assert.match(server,/page\.rows\.some\(r=>r\.workflowId!==id\)/);
 assert.match(route,/view==="workActivity"/);assert.match(server,/readHistory\(config,cursor,since,until,s.id,s.status\)/);assert.match(server,/view:"workLog"/);assert.match(server,/view:"workMetadata"/);assert.match(readFileSync("src/components/activity-provider.tsx","utf8"),/view:"workActivity"/);
});

const providerOut=await build({entryPoints:["src/lib/provider-cost-policy.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {lastGoodProviderCosts,parseProviderCosts,providerCostPeriod,providerCostTrend,providerCostRefreshMs,providerCostMoney,providerCostBreakdown,dashboardCostMetric}=await import("data:text/javascript;base64,"+Buffer.from(providerOut.outputFiles[0].text).toString("base64"));
const providerFixture=()=>({version:1,source:"openai",currency:"USD",scope:"organization",budgetUsd:120,asOf:"2026-11-29T07:00:00Z",days:trendRanges("months","UTC",Date.parse("2026-11-29T07:00:00Z")).map(r=>({day:r.key,amountUsd:r.key==="2026-11-29"?1.25:r.key==="2026-11-28"?-0.25:r.key==="2026-10-01"?35.79:r.key.startsWith("2026-11")?0:null}))});
test("provider totals are UTC native USD, credits are signed, missing days remain unknown",()=>{
 const data=parseProviderCosts(providerFixture());
 assert.equal(providerCostPeriod(data,1).amountUsd,1.25);
 assert.equal(providerCostPeriod(data,7).amountUsd,1);
 assert.equal(providerCostPeriod(data,"month").amountUsd,1);
 const trend=providerCostTrend(data,"months");
 assert.equal(trend.buckets.length,12);assert.equal(trend.buckets[0].amountUsd,null);assert.equal(trend.complete,false);
 assert.equal(trend.amountUsd,36.79);assert.equal(providerCostTrend(data,"days").buckets.length,30);
});
test("provider validator rejects duplicate days, malformed values and wrong currency",()=>{
 const x=providerFixture();
 assert.throws(()=>parseProviderCosts({...x,currency:"EUR"}));
 assert.throws(()=>parseProviderCosts({...x,days:x.days.slice(1)}));
 assert.throws(()=>parseProviderCosts({...x,days:[x.days[0],...x.days.slice(0,-1)]}));
 assert.throws(()=>parseProviderCosts({...x,days:x.days.map((r,i)=>i===0?{...r,amountUsd:"0"}:r)}));
});
test("provider costs keep the last valid value while a refresh is slow or fails",async()=>{
 const read=lastGoodProviderCosts(2),a=parseProviderCosts(providerFixture()),b={...a,budgetUsd:99};
 assert.equal(await read("k",async()=>a),a);
 let release;const slow=new Promise(r=>release=r);
 assert.equal(await read("k",()=>slow),a);
 release(b);await slow;await new Promise(r=>setImmediate(r));
 assert.equal(await read("k",()=>Promise.reject(Error("timeout"))),b);
 assert.equal(await read("k",()=>{throw Error("Cache busy");}),b);
 await assert.rejects(read("other",()=>Promise.reject(Error("timeout"))));
});
test("provider cost route is cached, activity aggregation does not request execution cost backfill",()=>{
 const server=readFileSync("src/lib/activity-server.ts","utf8"),provider=readFileSync("src/components/activity-provider.tsx","utf8"),monitor=readFileSync("src/components/activity-monitor.tsx","utf8"),route=readFileSync("src/app/api/workforce/network-activity/route.ts","utf8");
 assert.match(server,/providerCostCache=boundedCache<ProviderCosts>\(2,providerCostRefreshMs\)/);assert.match(server,/providerCostLastGood\(key,\(\)=>providerCostCache\(key,/);
 assert.match(provider,/providerDue\.current=Date\.now\(\)\+providerCostRefreshMs\(data\)/);
 assert.match(route,/view==="providerCosts"/);assert.doesNotMatch(server,/fillCostBatch/);assert.doesNotMatch(provider,/data\.costPending/);
 assert.match(monitor,/providerCostPeriod\(providerCosts,period\)/);assert.match(provider,/chartMode!=="activity"/);
});

test("Cache usage is exact-only, handles writes separately and never invents zero",()=>{
 const base={version:1,executionId:"123",calls:[],errorNodes:[]};
 const cache={inputTokens:1000,cachedTokens:400,write30mTokens:300,write12hTokens:200,uncachedTokens:100,quality:"exact_aggregate"};
 assert.deepEqual(parseTrace({...base,cache},"123").cache,cache);
 assert.equal(parseTrace(base,"123").cache,null);
 assert.equal(parseTrace({...base,cache:{...cache,quality:"estimate"}},"123").cache,null);
 assert.equal(parseTrace({...base,cache:{...cache,uncachedTokens:0}},"123").cache,null);
 assert.equal(parseTrace({...base,cache:{...cache,cachedTokens:null}},"123").cache,null);
});


test("productive activity excludes explicit technical workflows but never registered agents",()=>{
 const agents=new Set(["agent"]),systems=new Set(["system","agent"]);
 assert.equal(activityKind({...base,workflowId:"agent",diagnostic:true},agents,systems),"agent");
 assert.equal(activityKind({...base,workflowId:"system"},agents,systems),"system");
 assert.equal(activityKind({...base,diagnostic:true},agents,systems),"system");
 assert.equal(activityKind(base,agents,systems),"system");
 assert.equal(activityKind(base,agents,systems,new Set([base.workflowId])),"workflow");
 assert.equal(matchesActivityKind("system","productive"),false);
 assert.equal(matchesActivityKind("system","all"),true);
 assert.equal(matchesActivityKind("system","system"),true);
 assert.equal(matchesActivityKind("workflow","productive"),true);
 assert.equal(matchesActivityKind("agent","productive"),true);
 assert.equal(parseCatalog({version:1,workflows:[{id:"system",name:"Technical",system:true} ]})[0].system,true);
 assert.equal(parseCatalog({version:1,workflows:[{id:"old",name:"Legacy"}]})[0].system,undefined);
 const monitor=readFileSync("src/components/activity-monitor.tsx","utf8");
 assert.match(monitor,/useState<"agent"\|"workflow"\|"error"\|"system">\("agent"\)/);
 assert.match(monitor,/setSystemView\(kind==="system"\)/);
});

test("specialized reports, mixed portal chat and direct agent runs are joined exactly once",()=>{
 const agents=[{id:"mia",name:"Mia"},{id:"leon",name:"Leon"}];
 const catalog=[{id:"report",name:"Email report",agentId:"mia"},{id:"api",name:"Portal API",system:true},{id:"research",name:"Research",automation:true}];
 const exec=(executionId,workflowId)=>({...base,executionId,workflowId});
 const log=(executionId,workflowId,agentName,sourceChannel)=>({executionId,workflowId,agentName,sourceChannel,loggedAt:base.stoppedAt});
 const raw=[exec("1","mia"),exec("2","report"),exec("3","api"),exec("4","new-api"),exec("5","research"),exec("6","api")];
 const logs=[log("1","mia","Mia","Calendar"),log("2","report","Mia","Email Report"),log("2","report","Mia","Email Report"),log("3","api","Leon","PortalChatRestricted"),log("7","report","Mia","Email Report")];
 const result=classifyWorkRows(raw,logs,agents,catalog),find=id=>result.rows.find(r=>r.executionId===id);
 assert.equal(result.conflicts,0);assert.equal(find("2").agentId,"mia");assert.equal(find("2").sourceChannel,"Email Report");
 assert.equal(find("3").agentId,"leon");assert.equal(find("4").kind,"system");assert.equal(find("5").kind,"workflow");assert.equal(find("6").kind,"system");
 assert.equal(find("7").status,"unknown");assert.equal(find("7").startedAt,null);assert.equal(durationMs(find("7"),0),null);assert.equal(activityStamp(find("7")),base.stoppedAt);
 assert.deepEqual(workMetrics(result.rows),{count:4,activeAgents:2,completed:3,success:3,errors:0,unknown:1});
 assert.equal(mergeExecutionRows([find("3")],[{...exec("3","api"),kind:"system"}])[0].kind,"agent");
});
test("work log validation strips payloads and conflicting execution links never attribute unrelated work",()=>{
 const log={executionId:"1",workflowId:"report",agentName:"Mia",sourceChannel:"Email Report",loggedAt:base.stoppedAt,userInput:"private",agentOutput:"private",personId:"private"};
 const parsed=parseWorkLog({version:1,rows:[log],complete:true,unlinked:0,asOf:base.stoppedAt});
 assert.doesNotMatch(JSON.stringify(parsed),/private|userInput|agentOutput|personId/);
 assert.throws(()=>parseWorkLog({version:1,rows:[{...log,executionId:"bad"}],complete:true,unlinked:0,asOf:base.stoppedAt}));
 const result=classifyWorkRows([{...base,executionId:"1",workflowId:"unrelated"}],parsed.rows,[{id:"mia",name:"Mia"}],[]);
 assert.equal(result.conflicts,1);assert.equal(result.rows[0].kind,"system");
});
test("runtime agent logs attribute executions of the shared agent runtime to the agent",()=>{
 const log={executionId:"9",workflowId:"runtime-1",agentName:"Alex",sourceChannel:"PortalChat",loggedAt:base.stoppedAt};
 const agents=[{id:"runtime-1",name:"Alex"}];
 const ok=classifyWorkRows([{...base,executionId:"9",workflowId:"masterRuntime01"}],[log],agents,[]);
 assert.equal(ok.conflicts,0);assert.equal(ok.rows[0].kind,"agent");assert.equal(ok.rows[0].agentId,"runtime-1");assert.equal(ok.rows[0].agentName,"Alex");
 const unknown=classifyWorkRows([{...base,executionId:"9",workflowId:"masterRuntime01"}],[{...log,workflowId:"runtime-2"}],agents,[]);
 assert.equal(unknown.conflicts,1);assert.equal(unknown.rows[0].kind,"system");
 // An agent whose personnel workflowId is the shared runtime workflow must not take over other agents' runs.
 const shared=[{id:"masterRuntime01",name:"Ted"},...agents];
 const own=classifyWorkRows([{...base,executionId:"9",workflowId:"masterRuntime01"},{...base,executionId:"10",workflowId:"masterRuntime01"}],[log,{...log,executionId:"10",workflowId:"masterRuntime01",agentName:"Ted"}],shared,[]);
 assert.equal(own.rows.find(r=>r.executionId==="9").agentName,"Alex");assert.equal(own.rows.find(r=>r.executionId==="10").agentName,"Ted");
});
test("agent activity uses shared visible-tab scheduler, seven-day default and no raw system polling by default",()=>{
 const provider=readFileSync("src/components/activity-provider.tsx","utf8"),monitor=readFileSync("src/components/activity-monitor.tsx","utf8");
 assert.match(provider,/useState<Period>\(7\)/);assert.match(provider,/!systemView\|\|document.hidden/);
 assert.match(provider,/void readSummary\(\)/);assert.doesNotMatch(monitor,/Agenten aktualisieren|Nächste Kosten ermitteln/);
 assert.match(monitor,/KI-Arbeit/);assert.match(monitor,/Automatisierungen/);assert.match(monitor,/Agenten-Erfolgsquote/);
});

test("dashboard activity preview shows at most six latest agent activities without limiting the full monitor",()=>{
 const monitor=readFileSync("src/components/activity-monitor.tsx","utf8");
 const preview=monitor.split("export function ActivityBlock(")[1].split("function Metric(")[0];
 assert.match(preview,/reconcileLiveHistory[^\n]+\.filter\([^\n]+\.slice\(0,6\)/);
 assert.match(monitor,/rows\.slice\(0,limit\)\.map/);
});

test("provisional usage only substitutes missing current UTC costs, never adds to billing",()=>{
 const x=providerFixture(),idx=x.days.length-1;
 x.days[idx]={...x.days[idx],amountUsd:null,provisionalUsd:2.5,provisionalQuality:"usage_estimate",provisionalPartial:true};
 const data=parseProviderCosts(x),day=providerCostPeriod(data,1),month=providerCostPeriod(data,"month");
 assert.equal(day.amountUsd,2.5);assert.equal(day.knownDays,0);assert.equal(day.provisionalDays,1);assert.equal(day.complete,false);assert.equal(day.provisionalPartial,true);assert.equal(month.amountUsd,2.25);
 x.days[idx]={day:x.days[idx].day,amountUsd:1.75};const billed=providerCostPeriod(parseProviderCosts(x),1);assert.equal(billed.amountUsd,1.75);assert.equal(billed.provisionalDays,0);
 x.days[idx]={...x.days[idx],provisionalUsd:2.5,provisionalQuality:"usage_estimate",provisionalPartial:true};assert.throws(()=>parseProviderCosts(x));
});
test("USD execution costs are optional for old installations and preserve unknown values",()=>{
 const x={version:1,executionId:"123",costEur:.04,costUsd:.045,coverageComplete:true,quality:"exact"};
 assert.equal(parseCost(x,"123").costUsd,.045);assert.equal(parseCost({...x,costUsd:0,coverageComplete:false},"123").costUsd,null);
 assert.throws(()=>parseCost({...x,costUsd:"0.045"},"123"));
});

test("today refresh follows billing status; diagnostics are whitelisted and never become a cost",()=>{
 const x=providerFixture(),idx=x.days.length-1;
 assert.equal(providerCostRefreshMs(parseProviderCosts(x)),15*60_000);
 x.days[idx]={...x.days[idx],amountUsd:null,provisionalUsd:1.31872805,provisionalQuality:"usage_estimate",provisionalPartial:false,provisionalDiagnostics:{pricedRows:38,unpricedRows:0,pricedRequests:109,unpricedRequests:0,sourcesComplete:true,reasons:{missing_tier_price:0,untrusted:9},models:[{model:"test"}]}};
 const data=parseProviderCosts(x),day=data.days.at(-1);
 assert.equal(providerCostRefreshMs(data),5*60_000);
 assert.equal(providerCostPeriod(data,1).amountUsd,1.31872805);
 assert.deepEqual(day.provisionalDiagnostics,{pricedRows:38,unpricedRows:0,pricedRequests:109,unpricedRequests:0,sourcesComplete:true,reasons:{missing_tier_price:0}});
 x.days[idx]={day:day.day,amountUsd:null,provisionalDiagnostics:{pricedRows:0,unpricedRows:2,pricedRequests:0,unpricedRequests:4,sourcesComplete:true,reasons:{missing_tier_price:2}}};
 const missing=parseProviderCosts(x);assert.equal(providerCostPeriod(missing,1).amountUsd,null);assert.equal(providerCostRefreshMs(missing),5*60_000);
 x.days[idx]={day:day.day,amountUsd:1.4,provisionalDiagnostics:missing.days.at(-1).provisionalDiagnostics};
 const billed=parseProviderCosts(x);assert.equal(billed.days.at(-1).provisionalDiagnostics,undefined);assert.equal(providerCostPeriod(billed,1).amountUsd,1.4);assert.equal(providerCostRefreshMs(billed),15*60_000);
});

test("service tier metadata is validated; unverified and legacy prices cannot claim exact coverage",()=>{
 const x={version:1,costPolicyVersion:2,executionId:"123",costEur:.20,costUsd:.22,quality:"exact",coverageComplete:true,serviceTiers:["fast","fast","unknown"],serviceTierQuality:"provider"};
 const cost=parseCost(x,"123");assert.deepEqual(cost.serviceTiers,["fast"]);assert.equal(cost.costPolicyVersion,2);assert.equal(cost.serviceTierQuality,"provider");assert.equal(cost.coverageComplete,true);
 const standard=parseCost({...x,serviceTiers:["standard"]},"123");assert.deepEqual(standard.serviceTiers,["standard"]);
 for(const q of ["inferred_bucket","unknown"]){const c=parseCost({...x,serviceTierQuality:q},"123");assert.equal(c.coverageComplete,false);assert.notEqual(c.quality,"exact");}
 assert.equal(parseCost({...x,serviceTiers:["unrecognized"]},"123").coverageComplete,false);
 const legacy=parseCost({...x,costPolicyVersion:undefined},"123");assert.equal(legacy.quality,"legacy_unverified_tier");assert.equal(legacy.coverageComplete,false);assert.equal(legacy.costUsd,.22);
 const trace=parseTrace({version:1,costPolicyVersion:2,executionId:"123",calls:[{serviceTier:"fast",serviceTierQuality:"provider"},{serviceTier:"invalid",serviceTierQuality:"provider"}],errorNodes:[]},"123");
 assert.equal(trace.calls[0].serviceTier,"fast");assert.equal(trace.calls[0].serviceTierQuality,"provider");assert.equal(trace.calls[1].serviceTier,null);assert.equal(trace.calls[1].serviceTierQuality,"unknown");
});

test("mixed period total splits provider billing and today's usage; only usage is approximate",()=>{
 const x=providerFixture(),idx=x.days.length-1;
 x.days[idx-1]={day:x.days[idx-1].day,amountUsd:38.09};
 x.days[idx]={day:x.days[idx].day,amountUsd:null,provisionalUsd:1.32,provisionalQuality:"usage_estimate",provisionalPartial:false};
 const data=parseProviderCosts(x),day=providerCostPeriod(data,1),mixed=providerCostPeriod(data,7);
 assert.equal(day.billedUsd,null);assert.equal(day.provisionalUsd,1.32);assert.match(providerCostMoney(day),/^≈/);
 assert.equal(mixed.billedUsd,38.09);assert.equal(mixed.provisionalUsd,1.32);assert.ok(Math.abs(mixed.amountUsd-39.41)<1e-8);
 assert.doesNotMatch(providerCostMoney(mixed),/≈/);assert.match(providerCostBreakdown(mixed),/38,09.*gemeldet.*≈.*1,32.*heute/);
 const m=providerCostTrend(data,"months").buckets.at(-1);assert.equal(m.provisionalUsd,1.32);assert.equal(m.billedUsd,38.09);
 x.days[idx-2]={day:x.days[idx-2].day,amountUsd:null};assert.match(providerCostBreakdown(providerCostPeriod(parseProviderCosts(x),7)),/1 Tag offen/);
 x.days[idx]={day:x.days[idx].day,amountUsd:1.4};const billed=providerCostPeriod(parseProviderCosts(x),7);assert.equal(billed.provisionalUsd,null);assert.doesNotMatch(providerCostBreakdown(billed),/≈/);
});
test("task costs are bounded, optional and cannot imply complete coverage for unlinked or missing executions",()=>{
 const base={version:1,executionId:"123",calls:[],errorNodes:[]};
 const t={version:1,directUsd:.1,childUsd:.05,totalUsd:.15,quality:"measured",complete:true,executions:3,pricedExecutions:3,estimatedExecutions:0,unknownExecutions:0,unlinkedToolRuns:0,missingLinks:0,overlapCount:0,limitReached:false};
 assert.deepEqual(parseTrace({...base,taskCosts:{...t,payload:"private"}},"123").taskCosts,t);
 assert.equal(parseTrace(base,"123").taskCosts,undefined);
 assert.equal(parseTrace({...base,taskCosts:{...t,unlinkedToolRuns:1}},"123").taskCosts,undefined);
 assert.equal(parseTrace({...base,taskCosts:{...t,executions:13}},"123").taskCosts,undefined);
 assert.equal(parseTrace({...base,taskCosts:{...t,totalUsd:.17}},"123").taskCosts,undefined);
 const partial={...t,childUsd:null,totalUsd:.1,quality:"partial",complete:false,unknownExecutions:1,pricedExecutions:2};
 assert.deepEqual(parseTrace({...base,taskCosts:partial},"123").taskCosts,partial);
 const unknown={...partial,directUsd:0,totalUsd:0,quality:"partial"};assert.equal(parseTrace({...base,taskCosts:unknown},"123").taskCosts,undefined);
 const estimated={...t,estimatedExecutions:1,quality:"estimated"};assert.equal(parseTrace({...base,taskCosts:estimated},"123").taskCosts.quality,"estimated");
});


test("PortalChat attribution uses only exact portal identities and exposes no raw IDs",()=>{
 const id="portal:"+"a".repeat(40),other="portal:"+"b".repeat(40);
 const log={executionId:base.executionId,workflowId:base.workflowId,agentName:"Mia",sourceChannel:"PortalChat",loggedAt:base.stoppedAt,personId:id};
 const parsed=parseWorkLog({version:1,rows:[log],complete:true,unlinked:0,asOf:base.stoppedAt});
 const users=new Map([[id,"Fritz"],[other,"Anna"]]);
 const classify=logs=>classifyWorkRows([base],logs,[],[],users).rows[0];
 const row=classify(parsed.rows);
 assert.equal(row.userName,"Fritz");assert.equal("personId" in row,false);
 assert.equal(mergeExecutionRows([row],[base])[0].userName,"Fritz");
 assert.equal(classify([{...log,personId:undefined}]).userName,undefined);
 assert.equal(classify([{...log,sourceChannel:"Automation"}]).userName,undefined);
 assert.equal(classify([log,{...log,personId:other}]).userName,undefined);
 assert.equal(parseWorkLog({version:1,rows:[{...log,personId:"private"}],complete:true,unlinked:0,asOf:base.stoppedAt}).rows[0].personId,undefined);
});

test("dashboard costs use today and rolling 30 UTC days, preserve estimates and unavailable states",()=>{
 const x=providerFixture(),idx=x.days.length-1,day=x.asOf.slice(0,10);
 x.days=x.days.map(r=>({...r,amountUsd:1}));
 x.days[idx]={day,amountUsd:null,provisionalUsd:2.5,provisionalQuality:"usage_estimate",provisionalPartial:false};
 const data=parseProviderCosts(x),metric=dashboardCostMetric(data,false,day);
 assert.match(metric.value,/^≈.*2,50/);
 assert.match(metric.detail,/Letzte 30 Tage: .*31,50.*inkl. Schätzung/);
 assert.doesNotMatch(metric.detail,/Teilbetrag/);
 assert.match(dashboardCostMetric(data,true,day).detail,/Aktualisierung eingeschränkt/);
 assert.equal(dashboardCostMetric(data,false,"2026-11-30").value,"—");
 assert.equal(dashboardCostMetric(null,true,day).value,"—");
 x.days[idx-1]={...x.days[idx-1],amountUsd:null};
 assert.match(dashboardCostMetric(parseProviderCosts(x),false,day).detail,/Teilbetrag/);
 x.days[idx]={day,amountUsd:0};
 assert.doesNotMatch(dashboardCostMetric(parseProviderCosts(x),false,day).value,/≈/);
 assert.match(dashboardCostMetric(parseProviderCosts(x),false,day).value,/0,00/);
});

test("qualified costs distinguish measured amounts, standard scenarios and verified partial amounts",()=>{
 const base={version:1,costPolicyVersion:2,executionId:"123",costUsd:.01695,costEur:.01542,serviceTiers:[],serviceTierQuality:"unknown",coverageComplete:false};
 const scenario=parseCost({...base,quality:"standard_scenario_estimate"},"123");
 assert.equal(executionCostPrefix(scenario),"≈ ");
 assert.match(executionCostQuality(scenario),/Standardtarif angenommen/);
 assert.equal(scenario.coverageComplete,false);
 const partial=parseCost({...base,quality:"known_partial"},"123");
 assert.equal(executionCostPrefix(partial),"≥ ");
 assert.match(executionCostQuality(partial),/Bestätigter Teilbetrag/);
 const exact=parseCost({...base,quality:"exact",coverageComplete:true,serviceTiers:["standard"],serviceTierQuality:"provider"},"123");
 assert.equal(executionCostPrefix(exact),"");
 assert.equal(executionCostPrefix({quality:"exact"}),"");
 const unknown=parseCost({...base,costUsd:null,costEur:null,quality:"unavailable"},"123");
 assert.equal(executionCostQuality(unknown),"Nicht verfügbar");
});
test("activity agent avatars use the light avatar token so initials stay readable without a photo",()=>{
 const src=readFileSync("src/components/activity-monitor.tsx","utf8");
 const colors=[...src.matchAll(/<AgentAvatar [^>]*color="([^"]+)"/g)].map(m=>m[1]);
 assert.ok(colors.length>=2);
 for(const c of colors)assert.equal(c,"var(--color-avatar-bg)");
 assert.match(readFileSync("src/app/globals.css","utf8"),/--color-avatar-bg:#dceafb;/);
});

test("trend bars show an instant hover info block instead of a delayed native tooltip",()=>{
 const monitor=readFileSync("src/components/activity-monitor.tsx","utf8"),css=readFileSync("src/components/activity-monitor.css","utf8");
 assert.doesNotMatch(monitor,/className="am-bar-slot" title=/);
 assert.match(monitor,/onPointerEnter=\{e=>\{if\(e\.pointerType==="mouse"\)showTip\(i,e\.currentTarget\);\}\}/);
 assert.match(monitor,/className="am-bar-tip" aria-hidden="true"/);assert.match(monitor,/role="img" aria-label=/);
 assert.match(css,/\.am-bar-tip\{[^}]*pointer-events:none/);assert.doesNotMatch(css,/\.am-bar-tip\{[^}]*transition-delay/);
});
