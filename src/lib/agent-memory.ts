/** Vertrag zwischen Portal und der n8n-Fassade `memory-api` (Langzeitgedächtnis je KI-Mitarbeiter). */
export const memoryTypes=["explicit_memory","preference","decision","relationship","experience","open_loop","context"] as const;
export type MemoryType=typeof memoryTypes[number];
export const memoryTypeLabels:Record<MemoryType,string>={
  explicit_memory:"Ausdrücklich gemerkt",preference:"Präferenz",decision:"Entscheidung",relationship:"Beziehung",
  experience:"Erfahrung",open_loop:"Offener Punkt",context:"Kontext",
};
export const MEMORY_TEXT_MAX=2000, MEMORY_QUERY_MAX=500;

/** Erinnerungen sind im Notizstil gespeichert („Hat …“, „Bevorzugt …“); die Person steckt in der Zuordnung, nicht im Text.
 *  Nur für die Anzeige wird der Name vorangestellt („Alex hat …“), wenn der Eintrag mit einem Verb beginnt
 *  (Hilfs-/Modalverb oder großgeschriebenes Wort auf -t, gefolgt von einem kleingeschriebenen Wort). Sonst bleibt der Text unverändert. */
const VERB_START=/^(?:(Hat|Ist|War|Wird|Will|Kann|Soll|Muss|Mag|Darf|Möchte|Würde|Hätte|Wäre)(?=\s)|(\p{Lu}\p{Ll}*t)(?=\s+\p{Ll}))/u;
export function withPersonName(name:string,text:string):string{
  const n=name.trim();
  if(!n)return text;
  const m=VERB_START.exec(text),verb=m?.[1]??m?.[2];
  return verb?n+" "+verb.toLowerCase()+text.slice(verb.length):text;
}

export type Memory={
  id:string;text:string;type:MemoryType;importance:number;retention:string;teamId:string;
  createdAt:string;updatedAt:string;expiresAt:string;pinned:boolean;useCount:number;lastUsedAt:string;
  confirmations:number;origin:string;similarity?:number;
};
export type MemoryCounts={total:number;byType:Partial<Record<MemoryType,number>>};
export type MemoryStats={
  own:MemoryCounts&{newLast7Days:number;expiringSoon:number;pinned:number;openLogs:number};
  global?:MemoryCounts&{persons:number;teams:number;openLogs:number};
  lastRun:string|null;
};
export type MemoryAction=
  |{action:"stats"}|{action:"list"}|{action:"search";query:string}
  |{action:"create";text:string;memoryType:MemoryType}
  |{action:"update";memoryId:string;text?:string;memoryType?:MemoryType}
  |{action:"delete";memoryId:string}|{action:"pin";memoryId:string;pinned:boolean};
export type MemoryRequest=MemoryAction&{agentId:string};

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const control=/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const isRecord=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const isType=(v:unknown):v is MemoryType=>typeof v==="string"&&(memoryTypes as readonly string[]).includes(v);
const validText=(v:unknown):v is string=>typeof v==="string"&&v.trim().length>0&&v.length<=MEMORY_TEXT_MAX&&!control.test(v);
export const validAgentId=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_-]{3,80}$/.test(v);

/** Browser-Anfrage prüfen; unbekannte Felder werden nicht weitergereicht. */
export function parseMemoryRequest(v:unknown):MemoryRequest|null{
  if(!isRecord(v)||!validAgentId(v.agentId))return null;
  const agentId=v.agentId;
  switch(v.action){
    case "stats":case "list":return {action:v.action,agentId};
    case "search":{
      if(typeof v.query!=="string"||v.query.length>MEMORY_QUERY_MAX||control.test(v.query))return null;
      const query=v.query.trim();
      return query?{action:"search",agentId,query}:{action:"list",agentId};
    }
    case "create":
      if(!validText(v.text)||!(v.memoryType===undefined||isType(v.memoryType)))return null;
      return {action:"create",agentId,text:v.text.trim(),memoryType:v.memoryType??"context"};
    case "update":{
      if(typeof v.memoryId!=="string"||!uuid.test(v.memoryId))return null;
      if(v.text===undefined&&v.memoryType===undefined)return null;
      if((v.text!==undefined&&!validText(v.text))||(v.memoryType!==undefined&&!isType(v.memoryType)))return null;
      return {action:"update",agentId,memoryId:v.memoryId,...(v.text!==undefined?{text:(v.text as string).trim()}:{}),...(v.memoryType!==undefined?{memoryType:v.memoryType as MemoryType}:{})};
    }
    case "delete":
      return typeof v.memoryId==="string"&&uuid.test(v.memoryId)?{action:"delete",agentId,memoryId:v.memoryId}:null;
    case "pin":
      return typeof v.memoryId==="string"&&uuid.test(v.memoryId)&&typeof v.pinned==="boolean"?{action:"pin",agentId,memoryId:v.memoryId,pinned:v.pinned}:null;
    default:return null;
  }
}

const num=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)&&v>=0?v:null;
const str=(v:unknown)=>typeof v==="string"&&v.length<=100?v:null;
function parseByType(v:unknown){
  if(!isRecord(v))return null;
  const out:Partial<Record<MemoryType,number>>={};
  for(const [k,c] of Object.entries(v)){const n=typeof c==="string"&&/^\d+$/.test(c)?Number(c):num(c);if(n===null)return null;if(isType(k))out[k]=n;}
  return out;
}
function parseMemory(v:unknown,search:boolean):Memory|null{
  if(!isRecord(v)||typeof v.id!=="string"||!uuid.test(v.id)||typeof v.text!=="string"||v.text.length>20000)return null;
  const importance=num(v.importance),useCount=num(v.useCount),confirmations=num(v.confirmations);
  const fields=[v.retention,v.teamId,v.createdAt,v.updatedAt,v.expiresAt,v.lastUsedAt,v.origin].map(str);
  if(importance===null||useCount===null||confirmations===null||fields.some(f=>f===null)||typeof v.pinned!=="boolean")return null;
  const [retention,teamId,createdAt,updatedAt,expiresAt,lastUsedAt,origin]=fields as string[];
  const similarity=typeof v.similarity==="number"&&Number.isFinite(v.similarity)?Math.max(0,Math.min(1,v.similarity)):undefined;
  if(search&&similarity===undefined)return null;
  return {id:v.id,text:v.text,type:isType(v.type)?v.type:"context",importance,retention,teamId,createdAt,updatedAt,expiresAt,pinned:v.pinned,useCount,lastUsedAt,confirmations,origin,...(search?{similarity}:{})};
}

/** n8n-Antwort prüfen. Globale Kennzahlen nur für Admins; Benutzer erhalten sie nie. */
export function parseMemoryResponse(action:MemoryAction["action"],v:unknown,admin:boolean):
  {stats:MemoryStats}|{memories:Memory[]}|{ok:true;id:string}|null{
  if(!isRecord(v)||v.version!==1)return null;
  if(action==="stats"){
    const o=v.own;if(!isRecord(o))return null;
    const own={total:num(o.total),byType:parseByType(o.byType),newLast7Days:num(o.newLast7Days),expiringSoon:num(o.expiringSoon),pinned:num(o.pinned),openLogs:num(o.openLogs)};
    if(Object.values(own).some(x=>x===null))return null;
    let global:MemoryStats["global"];
    if(admin&&isRecord(v.global)){
      const g=v.global;const parsed={total:num(g.total),byType:parseByType(g.byType),persons:num(g.persons),teams:num(g.teams),openLogs:num(g.openLogs)};
      if(Object.values(parsed).some(x=>x===null))return null;
      global=parsed as NonNullable<MemoryStats["global"]>;
    }
    if(!admin&&v.global!==undefined)return null;
    const lastRun=v.lastRun===null||v.lastRun===undefined?null:str(v.lastRun);
    return {stats:{own:own as MemoryStats["own"],...(global?{global}:{}),lastRun}};
  }
  if(action==="list"||action==="search"){
    if(!Array.isArray(v.memories)||v.memories.length>50)return null;
    const memories=v.memories.map(m=>parseMemory(m,action==="search"));
    return memories.every(Boolean)?{memories:memories as Memory[]}:null;
  }
  return v.ok===true&&typeof v.id==="string"&&uuid.test(v.id)?{ok:true,id:v.id}:null;
}
