import type { WorkforceConfig } from "./workforce-config";
import {parseHistory,parseCatalog,parseExecutionRows,parseCost,parseTrace,isExecutionId,summarizeActivity,type ExecutionCost,type ExecutionTrace,type HistoryPage,type ExecutionRow,type WorkflowLabel} from "./activity-policy";
import {createHash} from "node:crypto";
import {portalDataPool} from "./chat-store";
import {createPersistentCostCache,costTtl} from "./activity-cost-cache";
import {createWorkforceGateway} from "./workforce-gateway";
import {createTrendCache} from "./activity-trend-cache";
import {trendRanges,combineTrend,projectTrendDay,selectTrendDays,type TrendMode,type TrendSnapshot,type TrendDay} from "./activity-trend-policy";
import {mergeExecutionRows,inRange,parseWorkLog,classifyWorkRows,type WorkActivity,type WorkLog} from "./activity-policy";
import {parseProviderCosts,providerCostRefreshMs,lastGoodProviderCosts,type ProviderCosts} from "./provider-cost-policy";

export const installationKey=(config:WorkforceConfig)=>createHash("sha256")
  .update(JSON.stringify([config.directoryUrl, config.headerToken, config.updatedAt])).digest("hex");
export const RECENT_TTL=30_000, SUMMARY_TTL=60_000, CATALOG_TTL=300_000;
/** Fixed memory ceiling, single-flight per key, failure backoff. Never return stale success. */
export function boundedCache<T>(max:number,ttl:number|((value:T)=>number),clock=Date.now){
  type Slot={promise:Promise<T>;expires:number;pending:boolean};
  const slots=new Map<string,Slot>();
  return (key:string,load:()=>Promise<T>)=>{
    const existing=slots.get(key);
    if(existing&&(existing.pending||clock()<existing.expires))return existing.promise;
    if(existing)slots.delete(key);
    if(slots.size>=max){
      const evict=[...slots].find(([,v])=>!v.pending);
      if(!evict)throw Error("Cache busy");
      slots.delete(evict[0]);
    }
    const slot:Slot={pending:true,expires:Infinity,promise:Promise.resolve().then(load)};
    slot.promise=slot.promise.then(v=>{slot.pending=false;slot.expires=clock()+(typeof ttl==="function"?ttl(v):ttl);return v;},e=>{slot.pending=false;slot.expires=clock()+10_000;throw e;});
    slots.set(key,slot);
    return slot.promise;
  };
}
export async function fetchActivity(config:WorkforceConfig,query:Record<string,string>,timeout=12_000,maxSize=600_000):Promise<unknown>{
  const url=new URL(config.directoryUrl);
  if(!url.pathname.endsWith("/directory"))throw Error("Invalid directory");
  url.pathname=url.pathname.slice(0,-"/directory".length)+"/activity";
  url.search="";
  for(const [k,v] of Object.entries(query))if(v)url.searchParams.set(k,v);
  const response=await fetch(url,{headers:{"X-Internal-Token":config.headerToken,Accept:"application/json"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(timeout)});
  if(!response.ok)throw Error("Activity unavailable");
  const raw=await response.text();
  if(raw.length>maxSize)throw Error("Oversized activity response");
  return JSON.parse(raw);
}
const historyCache=boundedCache<HistoryPage>(24,RECENT_TTL);
const catalogCache=boundedCache<{rows:WorkflowLabel[];complete:boolean}>(2,CATALOG_TTL);
type SummaryData={rows:ExecutionRow[];complete:boolean;asOf:string};
const summaryCache=boundedCache<SummaryData>(12,SUMMARY_TTL);
const costCache=createPersistentCostCache(process.env.PORTAL_DATA_DIR||"/app/data");
let costFlight:{key:string;promise:Promise<ExecutionCost>}|null=null;
let traceFlight:{key:string;promise:Promise<ExecutionTrace>}|null=null;
let lastAnalysis:{key:string;at:number}|null=null;
const traceCache=boundedCache<ExecutionTrace>(64,v=>v.taskCosts?.complete===true&&v.taskCosts.estimatedExecutions===0?15*60_000:60_000);
const costKey=(key:string,id:string)=>key+":"+id;
function cachedCost(key:string,id:string){return costCache.get(costKey(key,id));}
function rememberCost(key:string,value:ExecutionCost|null,ttl=costTtl(value)){costCache.set(key,value,ttl);}
export function withCachedCosts(config:WorkforceConfig,rows:ExecutionRow[]):ExecutionRow[]{
  const key=installationKey(config);
  return rows.map(r=>{const c=cachedCost(key,r.executionId)?.value;return c?{...r,cost:c}:r;});
}
export function readHistory(config:WorkforceConfig,cursor="",since="",until="",workflowId="",status=""){
  const key=installationKey(config),q={view:"history",cursor,since,until,workflowId,status};
  return historyCache(key+JSON.stringify(q),async()=>parseHistory(await fetchActivity(config,q)))
    .then(p=>({...p,rows:withCachedCosts(config,p.rows)}));
}
function readCatalogProjection(config:WorkforceConfig){
  return catalogCache(installationKey(config),async()=>{const v=await fetchActivity(config,{view:"catalog"}) as {complete?:boolean};return {rows:parseCatalog(v),complete:v.complete===true};});
}
export function readCatalog(config:WorkforceConfig){return readCatalogProjection(config).then(v=>v.rows);}
export async function readSummary(config:WorkforceConfig,since:string,until:string,timeZone:string,hourly:boolean){
  const key=installationKey(config),q={view:"summary",since,until};
  const data=await summaryCache(key+JSON.stringify(q),async()=>{
    const d=await fetchActivity(config,q,20_000,750_000) as Record<string,unknown>;
    if(!d||d.version!==1||typeof d.complete!=="boolean"||typeof d.asOf!=="string"||!Number.isFinite(Date.parse(d.asOf)))throw Error("Invalid summary");
    return {rows:parseExecutionRows(d.rows,1250),complete:d.complete,asOf:d.asOf};
  });
  // Activity statistics are metadata-only. Provider costs use a separate authoritative endpoint.
  return summarizeActivity(data.rows,new Map(),data.complete,data.asOf,timeZone,hourly);
}
const providerCostCache=boundedCache<ProviderCosts>(2,providerCostRefreshMs),providerCostLastGood=lastGoodProviderCosts(2);
/** The OpenAI Costs API can be slow; viewers get the last valid value (with its asOf) instead of waiting for or losing it. */
export function readProviderCosts(config:WorkforceConfig){
 const key=installationKey(config);
 return providerCostLastGood(key,()=>providerCostCache(key,async()=>parseProviderCosts(await fetchActivity(config,{view:"providerCosts"},85_000,150_000))));
}

export class CostBusy extends Error{}
/** Single global expensive analysis at a time; successful completed results reused by execution ID. */
export async function readCost(config:WorkforceConfig,id:string,automatic=false):Promise<ExecutionCost>{
  if(!isExecutionId(id))throw Error("Invalid execution ID");
  const key=installationKey(config),k=costKey(key,id),cached=cachedCost(key,id);
  if(cached?.value&&(automatic||cached.value.coverageComplete&&cached.value.costUsd!=null))return cached.value;
  if(cached&&!cached.value&&automatic)throw Error("Cost temporarily unavailable");
  if(costFlight){if(costFlight.key===k)return costFlight.promise;throw new CostBusy("Cost calculation already running");}
  if(traceFlight)throw new CostBusy("Trace analysis running");
  if(automatic&&lastAnalysis?.key===key&&Date.now()-lastAnalysis.at<60_000)throw new CostBusy("Automatic cost budget exhausted");
  lastAnalysis={key,at:Date.now()};
  const promise=Promise.resolve().then(async()=>{
    try{
      const value=parseCost(await fetchActivity(config,{view:"cost",executionId:id},85_000,100_000),id);
      rememberCost(k,value);costCache.flush();
      return cachedCost(key,id)?.value??value;
    }catch(e){rememberCost(k,null,60_000);costCache.flush();throw e;}
    finally{if(costFlight?.key===k)costFlight=null;}
  });
  costFlight={key:k,promise};
  return promise;
}

/** Explicitly selected execution only; shares the expensive-operation gate with costs. */
export async function readTrace(config:WorkforceConfig,id:string):Promise<ExecutionTrace>{
 if(!isExecutionId(id))throw Error("Invalid execution ID");
 const key=installationKey(config),k=costKey(key,id);
 if(traceFlight?.key===k)return traceFlight.promise;
 return traceCache(k,async()=>{
  if(costFlight||traceFlight)throw new CostBusy("Another analysis is running");
  lastAnalysis={key,at:Date.now()};
  const promise=Promise.resolve().then(()=>fetchActivity(config,{view:"trace",executionId:id},85_000,100_000)).then(v=>parseTrace(v,id));
  traceFlight={key:k,promise};
  try{return await promise;}finally{if(traceFlight?.key===k)traceFlight=null;}
 });
}

const agentDirectoryCache=boundedCache<string[]>(2,60_000);
const agentPageCache=boundedCache<HistoryPage>(8,RECENT_TTL);
export async function readAgentHistory(config:WorkforceConfig,cursor:string,since:string,until:string){
 const key=installationKey(config);
 const ids=await agentDirectoryCache(key,async()=>[...new Set((await createWorkforceGateway(config).getDirectory()).agents.map(a=>a.id))]);
 if(ids.length>200||ids.some(id=>!/^[A-Za-z0-9_-]{1,80}$/.test(id)))throw Error("Invalid agent directory");
 let entries:[string,string][]=ids.map(id=>[id,""]);
 if(cursor){
   const decoded:unknown=JSON.parse(Buffer.from(cursor,"base64url").toString("utf8"));
   if(!Array.isArray(decoded)||decoded.length>ids.length)throw Error("Invalid agent cursor");
   const seen=new Set<string>();
   entries=decoded.map(e=>{if(!Array.isArray(e)||e.length!==2||typeof e[0]!=="string"||!ids.includes(e[0])||seen.has(e[0])||typeof e[1]!=="string"||e[1].length>2000||!/^[A-Za-z0-9_+=/.-]+$/.test(e[1]))throw Error("Invalid agent cursor");seen.add(e[0]);return [e[0],e[1]];});
 }
 return agentPageCache(key+JSON.stringify([cursor,since,until]),async()=>{
   const pages:HistoryPage[]=[],next:[string,string][]=[];
   // Only on explicit agent-filter requests; bounded parallel metadata reads, never raw payloads.
   for(let i=0;i<entries.length;i+=4){
     const chunk=entries.slice(i,i+4);
     const results=await Promise.all(chunk.map(([id,c])=>readHistory(config,c,since,until,id)));
     results.forEach((page,j)=>{
       const [id,c]=chunk[j];
       if(page.rows.some(r=>r.workflowId!==id))throw Error("Activity facade does not support workflow filter");
       pages.push({...page,rows:page.rows.filter(r=>inRange(r,since,until)||r.startedAt===null&&["running","waiting"].includes(r.status))});
       const last=page.rows.at(-1);
       if(page.nextCursor&&page.nextCursor!==c&&(!last?.startedAt||Date.parse(last.startedAt)>=Date.parse(since)))next.push([id,page.nextCursor]);
     });
   }
   const nextCursor=next.length?Buffer.from(JSON.stringify(next)).toString("base64url"):null;
   if(nextCursor&&nextCursor.length>16000)throw Error("Agent cursor exceeds limit");
   return {rows:mergeExecutionRows(...pages.map(p=>p.rows)),nextCursor,asOf:new Date().toISOString()};
 }).then(page=>({...page,rows:withCachedCosts(config,page.rows)}));
}

const workCache=boundedCache<WorkActivity>(6,60_000);
const workDirectoryCache=boundedCache<{id:string;name:string}[]>(2,60_000);
/** Positive scopes before pagination; bounded concurrency, partial coverage never looks complete. */
export async function readWorkActivity(config:WorkforceConfig,since:string,until:string):Promise<WorkActivity>{
 const key=installationKey(config);
 return workCache(key+JSON.stringify([since,until]),async()=>{
  const [agents,catalogResult,logResult]=await Promise.all([
   workDirectoryCache(key,async()=> (await createWorkforceGateway(config).getDirectory()).agents.map(a=>({id:a.id,name:a.name}))),
   readCatalogProjection(config),
   fetchActivity(config,{view:"workLog",since,until},15_000,600_000).then(parseWorkLog).catch(()=>null)
  ]);
  const catalog=catalogResult.rows;
  if(agents.length>200)throw Error("Directory exceeds activity limit");
  const agentIds=new Set(agents.map(a=>a.id));
  const agentScopes=[...new Set([...agentIds,...catalog.filter(w=>w.agentId&&agentIds.has(w.agentId)).map(w=>w.id)])];
  const automationScopes=catalog.filter(w=>w.automation===true&&!w.system&&!agentScopes.includes(w.id)).map(w=>w.id);
  let agentComplete=!!logResult?.complete&&catalogResult.complete,automationComplete=catalogResult.complete,errorsComplete=true;
  const scopeList=[...agentScopes.map(id=>({id,status:"",kind:"agent"})),...automationScopes.map(id=>({id,status:"",kind:"workflow"})),...["error","crashed"].map(status=>({id:"",status,kind:"error"}))];
  const scoped=scopeList.slice(0,80),rows:ExecutionRow[]=[];
  if(scoped.length<scopeList.length){agentComplete=false;automationComplete=false;errorsComplete=false;}
  for(let i=0;i<scoped.length;i+=4){
   const part=await Promise.all(scoped.slice(i,i+4).map(async s=>{
    const found:ExecutionRow[]=[];let cursor="",complete=true;
    try{
     for(let p=0;p<4;p++){
      const page=await readHistory(config,cursor,since,until,s.id,s.status);
      if(page.rows.some(r=>s.id&&r.workflowId!==s.id||s.status&&r.status!==s.status))throw Error("Scope not honored");
      found.push(...page.rows.filter(r=>inRange(r,since,until)));
      if(!page.nextCursor)return {s,found,complete};
      if(page.nextCursor===cursor){complete=false;break;}cursor=page.nextCursor;
      if(p===3)complete=false;
     }
    }catch{complete=false;}
    return {s,found,complete};
   }));
   for(const p of part){rows.push(...p.found);if(!p.complete){if(p.s.kind==="agent")agentComplete=false;else if(p.s.kind==="workflow")automationComplete=false;else errorsComplete=false;}}
  }
  const logs:WorkLog[]=logResult?.rows??[],known=new Set(rows.map(r=>r.executionId));
  const missing=[...new Set(logs.filter(l=>!known.has(l.executionId)).map(l=>l.executionId))];
  // Exact IDs only for historical log entries outside dedicated workflow scopes.
  for(let i=0;i<Math.min(missing.length,120);i+=12){
   const batch=missing.slice(i,i+12),allowed=new Set(batch);
   try{
    const v=await fetchActivity(config,{view:"workMetadata",executionIds:batch.join(",")},15_000,100_000) as {version?:number;rows?:unknown;complete?:boolean};
    if(v.version!==1||v.complete!==true){agentComplete=false;continue;}
    const more=parseExecutionRows(v.rows,12);
    if(more.some(r=>!allowed.has(r.executionId)))throw Error("Unexpected execution ID");
    rows.push(...more);
   }catch{agentComplete=false;}
  }
  if(missing.length>120)agentComplete=false;
  // Only authenticated admin workActivity requests reach this reader. Resolve exact portal IDs server-side.
  const portalUsers=new Map<string,string>();
  const portalAvatars=new Map<string,{userId:string;userImage:string|null}>();
  const wanted=new Set(logs.flatMap(l=>l.personId?[l.personId]:[]));
  if(wanted.size){
   try{
    const users=await portalDataPool().query("SELECT id, name, image FROM ai_portal.\"user\"");
    const ambiguous=new Set<string>();
    for(const u of users.rows){
     if(typeof u.id!=="string"||typeof u.name!=="string")continue;
     const id="portal:"+createHash("sha256").update(u.id).digest("hex").slice(0,40);
     if(!wanted.has(id)||ambiguous.has(id))continue;
     const name=u.name.replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,120);
     if(portalUsers.has(id)){portalUsers.delete(id);portalAvatars.delete(id);ambiguous.add(id);continue;}
     if(name){portalUsers.set(id,name);portalAvatars.set(id,{userId:u.id,userImage:typeof u.image==='string'?u.image:null});}
    }
   }catch{/* Optional attribution must not break activity history. */}
  }
  const classified=classifyWorkRows(rows,logs,agents,catalog,portalUsers,portalAvatars);
  if(classified.conflicts||logResult?.unlinked)agentComplete=false;
  const filtered=classified.rows.filter(r=>inRange(r,since,until));
  if(filtered.length>2500){agentComplete=false;automationComplete=false;errorsComplete=false;}
  return {rows:filtered.slice(0,2500),catalog,agentComplete,automationComplete,errorsComplete,unlinked:logResult?.unlinked??0,asOf:new Date().toISOString(),since,until};
 }).then(value=>({...value,rows:withCachedCosts(config,value.rows)}));
}

const trendCache=createTrendCache(process.env.PORTAL_DATA_DIR||"/app/data");
let trendFlight:{key:string;promise:Promise<TrendSnapshot>}|null=null;
let lastTrend:{key:string;at:number}|null=null;
export async function readTrend(config:WorkforceConfig,mode:TrendMode,timeZone:string):Promise<TrendSnapshot>{
 const key=installationKey(config)+":"+timeZone,ranges=trendRanges(mode,timeZone);
 const collect=()=>new Map(ranges.flatMap(r=>{const d=trendCache.get(key+":"+r.key);return d?[[r.key,d] as [string,TrendDay]]:[];}));
 const scope=key+":"+mode;
 if(trendFlight)return trendFlight.key===scope?trendFlight.promise:combineTrend(mode,ranges,collect());
 if(lastTrend?.key===key&&Date.now()-lastTrend.at<45_000)return combineTrend(mode,ranges,collect());
 const selected=selectTrendDays(ranges,collect());
 if(!selected.length)return combineTrend(mode,ranges,collect());
 lastTrend={key,at:Date.now()};
 const promise=(async()=>{
   let failed=false;
   // At most three metadata-only windows, only while the activity chart is selected.
   const results=await Promise.allSettled(selected.map(r=>readSummary(config,r.since,r.until,timeZone,false)));
   results.forEach((result,i)=>{
     if(result.status==="fulfilled"){trendCache.set(key+":"+selected[i].key,projectTrendDay(result.value));}
     else failed=true;
   });
   if(results.some(r=>r.status==="fulfilled")&&!trendCache.flush())failed=true;
   return combineTrend(mode,ranges,collect(),failed);
 })().finally(()=>{if(trendFlight?.key===scope)trendFlight=null;});
 trendFlight={key:scope,promise};return promise;
}
