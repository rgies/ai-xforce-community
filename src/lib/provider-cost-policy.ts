import type {TrendMode} from "./activity-trend-policy";
export type ProviderCostDiagnostics={pricedRows:number;unpricedRows:number;pricedRequests:number;unpricedRequests:number;sourcesComplete:boolean;reasons:Record<string,number>};
export type ProviderCostDay={day:string;amountUsd:number|null;provisionalUsd?:number;provisionalQuality?:"usage_estimate";provisionalPartial?:boolean;provisionalDiagnostics?:ProviderCostDiagnostics};
export type ProviderCosts={version:1;source:"openai";currency:"USD";scope:"organization"|"projects";budgetUsd:number;asOf:string;days:ProviderCostDay[]};
export type ProviderCostBucket={key:string;amountUsd:number|null;billedUsd:number|null;provisionalUsd:number|null;knownDays:number;totalDays:number;complete:boolean;provisionalDays:number;provisionalPartial:boolean};
const dayMs=86400000;
const diagnosticReasons=new Set(["invalid_amount","invalid_tokens_or_model","missing_embedding_price","unsupported_batch_or_invalid_tokens","unknown_service_tier","unsupported_modality","missing_tier_price","invalid_context_threshold","ambiguous_long_context","missing_context_price","missing_or_invalid_cache_read","missing_or_invalid_cache_write","invalid_cache_lifetime_split","invalid_uncached_tokens","unpriced_cache_write","missing_cache_price"]);
function parseDiagnostics(value:unknown):ProviderCostDiagnostics|undefined{
 if(!value||typeof value!=="object")return undefined;
 const d=value as ProviderCostDiagnostics;
 const valid=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=0;
 if(![d.pricedRows,d.unpricedRows,d.pricedRequests,d.unpricedRequests].every(valid)||typeof d.sourcesComplete!=="boolean"||!d.reasons||typeof d.reasons!=="object"||Array.isArray(d.reasons))return undefined;
 const reasons:Record<string,number>={};
 for(const [key,n] of Object.entries(d.reasons))if(diagnosticReasons.has(key)&&valid(n))reasons[key]=n;
 return {pricedRows:d.pricedRows,unpricedRows:d.unpricedRows,pricedRequests:d.pricedRequests,unpricedRequests:d.unpricedRequests,sourcesComplete:d.sourcesComplete,reasons};
}
/** Only an unsettled UTC day needs the shorter refresh; both client and server share this rule. */
export function providerCostRefreshMs(data:ProviderCosts):number{
 const today=data.asOf.slice(0,10),last=data.days.at(-1);
 return last?.day===today&&last.amountUsd!==null?15*60_000:5*60_000;
}
/** Last valid provider costs per installation: served at once while a refresh runs or fails; only the very first load waits. */
export function lastGoodProviderCosts(max=2){
 const last=new Map<string,ProviderCosts>();
 return (key:string,fresh:()=>Promise<ProviderCosts>):Promise<ProviderCosts>=>{
  const known=last.get(key);
  let pending:Promise<ProviderCosts>;
  try{pending=fresh();}catch(e){if(known)return Promise.resolve(known);throw e;}
  const tracked=pending.then(v=>{last.delete(key);last.set(key,v);while(last.size>max)last.delete(last.keys().next().value as string);return v;});
  if(!known)return tracked;
  tracked.catch(()=>{});
  return Promise.resolve(known);
 };
}
function dates(asOf:string){
 const end=new Date(asOf),first=Date.UTC(end.getUTCFullYear(),end.getUTCMonth()-11,1);
 const result:string[]=[];
 for(let t=first;t<end.getTime();t+=dayMs)result.push(new Date(t).toISOString().slice(0,10));
 return result;
}
export function parseProviderCosts(input:unknown):ProviderCosts{
 const x=input as ProviderCosts;
 if(!x||x.version!==1||x.source!=="openai"||x.currency!=="USD"||!["organization","projects"].includes(x.scope)||typeof x.budgetUsd!=="number"||!Number.isFinite(x.budgetUsd)||x.budgetUsd<0||typeof x.asOf!=="string"||!Number.isFinite(Date.parse(x.asOf))||!Array.isArray(x.days)||x.days.length>367)throw Error("Invalid provider costs");
 const expected=dates(x.asOf);
 if(!expected.length||expected.length!==x.days.length)throw Error("Incomplete provider date range");
 const days=x.days.map((row,i)=>{
  if(!row||row.day!==expected[i]||!(row.amountUsd===null||typeof row.amountUsd==="number"&&Number.isFinite(row.amountUsd)))throw Error("Invalid provider cost day");
  const provisional=row.provisionalUsd;
  if(provisional!==undefined&&(row.day!==x.asOf.slice(0,10)||row.amountUsd!==null||typeof provisional!=="number"||!Number.isFinite(provisional)||provisional<=0||row.provisionalQuality!=="usage_estimate"||typeof row.provisionalPartial!=="boolean"))throw Error("Invalid provisional cost");
  const diagnostics=row.day===x.asOf.slice(0,10)&&row.amountUsd===null?parseDiagnostics(row.provisionalDiagnostics):undefined;
  return {day:row.day,amountUsd:row.amountUsd,...(provisional===undefined?{}:{provisionalUsd:provisional,provisionalQuality:"usage_estimate" as const,provisionalPartial:row.provisionalPartial}),...(diagnostics?{provisionalDiagnostics:diagnostics}:{})};
 });
 return {version:1,source:"openai",currency:"USD",scope:x.scope,budgetUsd:x.budgetUsd,asOf:new Date(x.asOf).toISOString(),days};
}
function aggregate(key:string,days:ProviderCostDay[]):ProviderCostBucket{
 const known=days.filter(d=>d.amountUsd!==null);
 const estimates=days.filter(d=>d.amountUsd===null&&d.provisionalUsd!==undefined);
 const billedUsd=known.length?known.reduce((sum,d)=>sum+d.amountUsd!,0):null,provisionalUsd=estimates.length?estimates.reduce((sum,d)=>sum+d.provisionalUsd!,0):null;
 return {key,amountUsd:billedUsd===null&&provisionalUsd===null?null:(billedUsd??0)+(provisionalUsd??0),billedUsd,provisionalUsd,knownDays:known.length,totalDays:days.length,complete:days.length>0&&known.length===days.length,provisionalDays:estimates.length,provisionalPartial:estimates.some(d=>d.provisionalPartial===true)};
}
export function providerCostPeriod(data:ProviderCosts|null,period:number|"month"){
 if(!data)return null;
 const current=data.asOf.slice(0,7);
 return aggregate("total",period==="month"?data.days.filter(d=>d.day.startsWith(current)):data.days.slice(-period));
}
export function providerCostTrend(data:ProviderCosts|null,mode:TrendMode){
 if(!data)return null;
 const days=mode==="days"?data.days.slice(-30):data.days;
 const groups=new Map<string,ProviderCostDay[]>();
 for(const day of days){const key=mode==="days"?day.day:day.day.slice(0,7);const list=groups.get(key)??[];list.push(day);groups.set(key,list);}
 return {...aggregate("total",days),buckets:[...groups].map(([key,rows])=>aggregate(key,rows))};
}
export function formatUsd(value:number|null|undefined,digits=2){
 return value==null?"—":value.toLocaleString("de-DE",{style:"currency",currency:"USD",currencyDisplay:"code",minimumFractionDigits:digits,maximumFractionDigits:digits});
}

/** The mixed total is a displayed sum; only the provisional component carries ≈. */
export function providerCostMoney(b:ProviderCostBucket|null|undefined){
 return b?.amountUsd==null?"—":(b.billedUsd===null&&b.provisionalUsd!==null?"≈ ":"")+formatUsd(b.amountUsd);
}
export function providerCostBreakdown(b:ProviderCostBucket|null|undefined){
 if(!b)return "";
 const missing=Math.max(0,b.totalDays-b.knownDays-b.provisionalDays),parts:string[]=[];
 if(b.billedUsd!==null)parts.push(formatUsd(b.billedUsd)+" gemeldet");
 if(b.provisionalUsd!==null)parts.push((parts.length?"+ ":"")+"≈ "+formatUsd(b.provisionalUsd)+" heute"+(b.provisionalPartial?" (Teilbetrag)":""));
 if(missing)parts.push(missing+" "+(missing===1?"Tag offen":"Tage offen"));
 return parts.join(" · ");
}

/** Dashboard projection: the same UTC periods and billing semantics as Activity, without extra I/O. */
export function dashboardCostMetric(data:ProviderCosts|null,error:boolean,todayKey:string){
 if(!data||data.asOf.slice(0,10)!==todayKey)return {value:"—",detail:error?"Kosten nicht verfügbar":data?"Aktualisierung ausstehend":"Kosten werden geladen …",title:"OpenAI-Kosten · UTC"};
 const today=providerCostPeriod(data,1),month=providerCostPeriod(data,30);
 const partial=month!==null&&(month.knownDays+month.provisionalDays<month.totalDays||month.provisionalPartial);
 const detail="Letzte 30 Tage: "+providerCostMoney(month)
   +(month?.provisionalDays&&month.billedUsd!==null?" · inkl. Schätzung":"")
   +(partial?" · Teilbetrag":"")+(error?" · Aktualisierung eingeschränkt":"");
 const scope=data.scope==="projects"?"Konfigurierte OpenAI-Projekte":"OpenAI-Organisation";
 const title=[scope+" · UTC","Heute: "+providerCostBreakdown(today),"Letzte 30 Tage: "+providerCostBreakdown(month),"Stand: "+data.asOf].join(" | ");
 return {value:providerCostMoney(today),detail,title};
}
