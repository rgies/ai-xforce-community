"use client";
import {useState,type DragEvent,type FormEvent,type HTMLAttributes} from "react";
import {BOARD_COLUMNS,DONE_VISIBLE,boardTasks,canDrag,moveTo,type BoardColumn,type TaskMove} from "@/lib/task-board";
import {canArchiveTask,type Task} from "@/lib/task-contract";
import {isSortColumn,orderBoard,type SortColumn,type TaskOrder} from "@/lib/task-order";
import type {TaskSprint} from "@/lib/sprint-policy";
import {FocusCard} from "./task-focus-card";
import type {HandoverContext} from "./task-handover";
import {MoveMenu,type SortStep} from "./task-human";
type Props={tasks:Task[];/** Eigene Reihenfolge je Spalte; `null`, solange sie nicht geladen ist: dann lässt sich nichts sortieren. */order:TaskOrder|null;/** Vor welche sichtbare Karte (`null`: ans Ende) die Aufgabe kommt. */onSort:(c:SortColumn,t:Task,before:number|null,visible:number[])=>void;sprints:Record<number,TaskSprint|null>;series:boolean;busy:boolean;/** Der Schritt ist sichtbar, aber noch nicht bestätigt: Nur diese Karte wartet. */saving:(t:Task)=>boolean;assigneeName:(t:Task)=>string;image:(t:Task)=>string|null|undefined;startable:(t:Task)=>boolean;sprintHref:(t:Task)=>string|null;onOpen:(t:Task)=>void;onArchive:(t:Task)=>void;onShowArchive:()=>void;onStart:(t:Task)=>void;onMove:(t:Task,op:TaskMove["op"])=>void;onQuickAdd:(title:string)=>Promise<boolean>;handover:HandoverContext;/** Laufende Aufgaben bewegen sich nur, wenn kein Dialog davor steht. */animate:boolean};
/** Karte, vor der abgelegt würde: die erste, deren Mitte unter dem Zeiger liegt. */
function cardBelow(e:DragEvent<HTMLElement>,id:number):number|null{
 for(const el of e.currentTarget.querySelectorAll<HTMLElement>(".focus-card")){const r=el.getBoundingClientRect(),at=Number(el.dataset.task);if(at!==id&&e.clientY<r.top+r.height/2)return at;}
 return null;
}
/** Fünf Spalten als Sicht auf den Auftragsstand. Ziehen in eine andere Spalte ist eine fachliche Aktion; laufende KI-Aufträge bewegt nur ihr Lauf. Ziehen innerhalb der Spalte ändert nur die eigene Reihenfolge. */
export function TaskBoard(p:Props){
 const [drag,setDrag]=useState<Task|null>(null),[over,setOver]=useState<BoardColumn|null>(null),[before,setBefore]=useState<number|null>(null),[picked,setPicked]=useState<BoardColumn|"">(""),[title,setTitle]=useState(""),[allDone,setAllDone]=useState(false);
 const groups=orderBoard(boardTasks(p.tasks,p.sprints,p.series),p.order);
 // Handy: ohne eigene Wahl die erste Spalte, in der etwas steht.
 const shown=picked||BOARD_COLUMNS.find(([id])=>groups[id].length)?.[0]||"todo";
 /* Lädt die Liste während des Ziehens nach, zählt der aktuelle Stand. */
 const dragged=drag?p.tasks.find(t=>t.id===drag.id)??null:null;
 const home=dragged?BOARD_COLUMNS.find(([id])=>groups[id].some(t=>t.id===dragged.id))?.[0]:undefined;
 /* In der eigenen Spalte wird sortiert; in einer anderen zählt die Stelle nur, wenn dort schon eine eigene Reihenfolge gilt. */
 const sorts=(c:BoardColumn):c is SortColumn=>!!p.order&&isSortColumn(c)&&(c===home||!!p.order[c]);
 const end=()=>{setDrag(null);setOver(null);setBefore(null);};
 const sort=(c:SortColumn,t:Task,at:number|null)=>{const ids=groups[c].map(x=>x.id),i=ids.indexOf(t.id);if(i<0||(ids[i+1]??null)!==at)p.onSort(c,t,at,ids);};
 const drop=(c:BoardColumn,at:number|null)=>{const t=dragged,m=t&&c!==home&&moveTo(t,c);end();if(!t||c!==home&&!m)return;if(sorts(c))sort(c,t,at);if(m)p.onMove(t,m.op);};
 const steps=(c:BoardColumn,t:Task,i:number):SortStep[]=>{
  if(!p.order||!isSortColumn(c))return [];const rows=groups[c],step=(label:string,at:number|null):SortStep=>({label,run:()=>sort(c,t,at)});
  return [...(i>1?[step("Ganz nach oben",rows[0].id)]:[]),...(i>0?[step("Nach oben",rows[i-1].id)]:[]),...(i<rows.length-1?[step("Nach unten",rows[i+2]?.id??null)]:[])];
 };
 const add=async(e:FormEvent)=>{e.preventDefault();const v=title.trim();if(v&&await p.onQuickAdd(v))setTitle("");};
 return <div className="task-board-wrap">
  <label className="task-board-select"><select aria-label="Spalte" value={shown} onChange={e=>setPicked(e.target.value as BoardColumn)}>{BOARD_COLUMNS.map(([id,label])=><option key={id} value={id}>{label} ({groups[id].length})</option>)}</select></label>
  <div className="task-board" data-dragging={!!drag}>{BOARD_COLUMNS.map(([id,label])=>{const target=!!dragged&&(id===home?sorts(id):!!moveTo(dragged,id)),rows=id==="done"&&!allDone?groups[id].slice(0,DONE_VISIBLE):groups[id],line=over===id&&target&&sorts(id),tail=line&&before===null?rows.filter(t=>t.id!==drag?.id).at(-1)?.id:undefined;return <section key={id} className="task-column" data-column={id} data-shown={shown===id} data-drop={drag?(id===home?"home":target?"yes":"no"):undefined} data-over={over===id&&target&&id!==home} aria-label={label}
   onDragOver={e=>{if(target){e.preventDefault();setOver(id);setBefore(cardBelow(e,drag!.id));}}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setOver(null);}} onDrop={e=>{e.preventDefault();if(drag)drop(id,cardBelow(e,drag.id));}}>
   <header><h3>{label}</h3><span>{groups[id].length}</span></header>
   {id==="todo"&&<form className="task-quick" onSubmit={e=>void add(e)}><input aria-label="Neue Aufgabe für mich" placeholder="＋ Aufgabe für mich" maxLength={150} value={title} disabled={p.busy&&!title} onChange={e=>setTitle(e.target.value)}/>{title.trim()&&<button type="submit" className="task-primary" disabled={p.busy}>Anlegen</button>}</form>}
   <div className="task-column-cards">{rows.map((t,i)=><BoardCard key={t.id} task={t} p={p} dragging={drag?.id===t.id} insert={!line?undefined:before===t.id?"before":tail===t.id?"after":undefined} sorts={steps(id,t,i)} onDrag={setDrag} onEnd={end}/>)}</div>
   {!groups[id].length&&id!=="todo"&&<p className="task-column-empty">{drag&&target?"Hier ablegen":id==="done"?"Noch nichts erledigt":"Nichts offen"}</p>}
   {id==="done"&&<div className="task-column-more">{groups.done.length>DONE_VISIBLE&&<button type="button" aria-expanded={allDone} onClick={()=>setAllDone(v=>!v)}>{allDone?"Weniger anzeigen":groups.done.length-DONE_VISIBLE+" weitere anzeigen"}</button>}<button type="button" onClick={p.onShowArchive}>Archiv ansehen →</button></div>}
  </section>;})}</div>
 </div>;
}
function BoardCard({task:t,p,dragging,insert,sorts,onDrag,onEnd}:{task:Task;p:Props;dragging:boolean;/** Hier landet die gezogene Karte. */insert?:"before"|"after";sorts:SortStep[];onDrag:(t:Task)=>void;onEnd:()=>void}){
 const human=t.assigneeType==="human",saving=p.saving(t),busy=p.busy||saving||!!p.handover.pending[t.id],startable=p.startable(t);
 return <FocusCard task={t} name={p.assigneeName(t)} image={p.image(t)} sprint={p.sprints[t.id]} sprintHref={p.sprintHref(t)} startable={startable} busy={p.busy} saving={saving} animate={p.animate} handover={p.handover}
  onOpen={()=>p.onOpen(t)} onStart={()=>p.onStart(t)} onMove={op=>p.onMove(t,op)}
  frame={{"data-dragging":dragging,"data-insert":insert,draggable:(canDrag(t)||sorts.length>0)&&!busy,onDragStart:e=>{e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",t.title);onDrag(t);},onDragEnd:onEnd} as HTMLAttributes<HTMLElement>}
  menu={<MoveMenu task={t} startable={startable} busy={busy} onMove={op=>p.onMove(t,op)} sorts={sorts} onDetails={()=>p.onOpen(t)} onArchive={t.canManage&&(human?t.status!=="done":canArchiveTask(t))?()=>p.onArchive(t):undefined}/>}/>;
}
