"use client";
import {useEffect,useId,useRef,useState} from "react";
import {parsePluginDocument,type PluginDocument} from "@/lib/plugins";

/** Fenster zum Lesen, z. B. einer Original-E-Mail. Holt den Inhalt erst auf Klick; er bleibt nur in diesem Fenster und ist immer reiner Text. */
export function PluginReader({endpoint,body,onClose}:{endpoint:string;body:object;onClose:()=>void}){
  const ref=useRef<HTMLDialogElement>(null),id=useId();
  const [doc,setDoc]=useState<PluginDocument|null>(null),[error,setError]=useState(""),[attempt,setAttempt]=useState(0);
  useEffect(()=>{const dialog=ref.current;if(!dialog)return;const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;dialog.showModal();return()=>{dialog.close();if(previous?.isConnected)previous.focus();};},[]);
  useEffect(()=>{
    const stop=new AbortController();setError("");setDoc(null);
    void (async()=>{
      try{
        const res=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:stop.signal}),data=await res.json();
        if(!res.ok)throw Error(data.error||"Nicht verfügbar.");
        const d=parsePluginDocument(data.document);if(!d)throw Error("Der Inhalt ist nicht lesbar.");
        setDoc(d);
      }catch(e){if(!stop.signal.aborted)setError(e instanceof Error?e.message:"Nicht verfügbar.");}
    })();
    return()=>stop.abort();
  },[endpoint,body,attempt]);
  return <dialog ref={ref} className="plugin-reader-dialog" aria-labelledby={id} aria-busy={!doc&&!error} onCancel={e=>{e.preventDefault();onClose();}} onClick={e=>{if(e.target===ref.current)onClose();}}>
    <div className="plugin-reader">
      <header><h2 id={id}>{doc?.title??(error?"Nicht verfügbar":"Wird geholt…")}</h2><button type="button" className="secondary small" onClick={onClose}>Schließen</button></header>
      {error?<div className="error" role="alert">{error} <button type="button" className="link-button" onClick={()=>setAttempt(n=>n+1)}>Erneut versuchen</button></div>
        :!doc?<p className="muted" role="status">Das kann einige Sekunden dauern.</p>
        :<>{doc.items.length>0&&<dl>{doc.items.map(i=><div key={i.label}><dt>{i.label}</dt><dd>{i.value}</dd></div>)}</dl>}
          {doc.hint&&<p className="plugin-callout">{doc.hint}</p>}
          <div className="plugin-reader-text">{doc.body||"Kein Text."}</div></>}
    </div>
  </dialog>;
}
