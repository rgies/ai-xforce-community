"use client";
import {useEffect,useMemo,useRef,useState,type CSSProperties,type KeyboardEvent} from "react";
import {applyProposal,assignByAi,changedText,DRAFT_MAX,DRAFT_MIN,dueChoices,filledText,handKeys,restoreFields,sameField,toProposal,WISH_MAX,type AiKey,type Assignee,type DraftAnswer} from "@/lib/task-draft";
import {browserZone} from "@/lib/task-edit";
import type {TaskDraft} from "@/lib/task-contract";
import {useVoiceRecorder} from "./use-voice-recorder";
import {Person} from "./task-human";
import type {TaskContext} from "./task-fields";
import "./task-ai.css";
type Mode="write"|"busy"|"done";
type Filled={marks:AiKey[];/** Von der KI eingetragener Stand; weicht ein Feld davon ab, hat es der Mensch geändert. */values:TaskDraft};
type Undo={keys:AiKey[];before:TaskDraft;after:TaskDraft;marks:AiKey[];values:TaskDraft};
class DraftError extends Error{constructor(message:string,readonly limited:boolean){super(message);}}
async function ask(body:object,signal:AbortSignal):Promise<DraftAnswer>{
 let r:Response;try{r=await fetch("/api/workforce/task-draft",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",signal});}catch(e){if(signal.aborted)throw e;throw new DraftError("Keine Verbindung zum Portal. Dein Text bleibt stehen.",false);}
 const d=await r.json().catch(()=>null);if(!r.ok)throw new DraftError(typeof d?.error==="string"?d.error:"Die KI ist gerade nicht erreichbar. Dein Text bleibt stehen.",d?.limited===true);return d as DraftAnswer;
}
/** KI-Entwurf im Fenster „Neue Aufgabe“ (Entscheidung 2026-12-25): füllt dieselben Felder wie von Hand, legt nichts an und startet nichts. */
export function useTaskAi({on,draft,ctx,onDraft}:{on:boolean;draft:TaskDraft|null;ctx:TaskContext;onDraft:(d:TaskDraft)=>void}){
 const [mode,setMode]=useState<Mode>("write"),[text,setText]=useState(""),[wish,setWish]=useState(""),[error,setError]=useState(""),[limited,setLimited]=useState(false),[says,setSays]=useState(""),[late,setLate]=useState(false),[filled,setFilled]=useState<Filled|null>(null),[reason,setReason]=useState<{text:string;to:Assignee;others:Assignee[]}|null>(null),[question,setQuestion]=useState(false),[undo,setUndo]=useState<Undo|null>(null),[only,setOnly]=useState<"all"|"wish">("all"),[round,setRound]=useState(0),[flash,setFlash]=useState<AiKey[]>([]);
 /** Leerer Entwurf beim Öffnen. Ein Tag aus dem Kalender gehört dazu: Er bleibt, bis die Beschreibung selbst einen Zeitpunkt nennt. */const blank=useRef(draft),now=useRef(draft),job=useRef<AbortController|null>(null);
 useEffect(()=>{now.current=draft;},[draft]);useEffect(()=>()=>job.current?.abort(),[]);
 useEffect(()=>{if(mode!=="busy")return;setLate(false);const t=window.setTimeout(()=>setLate(true),1800);return()=>window.clearTimeout(t);},[mode]);
 const marks=useMemo(()=>filled&&draft?filled.marks.filter(k=>sameField(draft,filled.values,k)):[],[filled,draft]);
 const put=(d:TaskDraft)=>{now.current=d;onDraft(d);};
 const run=async(body:()=>object,then:(a:DraftAnswer)=>void,back:Mode)=>{
  job.current?.abort();const c=new AbortController();job.current=c;setMode("busy");setError("");setLimited(false);setUndo(null);
  try{const a=await ask(body(),c.signal);if(c.signal.aborted)return;then(a);setRound(n=>n+1);setMode("done");}
  catch(e){if(c.signal.aborted)return;setError(e instanceof DraftError?e.message:"Der Entwurf kam nicht an. Bitte erneut versuchen.");setLimited(e instanceof DraftError&&e.limited);setMode(back);}
 };
 const base=()=>({timeZone:browserZone(),tags:ctx.knownTags.slice(0,60)}),apply=(a:DraftAnswer,d:TaskDraft,skip:AiKey[],whole:boolean)=>applyProposal(d,a.draft,{teams:ctx.teams,automation:ctx.automation,extended:ctx.extended,checklists:ctx.checklists,timeZone:browserZone(),skip,whole});
 const fill=(raw=text)=>{
  const description=raw.trim().slice(0,DRAFT_MAX);if(!draft||!blank.current||limited)return;
  if(description.length<DRAFT_MIN){setError("Ein paar Worte mehr, dann kann die KI etwas daraus machen.");return;}
  setText(description);setOnly("all");setSays("");setReason(null);setQuestion(false);
  const old=filled;
  void run(()=>({...base(),description,kept:toProposal(now.current!,handKeys(now.current!,blank.current!,old?.values??null,old?.marks??[]))}),a=>{
   // Was seit dem Absenden von Hand dazukam, gilt ebenfalls. Reste eines früheren Entwurfs räumt der neue weg.
   const current=now.current!,hand=handKeys(current,blank.current!,old?.values??null,old?.marks??[]),clean=restoreFields(current,blank.current!,(old?.marks??[]).filter(k=>!hand.includes(k))),{draft:next}=apply(a,clean,hand,true);
   const fresh=handKeys(next,blank.current!,null,[]).filter(k=>!hand.includes(k));
   put(next);setFilled({marks:fresh,values:next});setFlash(fresh);setSays(filledText(next,a,hand,fresh));
   const to=a.draft.assignee;setReason(to&&!a.named&&a.reason&&fresh.includes("who")?{text:a.reason,to,others:a.alternatives}:null);setQuestion(a.askDue&&!next.dueAt&&!next.schedule&&!hand.includes("due"));
  },"write");
 };
 const adjust=(raw=wish)=>{
  const revision=raw.trim().slice(0,WISH_MAX);if(!draft||!revision)return;setOnly("wish");
  // Der Wunsch kommt ausdrücklich vom Menschen und darf deshalb auch eigene Eingaben ändern; „Rückgängig“ nimmt genau das zurück.
  void run(()=>({...base(),description:text,kept:{},previous:toProposal(now.current!),revision}),a=>{
   const before=now.current!,{draft:next,keys}=apply(a,before,[],false),old=filled??{marks:[],values:before};
   put(next);setWish("");setFlash(keys);setSays(changedText(keys));setUndo(keys.length?{keys,before,after:next,marks:old.marks,values:old.values}:null);
   setFilled({marks:[...new Set([...old.marks.filter(k=>sameField(before,old.values,k)),...keys])],values:next});if(keys.includes("who"))setReason(null);if(next.dueAt||next.schedule)setQuestion(false);
  },"done");
 };
 const back=()=>{if(!undo||!draft)return;const keys=undo.keys.filter(k=>sameField(draft,undo.after,k));put(restoreFields(draft,undo.before,keys));setFilled({marks:undo.marks,values:undo.values});setUndo(null);setSays("Zurückgenommen.");};
 const assign=(to:Assignee,name:string)=>{if(!draft)return;put(assignByAi(draft,to,{teams:ctx.teams,automation:ctx.automation,skip:filled&&!sameField(draft,filled.values,"review")?["review"]:[]}));setReason(null);setSays("Zuständig "+(name?"ist jetzt "+name:"bist jetzt du")+".");setUndo(null);};
 const stop=()=>{job.current?.abort();setMode(only==="wish"?"done":"write");};
 const edit=()=>{setMode("write");setError("");setQuestion(false);setUndo(null);};
 const chosen=reason&&draft&&draft.assigneeType===reason.to.type&&draft.assigneeId===reason.to.id?reason:null;
 return {on,mode,text,setText:(v:string)=>{setText(v);setError("");},wish,setWish:(v:string)=>{setWish(v);setError("");},error,setError,limited,says,late,reason:chosen,question:question&&!!draft&&!draft.dueAt&&!draft.schedule,undo,fill,adjust,back,assign,stop,edit,marks,adjusting:only==="wish",
  /** Reihenfolge, in der die eben ausgefüllten Felder aufleuchten. Der Wechsel von a zu b startet die Bewegung neu, ohne Felder neu aufzubauen. */flash:(k:AiKey)=>flash.includes(k)&&marks.includes(k)?{"data-ai-new":round%2?"a":"b",style:{"--ai-step":flash.indexOf(k)} as CSSProperties}:{},
  due:(dueAt:string|null)=>{if(draft)put({...draft,dueAt});setQuestion(false);},busy:mode==="busy",/** Etwas, das beim Schließen verloren ginge. */dirty:!!text.trim()||mode==="busy",
  /** Platzhalter nur dort, wo die KI gleich schreibt. */waits:(k:AiKey)=>mode==="busy"&&only==="all"&&!!draft&&!!blank.current&&!["prio","review"].includes(k)&&!handKeys(draft,blank.current,filled?.values??null,filled?.marks??[]).includes(k)};
}
export type TaskAi=ReturnType<typeof useTaskAi>;
/** Zeichen an jedem Feld, das unverändert von der KI stammt. */
export function AiMark(){return <svg className="tw-ai-mark" role="img" aria-label="Von der KI ausgefüllt" viewBox="0 0 12 12"><title>Von der KI ausgefüllt. Sobald du es änderst, gehört es dir.</title><path d="M6 .8c0 3.4 1.800 5.200 5.200 5.200C7.800 6 6 7.800 6 11.200 6 7.800 4.200 6 .8 6 4.200 6 6 4.200 6 .8Z" fill="currentColor"/></svg>;}
const Glyph=()=><svg aria-hidden="true" width="18" height="18" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d="M13 4.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2V15"/><path d="M8.5 11.5v9M13.5 11.5l-5 4.5 5 4.5M17.5 12.5v8" strokeWidth="1.85"/><path d="M20 2.5c0 3.8 1.7 5.5 5.5 5.5-3.8 0-5.5 1.7-5.5 5.5C20 9.7 18.300 8 14.500 8 18.300 8 20 6.300 20 2.500Z" fill="currentColor" fillOpacity=".14"/></svg>;
const Line=({d}:{d:string})=><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d}/></svg>;
const MIC="M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3ZM5 11a7 7 0 0 0 14 0M12 18v3",BARS=48;
/** Vorschlag der KI mit Begründung; ein Klick wechselt zur Alternative. */
export function AiReason({ai,ctx,nameOf,imageOf}:{ai:TaskAi;ctx:TaskContext;nameOf:(d:{assigneeType:Assignee["type"];assigneeId:string})=>string;imageOf:(d:{assigneeType:Assignee["type"];assigneeId:string})=>string|null|undefined}){
 const r=ai.reason,me=ctx.people.find(p=>p.self);if(!r||ai.mode!=="done")return null;
 const others=[...r.others.slice(0,me&&r.to.id!==me.id?1:2),...(me&&r.to.id!==me.id?[{type:"human" as const,id:me.id}]:[])],of=(a:Assignee)=>({assigneeType:a.type,assigneeId:a.id});
 return <div className="tw-ai-reason"><span>Vorschlag: {nameOf(of(r.to))}. {r.text}</span>{others.map(a=>{const mine=a.id===me?.id,name=nameOf(of(a));return <button type="button" key={a.type+a.id} title={"Zuständig ändern: "+name+(a.type==="human"?"":", du nimmst das Ergebnis ab")} onClick={()=>ai.assign(a,mine?"":name)}><Person size="sm" name={name} image={imageOf(of(a))} symbol={a.type==="human"?undefined:a.type==="team"?"✦":""}/>{mine?"Ich":name}</button>;})}</div>;
}
export function TaskAiCard({ai}:{ai:TaskAi}){
 const field=useRef<HTMLTextAreaElement>(null),wave=useRef<HTMLSpanElement>(null),levels=useRef<number[]>([]),{mode,text,wish,busy}=ai;
 const voice=useVoiceRecorder({onText:t=>mode==="done"?(ai.setWish(t),ai.adjust(t)):(()=>{const all=[text.trim(),t].filter(Boolean).join(" ");ai.setText(all);ai.fill(all);})(),onError:m=>ai.setError(m),
  // Direkt ins DOM: 15 Werte je Sekunde sollen das Fenster nicht neu zeichnen.
  onLevel:v=>{if(v===null){levels.current=[];return;}levels.current=[...levels.current,v].slice(-BARS);const bars=wave.current?.children;if(!bars)return;wave.current!.dataset.live="";for(let i=0;i<bars.length;i++)(bars[i] as HTMLElement).style.height=Math.round(3+29*(levels.current[levels.current.length-bars.length+i]??0))+"px";}});
 useEffect(()=>{const el=field.current;if(el?.offsetParent){el.style.height="auto";el.style.height=Math.min(el.scrollHeight+2,200)+"px";}},[text,mode]);
 const wishField=useRef<HTMLInputElement>(null),last=useRef(mode);
 // Der Wechsel der Ansicht entfernt das fokussierte Element. Wer inzwischen woanders schreibt, bleibt dort; am Handy geht keine Tastatur auf.
 useEffect(()=>{if(last.current===mode)return;last.current=mode;const at=document.activeElement;if(mode==="busy"||at&&at!==document.body&&!(at instanceof HTMLDialogElement)||!window.matchMedia("(hover:hover)").matches)return;(mode==="done"?wishField.current:field.current)?.focus({preventScroll:true});},[mode]);
 const recording=voice.phase==="recording",turning=voice.phase==="transcribing"||voice.phase==="starting",keys=(go:()=>void)=>(e:KeyboardEvent)=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();go();}};
 const escape=(e:KeyboardEvent)=>{if(e.key!=="Escape"||!recording&&!busy)return;e.preventDefault();e.stopPropagation();if(recording)voice.stop(true);else ai.stop();};
 const mic=(label:string,tip:string)=>voice.supported&&<button type="button" className="tw-ai-icon" aria-label={label} title={tip} disabled={busy||ai.limited} onClick={()=>void voice.start()}><Line d={MIC}/></button>;
 const failed=ai.error&&<p className="tw-ai-error" role="alert">{ai.error}{voice.retry&&<> <button type="button" className="tw-link" onClick={()=>void voice.upload(voice.retry!)}>Aufnahme erneut umwandeln</button></>}</p>;
 if(recording||turning)return <section className="tw-ai" aria-label="Mit KI ausfüllen" onKeyDown={escape}><div className="tw-ai-record" role="group" aria-label="Sprachaufnahme"><span className="tw-ai-time">{recording?"● "+voice.time:voice.phase==="starting"?"Mikrofon wird geöffnet …":"Wird in Text umgewandelt …"}</span>{recording?<><span ref={wave} className="tw-ai-wave" aria-hidden="true">{Array.from({length:BARS},(_,i)=><i key={i} style={{animationDelay:(i%9)*-.13+"s"}}/>)}</span><button type="button" className="tw-ai-icon" aria-label="Aufnahme verwerfen" title="Aufnahme verwerfen (Esc)" onClick={()=>voice.stop(true)}><Line d="M6 6l12 12M18 6L6 18"/></button><button type="button" autoFocus className="tw-ai-icon" data-main aria-label="Fertig gesprochen" title={mode==="done"?"Aufnahme beenden und Entwurf anpassen":"Aufnahme beenden und Felder ausfüllen"} onClick={()=>voice.stop()}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"><rect x="5" y="5" width="14" height="14" rx="2.5" fill="currentColor"/></svg></button></>:<span className="tw-ai-ring" aria-hidden="true"/>}</div></section>;
 return <section className="tw-ai" aria-label="Mit KI ausfüllen" onKeyDown={escape}>
  {mode==="write"?<><textarea ref={field} rows={2} data-ai-text aria-label="Beschreibe, was zu tun ist" maxLength={DRAFT_MAX} value={text} placeholder="Was soll passieren? Schreib oder sprich einfach los." onChange={e=>ai.setText(e.target.value)} onKeyDown={keys(()=>ai.fill())}/>{failed}
    <div className="tw-ai-row"><span>{ai.error?"":"Füllt die Felder unten aus. Angelegt wird erst, wenn du es sagst."}</span>{mic("Sprechen","Sprechen: Aufnahme starten")}<button type="button" className="tw-ai-go" disabled={!text.trim()||ai.limited} title={ai.limited?"Verbrauchslimit erreicht":text.trim()?"Felder mit KI ausfüllen, es wird nichts angelegt":"Erst beschreiben, was passieren soll"} onClick={()=>ai.fill()}><Glyph/>{ai.error&&!ai.limited?"Erneut versuchen":"Ausfüllen"}</button></div></>
  :<><div className="tw-ai-quote" data-open={busy||undefined}><p title={text}>„{text}“</p>{!busy&&<button type="button" className="tw-icon" aria-label="Beschreibung ändern" title="Beschreibung ändern und neu ausfüllen" onClick={ai.edit}><Line d="M4 20h4L19 9a2.800 2.800 0 0 0-4-4L4 16v4Z"/></button>}</div>
   {busy?<div className="tw-ai-row"><span className="tw-ai-ring" aria-hidden="true"/><strong role="status">{ai.adjusting?"Passt den Entwurf an …":ai.late?"Sucht, wer am besten passt …":"Liest deine Beschreibung …"}</strong><button type="button" className="secondary" title={ai.adjusting?"Abbrechen, der Entwurf bleibt wie er ist":"Abbrechen, deine Beschreibung bleibt stehen"} onClick={ai.stop}>Abbrechen</button></div>
   :<>{failed||ai.says&&<div className="tw-ai-says"><span role="status">{ai.says}</span>{ai.undo&&<button type="button" title="Letzte Anpassung der KI zurücknehmen" onClick={ai.back}>Rückgängig</button>}</div>}
    <div className="tw-ai-row"><input ref={wishField} type="text" aria-label="Entwurf anpassen" enterKeyHint="send" maxLength={WISH_MAX} value={wish} placeholder="Anpassen: kürzer, bis Freitag" onChange={e=>ai.setWish(e.target.value)} onKeyDown={keys(()=>ai.adjust())}/>{mic("Anpassung sprechen","Anpassung sprechen: Aufnahme starten")}<button type="button" className="tw-ai-icon" aria-label="Entwurf mit KI anpassen" title={wish.trim()?"Entwurf mit KI anpassen":"Erst schreiben, was anders sein soll"} disabled={!wish.trim()||ai.limited} onClick={()=>ai.adjust()}><Glyph/></button></div>
    {ai.question&&<div className="tw-ai-question" role="group" aria-label="Bis wann brauchst du es?"><strong>Bis wann brauchst du es?</strong>{dueChoices().map(c=><button type="button" key={c.label} title={c.dueAt?"Fällig am "+new Date(c.dueAt).toLocaleDateString("de-DE",{day:"numeric",month:"long"}):"Fälligkeit frei lassen"} onClick={()=>ai.due(c.dueAt)}>{c.label}</button>)}</div>}</>}</>}
 </section>;
}
