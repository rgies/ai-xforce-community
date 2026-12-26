"use client";
import {useState,type FormEvent,type HTMLAttributes} from "react";
import {BOARD_COLUMNS,DONE_VISIBLE,boardTasks,canDrag,moveTo,type BoardColumn,type TaskMove} from "@/lib/task-board";
import {canArchiveTask,type Task} from "@/lib/task-contract";
import type {TaskSprint} from "@/lib/sprint-policy";
import {FocusCard} from "./task-focus-card";
import type {HandoverContext} from "./task-handover";
import {MoveMenu} from "./task-human";
type Props={tasks:Task[];sprints:Record<number,TaskSprint|null>;series:boolean;busy:boolean;/** Der Schritt ist sichtbar, aber noch nicht bestätigt: Nur diese Karte wartet. */saving:(t:Task)=>boolean;assigneeName:(t:Task)=>string;image:(t:Task)=>string|null|undefined;startable:(t:Task)=>boolean;sprintHref:(t:Task)=>string|null;onOpen:(t:Task)=>void;onArchive:(t:Task)=>void;onShowArchive:()=>void;onStart:(t:Task)=>void;onMove:(t:Task,op:TaskMove["op"])=>void;onQuickAdd:(title:string)=>Promise<boolean>;handover:HandoverContext;/** Laufende Aufgaben bewegen sich nur, wenn kein Dialog davor steht. */animate:boolean};
/** Fünf Spalten als Sicht auf den Auftragsstand. Jedes Ziehen ist eine fachliche Aktion; laufende KI-Aufträge bewegt nur ihr Lauf. */
export function TaskBoard(p:Props){
 const [drag,setDrag]=useState<Task|null>(null),[over,setOver]=useState<BoardColumn|null>(null),[picked,setPicked]=useState<BoardColumn|"">(""),[title,setTitle]=useState(""),[allDone,setAllDone]=useState(false);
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
   <div className="task-column-cards">{(id==="done"&&!allDone?groups[id].slice(0,DONE_VISIBLE):groups[id]).map(t=><BoardCard key={t.id} task={t} p={p} dragging={drag?.id===t.id} onDrag={setDrag} onEnd={()=>{setDrag(null);setOver(null);}}/>)}</div>
   {!groups[id].length&&id!=="todo"&&<p className="task-column-empty">{drag&&target?"Hier ablegen":id==="done"?"Nichts in diesem Zeitraum":"Nichts offen"}</p>}
   {id==="done"&&<div className="task-column-more">{groups.done.length>DONE_VISIBLE&&<button type="button" aria-expanded={allDone} onClick={()=>setAllDone(v=>!v)}>{allDone?"Weniger anzeigen":groups.done.length-DONE_VISIBLE+" weitere anzeigen"}</button>}<button type="button" onClick={p.onShowArchive}>Archiv ansehen →</button></div>}
  </section>;})}</div>
 </div>;
}
function BoardCard({task:t,p,dragging,onDrag,onEnd}:{task:Task;p:Props;dragging:boolean;onDrag:(t:Task)=>void;onEnd:()=>void}){
 const human=t.assigneeType==="human",saving=p.saving(t),busy=p.busy||saving||!!p.handover.pending[t.id],startable=p.startable(t);
 return <FocusCard task={t} name={p.assigneeName(t)} image={p.image(t)} sprint={p.sprints[t.id]} sprintHref={p.sprintHref(t)} startable={startable} busy={p.busy} saving={saving} animate={p.animate} handover={p.handover}
  onOpen={()=>p.onOpen(t)} onStart={()=>p.onStart(t)} onMove={op=>p.onMove(t,op)}
  frame={{"data-dragging":dragging,draggable:canDrag(t)&&!busy,onDragStart:e=>{e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",t.title);onDrag(t);},onDragEnd:onEnd} as HTMLAttributes<HTMLElement>}
  menu={<MoveMenu task={t} startable={startable} busy={busy} onMove={op=>p.onMove(t,op)} onDetails={()=>p.onOpen(t)} onArchive={t.canManage&&(human?t.status!=="done":canArchiveTask(t))?()=>p.onArchive(t):undefined}/>}/>;
}
