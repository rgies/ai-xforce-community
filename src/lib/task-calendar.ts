import type {CalendarEvent,CalendarKind,Task} from "@/lib/task-contract";
/** Kalender = Sicht auf Termine desselben Auftrags. Zeiten in der Zeitzone des Browsers; welche Termine es gibt, berechnet allein n8n. */
export type CalendarMode="month"|"week"|"agenda";
export const CALENDAR_MODES=[["month","Monat"],["week","Woche"],["agenda","Agenda"]] as const;
export const KIND_LABEL:Record<CalendarKind,string>={next:"Nächster Start",once:"Einmalig",forecast:"Prognose",due:"Fälligkeit",paused:"Kein Start",run:"Gelaufen"};
export type CalendarShow={starts:boolean;due:boolean;paused:boolean;runs:boolean};
const WEEKDAYS=["Mo","Di","Mi","Do","Fr","Sa","So"];
const dayStart=(d:Date)=>new Date(d.getFullYear(),d.getMonth(),d.getDate());
const plus=(d:Date,n:number)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
const monday=(d:Date)=>plus(dayStart(d),-((d.getDay()+6)%7));
export const dayKey=(d:Date)=>d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
export const dayOf=(key:string)=>{const [y,m,d]=key.split("-").map(Number);return new Date(y,m-1,d);};
/** Sichtbare Tage: ganzer Monat in vollen Wochen, eine Kalenderwoche oder sieben Tage ab dem gewählten Tag. */
export function calendarDays(mode:CalendarMode,anchor:Date):Date[]{
 if(mode==="month"){const first=monday(new Date(anchor.getFullYear(),anchor.getMonth(),1)),last=new Date(anchor.getFullYear(),anchor.getMonth()+1,0),days:Date[]=[];for(let d=first;d<=last||days.length%7;d=plus(d,1))days.push(d);return days;}
 const from=mode==="week"?monday(anchor):dayStart(anchor);return Array.from({length:7},(_,i)=>plus(from,i));
}
export function calendarRange(mode:CalendarMode,anchor:Date):{from:string;to:string}{const days=calendarDays(mode,anchor);return {from:days[0].toISOString(),to:plus(days[days.length-1],1).toISOString()};}
/** Blättern: Monate enden nie im übernächsten Monat (31. Januar → Februar). */
export const shiftCalendar=(mode:CalendarMode,anchor:Date,step:number)=>mode==="month"?new Date(anchor.getFullYear(),anchor.getMonth()+step,1):plus(anchor,7*step);
export function calendarTitle(mode:CalendarMode,anchor:Date):string{
 if(mode==="month")return anchor.toLocaleDateString("de-DE",{month:"long",year:"numeric"});
 const days=calendarDays(mode,anchor),a=days[0],b=days[6],same=a.getMonth()===b.getMonth();
 return a.toLocaleDateString("de-DE",same?{day:"numeric"}:{day:"numeric",month:"short"})+(same?".":"")+" – "+b.toLocaleDateString("de-DE",{day:"numeric",month:same?"long":"short",year:"numeric"});
}
export const weekdayShort=(d:Date)=>WEEKDAYS[(d.getDay()+6)%7];
export const dayLong=(d:Date)=>d.toLocaleDateString("de-DE",{weekday:"long",day:"numeric",month:"long"});
export const eventTime=(e:Pick<CalendarEvent,"at"|"kind">)=>e.kind==="due"?"Fällig":new Date(e.at).toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"});
export const kindShown=(k:CalendarKind,show:CalendarShow)=>k==="due"?show.due:k==="paused"?show.paused:k==="run"?show.runs:show.starts;
export type CalendarEntry=CalendarEvent&{task:Task};
/** Einträge je Tag: Fälligkeiten zuerst (ganztägig), dann nach Uhrzeit. Nur Aufträge, die auch die übrigen Ansichten zeigen würden. */
export function calendarEntries(events:readonly CalendarEvent[],tasks:ReadonlyMap<number,Task>,show:CalendarShow):Map<string,CalendarEntry[]>{
 const out=new Map<string,CalendarEntry[]>();
 for(const e of events){const task=tasks.get(e.id);if(!task||!kindShown(e.kind,show))continue;const key=dayKey(new Date(e.at));out.set(key,[...(out.get(key)??[]),{...e,task}]);}
 for(const list of out.values())list.sort((a,b)=>Number(b.kind==="due")-Number(a.kind==="due")||a.at.localeCompare(b.at)||a.id-b.id);
 return out;
}
/** Vorbelegte Startzeit für einen Tag: 9 Uhr, heute die nächste volle Stunde. Vergangene Tage nehmen keine Starts mehr an. */
export function suggestedStart(day:string,now=new Date()):string|null{
 const d=dayOf(day),at=new Date(d.getFullYear(),d.getMonth(),d.getDate(),9);
 if(dayKey(now)===day&&at<=now){const next=new Date(now.getFullYear(),now.getMonth(),now.getDate(),now.getHours()+1);return dayKey(next)===day?next.toISOString():null;}
 return at>now?at.toISOString():null;
}
