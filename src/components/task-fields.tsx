"use client";
import {useEffect,useId,useLayoutEffect,useRef,useState,type CSSProperties,type HTMLAttributes,type ReactNode} from "react";
import {AUTONOMY_LEVELS} from "@/lib/autonomy";
import {assignNew,filterOptions,handoverDraft,handoverOptions,type HandoverOption,type HandoverTarget} from "@/lib/task-handover";
import {applyChange,assignmentEffects,patchSchedule,scheduleProblem,scheduleText,toggleWeekday,triggerSchedule,type TaskChange} from "@/lib/task-edit";
import {isRuntimeAgentId} from "@/lib/personnel-management";
import {SYSTEM_REVIEWER,TASK_PLAN_CHECKS,localScheduleInput,localScheduleToIso,scheduleWeekday,type Task,type TaskAgent,type TaskDraft,type TaskPerson,type TaskSchedule,type TaskTeam,type TaskTrigger,type TaskWorkflow} from "@/lib/task-contract";
import {Person} from "./task-human";
/** Verzeichnis und Fähigkeiten der verbundenen Workforce; was sie nicht kann, bietet das Fenster nicht an. */
export type TaskContext={agents:TaskAgent[];teams:TaskTeam[];workflows:TaskWorkflow[];people:TaskPerson[];knownTags:string[];workflowError:string;onWorkflows:()=>void;/** Verzeichnis geladen. */directory:boolean;workflowsAvailable:boolean;automation:boolean;manualRepeat:boolean;extended:boolean;extras:boolean;checklists:boolean;/** Teamaufgaben: Gegenprüfung des Plans einstellbar. */planCheck:boolean;/** KI-Mitarbeiter lesen Dateien der Aufgabe, blockierte KI-Aufgaben lassen sich direkt übernehmen. */agentFiles:boolean;/** Interne KI-Prüfung wählbar; KI-Mitarbeiter prüfen mit eigenem Modell. */systemReview:boolean;ratings:boolean;/** Abgeschlossene Läufe nachträglich bewertbar. */runRatings:boolean;deletion:boolean;access:boolean};
export type PanelProps={task:Task|null;draft:TaskDraft;ctx:TaskContext;/** Klartextname zu einer Zuordnung. */nameOf:(d:Pick<TaskDraft,"assigneeType"|"assigneeId">)=>string;reviewText:(d:TaskDraft)=>string;onChange:(c:TaskChange,label:string,opts?:{/** Folgen gehen über das Feld hinaus; dafür gibt es keine Rücknahme. */final?:boolean})=>void;onDraft:(d:TaskDraft)=>void;close:()=>void};
const GAP=6;
/** Wert als Knopf mit Auswahl daneben; auf dem Handy als Blatt von unten. Esc und Klick daneben schließen nur die Auswahl. */
export function Picker({label,title,tip,value,calm,locked,guard,onOpen,ai,mark,children}:{/** Herkunft und Wartezustand beim KI-Entwurf. */ai?:HTMLAttributes<HTMLDivElement>&{"data-ai-wait"?:boolean;"data-ai-new"?:string};mark?:ReactNode;label:string;title:string;tip:string;value:ReactNode;/** Standardwert: ruhig dargestellt, auf dem Handy eingeklappt. */calm:boolean;locked:boolean;/** Fragt vor der ersten Änderung nach, wenn sie Folgen hat. */guard:(go:()=>void)=>void;onOpen?:()=>void;children:(close:()=>void)=>ReactNode}){
 const [open,setOpen]=useState(false),[place,setPlace]=useState<CSSProperties>({}),trigger=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null),id=useId();
 const close=()=>panel.current?.hidePopover();
 useLayoutEffect(()=>{if(!open)return;const el=panel.current!,fit=()=>{const r=trigger.current?.getBoundingClientRect();if(!r)return;const w=el.offsetWidth,h=el.offsetHeight;
   setPlace({left:Math.max(GAP,Math.min(r.left,window.innerWidth-w-GAP)),top:Math.max(GAP,Math.min(r.bottom+GAP,window.innerHeight-h-GAP))});};
  fit();const watch=new ResizeObserver(fit);watch.observe(el);window.addEventListener("resize",fit);
  // Am Handy kein Fokus im Eingabefeld: Die Tastatur würde das Blatt verdecken.
  if(!el.contains(document.activeElement))(window.matchMedia("(hover:hover)").matches?el.querySelector<HTMLElement>("input,select,textarea,[aria-pressed=true],button"):el)?.focus({preventScroll:true});
  return()=>{watch.disconnect();window.removeEventListener("resize",fit);};},[open]);
 return <div className="tw-prop" data-calm={calm||undefined} {...ai}><span className="tw-label">{label}{mark}</span>{locked?<span className="tw-value">{value}</span>:<>
  <button ref={trigger} type="button" className="tw-value" title={tip} aria-label={label+": "+tip} aria-haspopup="dialog" aria-expanded={open} aria-controls={id} onClick={()=>guard(()=>{onOpen?.();panel.current?.showPopover();})}>{value}</button>
  <div ref={panel} id={id} popover="auto" tabIndex={-1} role="dialog" aria-label={title} className="tw-panel" style={place} onToggle={e=>setOpen(e.newState==="open")}>{open&&<><strong>{title}</strong>{children(close)}</>}</div></>}</div>;
}
function Option({on,label,sub,disabled,onPick}:{on:boolean;label:string;sub?:string;disabled?:boolean;onPick:()=>void}){return <button type="button" className="tw-option" aria-pressed={on} disabled={disabled} onClick={onPick}><span className="tw-radio" aria-hidden="true"/><span><b>{label}</b>{sub&&<small>{sub}</small>}</span></button>;}
function Confirm({disabled,close,onApply}:{disabled?:boolean;close:()=>void;onApply:()=>void}){return <div className="tw-confirm"><button type="button" className="secondary" onClick={close}>Abbrechen</button><button type="button" className="task-primary" disabled={disabled} onClick={()=>{onApply();close();}}>Übernehmen</button></div>;}
/** Was nach dem Übernehmen anders ist: Zuweisen im Fenster startet nichts, kann aber Stand, Abnahme und Rückmeldung ändern. */
function After({task,next,p,title}:{task:Task;next:TaskDraft;p:PanelProps;title:string}){
 const e=assignmentEffects(task,next),human=next.assigneeType==="human",ctx=next.teamContextId!==task.teamContextId?p.ctx.teams.find(t=>t.id===next.teamContextId)?.name??"Kein Team":"";
 return <div className="tw-after" role="status"><strong>{title}</strong><span>Status: {e.status}</span><span>Abnahme: {p.reviewText(next)}</span><span>{human?"Termin: ":"Start: "}{e.schedule}{!human&&!next.schedule?", es startet noch nichts":""}</span>{ctx&&<span>Teamkontext: {ctx}</span>}{e.dropsReply&&<span>Die Rückmeldung aus der letzten Runde entfällt.</span>}{e.dropsBlock&&<span>Die Blockade entfällt.</span>}{!human&&!!task.work?.fileCount&&<span>{next.assigneeType==="agent"&&p.ctx.agentFiles?p.nameOf(next)+" liest die angehängten Dateien beim Start mit.":next.assigneeType==="agent"?"Angehängte Dateien lesen KI-Mitarbeiter noch nicht.":"Angehängte Dateien lesen KI-Teams und Workflows noch nicht."}</span>}<span>Texte, Checkliste, Fälligkeit und Tags bleiben.</span></div>;
}
export function AssigneePanel(p:PanelProps){
 const {task,draft:d,ctx,close}=p,[search,setSearch]=useState(""),[to,setTo]=useState<HandoverTarget|null>(null);
 const flows:HandoverOption[]=ctx.workflowsAvailable?ctx.workflows.map(w=>({type:"workflow",id:w.id,name:w.name,image:null,detail:"n8n, Tag XForce Task",current:d.assigneeType==="workflow"&&d.assigneeId===w.id})):[];
 const base=handoverOptions(d,ctx.people,ctx.agents,ctx.teams),all=[...base.filter(g=>g.label!=="Menschen"),...(flows.length?[{label:"Workflows",options:flows}]:[]),...base.filter(g=>g.label==="Menschen")],groups=filterOptions(all,search),next=task&&to?handoverDraft(task,to,ctx.teams):null;
 const pick=(o:HandoverOption)=>{if(o.current&&!to)return close();if(task)return setTo(o.current?null:{type:o.type,id:o.id,name:o.name});p.onDraft(assignNew(d,o,ctx.teams,ctx.automation));close();};
 return <>{all.reduce((n,g)=>n+g.options.length,0)>6&&<input type="search" aria-label="Name oder Aufgabe suchen" placeholder="Name oder Funktion …" value={search} onChange={e=>setSearch(e.target.value)}/>}
  <div className="tw-scroll">{groups.map(g=><div key={g.label} role="group" aria-label={g.label}><small>{g.label}</small>{g.options.map(o=><button type="button" className="tw-who" key={o.type+o.id} disabled={!!o.disabled} title={o.disabled} aria-pressed={to?to.type===o.type&&to.id===o.id:o.current} onClick={()=>pick(o)}><Person name={o.name} image={o.image} symbol={o.type==="human"?undefined:o.type==="team"?"✦":o.type==="workflow"?"⚙":""}/><span><b>{o.name}</b><small>{o.detail}</small></span></button>)}</div>)}{!groups.length&&<p className="task-muted">Niemand gefunden.</p>}
   {ctx.workflowsAvailable&&ctx.workflowError&&<p className="task-muted" role="alert">{ctx.workflowError} <button type="button" className="tw-link" onClick={ctx.onWorkflows}>Erneut prüfen</button></p>}</div>
  {task&&next&&<><After task={task} next={next} p={p} title={"Danach zuständig: "+to!.name}/><Confirm close={close} onApply={()=>p.onChange({fields:assignmentFields(next)},"Zuständigkeit",{final:true})}/></>}
  {!task&&all.some(g=>g.label!=="Menschen")&&<p className="tw-hint">Zuweisen startet nichts. Teams legen vor der Arbeit einen Plan zur Freigabe vor, Workflows nutzen die Anweisung nur als Dokumentation.</p>}</>;
}
const assignmentFields=({assigneeType,assigneeId,teamContextId,completionMode,reviewerId,triggerType,schedule,autonomy}:TaskDraft)=>({assigneeType,assigneeId,teamContextId,completionMode,reviewerId,triggerType,schedule,autonomy});
export function ReviewPanel(p:PanelProps){
 const {task,draft:d,ctx,close}=p,human=d.assigneeType==="human",[mode,setMode]=useState<TaskDraft["completionMode"]|"system">(d.completionMode==="agent"&&d.reviewerId===SYSTEM_REVIEWER?"system":d.completionMode),[who,setWho]=useState(d.reviewerId),[outcome,setOutcome]=useState("");
 const people=ctx.people.filter(x=>human?x.id!==d.assigneeId:!x.self||x.id===d.reviewerId),team=d.assigneeType==="team"?ctx.teams.find(t=>t.id===d.assigneeId):undefined,agents=ctx.agents.filter(a=>a.id!==d.assigneeId&&!team?.agentIds.includes(a.id)&&(!ctx.systemReview||isRuntimeAgentId(a.id))),needs=(mode==="agent"||mode==="system")&&!d.expectedOutcome.trim();
 const boss=task&&!task.mine?"Auftraggeber ("+(task.ownerName||"nicht angegeben")+")":"Ich",take=(completionMode:TaskDraft["completionMode"],reviewerId="")=>{p.onChange({fields:{completionMode,reviewerId}},"Abnahme");close();},named=mode==="agent"||mode==="human",rows=mode==="agent"?agents:people;
 const change=(m:"agent"|"human")=>{setMode(m);setWho(m===d.completionMode&&d.reviewerId!==SYSTEM_REVIEWER?d.reviewerId:"");};
 // Ohne erwartetes Ergebnis fehlt der Maßstab; dann erst danach fragen.
 const system=()=>{if(d.expectedOutcome.trim())take("agent",SYSTEM_REVIEWER);else{setMode("system");setWho(SYSTEM_REVIEWER);}};
 return <><div role="group" aria-label="Abnahme durch">
   <Option on={mode==="auto"} label="Keine" sub={human?"Die zuständige Person erledigt selbst":"Erledigt, sobald der Lauf erfolgreich war"} onPick={()=>take("auto")}/>
   {!human&&<Option on={mode==="review"} label={boss} sub={task&&!task.mine?"Nimmt das Ergebnis ab":"Du nimmst das Ergebnis ab"} onPick={()=>take("review")}/>}
   {!human&&(ctx.systemReview||mode==="system")&&<Option on={mode==="system"} label="KI-Prüfung" sub="Schnell und günstig: vergleicht den Ergebnistext mit erwartetem Ergebnis und Checkliste" onPick={system}/>}
   {!human&&<Option on={mode==="agent"} label="Anderer KI-Mitarbeiter" sub={ctx.systemReview?"Gründlich: prüft mit eigenem Modell und liest verlinkte Dokumente":"Prüft gegen erwartetes Ergebnis und Checkliste"} onPick={()=>change("agent")}/>}
   {(ctx.extras&&d.assigneeType!=="workflow"&&people.length>0||d.completionMode==="human")&&<Option on={mode==="human"} label="Andere Person" sub={human?"Nimmt ab oder gibt mit Grund zurück":"Bekommt eine Nachricht und nimmt ab"} onPick={()=>change("human")}/>}</div>
  {(named||mode==="system"&&needs)&&<>{named&&<label>{mode==="agent"?"Welcher KI-Mitarbeiter?":"Welche Person?"}<select value={who} onChange={e=>setWho(e.target.value)}><option value="">Bitte wählen</option>{who&&!rows.some(x=>x.id===who)&&<option value={who}>{mode==="human"&&task?.work?.reviewerName||"Nicht verfügbar"}</option>}{rows.map(x=><option key={x.id} value={x.id}>{x.name}{"self" in x&&x.self?" (ich)":""}</option>)}</select></label>}
   {needs&&<label>Erwartetes Ergebnis (Pflicht)<textarea rows={3} maxLength={2000} value={outcome} onChange={e=>setOutcome(e.target.value)} placeholder="Woran erkennst du, dass es fertig ist?"/></label>}
   <p className="tw-hint">{mode==="agent"||mode==="system"?(mode==="system"||!ctx.systemReview?"Prüft ohne Werkzeuge.":"Prüft nur lesend, mehrere Modellaufrufe.")+" Ist die KI unsicher oder lehnt ab, kommt das Ergebnis zur persönlichen Abnahme.":human?"Die zuständige Person reicht ihr Ergebnis ein. Der Prüfer sieht dafür diese Aufgabe.":"Der Prüfer sieht dafür Aufgabe und Ergebnis. Der Auftraggeber kann weiterhin selbst abnehmen."}</p>
   <Confirm close={close} disabled={!who||needs&&!outcome.trim()} onApply={()=>p.onChange({fields:{completionMode:mode==="system"?"agent":mode,reviewerId:who,...(needs?{expectedOutcome:outcome.trim()}:{})}},"Abnahme")}/></>}
  {!human&&!named&&!(mode==="system"&&needs)&&<p className="tw-hint">Lohnt sich, wenn Qualität zählt. Wiederkehrende Aufträge laufen mit Abnahme erst danach weiter.</p>}</>;
}
export function StartPanel(p:PanelProps){
 const {draft:d,ctx,close}=p,human=d.assigneeType==="human",[trigger,setTrigger]=useState<TaskTrigger>(d.triggerType),[s,setS]=useState<TaskSchedule|null>(d.schedule);
 const choose=(t:TaskTrigger)=>{if(t==="manual"||t==="manualRepeat"){p.onChange({fields:{triggerType:t,schedule:null}},human?"Termin":"Start");close();return;}setTrigger(t);setS(old=>triggerSchedule(t,old??d.schedule,human));},patch=(x:Partial<TaskSchedule>)=>setS(old=>old&&patchSchedule(old,x));
 const anchor=s?scheduleWeekday(s.firstAt,s.timeZone):-1,days=s?.weekdays??[anchor],problem=s?scheduleProblem(s,human):"",unit=s?.frequency==="daily"?"Tage":s?.frequency==="weekly"?"Wochen":"Monate";
 return <><div role="group" aria-label="Startart">
   <Option on={trigger==="manual"} label={human?"Sofort im To-do":"Von Hand"} sub={human?undefined:"Einmal, per Startknopf"} onPick={()=>choose("manual")}/>
   {!human&&(ctx.manualRepeat||d.triggerType==="manualRepeat")&&<Option on={trigger==="manualRepeat"} label="Von Hand, dauerhaft" sub="Bleibt nach dem Lauf aktiv" onPick={()=>choose("manualRepeat")}/>}
   <Option on={trigger==="once"} label={human?"Einmalig ab einem Termin":"Einmalig zum Termin"} onPick={()=>choose("once")}/><Option on={trigger==="recurring"} label="Wiederkehrend" onPick={()=>choose("recurring")}/></div>
  {s&&(trigger==="once"||trigger==="recurring")&&<div className="tw-plan">
   <label>{trigger==="once"?"Datum und Uhrzeit":human?"Erster Termin":"Erster Start"}<input type="datetime-local" value={localScheduleInput(s.firstAt,s.timeZone)} onChange={e=>patch({firstAt:localScheduleToIso(e.target.value,s.timeZone)})}/></label>
   {trigger==="recurring"&&<><div className="tw-pair"><label>Wiederholung<select value={s.frequency} onChange={e=>patch({frequency:e.target.value as TaskSchedule["frequency"]})}><option value="daily">Täglich</option><option value="weekly">Wöchentlich</option><option value="monthly">Monatlich am Kalendertag</option>{ctx.extended&&<option value="monthlyWeekday">Monatlich am Wochentag</option>}</select></label>
    {ctx.extended&&<label>Alle … {unit}<input type="number" inputMode="numeric" min={1} max={365} step={1} value={s.interval||(s.interval===0?"":1)} onChange={e=>patch({interval:e.target.value===""?0:Number(e.target.value)})}/></label>}</div>
    {ctx.extended&&s.frequency==="weekly"&&<div className="tw-days" role="group" aria-label="Wochentage">{[1,2,3,4,5,6,0].map((day,i)=><button type="button" key={day} aria-pressed={days.includes(day)} disabled={day===anchor} title={day===anchor?"Wochentag des ersten Termins, gehört immer dazu":undefined} onClick={()=>setS(toggleWeekday(s,day))}>{["Mo","Di","Mi","Do","Fr","Sa","So"][i]}</button>)}</div>}
    {s.frequency==="monthlyWeekday"&&<p className="tw-hint">Die Position ergibt sich aus dem ersten Termin. Fehlt ein fünfter Wochentag, wird der Monat übersprungen.</p>}</>}
   <label className="task-inline-check"><input type="checkbox" checked={s.paused} onChange={e=>patch({paused:e.target.checked})}/>Zeitplan pausieren</label>
   <p className="tw-hint"><b>{scheduleText(s)}.</b> Zeitzone {s.timeZone}. {human?"Verpasste Termine gehen nicht verloren, beim Erledigen wählst du aus.":"n8n startet unabhängig vom Portal, verpasste Serientermine werden nicht nachgeholt."}{d.assigneeType==="team"?" Den Plan gibst du beim ersten Lauf frei.":""}</p>
   {problem&&<p className="task-warn" role="alert">{problem}</p>}
   <Confirm close={close} disabled={!!problem} onApply={()=>p.onChange({fields:{triggerType:trigger,schedule:s},...(p.task?{}:{backlog:false})},human?"Termin":"Start")}/></div>}</>;
}
const dateKey=(d:Date)=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
export function DuePanel({draft:d,onChange,close}:PanelProps){
 const now=d.dueAt?dateKey(new Date(d.dueAt)):"",[date,setDate]=useState(now),plus=(n:number)=>{const x=new Date();x.setDate(x.getDate()+n);return x;},save=(key:string)=>{onChange({fields:{dueAt:key?new Date(key+"T12:00:00").toISOString():null}},"Fälligkeit");close();};
 return <><label>Datum<input type="date" value={date} onChange={e=>setDate(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&date)save(date);}}/></label>
  {date&&date!==now?<Confirm close={close} onApply={()=>save(date)}/>:<div className="tw-quick"><button type="button" className="secondary" onClick={()=>save(dateKey(plus(0)))}>Heute</button><button type="button" className="secondary" onClick={()=>save(dateKey(plus(1)))}>Morgen</button><button type="button" className="secondary" onClick={()=>save(dateKey(plus((8-new Date().getDay())%7||7)))}>Nächsten Montag</button>{now&&<button type="button" className="secondary" onClick={()=>save("")}>Keine Fälligkeit</button>}</div>}</>;
}
export function PriorityPanel({draft:d,onChange,close}:PanelProps){const set=(priority:"normal"|"high")=>{if(priority!==d.priority)onChange({fields:{priority}},"Priorität");close();};return <div role="group" aria-label="Priorität"><Option on={d.priority==="normal"} label="Normal" onPick={()=>set("normal")}/><Option on={d.priority==="high"} label="Hoch" sub="Steht im Board oben" onPick={()=>set("high")}/></div>;}
export function TagsPanel({draft:d,ctx,onChange}:PanelProps){
 const [text,setText]=useState(""),has=(t:string)=>d.tags.some(x=>x.toLocaleLowerCase("de")===t.toLocaleLowerCase("de")),full=d.tags.length>=12,add=(t:string)=>{const v=t.trim();if(v&&!full&&!has(v))onChange({addTags:[v]},"Tags");setText("");},open=ctx.knownTags.filter(t=>!has(t)&&t.toLocaleLowerCase("de").includes(text.trim().toLocaleLowerCase("de"))).slice(0,12);
 return <>{d.tags.length>0&&<div className="tw-tags">{d.tags.map(t=><button type="button" key={t} aria-label={"Tag entfernen: "+t} title="Tag entfernen" onClick={()=>onChange({dropTags:[t]},"Tags")}>{t} ×</button>)}</div>}
  {full?<p className="tw-hint">Mehr als 12 Tags gehen nicht.</p>:<input aria-label="Neuer oder vorhandener Tag" maxLength={40} value={text} onChange={e=>setText(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();add(text);}}} placeholder="Tag eingeben, Enter fügt hinzu"/>}
  {!full&&open.length>0&&<div className="tw-tags" data-kind="known">{open.map(t=><button type="button" key={t} title="Tag hinzufügen" onClick={()=>add(t)}>+ {t}</button>)}</div>}</>;
}
export function TeamPanel(p:PanelProps){
 const {task,draft:d,ctx,close}=p,human=d.assigneeType==="human",[pick,setPick]=useState(d.teamContextId),teams=human?ctx.teams:ctx.teams.filter(t=>t.agentIds.includes(d.assigneeId)),ask=!!task&&!human;
 const set=(id:string)=>{if(ask)return setPick(id);if(id!==d.teamContextId)p.onChange({fields:{teamContextId:id}},"Teamkontext");close();},next=applyChange(d,{fields:{teamContextId:pick}});
 return <><div className="tw-scroll" role="group" aria-label="Teamkontext"><Option on={!pick} label="Kein Team" onPick={()=>set("")}/>{teams.map(t=><Option key={t.id} on={pick===t.id} label={t.name} onPick={()=>set(t.id)}/>)}</div>
  <p className="tw-hint">{human?"Mit Teamkontext sieht das ganze Team diese Aufgabe, sonst nur Auftraggeber und zuständige Person.":"Mit Teamkontext berücksichtigt der KI-Mitarbeiter die Mission dieses Teams, und das Team sieht die Aufgabe."}</p>
  {ask&&pick!==d.teamContextId&&<><After task={task} next={next} p={p} title={pick?"Neuer Teamkontext":"Ohne Teamkontext"}/><Confirm close={close} onApply={()=>p.onChange({fields:{teamContextId:pick}},"Teamkontext",{final:true})}/></>}</>;
}
export function AutonomyPanel({draft:d,onChange,close}:PanelProps){const set=(autonomy:number|null)=>{if(autonomy!==d.autonomy)onChange({fields:{autonomy}},"Autonomie");close();};
 return <><div role="group" aria-label="Autonomiestufe"><Option on={!d.autonomy} label="Wie in der Personalakte" onPick={()=>set(null)}/>{AUTONOMY_LEVELS.map(l=><Option key={l.level} on={d.autonomy===l.level} label={"Stufe "+l.level+" · "+l.name} sub={l.description} onPick={()=>set(l.level)}/>)}</div><p className="tw-hint">Gilt nur für Läufe dieser Aufgabe.</p></>;}
export function PlanCheckPanel({draft:d,onChange,close}:PanelProps){const now=d.planCheck??"auto";
 return <><div role="group" aria-label="Gegenprüfung des Plans">{TASK_PLAN_CHECKS.map(x=><Option key={x.id} on={now===x.id} label={x.label} sub={x.sub} onPick={()=>{if(x.id!==now)onChange({fields:{planCheck:x.id}},"Gegenprüfung");close();}}/>)}</div><p className="tw-hint">Eine unabhängige Prüfung sucht Schwachstellen im Plan, die Auftragsleitung bessert nach. Das kostet meist wenige Cent zusätzlich.</p></>;}
export type Ask={needed:()=>boolean;run:(go:()=>void)=>void};
export const askFirst=(ask:Ask|undefined,el:HTMLElement|null)=>{if(!ask?.needed()||!el)return false;el.blur();ask.run(()=>el.focus());return true;};
/** Text, der sich an Ort und Stelle ändern lässt: speichert beim Verlassen, Esc verwirft. Das Feld wächst mit dem Text. */
export function TextField({label,value,placeholder,max,line=false,required=false,held,className,hint,ask,onLive,onSave}:{label:string;value:string;placeholder?:string;max:number;/** Einzeilig: Enter beendet die Eingabe, bei gespeicherten Aufgaben speichert es damit. */line?:boolean;required?:boolean;/** Nicht gespeicherter Text bleibt stehen, bis der Mensch entscheidet. */held?:string;className?:string;hint?:string;/** Rückfrage vor dem ersten Zeichen, damit kein getippter Text ungespeichert stehen bleibt. */ask?:Ask;/** Neue Aufgabe: jeder Tastendruck zählt, gespeichert wird erst beim Anlegen. */onLive?:(v:string)=>void;onSave?:(v:string)=>void}){
 const [text,setText]=useState(held??value),[focus,setFocus]=useState(false),el=useRef<HTMLTextAreaElement>(null),drop=useRef(false);
 useEffect(()=>{if(document.activeElement!==el.current)setText(held??value);},[value,held]);
 const shown=onLive?value:text;
 useLayoutEffect(()=>{const x=el.current;if(!x)return;const fit=()=>{x.style.height="auto";x.style.height=x.scrollHeight+2+"px";};fit();const watch=new ResizeObserver(([e])=>{if(Math.abs(e.contentRect.width-Number(x.dataset.width||0))>1){x.dataset.width=String(e.contentRect.width);fit();}});watch.observe(x);return()=>watch.disconnect();},[shown]);
 const done=()=>{setFocus(false);if(onLive)return;const v=text.trim();if(drop.current){drop.current=false;setText(value);return;}if(required&&!v||v===value.trim()){setText(value);return;}onSave?.(v);};
 return <div className="tw-text"><textarea ref={el} rows={1} enterKeyHint={line?"done":undefined} data-task-text className={className} aria-label={label} maxLength={max} value={shown} placeholder={placeholder} title={onLive?undefined:"Klicken zum Ändern"}
   onChange={e=>{const v=line?e.target.value.replace(/\n/g," "):e.target.value;setText(v);onLive?.(v);}} onFocus={e=>{if(!askFirst(ask,e.currentTarget))setFocus(true);}} onBlur={()=>{/* Nur der Tab verliert den Fokus: weiterschreiben lassen. */if(document.activeElement!==el.current)done();}}
   onKeyDown={e=>{if(e.key==="Escape"&&!onLive){e.preventDefault();e.stopPropagation();drop.current=true;el.current?.blur();}else if(e.key==="Enter"&&(line||e.metaKey||e.ctrlKey)&&!e.nativeEvent.isComposing){e.preventDefault();el.current?.blur();}}}/>
  {focus&&!onLive&&hint&&<small className="tw-hint">{hint}</small>}</div>;
}
