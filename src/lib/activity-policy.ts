/** Public, compact execution metadata only. No raw execution payloads. */
export type ExecutionStatus="success"|"error"|"canceled"|"crashed"|"new"|"running"|"unknown"|"waiting";
export type ExecutionRow={
  executionId:string; workflowId:string; status:ExecutionStatus; mode:string;
  startedAt:string|null; stoppedAt:string|null; waitTill:string|null; diagnostic:boolean;
  cost?:ExecutionCost;
  agentId?:string; agentName?:string; sourceChannel?:string; userName?:string; userId?:string; userImage?:string|null; loggedAt?:string; kind?:ActivityKind;
};
export type ServiceTier="standard"|"fast";
export type ServiceTierQuality="provider"|"inferred_bucket"|"unknown"|"not_applicable";
const isServiceTier=(v:unknown):v is ServiceTier=>v==="standard"||v==="fast";
const tierQuality=(v:unknown):ServiceTierQuality=>v==="provider"||v==="inferred_bucket"||v==="not_applicable"?v:"unknown";
export type ExecutionCost={executionId:string;costEur:number|null;costUsd?:number|null;costPolicyVersion?:2;serviceTiers?:ServiceTier[];serviceTierQuality?:ServiceTierQuality;quality:string;coverageComplete:boolean;models:string[];tokens:number|null;workflowVersionId:string|null;sourceChannel:string|null};
/** Only a verified partial amount is a lower bound. A scenario is never an invoice amount. */
export function executionCostPrefix(cost:{quality?:string|null;coverageComplete?:boolean}):string{
 if(cost.quality==="known_partial")return "≥ ";
 if(cost.coverageComplete===undefined)return "";
 return cost.quality==="exact"&&cost.coverageComplete?"":"≈ ";
}
export function executionCostQuality(cost:ExecutionCost|undefined):string{
 if(!cost)return "Noch nicht ermittelt";
 if(cost.costEur===null&&cost.costUsd==null)return "Nicht verfügbar";
 if(cost.quality==="known_partial")return "Bestätigter Teilbetrag · Kostenabdeckung unvollständig";
 if(cost.quality==="standard_scenario_estimate")return "Geschätzt · Standardtarif angenommen, nicht bestätigt";
 if(cost.quality==="legacy_unverified_tier")return "Altberechnung · Tarif unbestätigt";
 if(cost.quality==="exact"&&cost.coverageComplete)return "Gemessene Usage · aktuelle Tarife";
 return "Geschätzt · ggf. unvollständig";
}
export type HistoryPage={rows:ExecutionRow[];nextCursor:string|null;asOf:string};
export type WorkflowLabel={id:string;name:string;modelHint?:boolean;system?:boolean;agentId?:string;automation?:boolean};
export type ActivityKind="agent"|"workflow"|"system";
export type ActivityFilter=ActivityKind|"productive"|"all";
/** The directory is authoritative for agent identity; explicit system metadata is installation-specific. */
export function activityKind(row:ExecutionRow,agents:ReadonlySet<string>,systems:ReadonlySet<string>,automations:ReadonlySet<string>=new Set()):ActivityKind{
 return row.kind==="agent"||agents.has(row.workflowId)?"agent":row.diagnostic||systems.has(row.workflowId)?"system":row.kind==="workflow"||automations.has(row.workflowId)?"workflow":"system";
}
export function matchesActivityKind(kind:ActivityKind,filter:ActivityFilter){
 return filter==="all"||filter==="productive"&&kind!=="system"||filter===kind;
}
export type ActivitySummary={count:number;complete:boolean;completed:number;success:number;errors:number;costEur:number|null;costCount:number;costEligibleCount:number;costCompleteCount:number;diagnosticCount:number;candidateId:string|null;costPending?:number;costUpdates?:ExecutionCost[];costRefreshError?:boolean;asOf:string;buckets:{key:string;count:number;costEur:number|null;costCount:number;eligible:number}[]};
const statuses=new Set<ExecutionStatus>(["success","error","canceled","crashed","new","running","unknown","waiting"]);
export const isExecutionId=(v:unknown):v is string=>typeof v==="string"&&/^\d{1,30}$/.test(v);
const isWorkflowId=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,80}$/.test(v);
const date=(v:unknown):string|null=>typeof v==="string"&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
const numberOrNull=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)&&v>=0?v:null;
export const isTerminal=(r:ExecutionRow)=>r.stoppedAt!==null&&!["new","running","waiting"].includes(r.status);
export function parseExecutionRows(value:unknown,max:number):ExecutionRow[]{
  if(!Array.isArray(value)||value.length>max)throw Error("Invalid execution list");
  return value.map(v=>{
    if(!v||!isExecutionId(v.executionId)||!isWorkflowId(v.workflowId)||!statuses.has(v.status))throw Error("Invalid execution metadata");
    return {executionId:v.executionId,workflowId:v.workflowId,status:v.status,mode:typeof v.mode==="string"?v.mode.slice(0,40):"",startedAt:date(v.startedAt),stoppedAt:date(v.stoppedAt),waitTill:date(v.waitTill),diagnostic:v.diagnostic===true};
  });
}
export function parseHistory(v:unknown):HistoryPage{
  const x=v as {version?:unknown;rows?:unknown;nextCursor?:unknown;asOf?:unknown};
  if(!x||x.version!==1||!date(x.asOf)||!(x.nextCursor===null||typeof x.nextCursor==="string"&&x.nextCursor.length<=2000))throw Error("Invalid history");
  return {rows:parseExecutionRows(x.rows,50),nextCursor:x.nextCursor as string|null,asOf:date(x.asOf)!};
}
export function parseCatalog(v:unknown):WorkflowLabel[]{
  const x=v as {version?:unknown;workflows?:unknown};
  if(!x||x.version!==1||!Array.isArray(x.workflows)||x.workflows.length>1250)throw Error("Invalid catalog");
  return x.workflows.map(w=>{
    if(!w||!isWorkflowId(w.id)||typeof w.name!=="string"||w.name.length>250)throw Error("Invalid workflow name");
    return {id:w.id,name:w.name,...(typeof w.modelHint==='boolean'?{modelHint:w.modelHint}:{}),...(typeof w.system==='boolean'?{system:w.system}:{}),...(isWorkflowId(w.agentId)?{agentId:w.agentId}:{}),...(typeof w.automation==='boolean'?{automation:w.automation}:{})};
  });
}
export function parseCost(v:unknown,id:string):ExecutionCost{
  const x=v as Record<string,unknown>;
  if(!x||x.version!==1||x.executionId!==id||!isExecutionId(id)||!(x.costEur===null||numberOrNull(x.costEur)!==null))throw Error("Invalid cost");
  const costEur=x.costEur===0&&x.coverageComplete!==true?null:numberOrNull(x.costEur);
  if(x.costUsd!==undefined&&x.costUsd!==null&&numberOrNull(x.costUsd)===null)throw Error("Invalid USD cost");
  const costUsd=x.costUsd===0&&x.coverageComplete!==true?null:numberOrNull(x.costUsd);
  const current=x.costPolicyVersion===2;
  const serviceTiers=current&&Array.isArray(x.serviceTiers)?[...new Set(x.serviceTiers.filter(isServiceTier))]:[];
  const supplied=tierQuality(x.serviceTierQuality);
  const serviceTierQuality:ServiceTierQuality=current&&(supplied==="provider"||supplied==="inferred_bucket")&&serviceTiers.length?supplied:current&&supplied==="not_applicable"&&serviceTiers.length===0?"not_applicable":"unknown";
  const hasPositive=(costEur??0)>0||(costUsd??0)>0;
  const tierVerified=current&&(serviceTierQuality==="provider"||serviceTierQuality==="not_applicable");
  const quality=typeof x.quality==="string"?x.quality.slice(0,80):"unavailable";
  return {executionId:id,costEur,...(x.costUsd===undefined?{}:{costUsd}),...(current?{costPolicyVersion:2 as const,serviceTiers,serviceTierQuality}:{}),quality:!current&&hasPositive?"legacy_unverified_tier":quality==="exact"&&current&&!tierVerified?"service_tier_unverified":quality,
    coverageComplete:x.coverageComplete===true&&(costEur!==null||costUsd!==null)&&(current?tierVerified:!hasPositive),models:Array.isArray(x.models)?x.models.filter((m):m is string=>typeof m==="string").slice(0,20).map(m=>m.slice(0,120)):[],
    tokens:numberOrNull(x.tokens),workflowVersionId:typeof x.workflowVersionId==="string"?x.workflowVersionId.slice(0,100):null,
    sourceChannel:typeof x.sourceChannel==="string"?x.sourceChannel.slice(0,80):null};
}
/** A completed record wins over a racing presence snapshot; identity is executionId, not agentId. */
export function mergeExecutionRows(...groups:ExecutionRow[][]):ExecutionRow[]{
  const map=new Map<string,ExecutionRow>();
  for(const rows of groups)for(const r of rows){
    const old=map.get(r.executionId);
    if(!old){map.set(r.executionId,r);continue;}
    const newer=isTerminal(old)&&!isTerminal(r)?old:r.status==="unknown"&&old.status!=="unknown"?old:r;
    const cost=r.cost??old.cost;
    map.set(r.executionId,{...old,...r,...newer,...(r.agentId||old.agentId?{agentId:r.agentId??old.agentId}:{}),...(r.agentName||old.agentName?{agentName:r.agentName??old.agentName}:{}),...(r.sourceChannel||old.sourceChannel?{sourceChannel:r.sourceChannel??old.sourceChannel}:{}),...(r.userName||old.userName?{userName:r.userName??old.userName}:{}),...(r.loggedAt||old.loggedAt?{loggedAt:r.loggedAt??old.loggedAt}:{}),...(r.kind||old.kind?{kind:r.kind==="agent"||old.kind==="agent"?"agent":r.kind==="workflow"||old.kind==="workflow"?"workflow":r.kind??old.kind}:{}),diagnostic:old.diagnostic||r.diagnostic,...(cost?{cost}:{})});
  }
  return [...map.values()].sort((a,b)=>(activityStamp(b)??"").localeCompare(activityStamp(a)??"")||b.executionId.length-a.executionId.length||b.executionId.localeCompare(a.executionId));
}
export function durationMs(r:ExecutionRow,now:number):number|null{
  if(!r.startedAt)return null;
  const end=r.stoppedAt?Date.parse(r.stoppedAt):["running","waiting","new"].includes(r.status)?now:null;
  return end===null?null:Math.max(0,end-Date.parse(r.startedAt));
}
export function inRange(r:ExecutionRow,since:string,until:string){
  const stamp=activityStamp(r);return !!stamp&&Date.parse(stamp)>=Date.parse(since)&&Date.parse(stamp)<Date.parse(until);
}
/** Direct model cost of each distinct execution only; do not aggregate nested tool results. The
 * existing Execution Search calculates from its own executed billable model/embedding nodes.
 * Never present incomplete coverage as the total or missing costs as zero. */
export function summarizeActivity(rows:ExecutionRow[],costs:ReadonlyMap<string,ExecutionCost>,complete:boolean,asOf:string,timeZone:string,hourly:boolean,attempted:ReadonlySet<string>=new Set()):ActivitySummary{
  const unique=mergeExecutionRows(rows);
  const completed=unique.filter(isTerminal);
  const eligible=completed.filter(r=>!r.diagnostic);
  const priced=eligible.filter(r=>costs.get(r.executionId)?.costEur!=null);
  const formatter=new Intl.DateTimeFormat("sv-SE",{timeZone,year:"numeric",month:"2-digit",day:"2-digit",...(hourly?{hour:"2-digit",hourCycle:"h23" as const}:{})});
  const buckets=new Map<string,{key:string;count:number;costEur:number|null;costCount:number;eligible:number}>();
  for(const r of unique){
    if(!r.startedAt)continue;
    const key=formatter.format(new Date(r.startedAt));
    const b=buckets.get(key)??{key,count:0,costEur:null,costCount:0,eligible:0};b.count++;
    if(isTerminal(r)&&!r.diagnostic){
      b.eligible++;
      const c=costs.get(r.executionId)?.costEur;
      if(c!=null){b.costEur=(b.costEur??0)+c;b.costCount++;}
    }
    buckets.set(key,b);
  }
  return {count:unique.length,complete,completed:completed.length,success:completed.filter(r=>r.status==="success").length,errors:completed.filter(r=>["error","crashed"].includes(r.status)).length,
    costEur:visibleCostTotal(priced.map(r=>costs.get(r.executionId)!.costEur!),complete&&priced.length===eligible.length),
    costCount:priced.length,costEligibleCount:eligible.length,costCompleteCount:priced.filter(r=>costs.get(r.executionId)?.coverageComplete).length,
    diagnosticCount:completed.length-eligible.length,candidateId:eligible.find(r=>!costs.has(r.executionId)&&!attempted.has(r.executionId))?.executionId??null,asOf,
    buckets:[...buckets.values()].sort((a,b)=>a.key.localeCompare(b.key))};
}

export type TraceCache={inputTokens:number;cachedTokens:number;write30mTokens:number;write12hTokens:number;uncachedTokens:number;quality:"exact_aggregate"|"exact_per_call"};
function parseTraceCache(value:unknown):TraceCache|null{
 if(!value||typeof value!=="object")return null;
 const c=value as Partial<TraceCache>,{inputTokens,cachedTokens,write30mTokens,write12hTokens,uncachedTokens,quality}=c;
 if(quality!=="exact_aggregate"&&quality!=="exact_per_call")return null;
 if(typeof inputTokens!=="number"||typeof cachedTokens!=="number"||typeof write30mTokens!=="number"||typeof write12hTokens!=="number"||typeof uncachedTokens!=="number"||![inputTokens,cachedTokens,write30mTokens,write12hTokens,uncachedTokens].every(v=>Number.isSafeInteger(v)&&v>=0)||inputTokens!==cachedTokens+write30mTokens+write12hTokens+uncachedTokens)return null;
 return {inputTokens,cachedTokens,write30mTokens,write12hTokens,uncachedTokens,quality};
}
export type TaskCosts={version:1;directUsd:number|null;childUsd:number|null;totalUsd:number|null;quality:"measured"|"estimated"|"partial"|"unavailable";complete:boolean;executions:number;pricedExecutions:number;estimatedExecutions:number;unknownExecutions:number;unlinkedToolRuns:number;missingLinks:number;overlapCount:number;limitReached:boolean};
export type ExecutionTrace={cache:TraceCache|null;executionId:string;taskCosts?:TaskCosts;costPolicyVersion?:2;llmCallCount:number|null;embeddingCallCount:number|null;nodeRunCount:number|null;calls:{nodeName:string|null;model:string|null;inputTokens:number|null;outputTokens:number|null;durationMs:number|null;costEur:number|null;costUsd?:number|null;quality:string|null;serviceTier?:ServiceTier|null;serviceTierQuality?:ServiceTierQuality}[];truncated:boolean;errorNodes:string[]};
function parseTaskCosts(value:unknown):TaskCosts|undefined{
 if(!value||typeof value!=="object")return undefined;
 const t=value as TaskCosts;
 const amount=(x:unknown)=>x===null||typeof x==="number"&&Number.isFinite(x)&&x>=0;
 const count=(x:unknown)=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=0&&x<=100000;
 if(t.version!==1||![t.directUsd,t.childUsd,t.totalUsd].every(amount)||![t.executions,t.pricedExecutions,t.estimatedExecutions,t.unknownExecutions,t.unlinkedToolRuns,t.missingLinks,t.overlapCount].every(count)||t.executions<1||t.executions>12||t.pricedExecutions>t.executions||t.estimatedExecutions>t.pricedExecutions||t.unknownExecutions>t.executions||typeof t.complete!=="boolean"||typeof t.limitReached!=="boolean"||!["measured","estimated","partial","unavailable"].includes(t.quality))return undefined;
 if(t.totalUsd!==null&&Math.abs(t.totalUsd-(t.directUsd??0)-(t.childUsd??0))>0.00000003)return undefined;
 if(t.complete&&(t.unknownExecutions||t.unlinkedToolRuns||t.missingLinks||t.overlapCount||t.limitReached||t.pricedExecutions!==t.executions||t.totalUsd===null||t.directUsd===null||t.childUsd===null||t.quality!==(t.estimatedExecutions?"estimated":"measured")))return undefined;
 if(!t.complete&&(t.totalUsd===null?t.quality!=="unavailable":t.quality!=="partial"||t.totalUsd===0))return undefined;
 return {version:1,directUsd:t.directUsd,childUsd:t.childUsd,totalUsd:t.totalUsd,quality:t.quality,complete:t.complete,executions:t.executions,pricedExecutions:t.pricedExecutions,estimatedExecutions:t.estimatedExecutions,unknownExecutions:t.unknownExecutions,unlinkedToolRuns:t.unlinkedToolRuns,missingLinks:t.missingLinks,overlapCount:t.overlapCount,limitReached:t.limitReached};
}
export function parseTrace(v:unknown,id:string):ExecutionTrace{
 const x=v as Record<string,unknown>,s=(v:unknown)=>typeof v==="string"?v.slice(0,160):null,n=numberOrNull;
 if(!x||x.version!==1||x.executionId!==id||!Array.isArray(x.calls)||x.calls.length>50||!Array.isArray(x.errorNodes)||x.errorNodes.length>20)throw Error("Invalid trace");
 const taskCosts=parseTaskCosts(x.taskCosts);
 return {cache:parseTraceCache(x.cache),executionId:id,...(taskCosts?{taskCosts}:{}),...(x.costPolicyVersion===2?{costPolicyVersion:2 as const}:{}),llmCallCount:n(x.llmCallCount),embeddingCallCount:n(x.embeddingCallCount),nodeRunCount:n(x.nodeRunCount),
 calls:x.calls.map(c=>({nodeName:s(c?.nodeName),model:s(c?.model),inputTokens:n(c?.inputTokens),outputTokens:n(c?.outputTokens),durationMs:n(c?.durationMs),costEur:n(c?.costEur),...(c?.costUsd===undefined?{}:{costUsd:n(c.costUsd)}),quality:s(c?.quality),...(x.costPolicyVersion===2?{serviceTier:isServiceTier(c?.serviceTier)?c.serviceTier:null,serviceTierQuality:isServiceTier(c?.serviceTier)?tierQuality(c?.serviceTierQuality):"unknown" as const}:{})})),
 truncated:x.truncated===true,errorNodes:x.errorNodes.filter((v):v is string=>typeof v==="string").map(v=>v.slice(0,160))};
}

/** A confirmed, non-truncated live snapshot supersedes outdated running/waiting history. */
export function reconcileLiveHistory(history:ExecutionRow[],live:ExecutionRow[],complete:boolean):ExecutionRow[]{
 const activeIds=new Set(live.map(r=>r.executionId));
 const reconciled=complete?history.map(r=>["running","waiting"].includes(r.status)&&!activeIds.has(r.executionId)?{...r,status:"unknown" as const}:r):history;
 return mergeExecutionRows(reconciled,live);
}

/** A zero subtotal is not evidence that a partially measured period cost zero. */
export function visibleCostTotal(values:number[],complete:boolean):number|null{
  const sum=values.reduce((a,b)=>a+b,0);
  return sum>0||complete?sum:null;
}
export const COST_BATCH_SIZE=12;
export const COST_BATCH_INTERVAL_MS=20_000;
/** Catalog describes current definitions only. It is a priority hint, never a proof of zero cost. */
export function selectCostBatch(rows:ExecutionRow[],attempted:ReadonlySet<string>,catalog:WorkflowLabel[],limit=COST_BATCH_SIZE){
 const hints=new Map(catalog.map(w=>[w.id,w.modelHint]));
 const rank=(r:ExecutionRow)=>hints.get(r.workflowId)===true?2:hints.get(r.workflowId)===false?0:1;
 return mergeExecutionRows(rows).filter(r=>isTerminal(r)&&!r.diagnostic&&!attempted.has(r.executionId))
   .sort((a,b)=>rank(b)-rank(a)||(durationMs(b,0)??0)-(durationMs(a,0)??0))
   .slice(0,Math.max(0,Math.min(COST_BATCH_SIZE,limit))).map(r=>r.executionId);
}
export function parseCostBatch(v:unknown,ids:readonly string[]):ExecutionCost[]{
 const x=v as {version?:unknown;results?:unknown[]};
 if(!x||x.version!==1||!Array.isArray(x.results)||x.results.length>ids.length)throw Error("Invalid cost batch");
 const allowed=new Set(ids),seen=new Set<string>();
 return x.results.map(raw=>{
  const id=(raw as {executionId?:unknown}|null)?.executionId;
  if(!isExecutionId(id)||!allowed.has(id)||seen.has(id))throw Error("Invalid batch execution ID");
  seen.add(id);return parseCost(raw,id);
 });
}

/** A log timestamp is documentation time, not a fabricated execution start or success. */
export const activityStamp=(r:ExecutionRow)=>r.startedAt??r.loggedAt??null;
export type WorkLog={executionId:string;workflowId:string;agentName:string|null;sourceChannel:string|null;loggedAt:string;personId?:string};
export type WorkActivity={rows:ExecutionRow[];catalog:WorkflowLabel[];agentComplete:boolean;automationComplete:boolean;errorsComplete:boolean;unlinked:number;asOf:string;since:string;until:string};
export function parseWorkLog(value:unknown){
 const x=value as {version?:number;rows?:WorkLog[];complete?:boolean;unlinked?:number;asOf?:string};
 if(!x||x.version!==1||!Array.isArray(x.rows)||x.rows.length>1250||typeof x.complete!=="boolean"||typeof x.unlinked!=="number"||!Number.isSafeInteger(x.unlinked)||x.unlinked<0||!date(x.asOf))throw Error("Invalid work log");
 const rows=x.rows.map(r=>{
  if(!r||!isExecutionId(r.executionId)||!isWorkflowId(r.workflowId)||!date(r.loggedAt))throw Error("Invalid work log identity");
  return {executionId:r.executionId,workflowId:r.workflowId,agentName:typeof r.agentName==="string"?r.agentName.slice(0,100):null,sourceChannel:typeof r.sourceChannel==="string"?r.sourceChannel.slice(0,100):null,loggedAt:date(r.loggedAt)!,...(r.sourceChannel==="PortalChat"&&typeof r.personId==="string"&&/^portal:[0-9a-f]{40}$/.test(r.personId)?{personId:r.personId}:{})};
 });
 return {rows,complete:x.complete,unlinked:x.unlinked};
}
export function classifyWorkRows(rows:ExecutionRow[],logs:WorkLog[],agents:readonly {id:string;name:string}[],catalog:WorkflowLabel[],portalUsers:ReadonlyMap<string,string>=new Map(),portalAvatars:ReadonlyMap<string,{userId:string;userImage:string|null}>=new Map()){
 const ids=new Map(agents.map(a=>[a.id,a])),byName=new Map<string,string[]>(),labels=new Map(catalog.map(w=>[w.id,w]));
 for(const a of agents){const n=a.name.trim().toLowerCase();byName.set(n,[...(byName.get(n)??[]),a.id]);}
 const logMap=new Map<string,WorkLog>(),conflicts=new Set<string>();
 for(const l of logs){const prev=logMap.get(l.executionId);if(prev&&(prev.workflowId!==l.workflowId||prev.agentName!==l.agentName||prev.personId!==l.personId||prev.sourceChannel!==l.sourceChannel))conflicts.add(l.executionId);else if(!prev)logMap.set(l.executionId,l);}
 const map=new Map(mergeExecutionRows(rows).map(r=>[r.executionId,r]));
 // Runtime agents (personnel workflowId "runtime-N") run inside the shared agent runtime workflow;
 // their log names the agent, not the executing workflow. The log wins even if an agent's personnel
 // workflowId is the shared runtime workflow itself (older test agents), otherwise every runtime run
 // would be shown as that agent.
 const runtimeAgent=(l:WorkLog)=>/^runtime-[0-9]+$/.test(l.workflowId)&&ids.has(l.workflowId);
 for(const [id,l] of logMap){const r=map.get(id);if(conflicts.has(id)||r&&r.workflowId!==l.workflowId&&!runtimeAgent(l)){conflicts.add(id);continue;}if(!r)map.set(id,{executionId:id,workflowId:l.workflowId,status:"unknown",mode:"",startedAt:null,stoppedAt:null,waitTill:null,diagnostic:false});}
 const result=[...map.values()].map(r=>{
  const l=conflicts.has(r.executionId)?undefined:logMap.get(r.executionId),label=labels.get(r.workflowId);
  const names=l?.agentName?byName.get(l.agentName.trim().toLowerCase()):undefined;
  const agentId=l&&runtimeAgent(l)?l.workflowId:ids.has(r.workflowId)?r.workflowId:label?.agentId&&ids.has(label.agentId)?label.agentId:names?.length===1?names[0]:undefined;
  const kind:ActivityKind=agentId||l?"agent":!r.diagnostic&&!label?.system&&label?.automation?"workflow":"system";
  const userName=l?.sourceChannel==="PortalChat"&&l.personId?portalUsers.get(l.personId):undefined;
  const avatar=userName&&l?.personId?portalAvatars.get(l.personId):undefined;
  return {...r,kind,...(userName?{userName}:{}),...(avatar??{}),...(agentId?{agentId,agentName:ids.get(agentId)!.name}:l?{agentName:l.agentName??"Nicht eindeutig zugeordnet"}:{}),...(l?{loggedAt:l.loggedAt,sourceChannel:l.sourceChannel??undefined}:{})};
 });
 return {rows:mergeExecutionRows(result),conflicts:conflicts.size};
}
export function workMetrics(rows:ExecutionRow[]){
 const agents=rows.filter(r=>r.kind==="agent"),known=agents.filter(r=>isTerminal(r)&&r.status!=="unknown");
 return {count:agents.length,activeAgents:new Set(agents.map(r=>r.agentId).filter(Boolean)).size,completed:known.length,success:known.filter(r=>r.status==="success").length,errors:rows.filter(r=>r.status==="error"||r.status==="crashed").length,unknown:agents.filter(r=>r.status==="unknown").length};
}
