/** KI-Entwurf einer neuen Aufgabe (n8n `task-draft`): Vertrag und reine Regeln. Der Entwurf füllt nur Felder; angelegt und gestartet wird ausschließlich durch den Menschen. */
import {localScheduleInput,localScheduleToIso,TASK_CHECKLIST_MAX,type TaskDraft,type TaskSchedule,type TaskTeam} from "@/lib/task-contract";
import {assignNew,type HandoverTarget} from "@/lib/task-handover";
import {scheduleProblem} from "@/lib/task-edit";
import {parseBlock,type UsageBlock} from "@/lib/usage-policy";

export const DRAFT_MIN=10,DRAFT_MAX=2000,WISH_MAX=500;
/** Ein Feld des Fensters, das die KI ausfüllen darf. Autonomie, Teamkontext und Workflows gehören bewusst nicht dazu. */
export const AI_KEYS=["title","who","review","start","due","prio","tags","description","expectedOutcome","checklist"] as const;
export type AiKey=typeof AI_KEYS[number];
export const AI_LABEL:Record<AiKey,string>={title:"Titel",who:"Zuständig",review:"Abnahme",start:"Start",due:"Fällig",prio:"Priorität",tags:"Tags",description:"Anweisung",expectedOutcome:"Erwartetes Ergebnis",checklist:"Checkliste"};
export type Assignee={type:"human"|"agent"|"team";id:string};
export type ProposalStart={frequency:"none"}|{frequency:"once";date:string;time:string}|{frequency:"daily";time:string;interval:number}|{frequency:"weekly";time:string;interval:number;weekdays:number[]}|{frequency:"monthly";time:string;interval:number;day:number}|{frequency:"monthlyWeekday";time:string;interval:number;weekdays:number[];week:number};
/** Nur enthaltene Felder gelten. `due:""` und `start:{frequency:"none"}` nehmen eine Angabe zurück. */
export type TaskProposal={title?:string;description?:string;expectedOutcome?:string;checklist?:string[];assignee?:Assignee;due?:string;start?:ProposalStart;priority?:"normal"|"high";tags?:string[]};
export type DraftAnswer={draft:TaskProposal;/** Die Person wurde genannt; dann gibt es keinen Vorschlag zu begründen. */named:boolean;reason:string;alternatives:Assignee[];askDue:boolean};
export type DraftRequest={description:string;timeZone:string;tags:string[];/** Vom Menschen selbst festgelegt; die KI richtet sich danach und ändert es nicht. */kept:TaskProposal;previous?:TaskProposal;revision?:string};

const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const text=(v:unknown,max:number):v is string=>typeof v==="string"&&v.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v);
const day=(v:unknown):v is string=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&new Date(v+"T12:00:00Z").toJSON()?.slice(0,10)===v;
const time=(v:unknown)=>typeof v==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const whole=(v:unknown,min:number,max:number)=>typeof v==="number"&&Number.isInteger(v)&&v>=min&&v<=max;
const assignee=(v:unknown):v is Assignee=>object(v)&&Object.keys(v).length===2&&["human","agent","team"].includes(String(v.type))&&text(v.id,80)&&!!v.id;
function start(v:unknown):v is ProposalStart{
 if(!object(v))return false;const days=Array.isArray(v.weekdays)&&v.weekdays.length>0&&v.weekdays.length<=7&&v.weekdays.every(d=>whole(d,0,6));
 switch(v.frequency){case "none":return true;case "once":return day(v.date)&&time(v.time);case "daily":return time(v.time)&&whole(v.interval,1,365);case "weekly":return time(v.time)&&whole(v.interval,1,365)&&days;case "monthly":return time(v.time)&&whole(v.interval,1,365)&&whole(v.day,1,31);case "monthlyWeekday":return time(v.time)&&whole(v.interval,1,365)&&days&&(v.weekdays as number[]).length===1&&whole(v.week,1,5);default:return false;}
}
/** Wirft bei jeder Abweichung vom Vertrag. */
export function parseProposal(v:unknown):TaskProposal{
 const checks:Record<string,(x:unknown)=>boolean>={title:x=>text(x,150),description:x=>text(x,4000),expectedOutcome:x=>text(x,2000),checklist:x=>Array.isArray(x)&&x.length<=TASK_CHECKLIST_MAX&&x.every(i=>text(i,500)&&!!i.trim()),assignee,due:x=>x===""||day(x),start,priority:x=>x==="normal"||x==="high",tags:x=>Array.isArray(x)&&x.length<=12&&x.every(t=>text(t,40)&&!!t.trim())};
 if(!object(v)||!Object.entries(v).every(([k,x])=>Object.hasOwn(checks,k)&&checks[k](x)))throw Error("Ungültiger KI-Entwurf.");
 return v as TaskProposal;
}
export function parseDraftRequest(v:unknown):DraftRequest{
 if(!object(v)||!Object.keys(v).every(k=>["description","timeZone","tags","kept","previous","revision"].includes(k)))throw Error("Ungültige Anfrage.");
 const description=typeof v.description==="string"?v.description.trim():"";
 if(!text(description,DRAFT_MAX)||description.length<DRAFT_MIN)throw Error("Bitte in "+DRAFT_MIN+" bis "+DRAFT_MAX.toLocaleString("de-DE")+" Zeichen beschreiben.");
 try{if(!text(v.timeZone,80)||!v.timeZone)throw 0;new Intl.DateTimeFormat("de-DE",{timeZone:v.timeZone});}catch{throw Error("Ungültige Zeitzone.");}
 if(!Array.isArray(v.tags)||v.tags.length>60||!v.tags.every(t=>text(t,40)&&!!t.trim()))throw Error("Ungültige Tags.");
 const base={description,timeZone:v.timeZone as string,tags:v.tags as string[],kept:parseProposal(v.kept)};
 if(v.revision===undefined&&v.previous===undefined)return base;
 const revision=typeof v.revision==="string"?v.revision.trim():"";if(!revision||!text(revision,WISH_MAX))throw Error("Anpassungswunsch: 1 bis "+WISH_MAX+" Zeichen.");
 return {...base,revision,previous:parseProposal(v.previous)};
}
/** Antwort der Fassade; `allowed` sind die Kandidaten dieser Anfrage, alles andere ist ein Fehler. */
export function parseDraftAnswer(v:unknown,allowed:(a:Assignee)=>boolean):DraftAnswer{
 if(!object(v)||v.version!==1||typeof v.named!=="boolean"||typeof v.askDue!=="boolean"||!text(v.reason,160)||!Array.isArray(v.alternatives)||v.alternatives.length>2||!v.alternatives.every(a=>assignee(a)&&allowed(a)))throw Error("Ungültige Entwurfsantwort.");
 const draft=parseProposal(v.draft);if(draft.assignee&&!allowed(draft.assignee))throw Error("Vorschlag außerhalb der Kandidaten.");
 return {draft,named:v.named,reason:v.reason,alternatives:v.alternatives as Assignee[],askDue:v.askDue};
}
export function limitText(block:UsageBlock|null):string{
 return (block?.scope==="installation"?"Das Verbrauchslimit dieser Installation ist erreicht.":"Dein Verbrauchslimit ist erreicht.")+(block?" Ab "+new Date(block.resetsAt).toLocaleString("de-DE",{weekday:"long",day:"numeric",month:"long",hour:"2-digit",minute:"2-digit"}).replace(" um ",", ")+" Uhr füllt die KI wieder aus.":"")+" Von Hand anlegen geht weiterhin.";
}
export const safeBlock=(v:unknown):UsageBlock|null=>{try{return parseBlock(v);}catch{return null;}};

const FIELDS:Record<AiKey,(keyof TaskDraft)[]>={title:["title"],who:["assigneeType","assigneeId"],review:["completionMode","reviewerId"],start:["triggerType","schedule"],due:["dueAt"],prio:["priority"],tags:["tags"],description:["description"],expectedOutcome:["expectedOutcome"],checklist:["checklist"]};
const value=(d:TaskDraft,k:AiKey)=>k==="checklist"?JSON.stringify((d.checklist??[]).map(x=>x.text)):JSON.stringify(FIELDS[k].map(f=>typeof d[f]==="string"?(d[f] as string).trim():d[f]??null));
export const sameField=(a:TaskDraft,b:TaskDraft,k:AiKey)=>value(a,k)===value(b,k);
/** Was der Mensch selbst eingetragen hat: weicht vom leeren Entwurf ab und stammt nicht unverändert von der KI. */
export function handKeys(now:TaskDraft,blank:TaskDraft,filled:TaskDraft|null,marks:readonly AiKey[]):AiKey[]{return AI_KEYS.filter(k=>filled&&marks.includes(k)?!sameField(now,filled,k):!sameField(now,blank,k));}
/** Setzt einzelne Felder auf einen früheren Stand zurück. Mit der Zuständigkeit gehen Teamkontext und Autonomie mit, sie hängen daran. */
export function restoreFields(d:TaskDraft,from:TaskDraft,keys:readonly AiKey[]):TaskDraft{
 const next={...d} as Record<string,unknown>;for(const k of keys)for(const f of [...FIELDS[k],...(k==="who"?["teamContextId","autonomy","backlog"] as const:[])])next[f]=from[f];return next as TaskDraft;
}
const localDate=(d:Date)=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-"),noon=(key:string)=>new Date(key+"T12:00:00").toISOString();
/** Stand des Fensters im Format der Anfrage. */
export function toProposal(d:TaskDraft,keys:readonly AiKey[]=AI_KEYS):TaskProposal{
 const s=d.schedule,local=s?localScheduleInput(s.firstAt,s.timeZone):"",on=(k:AiKey)=>keys.includes(k),t=local.slice(11),n=s?.interval??1,date=local.slice(0,10),dayNo=Number(date.slice(8)),wd=local?new Date(date+"T12:00:00Z").getUTCDay():0;
 const start:ProposalStart|undefined=!s||!local?undefined:s.frequency==="once"?{frequency:"once",date,time:t}:s.frequency==="daily"?{frequency:"daily",time:t,interval:n}:s.frequency==="weekly"?{frequency:"weekly",time:t,interval:n,weekdays:s.weekdays??[wd]}:s.frequency==="monthly"?{frequency:"monthly",time:t,interval:n,day:dayNo}:{frequency:"monthlyWeekday",time:t,interval:n,weekdays:[wd],week:Math.ceil(dayNo/7)};
 const list=(d.checklist??[]).map(x=>x.text.trim()).filter(Boolean);
 return {...(on("title")&&d.title.trim()?{title:d.title.trim()}:{}),...(on("description")&&d.description.trim()?{description:d.description.trim()}:{}),...(on("expectedOutcome")&&d.expectedOutcome.trim()?{expectedOutcome:d.expectedOutcome.trim()}:{}),...(on("checklist")&&list.length?{checklist:list}:{}),
  ...(on("who")&&d.assigneeId&&d.assigneeType!=="workflow"?{assignee:{type:d.assigneeType,id:d.assigneeId}}:{}),...(on("due")&&d.dueAt?{due:localDate(new Date(d.dueAt))}:{}),...(on("start")&&start?{start}:{}),...(on("prio")?{priority:d.priority}:{}),...(on("tags")&&d.tags.length?{tags:[...d.tags]}:{})};
}
/** Der erste Termin entsteht hier, nicht im Modell: der nächste passende Zeitpunkt nach jetzt. */
export function proposalSchedule(s:Exclude<ProposalStart,{frequency:"none"}>,timeZone:string,now=Date.now()):TaskSchedule|null{
 const at=(date:string)=>localScheduleToIso(date+"T"+s.time,timeZone);
 if(s.frequency==="once"){const firstAt=at(s.date);return firstAt?{firstAt,frequency:"once",timeZone,paused:false}:null;}
 const today=localScheduleInput(new Date(now).toISOString(),timeZone).slice(0,10);
 for(let i=0;i<400;i++){
  const d=new Date(Date.parse(today+"T12:00:00Z")+i*864e5),key=d.toISOString().slice(0,10),wd=d.getUTCDay(),n=d.getUTCDate();
  if(s.frequency==="weekly"&&!s.weekdays.includes(wd)||s.frequency==="monthly"&&n!==s.day||s.frequency==="monthlyWeekday"&&(wd!==s.weekdays[0]||Math.ceil(n/7)!==s.week))continue;
  const firstAt=at(key);if(!firstAt||Date.parse(firstAt)<=now+60000)continue;
  return {firstAt,frequency:s.frequency,timeZone,paused:false,...(s.interval>1?{interval:s.interval}:{}),...(s.frequency==="weekly"&&s.weekdays.length>1?{weekdays:[...s.weekdays].sort((a,b)=>a-b)}:{})};
 }
 return null;
}
export type ApplyContext={teams:readonly TaskTeam[];automation:boolean;extended:boolean;checklists:boolean;timeZone:string;/** Diese Felder bleiben, wie sie sind. */skip:readonly AiKey[];/** Erster Entwurf, keine Anpassung: Dann bekommt auch ein von Hand gewählter KI-Zuständiger die Abnahme durch den Menschen. */whole?:boolean;now?:number};
/** Zuständigkeit nach KI-Vorschlag: Ergebnisse von KI-Mitarbeitern und Teams nimmt der Mensch ab, bis er es anders wählt. */
export function assignByAi(d:TaskDraft,to:Pick<HandoverTarget,"type"|"id">,c:Pick<ApplyContext,"teams"|"automation"|"skip">):TaskDraft{
 const next=assignNew(d,to,c.teams,c.automation);return to.type==="human"||c.skip.includes("review")?next:{...next,completionMode:"review",reviewerId:""};
}
/** Trägt den Vorschlag ein und nennt die Felder, die sich dadurch geändert haben. */
export function applyProposal(d:TaskDraft,p:TaskProposal,c:ApplyContext):{draft:TaskDraft;keys:AiKey[]}{
 let next:TaskDraft={...d};const on=(k:AiKey)=>!c.skip.includes(k);
 if(p.assignee&&on("who")&&(p.assignee.type!==d.assigneeType||p.assignee.id!==d.assigneeId))next=assignByAi(next,p.assignee,c);
 if(c.whole&&on("review")&&next.assigneeType!=="human"&&next.completionMode==="auto")next={...next,completionMode:"review",reviewerId:""};
 if(p.start&&on("start")&&c.automation){
  const s=p.start.frequency==="none"||p.start.frequency==="monthlyWeekday"&&!c.extended?null:proposalSchedule(c.extended||!("interval" in p.start)?p.start:{...p.start,interval:1,...(p.start.frequency==="weekly"?{weekdays:p.start.weekdays.slice(0,1)}:{})},c.timeZone,c.now);
  if(p.start.frequency==="none")next={...next,triggerType:"manual",schedule:null};
  else if(s&&!scheduleProblem(s,next.assigneeType==="human",c.now))next={...next,triggerType:s.frequency==="once"?"once":"recurring",schedule:s,...(next.backlog?{backlog:false}:{}),/* Ein Tag aus dem Kalender ist durch den genannten Zeitpunkt abgelöst. */...(c.whole&&on("due")?{dueAt:null}:{})};
 }
 if(p.due!==undefined&&on("due"))next.dueAt=p.due?noon(p.due):null;
 if(p.priority&&on("prio"))next.priority=p.priority;
 if(p.tags&&on("tags"))next.tags=[...p.tags];
 for(const k of ["title","description","expectedOutcome"] as const)if(p[k]!==undefined&&on(k))next[k]=p[k]!;
 if(p.checklist&&on("checklist")&&(next.assigneeType==="human"||c.checklists)){const old=new Map((d.checklist??[]).map(x=>[x.text,x.done]));next.checklist=p.checklist.map(t=>({text:t,done:old.get(t)===true}));}
 return {draft:next,keys:AI_KEYS.filter(k=>!sameField(d,next,k))};
}
/** Ein Satz dazu, was jetzt gilt. Er nennt Folgen, die man sonst übersieht. */
export function filledText(d:TaskDraft,a:Pick<DraftAnswer,"named">,kept:readonly AiKey[],marks:readonly AiKey[]):string{
 const mine=d.assigneeType==="human"&&!marks.includes("who")&&!kept.includes("who"),tail=kept.length?" Deine eigenen Eingaben sind unverändert.":"";
 const say=d.assigneeType==="team"?"Das Team legt dir vor der Arbeit einen Plan vor.":d.assigneeType==="agent"&&d.completionMode==="review"?d.triggerType==="recurring"?"Du nimmst jedes Ergebnis ab, erst danach läuft die Serie weiter.":"Du nimmst das Ergebnis ab.":mine?a.named?"Zuständig bleibst du.":"Niemand passt eindeutig, deshalb bleibst du zuständig.":"";
 return ["Ausgefüllt.",say].filter(Boolean).join(" ")+tail;
}
export const changedText=(keys:readonly AiKey[])=>keys.length?"Geändert: "+keys.map(k=>AI_LABEL[k]).join(", ")+". Alles andere ist geblieben.":"Daran hat die KI nichts geändert. Beschreibe es genauer oder klicke das Feld an.";
/** Antworten auf die eine Rückfrage; sie setzen das Feld direkt, ohne weiteren KI-Aufruf. */
export function dueChoices(now=new Date()):{label:string;dueAt:string|null}[]{
 const plus=(n:number)=>{const x=new Date(now);x.setDate(x.getDate()+n);return x;},wd=(now.getDay()+6)%7,friday=plus(4-wd),end=new Date(now.getFullYear(),now.getMonth()+1,0),last=end.getDate()-now.getDate()>7?end:new Date(now.getFullYear(),now.getMonth()+2,0),iso=(d:Date)=>noon(localDate(d));
 return [...(wd<4?[{label:"Diese Woche",dueAt:iso(friday)}]:[]),{label:"Nächste Woche",dueAt:iso(plus(11-wd))},{label:"Ende "+last.toLocaleDateString("de-DE",{month:"long"}),dueAt:iso(last)},{label:"Offen",dueAt:null}];
}
