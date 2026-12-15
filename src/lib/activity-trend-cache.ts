import {mkdirSync,readFileSync,renameSync,statSync,unlinkSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {randomBytes} from "node:crypto";
import type {TrendDay} from "./activity-trend-policy";
const MAX=1000,MAX_BYTES=1024*1024;
// v2: day totals in USD; entries of older versions are discarded and derived again.
export const TREND_CACHE_VERSION=2;
const validKey=(key:string)=>/^[a-f0-9]{64}:[A-Za-z0-9_+./-]{1,80}:\d{4}-\d{2}-\d{2}$/.test(key);
const valid=(d:TrendDay)=>!!d&&typeof d.complete==="boolean"&&(d.costUsd===null||Number.isFinite(d.costUsd)&&d.costUsd>=0)&&Number.isFinite(Date.parse(d.asOf))&&[d.count,d.costCount,d.eligible,d.costCompleteCount,d.pending,d.unfinished].every(n=>Number.isSafeInteger(n)&&n>=0)&&d.costCount<=d.eligible&&d.costCompleteCount<=d.costCount;
export function createTrendCache(directory:string){
 const path=join(directory,"activity-trend-cache.json"),entries=new Map<string,TrendDay>();let loaded=false;
 function load(){if(loaded)return;loaded=true;try{if(statSync(path).size>MAX_BYTES)return;const d=JSON.parse(readFileSync(path,"utf8"));if(d.version!==TREND_CACHE_VERSION||!Array.isArray(d.entries)||d.entries.length>MAX)return;for(const item of d.entries){if(!Array.isArray(item)||item.length!==2)continue;const [k,v]=item;if(typeof k==="string"&&validKey(k)&&valid(v))entries.set(k,v);}}catch{/* derived cache only */}}
 function get(key:string){load();return entries.get(key);}
 function set(key:string,value:TrendDay){if(!validKey(key)||!valid(value))throw Error("Invalid trend cache");load();const old=entries.get(key);
   // Do not discard more complete historical data solely because the underlying execution cache expired.
   if(old&&old.complete&&(!value.complete||old.count>value.count||old.costCount>value.costCount||old.costCompleteCount>value.costCompleteCount)){entries.set(key,{...old,asOf:value.asOf});return;}
   entries.delete(key);entries.set(key,value);while(entries.size>MAX){const first=entries.keys().next().value;if(first===undefined)break;entries.delete(first);}}
 function flush(){load();let tmp:string|undefined;try{mkdirSync(directory,{recursive:true,mode:0o700});const raw=JSON.stringify({version:TREND_CACHE_VERSION,entries:[...entries]});if(Buffer.byteLength(raw)>MAX_BYTES)throw Error("Trend cache size");tmp=path+"."+process.pid+"."+randomBytes(6).toString("hex")+".tmp";writeFileSync(tmp,raw,{mode:0o600,flag:"wx"});renameSync(tmp,path);return true;}catch{if(tmp)try{unlinkSync(tmp);}catch{}return false;}}
 return {get,set,flush};
}
