"use client";
import {useEffect,useId,useRef,useState,type ReactNode} from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {dueLabel,humanStatusLabel,taskMoves,type TaskMove} from "@/lib/task-board";
import {CHAT_FILE_ACCEPT,chatFileError,chatFileSize,isChatImage} from "@/lib/chat-attachment-policy";
import {TASK_CHECKLIST_MAX,TASK_FILES_MAX,type Task,type TaskCheckItem,type TaskPerson,type TaskWorkOp} from "@/lib/task-contract";
import {initials} from "@/lib/avatar-policy";
import "./task-board.css";
export type WorkRequest=(t:Task,op:TaskWorkOp,extra?:Record<string,unknown>)=>Promise<boolean>;
const stamp=(v:string|null,zone?:string)=>v?new Date(v).toLocaleString("de-DE",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",...(zone?{timeZone:zone}:{})}):"";
export const slotLabel=(t:Task)=>{if(!t.nextRunAt)return "";const d=new Date(t.nextRunAt);return d.toLocaleDateString("de-DE",{day:"2-digit",month:"short",...(d.getFullYear()===new Date().getFullYear()?{}:{year:"numeric" as const}),timeZone:t.schedule?.timeZone});};
export function Person({name,image,size,symbol}:{name:string;image?:string|null;size?:"sm";symbol?:string}){const [broken,setBroken]=useState(false);useEffect(()=>setBroken(false),[image]);return <span className={symbol===undefined?"task-avatar task-avatar-human":"task-avatar"} data-size={size} aria-hidden="true">{image&&!broken?<img src={image} alt="" loading="lazy" onError={()=>setBroken(true)}/>:symbol||initials(name)}</span>;}
type Ask="block"|"resolve"|"finish"|"submit"|"accept"|"reject"|"run";
/** Schritte an einem Auftrag. Was eine Angabe braucht oder Kosten auslöst, fragt vorher; alles andere läuft direkt. `load` holt den vollständigen Stand, bevor jemand abnimmt oder einreicht. */
export function useTaskWork(work:WorkRequest,{people,assigneeName,load,onRun,onOpen}:{people:TaskPerson[];assigneeName:(t:Task)=>string;load:(t:Task)=>Promise<Task|null>;onRun:(t:Task)=>void;onOpen:(t:Task)=>void}){
 const [ask,setAsk]=useState<{task:Task;kind:Ask}|null>(null);
 const run=(task:Task,op:TaskMove["op"])=>{const w=task.work;
  if(op==="open")onOpen(task);
  else if(op==="submit"||op==="accept"||op==="reject"&&!!w?.total)void load(task).then(t=>{if(t)setAsk({task:t,kind:op});});
  else if(op==="block"||op==="reject"||op==="run"||op==="resolve"&&(task.assigneeType==="agent"||task.assigneeType==="team"))setAsk({task,kind:op});
  else if(op==="finish"&&w&&(w.missed>0||w.done<w.total))setAsk({task,kind:"finish"});else void work(task,op);};
 const close=()=>setAsk(null),go=(op:TaskWorkOp,extra?:Record<string,unknown>)=>{const t=ask?.task;close();if(t)void work(t,op,extra);};
 const t=ask?.task,key=t?.id;
 return {run,asking:!!ask,dialog:!t?null:ask!.kind==="block"?<BlockDialog key={key} task={t} people={people} onCancel={close} onBlock={x=>go("block",x)}/>
  :ask!.kind==="resolve"?<ResolveDialog key={key} task={t} name={assigneeName(t)} onCancel={close} onResolve={text=>go("resolve",{text})}/>
  :ask!.kind==="submit"?<SubmitDialog key={key} task={t} onCancel={close} onSubmit={(text,all)=>go("submit",{text,...(all?{all:true}:{})})}/>
  :ask!.kind==="accept"?<AcceptDialog key={key} task={t} onCancel={close} onAccept={text=>go("accept",{text})} onReject={()=>setAsk({task:t,kind:"reject"})}/>
  :ask!.kind==="reject"?<RejectDialog key={key} task={t} name={assigneeName(t)} onCancel={close} onReject={reason=>go("reject",{reason})}/>
  :ask!.kind==="run"?<WorkDialog key={key} title="KI-Auftrag jetzt starten?" onCancel={close} actions={<button type="button" className="xf-primary" autoFocus onClick={()=>{close();onRun(t);}}>Jetzt starten</button>}><p><strong>{t.title}</strong> · {assigneeName(t)}</p><p>Es startet ein echter Lauf; Modell- und Werkzeugkosten können entstehen. Autonomie, Verbrauchslimit und Freigaben gelten wie immer.</p>{t.schedule&&<p>Der Zeitplan bleibt bestehen.</p>}</WorkDialog>
  :<FinishDialog key={key} task={t} onCancel={close} onFinish={all=>go("finish",all?{all:true}:{})}/>};
}
function WorkDialog({title,children,actions,onCancel}:{title:string;children:ReactNode;actions:ReactNode;onCancel:()=>void}){
 const ref=useRef<HTMLDialogElement>(null),id=useId();
 useEffect(()=>{const el=ref.current,before=document.activeElement instanceof HTMLElement?document.activeElement:null;el?.showModal();return()=>{el?.close();if(before?.isConnected)before.focus();};},[]);
 return <dialog ref={ref} className="xf-confirm task-work-dialog" aria-labelledby={id} onCancel={e=>{e.preventDefault();onCancel();}}><h2 id={id}>{title}</h2><div className="xf-confirm-content">{children}</div><div className="xf-confirm-actions"><button type="button" className="secondary" onClick={onCancel}>Abbrechen</button>{actions}</div></dialog>;
}
function BlockDialog({task,people,onCancel,onBlock}:{task:Task;people:TaskPerson[];onCancel:()=>void;onBlock:(extra:{reason:string;resolver?:string;resolverId?:string})=>void}){
 const [reason,setReason]=useState(""),[resolver,setResolver]=useState(""),[who,setWho]=useState(""),human=task.assigneeType==="human",others=people.filter(p=>!p.self&&p.id!==task.assigneeId);
 return <WorkDialog title={"Aufgabe blockieren"} onCancel={onCancel} actions={<button type="button" className="xf-primary" disabled={!reason.trim()} onClick={()=>onBlock({reason:reason.trim(),...(who&&who!=="text"?{resolverId:who}:{resolver:who==="text"||!others.length?resolver.trim():""})})}>Blockieren</button>}>
  <p>{human?"„"+task.title+"“ bleibt liegen, bis die Blockade gelöst ist.":"„"+task.title+"“ startet nicht mehr, auch nicht nach Zeitplan, bis die Blockade gelöst ist. Der Zeitplan bleibt erhalten."}</p>
  <label>Was fehlt?<textarea autoFocus rows={3} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} placeholder="z. B. Rückmeldung der Zulassungsstelle"/></label>
  {others.length>0&&<label>Auf wen wartest du? (optional)<select value={who} onChange={e=>setWho(e.target.value)}><option value="">Niemand Bestimmtes</option>{others.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}<option value="text">Andere Stelle …</option></select></label>}
  {(who==="text"||!others.length)&&<label>{others.length?"Welche Stelle?":"Auf wen wartest du? (optional)"}<input maxLength={120} value={resolver} onChange={e=>setResolver(e.target.value)} placeholder="Person oder Stelle"/></label>}
  {who&&who!=="text"&&<p className="task-muted">Die Person bekommt eine Nachricht, sieht die Aufgabe und darf die Blockade lösen.</p>}
 </WorkDialog>;
}
/** Die Antwort auf eine Blockade geht an den nächsten Lauf; ohne Antwort ist sie nur gelöst. */
function ResolveDialog({task,name,onCancel,onResolve}:{task:Task;name:string;onCancel:()=>void;onResolve:(text:string)=>void}){
 const [text,setText]=useState("");
 return <WorkDialog title="Blockade lösen" onCancel={onCancel} actions={<button type="button" className="xf-primary" onClick={()=>onResolve(text.trim())}>Blockade lösen</button>}>
  {task.work?.block&&<p><strong>Es fehlt:</strong> {task.work.block.reason}</p>}
  <label>Deine Antwort (optional)<textarea autoFocus rows={4} maxLength={500} value={text} onChange={e=>setText(e.target.value)} placeholder="Was gilt jetzt, wo liegt es? Links sind möglich."/></label>
  <p className="task-muted">{task.schedule&&!task.schedule.paused?"Der Zeitplan läuft danach weiter.":"Es startet kein neuer Lauf."} Beim nächsten Start bekommt {name} deine Antwort mit.</p>
 </WorkDialog>;
}
function FinishDialog({task,onCancel,onFinish}:{task:Task;onCancel:()=>void;onFinish:(all:boolean)=>void}){
 const w=task.work!,open=w.total-w.done;
 return <WorkDialog title={w.missed?"Welche Termine sind erledigt?":"Trotz offener Punkte erledigen?"} onCancel={onCancel} actions={<>{w.missed>0&&<button type="button" className="secondary" onClick={()=>onFinish(true)}>Alle {w.missed+1} Termine</button>}<button type="button" className="xf-primary" onClick={()=>onFinish(false)}>{w.missed?"Nur "+slotLabel(task):"Erledigen"}</button></>}>
  {w.missed>0&&<p>Seit dem Termin am {slotLabel(task)} {w.missed===1?"ist ein weiterer Termin":"sind "+w.missed+" weitere Termine"} fällig geworden. Erledigst du nur diesen, steht danach der nächste im To-do.</p>}
  {open>0&&<p>{open===1?"Ein Checklistenpunkt ist":open+" Checklistenpunkte sind"} noch offen.</p>}
 </WorkDialog>;
}
export const openPoints=(t:Task)=>{const n=(t.work?.total??0)-(t.work?.done??0);return n>0?<p className="task-warn">{n===1?"Ein Checklistenpunkt ist":n+" Checklistenpunkte sind"} noch offen.</p>:null;};
function SubmitDialog({task,onCancel,onSubmit}:{task:Task;onCancel:()=>void;onSubmit:(text:string,all:boolean)=>void}){
 const [text,setText]=useState(task.work?.returned?task.result:""),[all,setAll]=useState(false),missed=task.work?.missed??0;
 return <WorkDialog title="Zur Abnahme einreichen" onCancel={onCancel} actions={<button type="button" className="xf-primary" disabled={!text.trim()} onClick={()=>onSubmit(text.trim(),all)}>Einreichen</button>}>
  <p>{task.work?.reviewerName||"Der Prüfer"} bekommt eine Nachricht und nimmt „{task.title}“ ab oder gibt sie mit einem Grund zurück.</p>
  {task.expectedOutcome&&<p className="task-muted">Erwartet: {task.expectedOutcome}</p>}
  <label>Ergebnis oder Nachweis<textarea autoFocus rows={5} maxLength={4000} value={text} onChange={e=>setText(e.target.value)} placeholder="Was ist fertig, wo liegt es? Links sind möglich, Dateien hängst du in den Details an."/></label>
  {missed>0&&<label className="task-inline-check"><input type="checkbox" checked={all} onChange={e=>setAll(e.target.checked)}/>Gilt auch für {missed===1?"den weiteren verpassten Termin":"die "+missed+" weiteren verpassten Termine"}</label>}
  {openPoints(task)}
 </WorkDialog>;
}
function AcceptDialog({task,onCancel,onAccept,onReject}:{task:Task;onCancel:()=>void;onAccept:(text:string)=>void;onReject:()=>void}){
 const [text,setText]=useState("");
 return <WorkDialog title={"„"+task.title+"“ abnehmen?"} onCancel={onCancel} actions={<><button type="button" className="secondary" onClick={onReject}>Zurückgeben …</button><button type="button" className="xf-primary" onClick={()=>onAccept(text.trim())}>Abnehmen</button></>}>
  {task.expectedOutcome&&<><h3>Erwartetes Ergebnis</h3><p>{task.expectedOutcome}</p></>}
  <h3>Eingereicht von {task.work?.assigneeName||"der zuständigen Person"}</h3><div className="chat-markdown task-dialog-result"><ReactMarkdown remarkPlugins={[remarkGfm]}>{task.result||"Kein Text eingereicht."}</ReactMarkdown></div>
  {openPoints(task)}
  {task.triggerType==="recurring"&&<p className="task-muted">Die Serie bleibt aktiv. Abgenommen wird nur der aktuelle Termin.</p>}
  <label>Anmerkung (optional)<input maxLength={1000} value={text} onChange={e=>setText(e.target.value)}/></label>
 </WorkDialog>;
}
/** Wer beim Prüfen abhakt, hat den Rückgabegrund schon: die Punkte, die offen blieben. Ohne ein Häkchen wurde noch nicht geprüft. */
export function openReason(t:Task):string{const list=t.work?.checklist??[],open=list.filter(x=>!x.done);if(!open.length||open.length===list.length)return "";let text="Noch nicht erfüllt:";for(const x of open){if(text.length+x.text.length+3>1000)break;text+="\n- "+x.text;}return text;}
function RejectDialog({task,name,onCancel,onReject}:{task:Task;name:string;onCancel:()=>void;onReject:(reason:string)=>void}){
 const [reason,setReason]=useState(()=>openReason(task));
 return <WorkDialog title="Ergebnis zurückgeben" onCancel={onCancel} actions={<button type="button" className="xf-primary" disabled={!reason.trim()} onClick={()=>onReject(reason.trim())}>Zurückgeben</button>}>
  <p>{task.assigneeType==="human"?name+" bekommt deine Rückmeldung und arbeitet weiter.":"Es startet kein neuer Lauf. Beim nächsten Start bekommt "+name+" deine Rückmeldung und die vorige Fassung mit."}</p>
  <label>Was fehlt oder stimmt nicht?<textarea autoFocus rows={4} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></label>
 </WorkDialog>;
}
/** „Verschieben“ für Touch und Tastatur: dieselben Schritte wie beim Ziehen. */
export function MoveMenu({task,skip=0,busy,onMove,onDetails,onEdit,onArchive}:{task:Task;/** So viele Schritte stehen schon als Knopf daneben. */skip?:number;busy:boolean;onMove:(op:TaskMove["op"])=>void;onDetails?:()=>void;onEdit?:()=>void;onArchive?:()=>void}){
 const [open,setOpen]=useState(false),root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
 useEffect(()=>{if(!open)return;const outside=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false);},escape=(e:KeyboardEvent)=>{if(e.key==="Escape"){setOpen(false);trigger.current?.focus();}};document.addEventListener("pointerdown",outside);document.addEventListener("keydown",escape);return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape);};},[open]);
 const act=(f:()=>void)=>{setOpen(false);f();};
 return <div ref={root} className="task-card-menu" onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget as Node))setOpen(false);}}><button ref={trigger} type="button" className="secondary task-menu-trigger" aria-label={"Verschieben und weitere Aktionen: "+task.title} aria-expanded={open} disabled={busy} onClick={()=>setOpen(v=>!v)}>⋯</button>
  {open&&<div className="task-menu-panel" role="group" aria-label="Aufgabe verschieben">{taskMoves(task).slice(skip).map(m=><button type="button" key={m.op} onClick={()=>act(()=>onMove(m.op))}>{m.label}</button>)}{onDetails&&taskMoves(task).length>0&&<hr/>}{onDetails&&<button type="button" onClick={()=>act(onDetails)}>Details</button>}{onEdit&&<button type="button" onClick={()=>act(onEdit)}>Bearbeiten</button>}{onArchive&&<button type="button" className="task-menu-danger" onClick={()=>act(onArchive)}>Archivieren</button>}</div>}</div>;
}
/** Warum es nicht weitergeht: Blockade oder zurückgegebenes Ergebnis; nach dem Lösen die Antwort, die der nächste Lauf bekommt. */
export function BlockNote({task}:{task:Task}){
 const b=task.status==="blocked"?task.work?.block:null,answer=task.status==="open"&&task.assigneeType!=="human",r=answer||["inProgress","waiting"].includes(task.status)?task.work?.returned:null;
 return b?<div className="task-block-note"><strong>Blockiert</strong><p>{b.reason}</p>{b.resolver&&<small>Wartet auf: {b.mine?"dich":b.resolver}</small>}</div>:r?<div className="task-block-note" data-kind="returned"><strong>{answer?"Antwort für den nächsten Start":"Zurückgegeben"}{r.by?" von "+r.by:""}</strong><p>{r.reason}</p></div>:null;
}
/** Kachel in der Kartenansicht. */
export function HumanTaskCard({task,image,busy,wrap,note,onOpen,onEdit,onArchive,onMove}:{task:Task;image?:string|null;busy:boolean;/** Profilbild als Knopf zum Zuweisen. */wrap:(avatar:ReactNode)=>ReactNode;/** Laufende Übergabe statt der Knöpfe. */note:ReactNode;onOpen:()=>void;onEdit:()=>void;onArchive:()=>void;onMove:(op:TaskMove["op"])=>void}){
 const w=task.work,due=dueLabel(task),main=taskMoves(task)[0],name=w?.assigneeName||"Nicht zugewiesen";
 return <article className="task-card task-card-human" data-status={task.status} data-blocked={task.status==="blocked"} data-waiting={task.canReview&&task.reviewing}><div className="task-card-top"><span className="task-symbol" aria-hidden="true">☑</span><div className="task-card-state"><span className="task-status" data-status={task.status}>{humanStatusLabel(task)}</span></div></div>
  <h2><button className="task-card-link" onClick={onOpen}>{task.title}</button></h2>{task.status==="blocked"||task.work?.returned?<BlockNote task={task}/>:<p>{task.description||"Keine Beschreibung"}</p>}
  <div className="task-labels">{task.tags.map(t=><span className="task-chip" key={t}>{t}</span>)}{!!w?.total&&<span className="task-chip">✓ {w.done}/{w.total}</span>}{!!w?.fileCount&&<span className="task-chip">{w.fileCount===1?"1 Datei":w.fileCount+" Dateien"}</span>}{task.priority==="high"&&<span className="task-priority">Hohe Priorität</span>}</div>
  <div className="task-card-bottom"><span className="task-muted">{task.mine?(task.assigned?"Eigene Aufgabe":"Von dir beauftragt"):"Auftraggeber: "+(task.ownerName||"Nicht angegeben")}</span>{w?.reviewerName&&<span className="task-schedule-summary">✓ Abnahme: {task.reviewing?"du":w.reviewerName}</span>}{task.schedule&&<span className="task-schedule-summary">◷ {task.schedule.paused?"Zeitsteuerung pausiert":(w?.due?"Termin: ":"Im To-do ab: ")+slotLabel(task)}{w?.missed?" · "+w.missed+" weitere fällig":""}</span>}
   <div className="task-person">{wrap(<Person name={name} image={image}/>)}<div className="task-person-text"><strong>{name}</strong><small>Mensch</small></div><span className="task-date" data-urgent={due?.urgent}>{due?.text??(task.schedule?"":"Ohne Termin")}</span></div>
   {note||<div className="task-actions">{main?<button className="task-primary" disabled={busy} onClick={()=>onMove(main.op)}>{main.label}</button>:<button className="secondary" disabled={busy} onClick={onOpen}>Details ansehen</button>}{task.canManage&&task.status!=="review"&&<button type="button" className="secondary" disabled={busy} onClick={onEdit}>Bearbeiten</button>}<MoveMenu task={task} busy={busy} onMove={onMove} onDetails={onOpen} onArchive={task.canManage?onArchive:undefined}/></div>}</div></article>;
}
/** Abhaken: bei Menschen die Beteiligten, bei KI-Aufgaben Auftraggeber und Prüfer, solange kein Lauf daran arbeitet. */
const canCheck=(t:Task)=>t.assigneeType==="human"?t.canWork&&["backlog","open","inProgress","blocked"].includes(t.status):(t.canManage||t.reviewing)&&["open","waiting","blocked","review"].includes(t.status);
export function Checklist({task,busy,onWork}:{task:Task;busy:boolean;onWork:WorkRequest}){
 const w=task.work;if(!w?.checklist.length)return null;const human=task.assigneeType==="human";
 return <div className="task-section"><div className="task-section-head"><h3>Checkliste</h3><span className="task-muted">{w.done} von {w.total}{human?"":" erfüllt"}</span></div>{!human&&<p className="task-muted">{task.status==="review"?"Akzeptanzkriterien: Hake ab, was das Ergebnis erfüllt.":"Akzeptanzkriterien: Das Ergebnis muss jeden Punkt erfüllen."}</p>}<progress className="task-check-progress" max={w.total||1} value={w.done} aria-label="Erledigte Checklistenpunkte"/><ul className="task-checklist">{w.checklist.map(x=><li key={x.id}><label><input type="checkbox" checked={x.done} disabled={busy||!canCheck(task)} onChange={e=>void onWork(task,"check",{item:x.id,done:e.target.checked})}/><span>{x.text}</span></label></li>)}</ul></div>;
}
/** Details: Blockade, eingereichtes Ergebnis, Checkliste zum Abhaken, Dateien, Kommentare und Verlauf. */
export function HumanTaskDetails({task,busy,extras,onWork,onUpdated}:{task:Task;busy:boolean;extras:boolean;onWork:WorkRequest;onUpdated:(t:Task)=>void}){
 const [comment,setComment]=useState(""),w=task.work;if(!w)return null;
 const send=async()=>{const text=comment.trim();if(text&&await onWork(task,"comment",{text}))setComment("");};
 return <>
  <BlockNote task={task}/>
  {task.result&&<div className="task-section task-result"><div className="task-section-head"><h3>{task.status==="review"?"Eingereichtes Ergebnis":"Ergebnis"}</h3>{w.submittedAt&&<span className="task-muted">{stamp(w.submittedAt)}</span>}</div><div className="chat-markdown"><ReactMarkdown remarkPlugins={[remarkGfm]}>{task.result}</ReactMarkdown></div></div>}
  <Checklist task={task} busy={busy} onWork={onWork}/>
  {extras&&(w.files.length>0||task.canWork||task.reviewing)&&<TaskFiles task={task} busy={busy} onUpdated={onUpdated}/>}
  <div className="task-section"><h3>Kommentare und Verlauf</h3><div className="task-comment"><textarea aria-label="Kommentar" rows={2} maxLength={2000} value={comment} onChange={e=>setComment(e.target.value)} placeholder="Kommentar schreiben …"/><button type="button" className="secondary" disabled={busy||!comment.trim()} onClick={()=>void send()}>Kommentieren</button></div>
   <Activity task={task}/></div>
 </>;
}
export function Activity({task}:{task:Task}){return <ol className="task-activity">{[...(task.work?.activity??[])].reverse().map(a=><li key={a.id+a.at} data-kind={a.kind}><small>{stamp(a.at)} · {a.by}</small><span>{a.text}</span></li>)}</ol>;}
/** Dateien liegen dauerhaft bei der Aufgabe; wer sie sieht, darf sie öffnen, ergänzen und entfernen nur Beteiligte. */
export function TaskFiles({task,busy,onUpdated}:{task:Task;busy:boolean;onUpdated:(t:Task)=>void}){
 const files=task.work?.files??[],[sending,setSending]=useState(false),[error,setError]=useState(""),[asked,setAsked]=useState(""),input=useRef<HTMLInputElement>(null),url=(id:string)=>"/api/workforce/tasks/files?task="+task.id+"&file="+encodeURIComponent(id);
 const send=async(f:()=>Promise<Response>)=>{setSending(true);setError("");try{const r=await f(),d=await r.json().catch(()=>null);if(!r.ok||!d?.task)throw Error(typeof d?.error==="string"?d.error:"Datei-Anfrage nicht bestätigt.");onUpdated(d.task);}catch(e){setError(e instanceof Error?e.message:"Datei-Anfrage nicht bestätigt.");}finally{setSending(false);setAsked("");if(input.current)input.current.value="";}};
 const upload=(list:File[])=>{const problem=chatFileError(list);if(problem){setError(problem.replace("pro Nachricht","auf einmal"));return;}const form=new FormData();form.set("payload",JSON.stringify({id:task.id}));for(const f of list)form.append("files",f);void send(()=>fetch("/api/workforce/tasks/files",{method:"POST",body:form}));};
 return <div className="task-section"><div className="task-section-head"><h3>Dateien</h3>{files.length>0&&<span className="task-muted">{files.length}</span>}</div>
  {files.length>0&&<ul className="task-files">{files.map(f=><li key={f.id}>{isChatImage(f.mimeType)&&<img src={url(f.id)+"&preview=1"} alt="" loading="lazy"/>}<a href={url(f.id)} download={f.name}><strong>{f.name}</strong><small>{chatFileSize(f.size)} · {f.by} · {stamp(f.at)}</small></a>{task.canWork&&(asked===f.id?<button type="button" className="secondary task-file-remove" disabled={busy||sending} onClick={()=>void send(()=>fetch(url(f.id),{method:"DELETE"}))}>Wirklich entfernen</button>:<button type="button" className="secondary task-file-remove" aria-label={"Datei entfernen: "+f.name} disabled={busy||sending} onClick={()=>setAsked(f.id)}>×</button>)}</li>)}</ul>}
  {error&&<p className="error" role="alert">{error}</p>}
  {task.assigneeType!=="human"&&<small className="task-muted">KI-Mitarbeiter lesen diese Dateien noch nicht.</small>}
  {task.assigneeType==="human"&&(task.canWork||task.reviewing)&&task.status!=="cancelled"&&files.length<TASK_FILES_MAX&&<><input ref={input} type="file" hidden multiple accept={CHAT_FILE_ACCEPT} onChange={e=>{const list=[...(e.target.files??[])];if(list.length)upload(list);}}/><button type="button" className="secondary" disabled={busy||sending} onClick={()=>input.current?.click()}>{sending?"Wird übertragen …":"＋ Datei anhängen"}</button><small className="task-muted">PDF, Bild, Word, Excel, Text oder CSV bis 20 MB</small></>}
 </div>;
}
export function ChecklistEditor({items,onChange}:{items:TaskCheckItem[];onChange:(items:TaskCheckItem[])=>void}){
 const [text,setText]=useState("");
 // Mehrere eingefügte Zeilen werden zu mehreren Punkten.
 const add=(raw:string)=>{const lines=raw.split(/\r?\n/).map(x=>x.replace(/^\s*(?:[-*•]|\[[ x]\])\s*/i,"").trim().slice(0,500)).filter(Boolean);if(lines.length)onChange([...items,...lines.map(x=>({text:x,done:false}))].slice(0,TASK_CHECKLIST_MAX));setText("");};
 return <div className="task-check-editor">{items.map((x,i)=><div key={x.id??"neu"+i}><input type="checkbox" aria-label={"Erledigt: "+x.text} checked={x.done} onChange={e=>onChange(items.map((y,j)=>j===i?{...y,done:e.target.checked}:y))}/><input aria-label={"Checklistenpunkt "+(i+1)} required maxLength={500} value={x.text} onChange={e=>onChange(items.map((y,j)=>j===i?{...y,text:e.target.value}:y))}/><button type="button" className="secondary" aria-label={"Punkt entfernen: "+x.text} onClick={()=>onChange(items.filter((_,j)=>j!==i))}>×</button></div>)}
  {items.length<TASK_CHECKLIST_MAX&&<div><input aria-label="Neuer Checklistenpunkt" value={text} onChange={e=>setText(e.target.value)} onPaste={e=>{const v=e.clipboardData.getData("text");if(/\n/.test(v.trim())){e.preventDefault();add(v);}}} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();add(text);}}} onBlur={()=>text.trim()&&add(text)} placeholder="Punkt hinzufügen, Enter für den nächsten"/></div>}</div>;
}
