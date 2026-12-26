"use client";
import {useEffect,useRef,useState} from "react";
import {taskLink,textLinks} from "@/lib/task-card";
/** Kopiert den Direktlink einer Aufgabe, im Fensterkopf als Symbol, im Kartenmenü als Eintrag. Der Link gibt keine Rechte: Wer ihn öffnet, sieht nur, was er ohnehin sehen darf. */
export function TaskLinkButton({id,icon=false,onDone}:{id:number;icon?:boolean;/** Menü schließen, sobald die Rückmeldung zu lesen war. */onDone?:()=>void}){
 const [state,setState]=useState<"idle"|"copied"|"failed">("idle"),done=useRef(onDone);
 useEffect(()=>{done.current=onDone;});
 useEffect(()=>{if(state==="idle")return;const timer=window.setTimeout(()=>{setState("idle");if(state==="copied")done.current?.();},state==="copied"?1500:4000);return()=>window.clearTimeout(timer);},[state]);
 const copy=async()=>{try{await navigator.clipboard.writeText(taskLink(id,window.location.origin));setState("copied");}catch{setState("failed");}};
 const text=state==="copied"?"Link kopiert":state==="failed"?"Kopieren nicht möglich":"Link kopieren";
 if(!icon)return <button type="button" onClick={()=>void copy()}><span role="status">{text}</span></button>;
 return <button type="button" className="tw-icon tw-copy" data-state={state} aria-label="Link zur Aufgabe kopieren" title="Link zur Aufgabe kopieren" onClick={()=>void copy()}><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={state==="copied"?"M5 12.500l4.500 4.500L19 7.500":"M10 13.500a4.500 4.500 0 0 0 6.400 0l3-3a4.500 4.500 0 0 0-6.400-6.400l-1.500 1.500M14 10.500a4.500 4.500 0 0 0-6.400 0l-3 3a4.500 4.500 0 0 0 6.400 6.400l1.500-1.500"}/></svg><span role="status">{state==="idle"?"":text}</span></button>;
}
/** Adressen aus einem Aufgabentext zum Anklicken; das Textfeld darüber bleibt reiner Text und direkt bearbeitbar. */
export function TaskTextLinks({text,onTask}:{text:string;onTask:(id:number)=>void}){
 const links=textLinks(text,window.location.origin);
 if(!links.length)return null;
 return <ul className="tw-links" aria-label="Links aus dem Text" onMouseDown={e=>e.preventDefault()/* Feld bleibt bis zum Klick aktiv; sonst verschwindet sein Hinweis, die Links rutschen und der Klick geht daneben. */}>{links.map(x=><li key={x.href}>{x.task?<a href={x.href} title="Aufgabe öffnen" onClick={e=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();onTask(x.task!);}}>{x.label}</a>:<a href={x.href} title={x.href} target="_blank" rel="noopener noreferrer">{x.label}<span aria-hidden="true"> ↗</span></a>}</li>)}</ul>;
}
