"use client";
import {useEffect,useId,useRef,useState,type ReactNode} from "react";
import {dueLabel,humanMoves,humanStatusLabel,type TaskMove} from "@/lib/task-board";
import {TASK_CHECKLIST_MAX,type Task,type TaskCheckItem} from "@/lib/task-contract";
import {initials} from "@/lib/avatar-policy";
import "./task-board.css";
export type WorkRequest=(t:Task,op:TaskMove["op"],extra?:Record<string,unknown>)=>Promise<boolean>;
const stamp=(v:string|null,zone?:string)=>v?new Date(v).toLocaleString("de-DE",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",...(zone?{timeZone:zone}:{})}):"";
export const slotLabel=(t:Task)=>{if(!t.nextRunAt)return "";const d=new Date(t.nextRunAt);return d.toLocaleDateString("de-DE",{day:"2-digit",month:"short",...(d.getFullYear()===new Date().getFullYear()?{}:{year:"numeric" as const}),timeZone:t.schedule?.timeZone});};
export function Person({name,image,size,symbol}:{name:string;image?:string|null;size?:"sm";symbol?:string}){const [broken,setBroken]=useState(false);useEffect(()=>setBroken(false),[image]);return <span className={symbol===undefined?"task-avatar task-avatar-human":"task-avatar"} data-size={size} aria-hidden="true">{image&&!broken?<img src={image} alt="" loading="lazy" onError={()=>setBroken(true)}/>:symbol||initials(name)}</span>;}
/** Schritte an einer Aufgabe: die ersten beiden Fälle brauchen eine Angabe des Menschen, alle anderen laufen direkt. */
export function useTaskWork(work:WorkRequest){
 const [ask,setAsk]=useState<{task:Task;kind:"block"|"finish"}|null>(null);
 const run=(task:Task,op:TaskMove["op"])=>{const w=task.work;if(op==="block")setAsk({task,kind:"block"});else if(op==="finish"&&w&&(w.missed>0||w.done<w.total))setAsk({task,kind:"finish"});else void work(task,op);};
 const close=()=>setAsk(null),go=(op:TaskMove["op"],extra?:Record<string,unknown>)=>{const t=ask?.task;close();if(t)void work(t,op,extra);};
 return {run,asking:!!ask,dialog:!ask?null:ask.kind==="block"?<BlockDialog key={ask.task.id} task={ask.task} onCancel={close} onBlock={(reason,resolver)=>go("block",{reason,resolver})}/>:<FinishDialog key={ask.task.id} task={ask.task} onCancel={close} onFinish={all=>go("finish",all?{all:true}:{})}/>};
}
function WorkDialog({title,children,actions,onCancel}:{title:string;children:ReactNode;actions:ReactNode;onCancel:()=>void}){
 const ref=useRef<HTMLDialogElement>(null),id=useId();
 useEffect(()=>{const el=ref.current,before=document.activeElement instanceof HTMLElement?document.activeElement:null;el?.showModal();return()=>{el?.close();if(before?.isConnected)before.focus();};},[]);
 return <dialog ref={ref} className="xf-confirm task-work-dialog" aria-labelledby={id} onCancel={e=>{e.preventDefault();onCancel();}}><h2 id={id}>{title}</h2><div className="xf-confirm-content">{children}</div><div className="xf-confirm-actions"><button type="button" className="secondary" onClick={onCancel}>Abbrechen</button>{actions}</div></dialog>;
}
function BlockDialog({task,onCancel,onBlock}:{task:Task;onCancel:()=>void;onBlock:(reason:string,resolver:string)=>void}){
 const [reason,setReason]=useState(""),[resolver,setResolver]=useState("");
 return <WorkDialog title="Aufgabe blockieren" onCancel={onCancel} actions={<button type="button" className="xf-primary" disabled={!reason.trim()} onClick={()=>onBlock(reason.trim(),resolver.trim())}>Blockieren</button>}>
  <p>„{task.title}“ bleibt liegen, bis du die Blockade löst.</p>
  <label>Was fehlt?<textarea autoFocus rows={3} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} placeholder="z. B. Rückmeldung der Zulassungsstelle"/></label>
  <label>Auf wen wartest du? (optional)<input maxLength={120} value={resolver} onChange={e=>setResolver(e.target.value)} placeholder="Person oder Stelle"/></label>
 </WorkDialog>;
}
function FinishDialog({task,onCancel,onFinish}:{task:Task;onCancel:()=>void;onFinish:(all:boolean)=>void}){
 const w=task.work!,open=w.total-w.done;
 return <WorkDialog title={w.missed?"Welche Termine sind erledigt?":"Trotz offener Punkte erledigen?"} onCancel={onCancel} actions={<>{w.missed>0&&<button type="button" className="secondary" onClick={()=>onFinish(true)}>Alle {w.missed+1} Termine</button>}<button type="button" className="xf-primary" onClick={()=>onFinish(false)}>{w.missed?"Nur "+slotLabel(task):"Erledigen"}</button></>}>
  {w.missed>0&&<p>Seit dem Termin am {slotLabel(task)} {w.missed===1?"ist ein weiterer Termin":"sind "+w.missed+" weitere Termine"} fällig geworden. Erledigst du nur diesen, steht danach der nächste im To-do.</p>}
  {open>0&&<p>{open===1?"Ein Checklistenpunkt ist":open+" Checklistenpunkte sind"} noch offen.</p>}
 </WorkDialog>;
}
/** „Verschieben“ für Touch und Tastatur: dieselben Schritte wie beim Ziehen. */
export function MoveMenu({task,skip=0,busy,onMove,onDetails,onEdit,onArchive}:{task:Task;/** So viele Schritte stehen schon als Knopf daneben. */skip?:number;busy:boolean;onMove:(op:TaskMove["op"])=>void;onDetails?:()=>void;onEdit?:()=>void;onArchive?:()=>void}){
 const [open,setOpen]=useState(false),root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
 useEffect(()=>{if(!open)return;const outside=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false);},escape=(e:KeyboardEvent)=>{if(e.key==="Escape"){setOpen(false);trigger.current?.focus();}};document.addEventListener("pointerdown",outside);document.addEventListener("keydown",escape);return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape);};},[open]);
 const act=(f:()=>void)=>{setOpen(false);f();};
 return <div ref={root} className="task-card-menu" onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget as Node))setOpen(false);}}><button ref={trigger} type="button" className="secondary task-menu-trigger" aria-label={"Verschieben und weitere Aktionen: "+task.title} aria-expanded={open} disabled={busy} onClick={()=>setOpen(v=>!v)}>⋯</button>
  {open&&<div className="task-menu-panel" role="group" aria-label="Aufgabe verschieben">{humanMoves(task).slice(skip).map(m=><button type="button" key={m.op} onClick={()=>act(()=>onMove(m.op))}>{m.label}</button>)}{onDetails&&humanMoves(task).length>0&&<hr/>}{onDetails&&<button type="button" onClick={()=>act(onDetails)}>Details</button>}{onEdit&&<button type="button" onClick={()=>act(onEdit)}>Bearbeiten</button>}{onArchive&&<button type="button" className="task-menu-danger" onClick={()=>act(onArchive)}>Archivieren</button>}</div>}</div>;
}
export function BlockNote({task}:{task:Task}){const b=task.status==="blocked"?task.work?.block:null;return b?<div className="task-block-note"><strong>Blockiert</strong><p>{b.reason}</p>{b.resolver&&<small>Wartet auf: {b.resolver}</small>}</div>:null;}
/** Kachel in der Kartenansicht. */
export function HumanTaskCard({task,image,busy,onOpen,onEdit,onArchive,onMove}:{task:Task;image?:string|null;busy:boolean;onOpen:()=>void;onEdit:()=>void;onArchive:()=>void;onMove:(op:TaskMove["op"])=>void}){
 const w=task.work,due=dueLabel(task),main=humanMoves(task)[0],name=w?.assigneeName||"Nicht zugewiesen";
 return <article className="task-card task-card-human" data-status={task.status} data-blocked={task.status==="blocked"}><div className="task-card-top"><span className="task-symbol" aria-hidden="true">☑</span><div className="task-card-state"><span className="task-status" data-status={task.status}>{humanStatusLabel(task)}</span></div></div>
  <h2><button className="task-card-link" onClick={onOpen}>{task.title}</button></h2>{task.status==="blocked"?<BlockNote task={task}/>:<p>{task.description||"Keine Beschreibung"}</p>}
  <div className="task-labels">{task.tags.map(t=><span className="task-chip" key={t}>{t}</span>)}{!!w?.total&&<span className="task-chip">✓ {w.done}/{w.total}</span>}{task.priority==="high"&&<span className="task-priority">Hohe Priorität</span>}</div>
  <div className="task-card-bottom"><span className="task-muted">{task.mine?(task.assigned?"Eigene Aufgabe":"Von dir beauftragt"):"Auftraggeber: "+(task.ownerName||"Nicht angegeben")}</span>{task.schedule&&<span className="task-schedule-summary">◷ {task.schedule.paused?"Zeitsteuerung pausiert":(w?.due?"Termin: ":"Im To-do ab: ")+slotLabel(task)}{w?.missed?" · "+w.missed+" weitere fällig":""}</span>}
   <div className="task-person"><Person name={name} image={image}/><div className="task-person-text"><strong>{name}</strong><small>Mensch</small></div><span className="task-date" data-urgent={due?.urgent}>{due?.text??(task.schedule?"":"Ohne Termin")}</span></div>
   <div className="task-actions">{main?<button className="task-primary" disabled={busy} onClick={()=>onMove(main.op)}>{main.label}</button>:<button className="secondary" disabled={busy} onClick={onOpen}>Details ansehen</button>}{task.canManage&&<button type="button" className="secondary" disabled={busy} onClick={onEdit}>Bearbeiten</button>}<MoveMenu task={task} busy={busy} onMove={onMove} onDetails={onOpen} onArchive={task.canManage?onArchive:undefined}/></div></div></article>;
}
/** Details: Blockade, Checkliste zum Abhaken, Kommentare und Verlauf. */
export function HumanTaskDetails({task,busy,onWork}:{task:Task;busy:boolean;onWork:WorkRequest}){
 const [comment,setComment]=useState(""),w=task.work;if(!w)return null;
 const send=async()=>{const text=comment.trim();if(text&&await onWork(task,"comment",{text}))setComment("");};
 return <>
  <BlockNote task={task}/>
  {(w.total>0||w.checklist.length>0)&&<div className="task-section"><div className="task-section-head"><h3>Checkliste</h3><span className="task-muted">{w.done} von {w.total}</span></div><progress className="task-check-progress" max={w.total||1} value={w.done} aria-label="Erledigte Checklistenpunkte"/><ul className="task-checklist">{w.checklist.map(x=><li key={x.id}><label><input type="checkbox" checked={x.done} disabled={busy||!task.canWork||!["backlog","open","inProgress","blocked"].includes(task.status)} onChange={e=>void onWork(task,"check",{item:x.id,done:e.target.checked})}/><span>{x.text}</span></label></li>)}</ul></div>}
  <div className="task-section"><h3>Kommentare und Verlauf</h3><div className="task-comment"><textarea aria-label="Kommentar" rows={2} maxLength={2000} value={comment} onChange={e=>setComment(e.target.value)} placeholder="Kommentar schreiben …"/><button type="button" className="secondary" disabled={busy||!comment.trim()} onClick={()=>void send()}>Kommentieren</button></div>
   <ol className="task-activity">{[...w.activity].reverse().map(a=><li key={a.id+a.at} data-kind={a.kind}><small>{stamp(a.at)} · {a.by}</small><span>{a.text}</span></li>)}</ol></div>
 </>;
}
export function ChecklistEditor({items,onChange}:{items:TaskCheckItem[];onChange:(items:TaskCheckItem[])=>void}){
 const [text,setText]=useState("");
 // Mehrere eingefügte Zeilen werden zu mehreren Punkten.
 const add=(raw:string)=>{const lines=raw.split(/\r?\n/).map(x=>x.replace(/^\s*(?:[-*•]|\[[ x]\])\s*/i,"").trim().slice(0,500)).filter(Boolean);if(lines.length)onChange([...items,...lines.map(x=>({text:x,done:false}))].slice(0,TASK_CHECKLIST_MAX));setText("");};
 return <div className="task-check-editor">{items.map((x,i)=><div key={x.id??"neu"+i}><input type="checkbox" aria-label={"Erledigt: "+x.text} checked={x.done} onChange={e=>onChange(items.map((y,j)=>j===i?{...y,done:e.target.checked}:y))}/><input aria-label={"Checklistenpunkt "+(i+1)} required maxLength={500} value={x.text} onChange={e=>onChange(items.map((y,j)=>j===i?{...y,text:e.target.value}:y))}/><button type="button" className="secondary" aria-label={"Punkt entfernen: "+x.text} onClick={()=>onChange(items.filter((_,j)=>j!==i))}>×</button></div>)}
  {items.length<TASK_CHECKLIST_MAX&&<div><input aria-label="Neuer Checklistenpunkt" value={text} onChange={e=>setText(e.target.value)} onPaste={e=>{const v=e.clipboardData.getData("text");if(/\n/.test(v.trim())){e.preventDefault();add(v);}}} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();add(text);}}} onBlur={()=>text.trim()&&add(text)} placeholder="Punkt hinzufügen, Enter für den nächsten"/></div>}</div>;
}
