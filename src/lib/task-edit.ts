import {localScheduleInput,localScheduleToIso,scheduleWeekday,TASK_CHECKLIST_MAX,type Task,type TaskCheckItem,type TaskDraft,type TaskSchedule,type TaskTrigger} from "@/lib/task-contract";
import {suggestedStart} from "@/lib/task-calendar";
/** Aufgabenfenster: Jedes Feld speichert für sich. Reine Regeln; n8n prüft Stand, Rechte und Zuordnung bei jedem Speichern erneut. */
type Plain=Omit<TaskDraft,"tags"|"checklist"|"backlog">;
export type CheckOp={op:"add";items:TaskCheckItem[];at?:number}|{op:"text";id:string;text:string}|{op:"remove";ids:string[]};
/** Eine Änderung nennt nur, was gemeint ist. So trifft sie auch auf einen inzwischen neueren Stand, ohne fremde Änderungen zu überschreiben. */
export type TaskChange={fields?:Partial<Plain>;check?:CheckOp;addTags?:string[];dropTags?:string[];backlog?:boolean};
const same=(a:unknown,b:unknown)=>JSON.stringify(a??null)===JSON.stringify(b??null),fold=(s:string)=>s.toLocaleLowerCase("de");
export function applyChange(d:TaskDraft,c:TaskChange):TaskDraft{
 const next:TaskDraft={...d,...c.fields};
 if(c.dropTags)next.tags=next.tags.filter(t=>!c.dropTags!.some(x=>fold(x)===fold(t)));
 if(c.addTags)next.tags=[...next.tags,...c.addTags.filter(x=>!next.tags.some(t=>fold(t)===fold(x)))].slice(0,12);
 if(c.backlog!==undefined)next.backlog=c.backlog;
 const k=c.check,list=d.checklist??[];
 if(k)next.checklist=k.op==="add"?[...list.slice(0,k.at??list.length),...k.items,...list.slice(k.at??list.length)].slice(0,TASK_CHECKLIST_MAX):k.op==="text"?list.map(x=>x.id===k.id?{...x,text:k.text}:x):list.filter(x=>!x.id||!k.ids.includes(x.id));
 return next;
}
/** Hat jemand dasselbe Feld inzwischen anders geändert? `base` ist der Stand, den der Mensch beim Ändern vor sich hatte. */
export function clashes(base:TaskDraft,fresh:TaskDraft,c:TaskChange):boolean{
 const want=applyChange(fresh,c);
 if(c.fields&&(Object.keys(c.fields) as (keyof Plain)[]).some(k=>!same(base[k],fresh[k])&&!same(want[k],fresh[k])))return true;
 const k=c.check;if(k?.op!=="text")return false;
 const text=(d:TaskDraft)=>d.checklist?.find(x=>x.id===k.id)?.text;return text(fresh)!==text(base)&&text(fresh)!==k.text;
}
/** Nimmt genau diese Änderung zurück, nicht den ganzen Stand. */
export function reverseChange(before:TaskDraft,after:TaskDraft,c:TaskChange):TaskChange{
 const back:TaskChange={},k=c.check,old=before.checklist??[];
 if(c.fields)back.fields=Object.fromEntries(Object.keys(c.fields).map(x=>[x,before[x as keyof Plain]])) as Partial<Plain>;
 if(c.addTags)back.dropTags=c.addTags.filter(x=>!before.tags.some(t=>fold(t)===fold(x)));
 if(c.dropTags)back.addTags=before.tags.filter(t=>c.dropTags!.some(x=>fold(x)===fold(t)));
 if(k?.op==="add"){const known=new Set(old.map(x=>x.id));back.check={op:"remove",ids:(after.checklist??[]).flatMap(x=>x.id&&!known.has(x.id)?[x.id]:[])};}
 if(k?.op==="text")back.check={op:"text",id:k.id,text:old.find(x=>x.id===k.id)?.text??k.text};
 if(k?.op==="remove")back.check={op:"add",items:old.filter(x=>x.id&&k.ids.includes(x.id)),at:Math.max(0,old.findIndex(x=>x.id&&k.ids.includes(x.id)))};
 return back;
}
/** Mehrere eingefügte Zeilen werden zu mehreren Punkten. */
export const checkLines=(raw:string):TaskCheckItem[]=>raw.split(/\r?\n/).map(x=>x.replace(/^\s*(?:[-*•]|\[[ x]\])\s*/i,"").trim().slice(0,500)).filter(Boolean).map(text=>({text,done:false}));

const DAY=["So","Mo","Di","Mi","Do","Fr","Sa"];
export const browserZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||"Europe/Berlin";
/** Zeitsteuerung in Worten, so wie sie in der Zeile „Start“ oder „Termin“ steht. */
export function scheduleText(s:TaskSchedule,now=new Date()):string{
 const local=localScheduleInput(s.firstAt,s.timeZone);if(!local)return "Zeitpunkt wählen";
 const at=new Date(s.firstAt),time=local.slice(11),day=Number(local.slice(8,10)),n=s.interval??1,weekday=scheduleWeekday(s.firstAt,s.timeZone),every=(one:string,many:string)=>n===1?one:"Alle "+n+" "+many;
 return (s.frequency==="once"?at.toLocaleDateString("de-DE",{day:"numeric",month:"short",...(Number(local.slice(0,4))===now.getFullYear()?{}:{year:"numeric" as const}),timeZone:s.timeZone})
  :s.frequency==="daily"?every("Jeden Tag","Tage")
  :s.frequency==="weekly"?every("Jede Woche","Wochen")+" "+[...(s.weekdays??[weekday])].sort((a,b)=>(a+6)%7-(b+6)%7).map(d=>DAY[d]).join(", ")
  :every("Jeden Monat","Monate")+" am "+(s.frequency==="monthly"?day+".":Math.ceil(day/7)+". "+DAY[weekday]))+", "+time+(s.paused?" (pausiert)":"");
}
export const startText=(d:Pick<TaskDraft,"assigneeType"|"triggerType"|"schedule">):string=>d.schedule?scheduleText(d.schedule):d.triggerType==="manualRepeat"?"Von Hand, dauerhaft":d.assigneeType==="human"?"Sofort im To-do":"Von Hand";
/** Vorschlag beim Wechsel der Startart; schon Gewähltes bleibt erhalten. */
export function triggerSchedule(trigger:TaskTrigger,old:TaskSchedule|null,human:boolean,now=Date.now()):TaskSchedule|null{
 if(trigger==="manual"||trigger==="manualRepeat")return null;
 const morning=new Date(now);morning.setHours(8,0,0,0);
 return {firstAt:old?.firstAt||(human?morning.toISOString():new Date(Math.ceil((now+300000)/60000)*60000).toISOString()),frequency:trigger==="once"?"once":old?.frequency&&old.frequency!=="once"?old.frequency:"weekly",timeZone:old?.timeZone||browserZone(),paused:old?.paused??false,...(trigger==="recurring"&&old&&old.frequency!=="once"?{interval:old.interval,weekdays:old.weekdays}:{})};
}
export function patchSchedule(old:TaskSchedule,patch:Partial<TaskSchedule>):TaskSchedule{
 const s={...old,...patch};if(s.frequency!=="weekly")delete s.weekdays;if(s.frequency==="once")delete s.interval;
 // Der Wochentag des ersten Starts gehört immer dazu.
 if(s.weekdays&&s.firstAt){const day=scheduleWeekday(s.firstAt,s.timeZone);if(day>=0&&!s.weekdays.includes(day))s.weekdays=[...s.weekdays,day].sort((a,b)=>a-b);}return s;
}
export function toggleWeekday(s:TaskSchedule,day:number):TaskSchedule{
 const anchor=scheduleWeekday(s.firstAt,s.timeZone);if(anchor<0||day===anchor)return s;const days=s.weekdays??[anchor];
 return patchSchedule(s,{weekdays:days.includes(day)?days.filter(d=>d!==day):[...days,day].sort((a,b)=>a-b)});
}
/** Warum sich die Zeitsteuerung noch nicht übernehmen lässt; leer, wenn alles passt. */
export function scheduleProblem(s:TaskSchedule,human:boolean,now=Date.now()):string{
 if(!s.firstAt||!localScheduleToIso(localScheduleInput(s.firstAt,s.timeZone),s.timeZone))return "Bitte Datum und Uhrzeit wählen.";
 if(s.interval!==undefined&&(!Number.isInteger(s.interval)||s.interval<1||s.interval>365))return "Der Abstand muss zwischen 1 und 365 liegen.";
 return !human&&!s.paused&&s.frequency==="once"&&Date.parse(s.firstAt)<=now?"Der Start muss in der Zukunft liegen.":"";
}
/** Tag aus dem Kalender übernehmen: für Menschen Fälligkeit, für KI ein einmaliger Start. Vergangene Tage bekommen keinen Start. */
export function withDay(d:TaskDraft,day:Date,key:string):TaskDraft{
 const at=new Date(day);at.setHours(12);if(d.assigneeType==="human")return {...d,dueAt:at.toISOString(),triggerType:"manual",schedule:null};
 const firstAt=suggestedStart(key);return {...d,dueAt:null,...(firstAt?{triggerType:"once" as const,schedule:{firstAt,frequency:"once" as const,timeZone:browserZone(),paused:false}}:{triggerType:"manual" as const,schedule:null})};
}
/** Was eine neue Zuständigkeit oder ein neuer Teamkontext am gespeicherten Auftrag bewirkt; dieselben Regeln wie in der Tasks API. */
export function assignmentEffects(t:Task,d:TaskDraft):{status:string;paused:boolean;dropsReply:boolean;dropsBlock:boolean;schedule:string}{
 const human=d.assigneeType==="human",stays=t.assigneeType==="human"&&human&&t.assigneeId===d.assigneeId,paused=!stays&&t.status==="waiting"&&!!d.schedule;
 return {status:stays?"":t.status==="backlog"&&human?"Backlog":!human?"Offen":d.schedule&&(paused||d.schedule.paused||Date.parse(d.schedule.firstAt)>Date.now())?"Geplant":"To-do",paused,dropsReply:!stays&&!(t.assigneeType==="human"&&human)&&!!t.work?.returned,dropsBlock:!stays&&t.status==="blocked",schedule:startText({...d,schedule:d.schedule&&{...d.schedule,paused:d.schedule.paused||paused}})};
}
/** Künftige Starts laufen mit den Rechten dessen, der zuletzt gespeichert hat: Wer einen fremden Auftrag mit Zeitplan ändert, soll das vorher wissen. */
export const takesOverStarts=(t:Pick<Task,"mine"|"assigneeType"|"schedule">)=>!t.mine&&t.assigneeType!=="human"&&!!t.schedule;
