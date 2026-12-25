"use client";
import Link from "next/link";
import {useState,type FormEvent} from "react";
import {BOARD_COLUMNS,boardTasks,canDrag,dueLabel,moveTo,taskMoves,type BoardColumn,type TaskMove} from "@/lib/task-board";
import {canArchiveTask,canEditTask,canStartTask,taskStatusLabel,waitsOnOwner,type Task} from "@/lib/task-contract";
import {taskSprintLabel,type TaskSprint} from "@/lib/sprint-policy";
import {HandoverButton,HandoverNote,type HandoverContext} from "./task-handover";
import {BlockNote,MoveMenu,Person,slotLabel} from "./task-human";
type Props={tasks:Task[];sprints:Record<number,TaskSprint|null>;series:boolean;busy:boolean;/** Der Schritt ist sichtbar, aber noch nicht bestätigt: Nur diese Karte wartet. */saving:(t:Task)=>boolean;assigneeName:(t:Task)=>string;image:(t:Task)=>string|null|undefined;startable:(t:Task)=>boolean;sprintHref:(t:Task)=>string|null;onOpen:(t:Task)=>void;onEdit:(t:Task)=>void;onArchive:(t:Task)=>void;onStart:(t:Task)=>void;onMove:(t:Task,op:TaskMove["op"])=>void;onQuickAdd:(title:string)=>Promise<boolean>;handover:HandoverContext};
const KIND={human:"Mensch",agent:"KI",team:"KI-Team",workflow:"Workflow"} as const;
/** Fünf Spalten als Sicht auf den Auftragsstand. Jedes Ziehen ist eine fachliche Aktion; laufende KI-Aufträge bewegt nur ihr Lauf. */
export function TaskBoard(p:Props){
 const [drag,setDrag]=useState<Task|null>(null),[over,setOver]=useState<BoardColumn|null>(null),[picked,setPicked]=useState<BoardColumn|"">(""),[title,setTitle]=useState("");
 const groups=boardTasks(p.tasks,p.sprints,p.series);
 // Handy: ohne eigene Wahl die erste Spalte, in der etwas steht.
 const shown=picked||BOARD_COLUMNS.find(([id])=>groups[id].length)?.[0]||"todo";
 /* Lädt die Liste während des Ziehens nach, zählt der aktuelle Stand. */
 const dragged=drag?p.tasks.find(t=>t.id===drag.id)??null:null;
 const drop=(c:BoardColumn)=>{const t=dragged,m=t&&moveTo(t,c);setDrag(null);setOver(null);if(t&&m)p.onMove(t,m.op);};
 const add=async(e:FormEvent)=>{e.preventDefault();const v=title.trim();if(v&&await p.onQuickAdd(v))setTitle("");};
 return <div className="task-board-wrap">
  <label className="task-board-select"><select aria-label="Spalte" value={shown} onChange={e=>setPicked(e.target.value as BoardColumn)}>{BOARD_COLUMNS.map(([id,label])=><option key={id} value={id}>{label} ({groups[id].length})</option>)}</select></label>
  <div className="task-board" data-dragging={!!drag}>{BOARD_COLUMNS.map(([id,label])=>{const target=dragged?moveTo(dragged,id):null;return <section key={id} className="task-column" data-column={id} data-shown={shown===id} data-drop={drag?(target?"yes":"no"):undefined} data-over={over===id&&!!target} aria-label={label}
   onDragOver={e=>{if(target){e.preventDefault();setOver(id);}}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setOver(null);}} onDrop={e=>{e.preventDefault();drop(id);}}>
   <header><h3>{label}</h3><span>{groups[id].length}</span></header>
   {id==="todo"&&<form className="task-quick" onSubmit={e=>void add(e)}><input aria-label="Neue Aufgabe für mich" placeholder="＋ Aufgabe für mich" maxLength={150} value={title} disabled={p.busy&&!title} onChange={e=>setTitle(e.target.value)}/>{title.trim()&&<button type="submit" className="task-primary" disabled={p.busy}>Anlegen</button>}</form>}
   <div className="task-column-cards">{groups[id].map(t=><BoardCard key={t.id} task={t} p={p} dragging={drag?.id===t.id} onDrag={setDrag} onEnd={()=>{setDrag(null);setOver(null);}}/>)}</div>
   {!groups[id].length&&id!=="todo"&&<p className="task-column-empty">{drag&&target?"Hier ablegen":id==="done"?"Noch nichts erledigt":"Nichts offen"}</p>}
  </section>;})}</div>
 </div>;
}
function BoardCard({task:t,p,dragging,onDrag,onEnd}:{task:Task;p:Props;dragging:boolean;onDrag:(t:Task)=>void;onEnd:()=>void}){
 const human=t.assigneeType==="human",moves=taskMoves(t),due=dueLabel(t),w=t.work,name=p.assigneeName(t),sprint=t.status==="running"?p.sprints[t.id]:null,href=t.status==="running"?p.sprintHref(t):null;
 const state=human?(t.status==="review"?"Abnahme: "+(t.reviewing?"du":w?.reviewerName||t.ownerName):t.schedule&&t.status!=="done"&&slotLabel(t)?"Termin "+slotLabel(t)+(w?.missed?" · +"+w.missed+" weitere":""):""):t.status==="open"?(t.triggerType==="manual"?"":t.triggerType==="manualRepeat"?"Dauerauftrag":t.schedule?.paused?"Serie pausiert":"Serie"):t.status==="done"||t.status==="blocked"?"":t.status==="waiting"&&w?.returned?"":t.status==="review"&&t.completionMode==="human"?"Abnahme: "+(t.reviewing?"du":w?.reviewerName||"andere Person"):sprint?taskSprintLabel(sprint):taskStatusLabel[t.status];
 const main=moves[0],pending=!!p.handover.pending[t.id],busy=p.busy||p.saving(t)||pending;
 return <article className="task-board-card" data-status={t.status} data-waiting={human||t.completionMode==="human"&&t.status==="review"?t.canReview&&t.reviewing:waitsOnOwner(t.status)||!!sprint?.pending} data-kind={t.assigneeType} data-dragging={dragging} data-handover={pending||undefined} aria-busy={p.saving(t)} draggable={canDrag(t)&&!busy} onDragStart={e=>{e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",t.title);onDrag(t);}} onDragEnd={onEnd}>
  <div className="task-board-meta"><span title={t.tags.join(", ")}>{t.tags[0]??""}{t.tags.length>1?" +"+(t.tags.length-1):""}</span><b data-kind={t.assigneeType}>{KIND[t.assigneeType]}</b></div>
  <h4><button className="task-card-link" title={t.title} disabled={pending} onClick={()=>p.onOpen(t)}>{t.title}</button></h4>
  {t.priority==="high"&&<span className="task-priority">Hohe Priorität</span>}
  {state&&!pending&&<span className="task-board-state" data-status={t.status}>{state}</span>}<BlockNote task={t}/>
  <div className="task-board-person"><HandoverButton task={t} name={name} busy={busy} ctx={p.handover}><Person name={name} image={p.image(t)} size="sm" symbol={human?undefined:t.assigneeType==="team"?"✦":t.assigneeType==="workflow"?"⚙":""}/></HandoverButton><span title={name}>{name}</span></div>
  {(due||!!w?.total||!!w?.comments||!!w?.fileCount)&&<div className="task-board-facts">{due&&<span data-urgent={due.urgent}>{due.text}</span>}<span>{!!w?.fileCount&&<i title={w.fileCount===1?"1 Datei":w.fileCount+" Dateien"}>⎙ {w.fileCount}</i>}{!!w?.comments&&<i title={w.comments+" Kommentare"}>✎ {w.comments}</i>}{!!w?.total&&<i title={human?"Checkliste":"Checkliste: erfüllte Punkte"}>✓ {w.done}/{w.total}</i>}</span></div>}
  {pending?<HandoverNote task={t} ctx={p.handover}/>:<div className="task-board-actions">{human?<>{main&&<button type="button" className="link-button" disabled={busy} onClick={()=>p.onMove(t,main.op)}>{main.label}</button>}<MoveMenu task={t} busy={busy} onMove={op=>p.onMove(t,op)} onDetails={()=>p.onOpen(t)} onEdit={t.canManage&&t.status!=="done"&&t.status!=="review"?()=>p.onEdit(t):undefined} onArchive={t.canManage&&t.status!=="done"?()=>p.onArchive(t):undefined}/></>
   :<>{t.canManage&&canStartTask(t)?<button type="button" className="link-button" disabled={busy||!p.startable(t)} onClick={()=>p.onStart(t)}>▶ Jetzt starten</button>
   :t.status==="blocked"&&main?<button type="button" className="link-button" disabled={busy} onClick={()=>p.onMove(t,main.op)}>{main.label}</button>
   :href?<Link className="link-button" href={href}>{sprint?.plan?"Plan prüfen →":"Sprint öffnen →"}</Link>
   :<button type="button" className="link-button" disabled={busy} onClick={()=>p.onOpen(t)}>{t.status==="review"?"Ergebnis prüfen":t.status==="approval"?"Plan prüfen":t.status==="running"?"Laufstatus ansehen":"Details ansehen"}</button>}
    {(moves.length>1||t.canManage&&canArchiveTask(t))&&<MoveMenu task={t} skip={moves[0]?.op==="run"||moves[0]?.op==="open"||t.status==="blocked"?1:0} busy={busy} onMove={op=>p.onMove(t,op)} onDetails={()=>p.onOpen(t)} onEdit={t.canManage&&canEditTask(t)?()=>p.onEdit(t):undefined} onArchive={t.canManage&&canArchiveTask(t)?()=>p.onArchive(t):undefined}/>}</>}</div>}
 </article>;
}
