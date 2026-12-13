"use client";
import {useCallback,useEffect,useRef,useState,type KeyboardEvent} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {UserAvatar} from "@/components/user-avatar";
import {INBOX_EVENT} from "@/lib/approval-policy";
import {DIRECT_MAX_LENGTH,DIRECT_POLL_MS} from "@/lib/direct-policy";
import {portalRoleLabel,type PortalPersonRole} from "@/lib/team-people-policy";
import "./direct-messages.css";

type Thread={otherId:string;otherName:string;otherImage:string|null;otherRole:PortalPersonRole;last:string;lastFromMe:boolean;lastAt:string;unread:number};
type Person={id:string;name:string;image:string|null;role:PortalPersonRole;teams:string[]};
type Message={id:string;fromMe:boolean;content:string;createdAt:string;state?:"sending"|"failed"};
export const directHref=(personId:string)=>"/dashboard/chat?"+new URLSearchParams({dm:personId});
const time=new Intl.DateTimeFormat("de-DE",{hour:"2-digit",minute:"2-digit"}),day=new Intl.DateTimeFormat("de-DE",{dateStyle:"long"});
/** Höchstens so lange fragt ein offenes Gespräch ohne neue Nachricht nach; danach auf Klick weiter. */
const POLL_IDLE_LIMIT=30*60*1000;

/** Direktnachrichten in der Chat-Seitenleiste: Gespräche mit Menschen und „＋ Nachricht“ mit Suche. */
export function DirectThreadList({activeId}:{activeId?:string}){
  const [threads,setThreads]=useState<Thread[]|null>(null),[people,setPeople]=useState<Person[]|null>(null),[picking,setPicking]=useState(false),[query,setQuery]=useState("");
  const load=useCallback(async()=>{try{const r=await fetch("/api/direct?view=threads",{cache:"no-store"});const v=await r.json();if(r.ok&&v.version===1)setThreads(v.threads);}catch{/* optional */}},[]);
  useEffect(()=>{void load();const again=()=>{if(document.visibilityState==="visible")void load();};window.addEventListener("focus",again);document.addEventListener("visibilitychange",again);window.addEventListener(INBOX_EVENT,again);
    return()=>{window.removeEventListener("focus",again);document.removeEventListener("visibilitychange",again);window.removeEventListener(INBOX_EVENT,again);};},[load]);
  useEffect(()=>{fetch("/api/direct?view=people",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(v=>setPeople(v?.version===1?v.people:[])).catch(()=>setPeople([]));},[]);
  if(!threads?.length&&!people?.length)return null;
  const needle=query.trim().toLowerCase(),hits=(people??[]).filter(p=>(p.name+" "+p.teams.join(" ")).toLowerCase().includes(needle)).slice(0,8);
  return <section className="dm-list" aria-label="Direktnachrichten">
    <div className="chat-sidebar-heading"><span>Direktnachrichten</span>{!!people?.length&&<button type="button" className="dm-new" aria-expanded={picking} onClick={()=>{setPicking(v=>!v);setQuery("");}}>{picking?"Schließen":"＋ Nachricht"}</button>}</div>
    {picking&&<div className="dm-picker"><input type="search" autoFocus aria-label="Menschen suchen" placeholder="Name oder Team suchen …" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==="Escape")setPicking(false);}}/>
      {hits.map(p=><Link key={p.id} className="dm-row" href={directHref(p.id)} onClick={()=>setPicking(false)}><UserAvatar userId={p.id} name={p.name} image={p.image} size={28}/><span><strong>{p.name}</strong><small>{portalRoleLabel(p.role)}{p.teams.length?" · "+p.teams.join(", "):""}</small></span></Link>)}
      {!hits.length&&<p className="muted">Keine Treffer.</p>}</div>}
    {threads?.map(t=><Link key={t.otherId} className={"dm-row"+(t.otherId===activeId?" active":"")} aria-current={t.otherId===activeId?"page":undefined} href={directHref(t.otherId)}>
      <UserAvatar userId={t.otherId} name={t.otherName} image={t.otherImage} size={30}/>
      <span><strong>{t.otherName}</strong><small>{t.lastFromMe?"Du: ":""}{t.last}</small></span>
      {t.unread>0&&t.otherId!==activeId&&<b className="dm-unread" aria-label={t.unread+" ungelesen"}>{t.unread}</b>}
    </Link>)}
  </section>;
}

/** Gespräch mit einem Menschen. Privat: KI-Mitarbeiter, Company Brain und Gedächtnis lesen nicht mit. */
export function DirectChat({personId}:{personId:string}){
  const router=useRouter();
  const [person,setPerson]=useState<Person|null>(null),[messages,setMessages]=useState<Message[]>([]),[otherReadAt,setOtherReadAt]=useState<string|null>(null),[canSend,setCanSend]=useState(false);
  const [error,setError]=useState(""),[text,setText]=useState(""),[paused,setPaused]=useState(false);
  const lastActivity=useRef(Date.now()),endRef=useRef<HTMLDivElement>(null),confirmed=useRef<string|null>(null);
  const markRead=useCallback(()=>{void fetch("/api/direct",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"read",to:personId})}).then(()=>window.dispatchEvent(new Event(INBOX_EVENT))).catch(()=>undefined);},[personId]);
  const fetchNew=useCallback(async(initial:boolean)=>{
    const after=initial?null:confirmed.current;
    const r=await fetch("/api/direct?"+new URLSearchParams({with:personId,...(after?{after}:{})}),{cache:"no-store"});
    const v=await r.json().catch(()=>null);
    if(!r.ok||v?.version!==1)throw Error(v?.error||"Gespräch nicht verfügbar.");
    setPerson(v.person);setCanSend(v.canSend===true);setOtherReadAt(v.otherReadAt);
    const fresh:Message[]=v.messages;
    // Serverstand ersetzt eigene, noch unbestätigte Nachrichten derselben ID; nichts wird doppelt angezeigt.
    if(fresh.length){confirmed.current=fresh[fresh.length-1].createdAt;setMessages(old=>{const all=new Map(old.map(m=>[m.id,m]));for(const f of fresh)all.set(f.id,f);return [...all.values()].sort((a,b)=>a.createdAt.localeCompare(b.createdAt));});}
    if(fresh.some(m=>!m.fromMe)){lastActivity.current=Date.now();markRead();}
  },[personId,markRead]);
  useEffect(()=>{setMessages([]);confirmed.current=null;setError("");fetchNew(true).catch(e=>setError(e instanceof Error?e.message:"Gespräch nicht verfügbar."));},[fetchNew]);
  useEffect(()=>{
    if(paused||error)return;
    const timer=window.setInterval(()=>{
      if(document.visibilityState!=="visible")return;
      if(Date.now()-lastActivity.current>POLL_IDLE_LIMIT){setPaused(true);return;}
      void fetchNew(false).catch(()=>undefined);
    },DIRECT_POLL_MS);
    return()=>window.clearInterval(timer);
  },[fetchNew,paused,error]);
  useEffect(()=>{endRef.current?.scrollIntoView({block:"end"});},[messages.length]);
  async function deliver(m:Message){
    setMessages(old=>old.map(x=>x.id===m.id?{...x,state:"sending"}:x));
    try{
      const r=await fetch("/api/direct",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"send",to:personId,id:m.id,content:m.content})});
      const v=await r.json().catch(()=>null);
      if(!r.ok||v?.version!==1)throw Error(v?.error||"Senden nicht bestätigt.");
      setMessages(old=>old.map(x=>x.id===m.id?v.message:x).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)));
      lastActivity.current=Date.now();setPaused(false);
    }catch(e){setMessages(old=>old.map(x=>x.id===m.id?{...x,state:"failed"}:x));setError(e instanceof Error?e.message:"Senden nicht bestätigt.");}
  }
  function send(){
    const content=text.trim();if(!content||!canSend)return;
    const m:Message={id:crypto.randomUUID(),fromMe:true,content,createdAt:new Date().toISOString(),state:"sending"};
    setText("");setError("");setMessages(old=>[...old,m]);void deliver(m);
  }
  function onKey(e:KeyboardEvent<HTMLTextAreaElement>){if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send();}}
  async function hide(){await fetch("/api/direct",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"hide",to:personId})}).catch(()=>undefined);window.dispatchEvent(new Event(INBOX_EVENT));router.push("/dashboard/chat");}
  const lastMine=[...messages].reverse().find(m=>m.fromMe&&!m.state);
  let lastDay="";
  return <section className="dm-chat" aria-label={person?"Direktnachricht mit "+person.name:"Direktnachricht"}>
    <header className="dm-head">
      {person?<UserAvatar userId={person.id} name={person.name} image={person.image} size={40}/>:<span className="dm-head-placeholder"/>}
      <div><strong>{person?.name??"Direktnachricht"}</strong><small>Mensch{person?" · "+portalRoleLabel(person.role):""}{person?.teams.length?" · "+person.teams.join(", "):""}</small></div>
      {person&&<Link href={"/dashboard/teams?"+new URLSearchParams({view:"people",person:person.id})}>Personalakte ↗</Link>}
      {person&&messages.length>0&&<button type="button" className="dm-hide" onClick={()=>void hide()} title="Gespräch aus deiner Liste entfernen; bei einer neuen Nachricht erscheint es wieder">Ausblenden</button>}
    </header>
    <p className="dm-privacy">Direktnachrichten sind privat: KI-Mitarbeiter, Company Brain und Gedächtnis lesen sie nicht.</p>
    <div className="dm-messages" aria-live="polite">
      {!messages.length&&!error&&person&&<p className="muted dm-empty">Noch keine Nachrichten. Schreib {person.name} die erste.</p>}
      {messages.map(m=>{const d=day.format(new Date(m.createdAt)),show=d!==lastDay;lastDay=d;return <div key={m.id} className="dm-item">
        {show&&<div className="dm-day">{d}</div>}
        <div className={"dm-bubble "+(m.fromMe?"mine":"theirs")+(m.state?" "+m.state:"")}><p>{m.content}</p>
          <small>{time.format(new Date(m.createdAt))}{m.state==="sending"?" · wird gesendet …":m.state==="failed"?" · nicht bestätigt":m===lastMine&&otherReadAt&&otherReadAt>=m.createdAt?" · Gelesen":""}</small>
          {m.state==="failed"&&<button type="button" className="secondary" onClick={()=>void deliver(m)}>Erneut senden</button>}</div>
      </div>;})}
      <div ref={endRef}/>
    </div>
    {error&&<p className="error" role="alert">{error}</p>}
    {paused&&<p className="muted dm-paused">Aktualisierung pausiert. <button type="button" className="secondary" onClick={()=>{lastActivity.current=Date.now();setPaused(false);void fetchNew(false).catch(()=>undefined);}}>Weiter aktualisieren</button></p>}
    {person&&(canSend?<form className="dm-compose" onSubmit={e=>{e.preventDefault();send();}}>
      <textarea rows={2} aria-label={"Nachricht an "+person.name} placeholder={"Nachricht an "+person.name+" …"} maxLength={DIRECT_MAX_LENGTH} value={text} onChange={e=>setText(e.target.value)} onKeyDown={onKey}/>
      <button type="submit" className="xf-primary" disabled={!text.trim()}>Senden</button>
    </form>:<p className="muted dm-readonly">Du kannst {person.name} keine Nachricht senden, weil ihr kein gemeinsames Team habt.</p>)}
  </section>;
}
