"use client";
import {useEffect,useState} from "react";
import {useConfirmAction} from "@/components/confirm-dialog";
import {isPromptKey,type OperationalPrompt,type PromptKey} from "@/lib/prompt-model";
type History=OperationalPrompt & {id:string;status:string;changeNote:string;changedBy:string;createdAt:string};
type State={current:OperationalPrompt;revision:string;scope:string;nextVersion:string;history:History[]};
const statusNames:Record<string,string>={draft:"Entwurf",published:"Veröffentlicht",observed:"Aus n8n übernommen",pending:"Ausstehend",uncertain:"Unbestätigt"};
const promptLabels:Record<PromptKey,string>={master:"Master Prompt","brain.extraction":"Company Brain – Wissensextraktion","brain.ingestion":"Company Brain – Wissensaufnahme","brain.initialData":"Company Brain – Initialdaten"};
export function PromptManager(){
  const [promptKey,setPromptKey]=useState<PromptKey>("master");
  const [available,setAvailable]=useState<PromptKey[]>(["master"]);
  return <PromptEditor key={promptKey} promptKey={promptKey} available={available} onSelect={setPromptKey} onAvailable={setAvailable}/>;
}
function PromptEditor({promptKey,available,onSelect,onAvailable}:{promptKey:PromptKey;available:PromptKey[];onSelect:(key:PromptKey)=>void;onAvailable:(keys:PromptKey[])=>void}){
  const {confirmAction,confirmationDialog}=useConfirmAction();
  const label=promptLabels[promptKey];
  const [data,setData]=useState<State|null>(null);
  const [content,setContent]=useState("");
  const [note,setNote]=useState("");
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [selected,setSelected]=useState("");
  const [compare,setCompare]=useState(false);
  const [stale,setStale]=useState(false);
  async function refresh(preserve=false){
    setBusy(true);setError("");setNotice("");
    try{
      const res=await fetch("/api/workforce/prompts?promptKey="+encodeURIComponent(promptKey),{cache:"no-store"});const value=await res.json();
      if(!res.ok)throw Error(value.error||"Laden fehlgeschlagen.");
      if(value.current.promptKey!==promptKey)throw Error("Prompt-Auswahl stimmt nicht überein.");
      if(Array.isArray(value.current.supportedKeys))onAvailable(value.current.supportedKeys.filter(isPromptKey));
      setData(value);if(!preserve){setContent(value.current.content);setNote("");}setStale(false);
    }catch(e){setError(e instanceof Error?e.message:"Laden fehlgeschlagen.");setStale(true);}
    finally{setBusy(false);}
  }
  useEffect(()=>{void refresh();},[]);
  async function save(action:"draft"|"publish",confirmed=false){
    if(!data||busy||stale)return;
    if(action==="publish"&&!confirmed){confirmAction({title:"Prompt veröffentlichen?",description:<><p className="xf-confirm-subject">{label} · {data.nextVersion}</p><p>{promptKey==="master"?"Die neue Version wirkt bei angebundenen Agenten ab dem nächsten Prompt-Abruf. Bitte prüfe die Auswirkungen auf die gesamte AI-Workforce.":"Die Änderung gilt bei der nächsten Nutzung dieses Company-Brain-Inhalts. Bitte prüfe die Auswirkungen auf die Wissensverarbeitung."}</p></>,confirmLabel:"In n8n veröffentlichen",onConfirm:()=>void save(action,true)});return;}
    setBusy(true);setError("");setNotice("");
    try{
      const res=await fetch("/api/workforce/prompts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,promptKey,scope:data.scope,revision:data.revision,content,note})});const value=await res.json();
      if(!res.ok)throw Error(value.error||"Speichern fehlgeschlagen.");
      if(value.current.promptKey!==promptKey)throw Error("Prompt-Auswahl stimmt nicht überein.");
      setData(value);
      if(action==="publish"){setContent(value.current.content);setNote("");}
      setNotice(action==="publish"?"In n8n veröffentlicht und zurückgelesen.":"Entwurf im Portal gespeichert.");
    }catch(e){setError(e instanceof Error?e.message:"Speichern fehlgeschlagen.");setStale(true);}
    finally{setBusy(false);}
  }
  const chosen=data?.history.find(h=>h.id===selected);
  return <div className="stack">
    {confirmationDialog}
    {available.length>1&&<div className="panel stack"><label htmlFor="prompt-selection">Prompt auswählen</label><select id="prompt-selection" value={promptKey} disabled={busy} onChange={e=>{const key=e.target.value;if(!isPromptKey(key)||!available.includes(key)||key===promptKey)return;if(data&&(content!==data.current.content||note.trim())){confirmAction({title:"Ungespeicherte Editoränderungen verwerfen?",description:"Beim Wechsel des Prompts gehen deine ungespeicherten Editoränderungen verloren.",confirmLabel:"Verwerfen & wechseln",danger:true,onConfirm:()=>onSelect(key)});return;}onSelect(key);}}>{available.map(key=><option key={key} value={key}>{promptLabels[key]}</option>)}</select></div>}
    {error&&<p className="error" role="alert">{error}</p>}{notice&&<p className="success" role="status">{notice}</p>}
    <div className="actions"><button type="button" className="secondary" disabled={busy} onClick={()=>void refresh(true)}>n8n neu laden (Editor behalten)</button><button type="button" className="secondary" disabled={busy} onClick={()=>{if(!data||content===data.current.content){void refresh();return;}confirmAction({title:"Editorinhalt verwerfen?",description:"Der operative Prompt wird geladen und ersetzt den aktuellen Editorinhalt.",confirmLabel:"Verwerfen & laden",danger:true,onConfirm:()=>void refresh()});}}>Operativen Prompt laden</button></div>
    {!data&&<p className="muted">{busy?"Lade Prompt …":"Keine bestätigte Verbindung zur Prompt-API."}</p>}
    {data&&<>
      <div className="panel stack"><div className="eyebrow">OPERATIVE N8N-TABELLE</div><h2>Version {data.current.version}</h2><p className="muted">Nächste Portal-Version: {data.nextVersion} · {content.length.toLocaleString("de-DE")} Zeichen</p>
        {stale&&<p className="error">Vor dem Speichern neu laden und Änderungen vergleichen.</p>}
        <label htmlFor="master-prompt">{label}</label>
        {promptKey==="brain.initialData"&&<p className="muted">Ausgangsdaten für eine ausdrücklich gestartete Initialisierung. Eine Veröffentlichung löscht oder importiert keine bestehenden Wissenseinträge.</p>}
        <textarea id="master-prompt" value={content} onChange={e=>setContent(e.target.value)} disabled={busy} maxLength={100000} rows={23} style={{width:"100%",boxSizing:"border-box",fontFamily:"monospace",resize:"vertical"}}/>
        <label htmlFor="prompt-note">Änderungsbeschreibung (bei Veröffentlichung erforderlich)</label>
        <input id="prompt-note" value={note} onChange={e=>setNote(e.target.value)} maxLength={1000} disabled={busy}/>
        <div className="actions">
          <button type="button" className="secondary" disabled={busy||stale||!content.trim()} onClick={()=>void save("draft")}>Entwurf speichern</button>
          <button type="button" disabled={busy||stale||!content.trim()||!note.trim()} onClick={()=>void save("publish")}>In n8n veröffentlichen</button>
        </div>
      </div>
      <div className="panel stack"><h2>Versionshistorie</h2><p className="muted">Letzte 100 Einträge. Wiederherstellen lädt einen früheren Inhalt in den Editor; die Veröffentlichung erhält eine neue Version.</p>
        <select aria-label="Historische Version" value={selected} onChange={e=>{setSelected(e.target.value);setCompare(false);}}><option value="">Version auswählen …</option>{data.history.map(h=><option key={h.id} value={h.id}>{h.version} · {statusNames[h.status]||h.status} · {new Date(h.createdAt).toLocaleString("de-DE")}</option>)}</select>
        {chosen&&<><p>{chosen.changeNote||"Keine Änderungsbeschreibung"}</p><p className="muted">{chosen.changedBy}</p><div className="actions"><button type="button" className="secondary" onClick={()=>setCompare(v=>!v)}>{compare?"Vergleich schließen":"Mit n8n vergleichen"}</button><button type="button" className="secondary" disabled={busy} onClick={()=>{const restore=()=>{setContent(chosen.content);setNote("Wiederherstellung / Entwurf aus Version "+chosen.version);};if(content!==data.current.content){confirmAction({title:"Editorinhalt ersetzen?",description:"Version "+chosen.version+" wird als Entwurf übernommen. Der aktuelle Editorinhalt geht verloren.",confirmLabel:"Version übernehmen",danger:true,onConfirm:restore});return;}restore();}}>In Editor übernehmen</button></div>
        {compare&&<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(240px,1fr))",gap:12}}>{[["Historie "+chosen.version,chosen.content],["n8n "+data.current.version,data.current.content]].map(([title,text])=><div key={title}><h3>{title}</h3><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:480,overflow:"auto"}}>{text}</pre></div>)}</div>}</>}
      </div>
    </>}
  </div>;
}
