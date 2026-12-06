export type Curation = "revise" | "archive" | "restore";
export type ManagementRequest =
  | {action:"search"|"plan"; query:string}
  | {action:"get"; record_id:string}
  | {action:"capture"; text:string; requestId:string}
  | {action:Curation; record_id:string; expected_version:number; reason:string; new_text:string};
export type KnowledgeHit = {id:string; text:string; source:string|null};
export type KnowledgeRecord = {found:true; id:string; text:string; version:number; status:"active"|"archived"; versions:{version:number;text:string;reason:string;change:string;date:string}[]};
export type WriteResult = {stored:true; id:string; version:number; status:"active"|"archived"; indexed:boolean|null; created:boolean|null; warning:string|null};
export type KnowledgePlan = {decision:"question"|"nochange"|"capture"|"revise"|"clarify";message:string;text:string;record_id:string;previous_text:string};
export type ManagementData = KnowledgePlan | {results:KnowledgeHit[]} | KnowledgeRecord | {found:false} | WriteResult;
export type KnowledgeAction = "ask" | "capture" | Curation | "history";
export type KnowledgeCommand =
  | {kind:"ask";question:string}
  | {kind:"plan";query:string}
  | {kind:"find";mode:Curation|"history";query:string;newText?:string};

export const validRecordId = (x:unknown): x is string => typeof x==="string" && /^(?:[0-9]{1,19}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(x);
const text = (x:unknown,n:number): x is string => typeof x==="string" && x.trim().length>0 && x.length<=n;
const version = (x:unknown): x is number => typeof x==="number" && Number.isSafeInteger(x) && x>=1;
const obj = (x:unknown): x is Record<string,unknown> => !!x && typeof x==="object" && !Array.isArray(x);

// Die ausgewählte UI-Aktion bestimmt ausschließlich den Pfad; Texte sind keine Befehle.
export function composeKnowledgeCommand(action:KnowledgeAction,input:string):KnowledgeCommand {
  const value=input.trim();
  if(action==="ask") return {kind:"ask",question:value};
  if(action==="capture"||(action==="revise"&&!validRecordId(value))) return {kind:"plan",query:value};
  return {kind:"find",mode:action,query:value};
}

export function parseManagementRequest(x:unknown):ManagementRequest|null {
  if(!obj(x))return null;
  const a=x.action;
  if((a==="search"||a==="plan")&&text(x.query,8000))return {action:a,query:x.query.trim()};
  if(a==="get"&&validRecordId(x.record_id))return {action:a,record_id:x.record_id};
  if(a==="capture"&&text(x.text,12000)&&typeof x.requestId==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x.requestId))return {action:a,text:x.text,requestId:x.requestId};
  if((a==="revise"||a==="archive"||a==="restore")&&validRecordId(x.record_id)&&version(x.expected_version)&&text(x.reason,2000)&&x.reason.trim().length>=5&&(a!=="revise"||text(x.new_text,12000)))return {action:a,record_id:x.record_id,expected_version:x.expected_version,reason:x.reason.trim(),new_text:a==="revise"?String(x.new_text):""};
  return null;
}

export function parseManagementData(action:ManagementRequest["action"],payload:unknown):ManagementData|null {
  if(!obj(payload)||payload.version!==1||payload.action!==action||!obj(payload.data))return null;
  const d=payload.data;
  if(action==="plan"){
    if(!["question","nochange","capture","revise","clarify"].includes(String(d.decision))||!text(d.message,4000)||typeof d.text!=="string"||typeof d.record_id!=="string"||typeof d.previous_text!=="string")return null;
    if(d.decision==="revise"&&(!validRecordId(d.record_id)||!text(d.previous_text,12000)||!text(d.text,12000)))return null;
    if(d.decision!=="revise"&&(d.record_id!==""||d.previous_text!==""))return null;
    if(d.decision==="capture"&&!text(d.text,12000))return null;
    if(d.decision!=="capture"&&d.decision!=="revise"&&d.text!=="")return null;
    return {decision:d.decision as KnowledgePlan["decision"],message:d.message,text:d.text,record_id:d.record_id,previous_text:d.previous_text};
  }
  if(action==="search"){
    if(!Array.isArray(d.results)||d.results.length>10||!d.results.every(r=>obj(r)&&validRecordId(r.id)&&text(r.text,12000)&&(r.source===null||typeof r.source==="string")))return null;
    return {results:d.results.map(r=>({id:r.id,text:r.text,source:r.source}))};
  }
  if(action==="get"){
    if(d.found===false)return {found:false};
    if(d.found!==true||!validRecordId(d.id)||typeof d.text!=="string"||!version(d.version)||(d.status!=="active"&&d.status!=="archived")||!Array.isArray(d.versions)||d.versions.length>50||!d.versions.every(v=>obj(v)&&version(v.version)&&typeof v.text==="string"&&typeof v.reason==="string"&&typeof v.change==="string"&&typeof v.date==="string"))return null;
    return {found:true,id:d.id,text:d.text,version:d.version,status:d.status,versions:d.versions.map(v=>({version:v.version,text:v.text,reason:v.reason,change:v.change,date:v.date}))};
  }
  if(d.stored!==true||!validRecordId(d.id)||!version(d.version)||(d.status!=="active"&&d.status!=="archived")||(d.indexed!==null&&typeof d.indexed!=="boolean")||(d.created!==null&&typeof d.created!=="boolean")||(d.warning!==null&&typeof d.warning!=="string"))return null;
  return {stored:true,id:d.id,version:d.version,status:d.status,indexed:d.indexed,created:d.created,warning:d.warning};
}
