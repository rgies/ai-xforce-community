export type Brain="innovation"|"learning";
export type BrainCuration="revise"|"archive"|"restore"|"set_implementation_status";
export type BrainAction="ask"|"capture"|"get"|BrainCuration;
export const brainDialogChangedEvent="brain-dialog-changed";
export const brainUuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const text=(v:unknown,max:number,required=true):v is string=>typeof v==="string"&&v.length<=max&&(!required||!!v.trim())&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v);
const version=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=1;
const categories=["system","collaboration","method","customer","experiment","general"] as const;
export type LearningInput={title?:string;observation?:string;recommendation?:string;source?:string;category?:typeof categories[number];evidence_status?:"observation"|"hypothesis"};
export const implementationStates=["open","in_progress","on_hold","partially_implemented","done","rejected"] as const;
export type BrainDialogRequest=
 | {brain:Brain;action:"ask";text:string}
 | {brain:Brain;action:"get";record_id:string}
 | {brain:Brain;action:"capture";approved:true;text:string;request_id:string;learning?:LearningInput}
 | {brain:"innovation";action:BrainCuration;approved:true;record_id:string;expected_version:number;reason:string;text:string};
export type BrainSource={id:string;title:string;status:string};
export type BrainRecord={id:string;title:string;text:string;version?:number;status?:string;implementation_status?:string;versions?:{version:number;text:string;reason:string;change:string;date:string}[];observation?:string;recommendation?:string;source?:string;evidence_status?:string;category?:string;validation_evidence?:string};
export type BrainDialogResponse=
 | {version:1;brain:Brain;action:"ask";answer:string;source_count:number;sources:BrainSource[]}
 | {version:1;brain:Brain;action:"get";found:false}
 | {version:1;brain:Brain;action:"get";found:true;record:BrainRecord}
 | {version:1;brain:Brain;action:"capture"|BrainCuration;stored:true;id:string;created:boolean;indexed:boolean|null;warning:string|null};
export function parseBrainDialogRequest(v:unknown):BrainDialogRequest|null{
 if(!object(v)||(v.brain!=="innovation"&&v.brain!=="learning"))return null;
 const brain=v.brain,a=v.action;
 if(a==="ask"&&text(v.text,8000))return {brain,action:a,text:v.text.trim()};
 if(a==="get"&&brainUuid(v.record_id))return {brain,action:a,record_id:v.record_id};
 if(v.approved!==true)return null;
 if(a==="capture"&&text(v.text,8000)&&brainUuid(v.request_id)){
  const r:BrainDialogRequest={brain,action:a,approved:true,text:v.text.trim(),request_id:v.request_id};
  if(brain==="learning"&&v.learning!==undefined){
   if(!object(v.learning))return null;
   const p=v.learning,m:LearningInput={};
   if(p.title!==undefined){if(!text(p.title,200))return null;m.title=p.title.trim();}
   if(p.observation!==undefined){if(!text(p.observation,12000))return null;m.observation=p.observation.trim();}
   if(p.recommendation!==undefined){if(!text(p.recommendation,12000,false))return null;m.recommendation=p.recommendation.trim();}
   if(p.source!==undefined){if(!text(p.source,800))return null;m.source=p.source.trim();}
   if(p.category!==undefined){if(!categories.includes(p.category as typeof categories[number]))return null;m.category=p.category as typeof categories[number];}
   if(p.evidence_status!==undefined){if(p.evidence_status!=="observation"&&p.evidence_status!=="hypothesis")return null;m.evidence_status=p.evidence_status;}
   if(m.evidence_status==="observation"&&(!m.observation||!m.source))return null;
   r.learning=m;
  }
  return r;
 }
 if(brain!=="innovation"||(a!=="revise"&&a!=="archive"&&a!=="restore"&&a!=="set_implementation_status")||!brainUuid(v.record_id)||!version(v.expected_version)||!text(v.reason,2000)||v.reason.trim().length<5)return null;
 if(a==="revise"&&!text(v.text,12000))return null;
 if(a==="set_implementation_status"&&!implementationStates.includes(v.text as typeof implementationStates[number]))return null;
 return {brain,action:a,approved:true,record_id:v.record_id,expected_version:v.expected_version,reason:v.reason.trim(),text:a==="revise"||a==="set_implementation_status"?String(v.text).trim():""};
}
export function parseBrainDialogResponse(v:unknown,r:BrainDialogRequest):BrainDialogResponse|null{
 if(!object(v)||v.version!==1||v.brain!==r.brain||v.action!==r.action)return null;
 const base={version:1 as const,brain:r.brain};
 if(r.action==="ask"){
  if(!text(v.answer,100000)||typeof v.source_count!=="number"||!Number.isSafeInteger(v.source_count)||v.source_count<0||!Array.isArray(v.sources)||v.sources.length>15)return null;
  const sources:BrainSource[]=[];
  for(const s of v.sources){if(!object(s)||!brainUuid(s.id)||!text(s.title,250)||!text(s.status,80))return null;sources.push({id:s.id,title:s.title,status:s.status});}
  return {...base,action:r.action,answer:v.answer,source_count:v.source_count,sources};
 }
 if(r.action==="get"){
  if(v.found===false)return {...base,action:r.action,found:false};
  if(v.found!==true||!object(v.record))return null;
  const x=v.record;
  if(x.id!==r.record_id||!brainUuid(x.id)||!text(x.title,250)||!text(x.text,12000))return null;
  const record:BrainRecord={id:x.id,title:x.title,text:x.text};
  if(r.brain==="innovation"){
   if(!version(x.version)||(x.status!=="active"&&x.status!=="archived")||!implementationStates.includes(x.implementation_status as typeof implementationStates[number])||!Array.isArray(x.versions)||x.versions.length>50)return null;
   const history:NonNullable<BrainRecord["versions"]>=[];
   for(const h of x.versions){if(!object(h)||!version(h.version)||!text(h.text,12000,false)||!text(h.reason,2000,false)||!text(h.change,80)||!text(h.date,100)||!Number.isFinite(Date.parse(h.date)))return null;history.push({version:h.version,text:h.text,reason:h.reason,change:h.change,date:h.date});}
   Object.assign(record,{version:x.version,status:x.status,implementation_status:x.implementation_status,versions:history});
  }else{
   if(!["observation","hypothesis","validated","refuted"].includes(String(x.evidence_status))||!text(x.observation,12000)||!text(x.source,1000)||!text(x.recommendation,12000,false)||!text(x.category,100,false)||!text(x.validation_evidence,12000,false))return null;
   Object.assign(record,{observation:x.observation,source:x.source,recommendation:x.recommendation,evidence_status:x.evidence_status,category:x.category,validation_evidence:x.validation_evidence});
  }
  return {...base,action:r.action,found:true,record};
 }
 if(v.stored!==true||!brainUuid(v.id)||(r.action!=="capture"&&v.id!==r.record_id)||typeof v.created!=="boolean"||(v.indexed!==null&&typeof v.indexed!=="boolean")||(v.warning!==null&&!text(v.warning,2000,false)))return null;
 return {...base,action:r.action,stored:true,id:v.id,created:v.created,indexed:v.indexed,warning:v.warning};
}

export type InnovationEditAction="revise"|"set_implementation_status";
/** Umsetzungsstatus, bei denen eine Idee als abgeschlossen gilt (Reiter „Abgeschlossen“, Löschen = Archivieren). */
export const closedImplementationStates=["done","rejected"] as const;
export const isClosedImplementationStatus=(v:unknown)=>closedImplementationStates.some(s=>s===v);
/** „Löschen“ im Portal archiviert eine abgeschlossene Idee; Historie bleibt, Wiederherstellen über den Brain-Dialog. */
export function buildInnovationArchive(record:BrainRecord):BrainDialogRequest|null{
 if(record.status!=="active"||!isClosedImplementationStatus(record.implementation_status))return null;
 return parseBrainDialogRequest({brain:"innovation",action:"archive",approved:true,record_id:record.id,expected_version:record.version,reason:"Im Portal gelöscht (archiviert)."});
}
export function buildInnovationEntryChange(record:BrainRecord,action:InnovationEditAction,value:string,reason:string):BrainDialogRequest|null{
 if(record.status!=="active"||(action!=="revise"&&action!=="set_implementation_status"))return null;
 const previous=action==="revise"?record.text:record.implementation_status;
 if(typeof previous!=="string"||previous.trim()===value.trim())return null;
 return parseBrainDialogRequest({brain:"innovation",action,approved:true,record_id:record.id,expected_version:record.version,text:value,reason});
}
