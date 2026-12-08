/** Vertrag mit der n8n-Fassade `processes-api`: zeitgesteuerte Prozesse anzeigen und schalten (nur Admins). */
export type ProcessSchedule={field:string;interval?:number;minute?:number;hour?:number;weekdays?:number[];dayOfMonth?:number;expression?:string};
export type ProcessRun={executionId:string;status:string;startedAt:string;stoppedAt:string};
export type N8nProcess={
  workflowId:string;name:string;description:string;active:boolean;schedules:ProcessSchedule[];timezone:string;updatedAt:string;
  lastRun:ProcessRun|null;errors7d:number|null;successIds:string[];executionsKnown:boolean;alsoSubworkflow:boolean;otherTriggers:string[];
};
export type ProcessToggle={action:"activate"|"deactivate";workflowId:string};

const isRecord=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const workflowIdRe=/^[A-Za-z0-9_-]{8,40}$/, executionIdRe=/^\d{1,30}$/;
const str=(v:unknown,max=500)=>typeof v==="string"&&v.length<=max?v:null;
const int=(v:unknown,min:number,max:number)=>typeof v==="number"&&Number.isInteger(v)&&v>=min&&v<=max?v:undefined;

export function parseProcessRequest(v:unknown):{action:"list"}|ProcessToggle|null{
  if(!isRecord(v))return null;
  if(v.action==="list")return {action:"list"};
  if((v.action==="activate"||v.action==="deactivate")&&typeof v.workflowId==="string"&&workflowIdRe.test(v.workflowId))return {action:v.action,workflowId:v.workflowId};
  return null;
}

function parseSchedule(v:unknown):ProcessSchedule|null{
  if(!isRecord(v)||typeof v.field!=="string"||!/^[A-Za-z]{1,20}$/.test(v.field))return null;
  const s:ProcessSchedule={field:v.field};
  const interval=int(v.interval,1,1000),minute=int(v.minute,0,59),hour=int(v.hour,0,23),day=int(v.dayOfMonth,1,31);
  if(interval!==undefined)s.interval=interval;if(minute!==undefined)s.minute=minute;if(hour!==undefined)s.hour=hour;if(day!==undefined)s.dayOfMonth=day;
  if(Array.isArray(v.weekdays))s.weekdays=v.weekdays.filter((d):d is number=>Number.isInteger(d)&&d>=0&&d<=6).slice(0,7);
  if(typeof v.expression==="string")s.expression=v.expression.slice(0,120);
  return s;
}

export function parseProcessList(v:unknown):N8nProcess[]|null{
  if(!isRecord(v)||v.version!==1||!Array.isArray(v.processes)||v.processes.length>500)return null;
  const out:N8nProcess[]=[];
  for(const p of v.processes){
    if(!isRecord(p)||typeof p.workflowId!=="string"||!workflowIdRe.test(p.workflowId)||typeof p.active!=="boolean"||!Array.isArray(p.schedules))return null;
    const name=str(p.name,200),description=str(p.description)??"",timezone=str(p.timezone,80)??"",updatedAt=str(p.updatedAt,40)??"";
    if(name===null)return null;
    const schedules=p.schedules.map(parseSchedule);if(schedules.some(s=>!s))return null;
    let lastRun:ProcessRun|null=null;
    if(isRecord(p.lastRun)){
      const r=p.lastRun;if(typeof r.executionId!=="string"||!executionIdRe.test(r.executionId))return null;
      lastRun={executionId:r.executionId,status:str(r.status,20)??"",startedAt:str(r.startedAt,40)??"",stoppedAt:str(r.stoppedAt,40)??""};
    }
    const successIds=Array.isArray(p.successIds)?p.successIds.filter((x):x is string=>typeof x==="string"&&executionIdRe.test(x)).slice(0,3):[];
    out.push({workflowId:p.workflowId,name,description,active:p.active,schedules:schedules as ProcessSchedule[],timezone,updatedAt,lastRun,
      errors7d:typeof p.errors7d==="number"&&Number.isInteger(p.errors7d)&&p.errors7d>=0?p.errors7d:null,successIds,executionsKnown:p.executionsKnown===true,
      alsoSubworkflow:p.alsoSubworkflow===true,otherTriggers:Array.isArray(p.otherTriggers)?p.otherTriggers.filter((t):t is string=>typeof t==="string"&&/^[A-Za-z]{1,40}$/.test(t)).slice(0,5):[]});
  }
  return out;
}

export function parseToggleResponse(v:unknown,req:ProcessToggle):{workflowId:string;active:boolean}|null{
  if(!isRecord(v)||v.version!==1||v.ok!==true||v.workflowId!==req.workflowId||typeof v.active!=="boolean")return null;
  return v.active===(req.action==="activate")?{workflowId:req.workflowId,active:v.active}:null;
}

const weekdayNames=["So","Mo","Di","Mi","Do","Fr","Sa"];
const hm=(h=0,m=0)=>String(h).padStart(2,"0")+":"+String(m).padStart(2,"0");
/** Lesbarer Zeitplan ohne Datumsbibliothek; unbekannte Formen bleiben ehrlich als solche erkennbar. */
export function scheduleLabel(s:ProcessSchedule):string{
  const n=s.interval??1;
  switch(s.field){
    case "seconds":return n===1?"jede Sekunde":"alle "+n+" Sekunden";
    case "minutes":return n===1?"jede Minute":"alle "+n+" Minuten";
    case "hours":return (n===1?"stündlich":"alle "+n+" Stunden")+" zu Minute "+(s.minute??0);
    case "days":return (n===1?"täglich":"alle "+n+" Tage")+" um "+hm(s.hour,s.minute);
    case "weeks":return (n===1?"wöchentlich":"alle "+n+" Wochen")+" "+(s.weekdays?.length?s.weekdays.map(d=>weekdayNames[d]).join(", "):"So")+" um "+hm(s.hour,s.minute);
    case "months":return (n===1?"monatlich":"alle "+n+" Monate")+" am "+(s.dayOfMonth??1)+". um "+hm(s.hour,s.minute);
    case "cronExpression":return "Cron "+(s.expression||"?");
    default:return "Zeitplan (älteres Format)";
  }
}
/** Erwartete Läufe pro 30 Tage; null, wenn nicht ableitbar (Cron, Altformat). */
export function runsPerMonth(schedules:ProcessSchedule[]):number|null{
  let total=0;
  for(const s of schedules){
    const n=s.interval??1;
    const per:Record<string,number>={seconds:30*86400/n,minutes:30*1440/n,hours:30*24/n,days:30/n,weeks:30/7/n*Math.max(1,s.weekdays?.length??1),months:1/n};
    if(!(s.field in per))return null;
    total+=per[s.field];
  }
  return total;
}
