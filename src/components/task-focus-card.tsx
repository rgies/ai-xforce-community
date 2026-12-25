"use client";
import Link from "next/link";
import type {HTMLAttributes,ReactNode} from "react";
import {dueLabel,humanStatusLabel,type TaskMove} from "@/lib/task-board";
import {cardFocus,type CardIcon,type CardStep} from "@/lib/task-card";
import {HANDOVER_MS} from "@/lib/task-handover";
import {taskSprintLabel,type TaskSprint} from "@/lib/sprint-policy";
import {taskStatusLabel,type Task} from "@/lib/task-contract";
import {AutonomyChip} from "./autonomy-control";
import {HandoverButton,type HandoverContext} from "./task-handover";
import {Person,slotLabel} from "./task-human";
import {useHeroMotionVisibility} from "./use-hero-motion-visibility";
import "./task-focus-card.css";
const PATHS={
 start:"M5 12h14M13 6l6 6-6 6",run:"M8 5.500v13l10.500-6.500z",finish:"M5 12.500l4.500 4.500L19 7.500",submit:"M12 16V5M7 9.500l5-5 5 5M5 19.500h14",resolve:"M7.500 11V8a4.500 4.500 0 0 1 8.700-1.600M5.500 11h13v9.500h-13z",live:"M3 12h4l3-7 4 14 3-7h4",
 flag:"M5 21V4h12l-2.500 4 2.500 4H5",due:"M4.500 6h15v14h-15zM4.500 10.500h15M8.500 3.500v4M15.500 3.500v4",check:"M11 6.500h9M11 12h9M11 17.500h9M3.500 6.500L5 8l2.500-3M3.500 12L5 13.500l2.500-3M3.500 17.500L5 19l2.500-3",file:"M7 3.500h7l4 4v13H7zM14 3.500v4h4",talk:"M4 5h16v11H10l-4 4v-4H4z",clock:"M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17M12 7.500V12l3 2",series:"M4 11V9.500A3.500 3.500 0 0 1 7.500 6H19M16 3l3 3-3 3M20 13v1.500a3.500 3.500 0 0 1-3.500 3.500H5M8 21l-3-3 3-3",tag:"M4 4h8l8 8-8 8-8-8zM8 8h.01",plan:"M4 6h6M4 12h16M4 18h10",person:"M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4.500 20.500a7.500 7.500 0 0 1 15 0",
 alert:"M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17M12 8v4.500M12 16v.200",back:"M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",review:"M12 20.500H6v-17h7l5 5V11M15.500 13a3 3 0 1 0 0 6 3 3 0 0 0 0-6M17.700 18.200l2.800 2.800",out:"M7 17L17 7M9 7h8v8",
} satisfies Record<string,string>&Record<CardIcon,string>;
const Icon=({d}:{d:keyof typeof PATHS})=><svg className="fc-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={PATHS[d]}/></svg>;
type Fact={icon:keyof typeof PATHS;text:string;tip:string;tone?:"warn"|"bad"};
const KIND={human:"Mensch",agent:"KI-Mitarbeiter",team:"KI-Team",workflow:"Workflow"} as const;
const nextStart=(t:Task)=>new Date(t.nextRunAt!).toLocaleString("de-DE",{weekday:"short",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZone:t.schedule?.timeZone});
function timing(t:Task):Fact|null{
 if(t.status==="done"||t.status==="cancelled")return null;
 if(t.triggerType==="manualRepeat")return {icon:"series",text:"Dauerauftrag",tip:"Startet nur von Hand, bleibt danach bestehen"};
 if(!t.schedule)return null;const icon=t.triggerType==="recurring"?"series" as const:"clock" as const;
 if(t.schedule.paused)return {icon,text:"Zeitplan pausiert",tip:"Startet erst wieder, wenn du den Zeitplan aktivierst"};
 if(!t.nextRunAt)return t.assigneeType==="human"?null:{icon,text:"Nach Zeitplan",tip:"Zeitsteuerung"};
 const missed=t.work?.missed??0;
 return t.assigneeType==="human"?{icon,text:(t.work?.due?"Termin ":"Im To-do ab ")+slotLabel(t)+(missed?" · +"+missed+" weitere":""),tip:missed?"Weitere Termine sind fällig geworden":"Termin"}:{icon,text:nextStart(t),tip:"Nächster Start"};
}
function facts(t:Task,cards:boolean,sprint:TaskSprint|null,reviewer:string):Fact[]{
 const w=t.work,due=dueLabel(t),plan=timing(t),human=t.assigneeType==="human",n=(count:number|undefined,one:string,many:string)=>count===1?"1 "+one:(count??0)+" "+many;
 return [
  ...(t.priority==="high"?[{icon:"flag" as const,text:"Hoch",tip:"Hohe Priorität",tone:"warn" as const}]:[]),
  ...(due?[{icon:"due" as const,text:due.text,tip:"Fälligkeit",...(due.urgent?{tone:"bad" as const}:{})}]:[]),
  ...(plan?[plan]:[]),
  ...(sprint&&!sprint.pending&&!sprint.planning&&sprint.status!=="stopped"?[{icon:"plan" as const,text:taskSprintLabel(sprint),tip:"Stand des Team-Sprints"}]:[]),
  ...(w?.total?[{icon:"check" as const,text:w.done+"/"+w.total,tip:human?"Checkliste: erledigte Punkte":"Checkliste: erfüllte Punkte"}]:[]),
  ...(w?.fileCount?[{icon:"file" as const,text:String(w.fileCount),tip:n(w.fileCount,"Datei","Dateien")}]:[]),
  ...(w?.comments?[{icon:"talk" as const,text:String(w.comments),tip:n(w.comments,"Kommentar","Kommentare")}]:[]),
  ...(t.tags.length?[{icon:"tag" as const,text:cards?t.tags.join(", "):t.tags[0]+(t.tags.length>1?" +"+(t.tags.length-1):""),tip:"Tags: "+t.tags.join(", ")}]:[]),
  ...(cards&&reviewer&&!["review","approval","agentReview","reviewing"].includes(t.status)?[{icon:"review" as const,text:"Abnahme: "+reviewer,tip:"Wer das Ergebnis abnimmt"}]:[]),
  ...(cards&&!(human&&t.mine&&t.assigned)?[{icon:"person" as const,text:(t.mine?"Von dir beauftragt":"Auftrag: "+(t.ownerName||"Nicht angegeben"))+(!t.canManage&&!t.canWork&&!t.reviewing&&!t.work?.block?.mine?" · Leserechte":""),tip:"Auftraggeber"}]:[]),
 ];
}
export type FocusCardProps={task:Task;/** `cards`: ohne Spalte, also mit Status, Beschreibung und Auftraggeber. */cards?:boolean;name:string;image?:string|null;/** Zeile unter dem Namen, wenn nichts läuft. */kind?:string;sprint?:TaskSprint|null;sprintHref?:string|null;reviewer?:string;startable:boolean;busy:boolean;saving:boolean;/** Bewegung nur, wenn die Karte im Blick ist und kein Dialog davor steht. */animate:boolean;handover:HandoverContext;menu:ReactNode;/** Schalter der Zeitsteuerung in der Kartenansicht. */extra?:ReactNode;onOpen:()=>void;onStart:()=>void;onMove:(op:TaskMove["op"])=>void;frame?:HTMLAttributes<HTMLElement>};
/** Eine Karte für Menschen, KI-Mitarbeiter, Teams und Workflows: Titel, Verantwortung mit nächstem Schritt, Lage, Eckdaten. */
export function FocusCard({task:t,cards=false,name,image,kind,sprint,sprintHref,reviewer="",startable,busy,saving,animate,handover,menu,extra,onOpen,onStart,onMove,frame}:FocusCardProps){
 const {ref,visible}=useHeroMotionVisibility(),pending=handover.pending[t.id]??null,running=t.status==="running",s=running?sprint??null:null,href=running?sprintHref??null:null;
 const f=cardFocus(t,{name,sprint:s,sprintPage:!!href,handover:pending}),human=t.assigneeType==="human",wait=busy||saving||!!pending,list=facts(t,cards,s,reviewer),Title=cards?"h2":"h4";
 const go=(does:CardStep["does"])=>does==="details"?onOpen():does==="launch"?onStart():does!=="sprint"&&onMove(does);
 const status=human?humanStatusLabel(t):s?taskSprintLabel(s):taskStatusLabel[t.status];
 return <article ref={ref} className="focus-card" data-task={t.id} data-view={cards?"cards":"board"} data-status={t.status} data-tone={f.tone??undefined} data-handover={pending?.phase} data-animate={animate&&visible} aria-busy={saving} {...frame}>
  {cards&&<div className="fc-top"><span className="fc-status">{status}</span>{extra}</div>}
  <div className="fc-head"><Title><button type="button" className="task-card-link" title={t.title} disabled={!!pending} onClick={onOpen}>{t.title}</button></Title>{menu}</div>
  {cards&&!f.note&&t.description&&<p className="fc-text">{t.description}</p>}
  <div className="fc-person">
   <span className="fc-avatar" data-ring={f.ring??undefined}><HandoverButton task={t} name={name} busy={wait} ctx={handover}><Person name={name} image={image} symbol={human?undefined:t.assigneeType==="team"?"✦":t.assigneeType==="workflow"?"⚙":""}/></HandoverButton>
    {f.ring&&<svg className="fc-ring" aria-hidden="true" viewBox="0 0 46 46" fill="none"><circle cx="23" cy="23" r="21"/><circle cx="23" cy="23" r="21" pathLength="100" transform="rotate(-90 23 23)" style={f.ring==="count"?{animationDuration:HANDOVER_MS+"ms"}:undefined}/></svg>}</span>
   <span className="fc-who"><strong title={name}>{name}</strong><small data-live={!!f.state||undefined} title={f.state?undefined:kind}>{pending?.phase==="wait"?<><span>{f.state}</span><span aria-hidden="true">Startet</span></>:f.state||kind||KIND[t.assigneeType]}</small></span>
   {pending?.phase==="wait"&&<button type="button" className="fc-undo" title="Zuweisung zurücknehmen, nichts startet" onClick={()=>handover.onUndo(t)}>Rückgängig</button>}
   {f.action&&<Action step={f.action} href={href} disabled={wait||f.action.does==="launch"&&!startable} title={t.title} onGo={go}/>}
  </div>
  {f.note&&<p className="fc-note" data-tone={f.note.tone??undefined} title={f.note.text}><Icon d={f.note.icon}/><span>{f.note.text}</span></p>}
  {(list.length>0||cards&&!human&&t.assigneeType!=="workflow"&&t.autonomy)&&<div className="fc-facts">{list.map(x=><span key={x.icon+x.text} data-tone={x.tone} title={x.tip}><Icon d={x.icon}/><span>{x.text}</span></span>)}{cards&&!human&&t.assigneeType!=="workflow"&&t.autonomy&&<AutonomyChip level={t.autonomy}/>}</div>}
  {f.cta&&(f.cta.does==="sprint"&&href?<Link className="fc-cta" href={href} title={f.cta.hint}><Icon d="review"/><span>{f.cta.label}</span><Icon d="out"/></Link>:<button type="button" className="fc-cta" disabled={wait} title={f.cta.hint} onClick={()=>go(f.cta!.does)}><Icon d="review"/><span>{f.cta.label}</span><Icon d="out"/></button>)}
 </article>;
}
/** Schnellaktion nur als Symbol; der Hinweis bei Mauszeiger und Tastaturfokus sagt genau, was passiert. Auf Touch-Geräten steht jeder Schritt ausgeschrieben im Menü. */
function Action({step,href,disabled,title,onGo}:{step:CardStep&{icon:CardIcon};href:string|null;disabled:boolean;title:string;onGo:(does:CardStep["does"])=>void}){
 const body=<><Icon d={step.icon}/><span className="fc-hint" aria-hidden="true">{step.hint}</span></>,label=step.hint+": "+title;
 return step.does==="sprint"&&href?<Link className="fc-act" href={href} aria-label={label} draggable={false}>{body}</Link>:<button type="button" className="fc-act" aria-label={label} disabled={disabled} onClick={()=>onGo(step.does)}>{body}</button>;
}
