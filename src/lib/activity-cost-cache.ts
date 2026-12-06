import {mkdirSync,readFileSync,renameSync,statSync,unlinkSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {randomBytes} from "node:crypto";
import {parseCost,isExecutionId,type ExecutionCost} from "./activity-policy";

type Entry={value:ExecutionCost|null;expires:number};
const MAX_ENTRIES=32_000, MAX_BYTES=24*1024*1024;
const DAY=86_400_000;
// v1 could persist a Standard-priced Fast execution as exact. Invalidate once, on demand only.
export const COST_CACHE_VERSION=2;
export const costTtl=(value:ExecutionCost|null)=>(value?.costEur==null&&value?.costUsd==null)?5*60_000:value?.quality==="exact"&&value.coverageComplete?45*DAY:15*60_000;
const validKey=(key:string)=>/^[a-f0-9]{64}:\d{1,30}$/.test(key);
/** Derived display cache only; the workforce remains authoritative. Single portal process,
 * atomic private volume file. A missing/corrupt cache never changes the underlying executions. */
export function createPersistentCostCache(directory:string,clock=Date.now){
 const path=join(directory,"activity-cost-cache.json");
 const entries=new Map<string,Entry>();
 let loaded=false;
 function load(){
  if(loaded)return;loaded=true;
  try{
   if(statSync(path).size>MAX_BYTES)return;
   const data=JSON.parse(readFileSync(path,"utf8")) as {version?:number;entries?:unknown[]};
   if(data.version!==COST_CACHE_VERSION||!Array.isArray(data.entries)||data.entries.length>MAX_ENTRIES)return;
   for(const item of data.entries){
    if(!Array.isArray(item)||item.length!==2)continue;
    const [key,e]=item;if(typeof key!=="string"||!validKey(key)||!e||typeof e.expires!=="number"||!Number.isFinite(e.expires)||e.expires<=clock())continue;
    try{const id=key.split(":")[1];const value=e.value===null?null:parseCost({...e.value,version:1},id);entries.set(key,{value,expires:Math.min(e.expires,clock()+costTtl(value))});}catch{/* skip invalid entry */}
   }
  }catch{/* cache missing or invalid; derive again */}
 }
 function get(key:string){load();const e=entries.get(key);if(!e)return undefined;if(e.expires<=clock()){entries.delete(key);return undefined;}return e;}
 function set(key:string,value:ExecutionCost|null,ttl=costTtl(value)){
  if(!validKey(key))throw Error("Invalid cache key");
  load();
  const old=get(key);
  // A later unavailable/less precise measurement must not overwrite a usable or exact cost.
  if(old?.value&&(old.value.costEur!=null||old.value.costUsd!=null)&&((value?.costEur==null&&value?.costUsd==null)||(old.value.quality==="exact"&&old.value.coverageComplete&&!(value?.quality==="exact"&&value.coverageComplete))))return;
  entries.delete(key);entries.set(key,{value,expires:clock()+ttl});
  while(entries.size>MAX_ENTRIES){const oldest=entries.keys().next().value;if(oldest===undefined)break;entries.delete(oldest);}
 }
 function flush(){
  load();
  for(const [k,e] of entries)if(e.expires<=clock())entries.delete(k);
  let tmp:string|undefined;
  try{
   mkdirSync(directory,{recursive:true,mode:0o700});
   const content=JSON.stringify({version:COST_CACHE_VERSION,entries:[...entries]});
   if(Buffer.byteLength(content)>MAX_BYTES)throw Error("Cost cache size limit");
   tmp=path+"."+process.pid+"."+randomBytes(6).toString("hex")+".tmp";
   writeFileSync(tmp,content,{mode:0o600,flag:"wx"});renameSync(tmp,path);return true;
  }catch{if(tmp)try{unlinkSync(tmp);}catch{}return false;}
 }
 return {get,set,flush};
}
