"use client";
import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {CALENDAR_MODES,KIND_LABEL,calendarDays,calendarEntries,calendarRange,calendarTitle,dayKey,dayLong,eventTime,shiftCalendar,weekdayShort,type CalendarEntry,type CalendarMode,type CalendarShow} from "@/lib/task-calendar";
import {humanStatusLabel} from "@/lib/task-board";
import {taskStatusLabel,type CalendarKind,type Task,type TaskCalendar as CalendarData} from "@/lib/task-contract";
import "./task-calendar.css";
type Props={/** Ändert sich, sobald ein geladener Auftrag eine neue Revision hat. */stamp:string;load:(range:{from:string;to:string;history:boolean})=>Promise<CalendarData>;filter:(tasks:Task[])=>Task[];assigneeName:(t:Task)=>string;mode:CalendarMode;onMode:(m:CalendarMode)=>void;onOpen:(t:Task)=>void;/** Fehlt, solange niemand etwas anlegen kann. */onNew?:(day:string)=>void};
const SHOWN=3;
const TOGGLES=[["starts","Starts"],["due","Fälligkeiten"],["paused","Pausiert"],["runs","Gelaufen"]] as const;
const LEGEND:readonly CalendarKind[]=["next","forecast","once","due"];
/** Menschen starten keinen Lauf: Dort ist es ein Termin. */
const kindLabel=(e:CalendarEntry)=>e.kind==="next"&&e.task.assigneeType==="human"?"Nächster Termin":e.kind==="paused"?(e.task.schedule?.paused?"Pausiert":e.task.assigneeType==="human"?humanStatusLabel(e.task):taskStatusLabel[e.task.status]):e.kind==="run"&&e.task.assigneeType==="human"?"Erledigt":KIND_LABEL[e.kind];
const late=(e:CalendarEntry)=>(e.kind==="next"||e.kind==="once"||e.kind==="due")&&Date.parse(e.at)<(e.kind==="due"?new Date().setHours(0,0,0,0):Date.now()-3e5);
/** Monat, Woche und Agenda über denselben Zeitraum. Nur lesend: Ein Klick öffnet den Auftrag, „+“ den Editor; verschoben wird nichts. */
export function TaskCalendar(p:Props){
 const [anchor,setAnchor]=useState(()=>new Date()),[show,setShow]=useState<CalendarShow>({starts:true,due:true,paused:false,runs:false}),[data,setData]=useState<CalendarData|null>(null),[error,setError]=useState(""),[open,setOpen]=useState("");
 const {load,stamp,mode,filter}=p,run=useRef(0),range=useMemo(()=>calendarRange(mode,anchor),[mode,anchor]);
 const read=useCallback(()=>{const id=++run.current;load({...range,history:show.runs}).then(d=>{if(id===run.current){setData(d);setError("");}}).catch(e=>{if(id===run.current)setError(e instanceof Error?e.message:"Kalender nicht erreichbar.");});},[load,range,show.runs]);
 useEffect(()=>{read();},[read,stamp]);
 const days=useMemo(()=>calendarDays(mode,anchor),[mode,anchor]);
 const entries=useMemo(()=>calendarEntries(data?.events??[],new Map(filter(data?.tasks??[]).map(t=>[t.id,t])),show),[data,filter,show]);
 const today=dayKey(new Date()),zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
 const add=(key:string,text:string)=>p.onNew&&<button type="button" className="cal-add" aria-label={"Neuer Auftrag am "+dayLong(new Date(key+"T12:00:00"))} onClick={()=>p.onNew!(key)}>{text}</button>;
 const chip=(e:CalendarEntry,i:number)=><button type="button" key={e.id+e.kind+e.at+i} className="cal-event" data-kind={e.kind} data-late={late(e)} title={eventTime(e)+" · "+e.task.title+" · "+p.assigneeName(e.task)+" · "+kindLabel(e)} onClick={()=>p.onOpen(e.task)}><b>{eventTime(e)}</b> <span>{e.task.title}</span></button>;
 return <section className="cal" data-mode={mode} aria-label="Kalender">
  <header className="cal-head"><h2 aria-live="polite">{calendarTitle(mode,anchor)}</h2><div className="cal-nav"><button type="button" className="secondary" aria-label="Zurück" onClick={()=>setAnchor(shiftCalendar(mode,anchor,-1))}>‹</button><button type="button" className="secondary" aria-label="Weiter" onClick={()=>setAnchor(shiftCalendar(mode,anchor,1))}>›</button><button type="button" className="secondary" onClick={()=>setAnchor(new Date())}>Heute</button></div>
   <div className="task-segments cal-modes" role="group" aria-label="Zeitraum">{CALENDAR_MODES.map(([id,label])=><button type="button" key={id} aria-pressed={mode===id} onClick={()=>p.onMode(id)}>{label}</button>)}</div></header>
  <div className="cal-sub"><div className="cal-toggles" role="group" aria-label="Anzeigen">{TOGGLES.map(([id,label])=><label key={id}><input type="checkbox" checked={show[id]} onChange={e=>setShow(old=>({...old,[id]:e.target.checked}))}/>{label}</label>)}</div><span>{zone}</span></div>
  {error&&<div className="error" role="alert">{error} <button className="secondary" onClick={read}>Erneut prüfen</button></div>}
  {mode==="agenda"?<Agenda days={days} entries={entries} loaded={!!data} today={today} name={p.assigneeName} onOpen={p.onOpen} add={add}/>
  :<div className="cal-grid" aria-busy={!data}>{mode==="month"&&days.slice(0,7).map(d=><div className="cal-weekday" key={"w"+d.getDay()}>{weekdayShort(d)}</div>)}
   {days.map(d=>{const key=dayKey(d),list=entries.get(key)??[],full=mode==="week"||open===key,rest=list.length-SHOWN;
    return <section key={key} className="cal-day" data-today={key===today} data-outside={mode==="month"&&d.getMonth()!==anchor.getMonth()} aria-label={dayLong(d)}>
     <div className="cal-day-head">{mode==="week"?<><small>{weekdayShort(d)}</small><strong>{d.getDate()}</strong></>:<button type="button" className="cal-day-number" aria-label={dayLong(d)+": Agenda öffnen"} onClick={()=>{setAnchor(d);p.onMode("agenda");}}>{d.getDate()}</button>}{mode==="month"&&add(key,"+")}</div>
     {list.length>0&&mode==="month"&&<div className="cal-dots" aria-hidden="true">{list.slice(0,4).map((e,i)=><i key={i} data-kind={e.kind}/>)}</div>}
     <div className="cal-events">{(full||rest<=1?list:list.slice(0,SHOWN)).map(chip)}{!full&&rest>1&&<button type="button" className="cal-more" onClick={()=>setOpen(key)}>+ {rest} weitere</button>}{open===key&&mode==="month"&&rest>1&&<button type="button" className="cal-more" onClick={()=>setOpen("")}>Weniger</button>}</div>
     {mode==="week"&&add(key,"+ Auftrag")}
    </section>;})}</div>}
  <footer className="cal-foot"><div>{[...LEGEND,...(show.paused?["paused" as const]:[]),...(show.runs?["run" as const]:[])].map(k=><span key={k}><i data-kind={k} aria-hidden="true"/>{KIND_LABEL[k]}</span>)}</div><span>Startzeit · keine Laufdauer{data?.nextCursor?" · geladener Ausschnitt":""}</span></footer>
 </section>;
}
function Agenda({days,entries,loaded,today,name,onOpen,add}:{days:Date[];entries:Map<string,CalendarEntry[]>;loaded:boolean;today:string;name:(t:Task)=>string;onOpen:(t:Task)=>void;add:(key:string,text:string)=>React.ReactNode}){
 const any=days.some(d=>entries.has(dayKey(d)));
 return <div className="cal-agenda" aria-busy={!loaded}>{days.map(d=>{const key=dayKey(d),list=entries.get(key)??[];return <section key={key} data-today={key===today} data-empty={!list.length}><h3>{key===today?"Heute, ":""}{dayLong(d)}{add(key,"+")}</h3>
  {list.map((e,i)=><button type="button" key={e.id+e.kind+e.at+i} className="cal-row" data-kind={e.kind} onClick={()=>onOpen(e.task)}><b>{eventTime(e)}</b><strong>{e.task.title}</strong><span>{name(e.task)}</span><em data-late={late(e)}>{late(e)?(e.kind==="due"?"Überfällig":e.task.assigneeType==="human"?"Offen":"Steht aus"):kindLabel(e)}</em></button>)}</section>;})}
  {loaded&&!any&&<p className="task-muted cal-empty">In diesen sieben Tagen steht nichts an.</p>}</div>;
}
