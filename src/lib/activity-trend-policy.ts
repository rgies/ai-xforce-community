import {visibleCostTotal,type ActivitySummary} from "./activity-policy";
export type TrendMode="days"|"months";
export type DayRange={key:string;since:string;until:string};
export type TrendDay={count:number;complete:boolean;costEur:number|null;costCount:number;eligible:number;costCompleteCount:number;pending:number;unfinished:number;asOf:string};
export type TrendBucket={key:string;count:number|null;costEur:number|null;costCount:number;eligible:number;costCompleteCount:number;loadedDays:number;totalDays:number;complete:boolean};
export type TrendSnapshot=TrendBucket&{buckets:TrendBucket[];mode:TrendMode;refreshError:boolean};
const dayMs=86_400_000;
export function trendRanges(mode:TrendMode,timeZone:string,now=Date.now()):DayRange[]{
 const f=new Intl.DateTimeFormat("sv-SE",{timeZone,year:"numeric",month:"2-digit",day:"2-digit"});
 const today=f.format(new Date(now)),end=Date.parse(today+"T00:00:00Z");
 const first=new Date(end);
 if(mode==="months"){first.setUTCDate(1);first.setUTCMonth(first.getUTCMonth()-11);}else first.setUTCDate(first.getUTCDate()-29);
 // Find the local date boundary rather than adding 24 hours to an instant (DST).
 const midnight=(key:string)=>{
   const utc=Date.parse(key+"T00:00:00Z");let lo=utc-36*3600000,hi=utc+36*3600000;
   while(hi-lo>1){const mid=Math.floor((lo+hi)/2);if(f.format(new Date(mid))<key)lo=mid;else hi=mid;}
   return new Date(hi).toISOString();
 };
 const result:DayRange[]=[];
 let since=midnight(first.toISOString().slice(0,10));
 for(let d=first.getTime();d<=end;d+=dayMs){
   const key=new Date(d).toISOString().slice(0,10),until=midnight(new Date(d+dayMs).toISOString().slice(0,10));
   if(since<until)result.push({key,since,until});
   since=until;
 }
 return result;
}
export function projectTrendDay(s:ActivitySummary):TrendDay{
 return {count:s.count,complete:s.complete,costEur:s.costEur,costCount:s.costCount,eligible:s.costEligibleCount,costCompleteCount:s.costCompleteCount,pending:s.costPending??0,unfinished:s.count-s.completed,asOf:s.asOf};
}
export function combineTrend(mode:TrendMode,ranges:DayRange[],days:ReadonlyMap<string,TrendDay>,refreshError=false):TrendSnapshot{
 const group=(key:string,rs:DayRange[]):TrendBucket=>{
   const known=rs.flatMap(r=>{const d=days.get(r.key);return d?[d]:[];});
   const complete=known.length===rs.length&&known.every(d=>d.complete);
   const count=known.reduce((n,d)=>n+d.count,0),costCount=known.reduce((n,d)=>n+d.costCount,0),eligible=known.reduce((n,d)=>n+d.eligible,0);
   return {key,count:complete||count>0?count:null,costEur:visibleCostTotal(known.flatMap(d=>d.costEur==null?[]:[d.costEur]),complete&&costCount===eligible),costCount,eligible,costCompleteCount:known.reduce((n,d)=>n+d.costCompleteCount,0),loadedDays:known.length,totalDays:rs.length,complete};
 };
 const groups=new Map<string,DayRange[]>();
 for(const r of ranges){const key=mode==="days"?r.key:r.key.slice(0,7);const list=groups.get(key)??[];list.push(r);groups.set(key,list);}
 return {...group("total",ranges),buckets:[...groups].map(([key,rs])=>group(key,rs)),mode,refreshError};
}
/** A bounded refresh prioritizes the current day, then discovers unseen dates before retrying incomplete costs. */
export function selectTrendDays(ranges:DayRange[],days:ReadonlyMap<string,TrendDay>,now=Date.now()):DayRange[]{
 const newest=[...ranges].reverse(),current=newest[0];
 if(!current)return [];
 const age=(r:DayRange)=>now-Date.parse(days.get(r.key)?.asOf??"");
 const refreshCurrent=!days.has(current.key)||age(current)>=5*60_000;
 const missing=newest.filter(r=>!days.has(r.key)&&r.key!==current.key);
 const retry=newest.filter(r=>{const d=days.get(r.key);if(!d||r.key===current.key)return false;return (d.unfinished>0||!d.complete)&&age(r)>=30*60_000;}).sort((a,b)=>age(b)-age(a));
 const result:DayRange[]=[];
 if(refreshCurrent)result.push(current);
 if(missing.length){result.push(...missing.slice(0,3-result.length));}
 else result.push(...retry.slice(0,3-result.length));
 return result;
}
