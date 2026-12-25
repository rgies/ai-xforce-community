"use client";
import {useEffect,useId,useRef,useState,type CSSProperties,type KeyboardEvent,type ReactNode} from "react";
import {canHandOver,filterOptions,handoverOptions,HANDOVER_MS,type HandoverTarget} from "@/lib/task-handover";
import type {Task,TaskAgent,TaskPerson,TaskTeam} from "@/lib/task-contract";
import {Person} from "./task-human";
import "./task-handover.css";
export type HandoverContext={/** Erst mit einer Workforce, die Checkliste, Verlauf und Dateien beim Wechsel behält. */enabled:boolean;people:TaskPerson[];agents:TaskAgent[];teams:TaskTeam[];/** Laufende Fristen je Aufgabe. */pending:Readonly<Record<number,Handover>>;onPick:(t:Task,to:HandoverTarget)=>void;onUndo:(t:Task)=>void};
export type Handover={to:HandoverTarget;/** `wait`: noch rücknehmbar, `send`: n8n speichert und startet. */phase:"wait"|"send"};
const WIDTH=300,GAP=6;
/** Profilbild als Knopf: öffnet die Auswahl direkt an der Karte. Ohne Recht oder während eines Laufs bleibt es ein Bild. */
export function HandoverButton({task,name,busy,ctx,children}:{task:Task;name:string;busy:boolean;ctx:HandoverContext;children:ReactNode}){
 const [open,setOpen]=useState(false),[search,setSearch]=useState(""),[place,setPlace]=useState<CSSProperties>({}),trigger=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null),id=useId();
 // Oberste Ebene des Browsers: Die Auswahl wird von den scrollenden Spalten nicht abgeschnitten; Esc und Klick daneben schließen sie.
 useEffect(()=>{if(!open)return;const el=panel.current,input=el?.querySelector<HTMLElement>("input")??null;
  // Am Handy kein Fokus im Suchfeld: Die Tastatur würde die halbe Auswahl verdecken. Öffnet sie jemand selbst, darf das Verschieben der Seite die Auswahl nicht schließen.
  (window.matchMedia("(hover:hover)").matches?input??el?.querySelector<HTMLElement>("[data-option]:not(:disabled)"):el)?.focus({preventScroll:true});
  const close=(e:Event)=>{if(input&&document.activeElement===input&&!window.matchMedia("(hover:hover)").matches||e.target instanceof Node&&el?.contains(e.target))return;el?.hidePopover();};window.addEventListener("resize",close);document.addEventListener("scroll",close,true);return()=>{window.removeEventListener("resize",close);document.removeEventListener("scroll",close,true);};},[open]);
 if(!ctx.enabled||!canHandOver(task)||ctx.pending[task.id])return <>{children}</>;
 const all=handoverOptions(task,ctx.people,ctx.agents,ctx.teams),count=all.reduce((n,g)=>n+g.options.length,0),groups=filterOptions(all,search);
 const show=()=>{const r=trigger.current!.getBoundingClientRect(),below=window.innerHeight-r.bottom-GAP*2,above=r.top-GAP*2,down=below>=Math.min(360,above);
  setSearch("");setPlace({left:Math.max(GAP,Math.min(r.left,window.innerWidth-WIDTH-GAP)),width:Math.min(WIDTH,window.innerWidth-GAP*2),maxHeight:Math.min(440,down?below:above),...(down?{top:r.bottom+GAP}:{bottom:window.innerHeight-r.top+GAP})});panel.current?.showPopover();};
 const options=()=>[...panel.current?.querySelectorAll<HTMLButtonElement>("[data-option]:not(:disabled)")??[]];
 const keys=(e:KeyboardEvent)=>{const list=options(),at=list.indexOf(document.activeElement as HTMLButtonElement);
  if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();list[(at+(e.key==="ArrowDown"?1:at<0?0:-1)+list.length)%list.length]?.focus();}
  else if(e.key==="Enter"&&at<0){e.preventDefault();if(search.trim())list[0]?.click();}};
 const files=task.work?.fileCount??0;
 return <span className="task-handover"><button ref={trigger} type="button" className="task-handover-trigger" disabled={busy} aria-haspopup="dialog" aria-expanded={open} aria-controls={id} aria-label={"Zuständig: "+name+". Aufgabe zuweisen"} title="Aufgabe zuweisen" onClick={show}>{children}</button>
  <div ref={panel} id={id} popover="auto" tabIndex={-1} role="dialog" aria-label={"Wer übernimmt „"+task.title+"“?"} className="task-handover-panel" style={place} onKeyDown={keys} onToggle={e=>setOpen(e.newState==="open")} draggable onDragStart={e=>{/* Auswahl liegt in einer ziehbaren Karte. */e.preventDefault();e.stopPropagation();}}>
   {open&&<><strong className="task-handover-title">Wer übernimmt?</strong>
   {count>6&&<input type="search" aria-label="Name oder Aufgabe suchen" placeholder="Name oder Funktion …" value={search} onChange={e=>setSearch(e.target.value)}/>}
   <div className="task-handover-scroll">{groups.map(g=><div key={g.label} role="group" aria-label={g.label}><small>{g.label}</small>{g.options.map(o=><button type="button" key={o.type+o.id} data-option disabled={o.current||!!o.disabled} title={o.disabled} aria-current={o.current||undefined} onClick={()=>{panel.current?.hidePopover();ctx.onPick(task,{type:o.type,id:o.id,name:o.name});}}><Person name={o.name} image={o.image} symbol={o.type==="human"?undefined:o.type==="team"?"✦":""}/><span><b>{o.name}</b><i>{o.detail}</i></span>{o.current&&<em aria-label="Aktuell zuständig">✓</em>}</button>)}</div>)}
    {!groups.length&&<p>Niemand gefunden.</p>}</div>
   <p className="task-handover-hint">{task.schedule?"KI-Mitarbeiter und Teams starten nach Zeitplan.":"KI-Mitarbeiter und Teams starten nach "+HANDOVER_MS/1000+" Sekunden."}{files>0?" Angehängte Dateien lesen sie nicht.":""}</p></>}
  </div></span>;
}
/** Frist an der Karte: Balken, bis die Aufgabe startet, und der Weg zurück. */
export function HandoverNote({task,ctx}:{task:Task;ctx:HandoverContext}){
 const h=ctx.pending[task.id];if(!h)return null;
 return <div className="task-handover-note" data-phase={h.phase}><span className="task-handover-bar" aria-hidden="true"><i style={{animationDuration:HANDOVER_MS+"ms"}}/></span><div><span>{h.phase==="wait"?"Startet gleich":h.to.type==="human"?"Wird zugewiesen …":"Wird übergeben …"}</span>{h.phase==="wait"&&<button type="button" className="secondary" onClick={()=>ctx.onUndo(task)}>Rückgängig</button>}</div></div>;
}
