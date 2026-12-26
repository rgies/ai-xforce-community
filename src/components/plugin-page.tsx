"use client";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {useCallback,useEffect,useRef,useState} from "react";
import {ConfirmDialog} from "@/components/confirm-dialog";
import {shouldAutoSync} from "@/lib/config-auto-sync";
import {pluginHref,type PluginNavItem} from "@/lib/plugin-access-policy";
import {parsePluginPage,parsePluginTarget,type FormField,type PluginPage,type PluginSection,type PluginTarget,type Tone} from "@/lib/plugins";
import "./plugins.css";

const chip=(tone:Tone|undefined)=>"plugin-chip "+(tone==="ok"?"ok":tone==="warn"?"warn":tone==="error"?"error":"neutral");

function Field({field,value,onChange}:{field:FormField;value:string;onChange:(v:string)=>void}){
  const [fileName,setFileName]=useState("");const [fileError,setFileError]=useState("");
  if(field.type==="select")return <label>{field.label}<select value={value} required={field.required} onChange={e=>onChange(e.target.value)}><option value="">Bitte wählen</option>{field.options?.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>{field.help&&<small>{field.help}</small>}</label>;
  if(field.type==="file")return <label>{field.label}<input type="file" accept={field.accept} required={field.required} onChange={async e=>{
      const f=e.target.files?.[0];setFileError("");setFileName("");onChange("");if(!f)return;
      if(f.size>(field.maxBytes??16384)){setFileError("Datei zu groß.");return;}
      onChange(await f.text());setFileName(f.name);}}/>
    {fileName&&<small>{fileName} ausgewählt · wird nur an n8n übertragen</small>}{fileError&&<small className="error">{fileError}</small>}{field.help&&<small>{field.help}</small>}</label>;
  // Geheimnis (API-Schlüssel): maskiert, ohne Vorbelegung und ohne Autovervollständigung; geht nur an n8n.
  if(field.type==="secret")return <label>{field.label}<input type="password" autoComplete="new-password" spellCheck={false} value={value} placeholder={field.placeholder} required={field.required} onChange={e=>onChange(e.target.value)}/>{field.help&&<small>{field.help}</small>}</label>;
  if(field.type==="textarea")return <label>{field.label}<textarea rows={6} maxLength={4000} value={value} placeholder={field.placeholder} required={field.required} onChange={e=>onChange(e.target.value)}/>{field.help&&<small>{field.help}</small>}</label>;
  return <label>{field.label}<input type={field.type} value={value} placeholder={field.placeholder} required={field.required} onChange={e=>onChange(e.target.value)}/>{field.help&&<small>{field.help}</small>}</label>;
}

function Links({links}:{links:{label:string;url:string}[]}){
  return links.length?<p className="plugin-links">{links.map(l=><a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer">{l.label} ↗</a>)}</p>:null;
}

type Send=(body:object,confirm?:{title:string;label:string;danger:boolean})=>void;
type Href=(target:PluginTarget)=>string|null;
type Of<T extends PluginSection["type"]>=Extract<PluginSection,{type:T}>;

/** Zeilenliste, auf Wunsch mit Suche und Statusfilter im Browser; Zeilen können auf einen Eintrag führen. */
function Rows({section,busy,send,href}:{section:Of<"rows">;busy:boolean;send:Send;href:Href}){
  const [query,setQuery]=useState(""),[status,setStatus]=useState("");
  const states=[...new Set(section.rows.flatMap(r=>r.status?[r.status]:[]))],hasStatus=states.length>0;
  const words=section.search?query.toLocaleLowerCase("de").split(/\s+/).filter(Boolean):[];
  // Ein Status, den es nach einer Aktion nicht mehr gibt, filtert nicht weiter.
  const wanted=section.search&&states.includes(status)?status:"";
  const rows=section.rows.filter(r=>{const all=[...Object.values(r.cells),r.note??"",r.status??""].join(" ").toLocaleLowerCase("de");return (!wanted||r.status===wanted)&&words.every(w=>all.includes(w));});
  return <section className="plugin-section">
    <span className="plugin-block">Liste</span><h2>{section.title}</h2>{section.text&&<p className="muted plugin-text">{section.text}</p>}<Links links={section.links}/>
    {section.search&&section.rows.length>0&&<div className="plugin-search">
      <input type="search" aria-label={section.title+" durchsuchen"} placeholder="Suchen" value={query} onChange={e=>setQuery(e.target.value)}/>
      {states.length>1&&<select aria-label="Status" value={wanted} onChange={e=>setStatus(e.target.value)}><option value="">Alle Status</option>{states.map(x=><option key={x}>{x}</option>)}</select>}
    </div>}
    {rows.length?<div className="plugin-table-wrap"><table className="plugin-table">
      <thead><tr>{section.columns.map(c=><th key={c.key} scope="col">{c.label}</th>)}{hasStatus&&<th scope="col">Status</th>}{section.actions.length>0&&<th scope="col"><span className="sr-only">Aktionen</span></th>}</tr></thead>
      <tbody>{rows.map(r=>{const link=r.open?href(r.open):null;return <tr key={r.id}>{section.columns.map((c,i)=>i===0
          ?<th key={c.key} scope="row" data-label={c.label}>{link?<Link className="plugin-row-link" href={link}>{r.cells[c.key]}</Link>:r.cells[c.key]}{r.note&&<small className="plugin-row-note">{r.note}</small>}</th>
          :<td key={c.key} data-label={c.label}>{r.cells[c.key]}</td>)}
        {hasStatus&&<td data-label="Status">{r.status&&<span className={chip(r.tone)}>{r.status}</span>}</td>}
        {section.actions.length>0&&<td className="plugin-row-actions">{section.actions.map(a=><button key={a.action} type="button" className={a.danger?"secondary danger small":"secondary small"} disabled={busy}
          onClick={()=>send({action:a.action,rowId:r.id},a.danger?{title:a.label+": "+r.cells[section.columns[0].key],label:a.label,danger:true}:undefined)}>{a.label}</button>)}</td>}
      </tr>;})}</tbody></table></div>:<p className="muted">{section.rows.length?"Keine Treffer.":"Noch keine Einträge."}</p>}
  </section>;
}

/** Einträge untereinander, etwa ein Verlauf oder offene Fragen; ein Eintrag kann ein Antwortfeld anbieten. */
function Timeline({section,busy,send,href}:{section:Of<"timeline">;busy:boolean;send:Send;href:Href}){
  const [open,setOpen]=useState(""),[answer,setAnswer]=useState("");
  return <section className="plugin-section plugin-section-wide">
    <span className="plugin-block">Verlauf</span><h2>{section.title}</h2>{section.text&&<p className="muted plugin-text">{section.text}</p>}<Links links={section.links}/>
    {section.entries.length?<ul className="plugin-timeline">{section.entries.map(e=>{const link=e.open?href(e.open):null,reply=e.reply;return <li key={e.id}>
      <div className="plugin-entry">
        <div className="plugin-entry-main"><strong>{e.title}</strong>{e.text&&<p className="plugin-text">{e.text}</p>}
          {(e.date||e.note||link)&&<small>{[e.date,e.note].filter(Boolean).join(" · ")}{link&&<Link href={link}>Öffnen</Link>}</small>}</div>
        {e.status&&<span className={chip(e.tone)}>{e.status}</span>}
        {reply&&open!==e.id&&<button type="button" className="secondary small" disabled={busy} onClick={()=>{setOpen(e.id);setAnswer("");}}>{reply.label}</button>}
      </div>
      {reply&&open===e.id&&<form className="plugin-reply" onSubmit={x=>{x.preventDefault();send({action:reply.action,rowId:e.id,values:{text:answer}});}}>
        <textarea autoFocus rows={3} maxLength={4000} required aria-label={reply.label+": "+e.title} placeholder={reply.placeholder} value={answer} onChange={x=>setAnswer(x.target.value)}/>
        <div className="actions"><button type="submit" disabled={busy||!answer.trim()}>{busy?"Läuft…":"Speichern"}</button><button type="button" className="secondary" disabled={busy} onClick={()=>setOpen("")}>Abbrechen</button></div>
      </form>}
    </li>;})}</ul>:<p className="muted">Noch keine Einträge.</p>}
  </section>;
}

function Section({section,busy,send,href}:{section:PluginSection;busy:boolean;send:Send;href:Href}){
  const [values,setValues]=useState<Record<string,string>>(()=>section.type==="form"?Object.fromEntries(section.fields.filter(f=>f.default!==undefined).map(f=>[f.name,f.default!])):{});
  const [copied,setCopied]=useState(""),[expanded,setExpanded]=useState(false);
  if(section.type==="status")return <section className="plugin-section">
    <span className="plugin-block">Status</span><h2>{section.title}</h2>{section.text&&<p className="muted plugin-text">{section.text}</p>}<Links links={section.links}/>
    <dl className="plugin-status">{section.items.map(i=><div key={i.label}><dt>{i.label}</dt><dd>
      {i.tone?<span className={chip(i.tone)}>{i.value}</span>:i.copy?<code>{i.value}</code>:i.value}
      {i.copy&&<button type="button" className="secondary small" onClick={()=>{void navigator.clipboard?.writeText(i.value);setCopied(i.label);}}>{copied===i.label?"Kopiert":"Kopieren"}</button>}
    </dd></div>)}</dl>
  </section>;
  if(section.type==="unsupported")return <section className="plugin-section">
    <h2>{section.title}</h2><p className="plugin-note warn">Dieser Bereich braucht eine neuere AI-XForce-Version. Bitte das Portal aktualisieren.</p><Links links={section.links}/>
  </section>;
  if(section.type==="text")return <section className="plugin-section plugin-section-wide">
    <span className="plugin-block">Text</span><h2>{section.title}</h2>{section.text&&<p className="muted plugin-text">{section.text}</p>}<Links links={section.links}/>
    {section.monospace?<pre className="plugin-pre">{section.body}</pre>:<p className="plugin-text">{section.body}</p>}
  </section>;
  if(section.type==="timeline")return <Timeline section={section} busy={busy} send={send} href={href}/>;
  if(section.type==="rows")return <Rows section={section} busy={busy} send={send} href={href}/>;
  if(section.collapsed&&!expanded)return <div className="plugin-collapsed"><button type="button" className="secondary" disabled={busy} onClick={()=>setExpanded(true)}>{section.title}</button></div>;
  return <form className="plugin-section" onSubmit={e=>{e.preventDefault();send({action:section.submit.action,values});}}>
    <span className="plugin-block">Formular</span><h2>{section.title}</h2>{section.text&&<p className="muted plugin-text">{section.text}</p>}<Links links={section.links}/>
    <div className="plugin-fields">{section.fields.map(f=><Field key={f.name} field={f} value={values[f.name]??""} onChange={v=>setValues(x=>({...x,[f.name]:v}))}/>)}</div>
    <div className="actions"><button type="submit" disabled={busy}>{busy?"Läuft…":section.submit.label}</button>{section.collapsed&&<button type="button" className="secondary" disabled={busy} onClick={()=>setExpanded(false)}>Abbrechen</button>}</div>
  </form>;
}

/** Laden, automatisches Auffrischen und Aktionen einer Plugin-Seite; `onOpen` folgt einem Sprung, den das Plugin nach einer Aktion vorgibt. */
function usePluginPage(endpoint:string,onOpen?:(target:PluginTarget)=>void){
  const [page,setPage]=useState<PluginPage|null>(null);
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
  const [error,setError]=useState(""),[message,setMessage]=useState("");
  const [round,setRound]=useState(0);
  const [confirm,setConfirm]=useState<{body:object;title:string;label:string;danger:boolean}|null>(null);
  const lastAttempt=useRef(0),sequence=useRef(0),blocked=useRef(true);
  blocked.current=loading||busy||!!confirm;
  const load=useCallback(async()=>{
    const seq=++sequence.current;lastAttempt.current=Date.now();setLoading(true);setError("");
    try{
      const res=await fetch(endpoint,{cache:"no-store"}),body=await res.json();
      if(!res.ok)throw Error(body.error||"Plugin-Seite nicht verfügbar.");
      const p=parsePluginPage(body.page);if(!p)throw Error("Ungültige Plugin-Seite.");
      if(seq===sequence.current)setPage(p);
    }catch(e){if(seq===sequence.current)setError(e instanceof Error?e.message:"Plugin-Seite nicht verfügbar.");}
    finally{if(seq===sequence.current)setLoading(false);}
  },[endpoint]);
  useEffect(()=>{void load();const onVisible=()=>{if(shouldAutoSync({now:Date.now(),lastAttempt:lastAttempt.current,visible:document.visibilityState==="visible",blocked:blocked.current}))void load();};
    document.addEventListener("visibilitychange",onVisible);return()=>{++sequence.current;document.removeEventListener("visibilitychange",onVisible);};},[load]);

  async function post(body:object){
    setBusy(true);setError("");setMessage("");
    try{
      const res=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}),data=await res.json();
      if(!res.ok)throw Error(data.error||"Nicht bestätigt.");
      const p=parsePluginPage(data.page),target=parsePluginTarget(data.open);if(p)setPage(p);setRound(r=>r+1);
      setMessage(typeof data.message==="string"?data.message:"Erledigt.");
      if(target&&onOpen)onOpen(target);else if(!p)void load();
    }catch(e){setError(e instanceof Error?e.message:"Nicht bestätigt.");}
    finally{setBusy(false);}
  }
  const send:Send=(body,c)=>c?setConfirm({body,...c}):void post(body);
  const notices=<>
    {error&&<div className="error" role="alert">{error} <button type="button" className="link-button" onClick={()=>void load()}>Erneut laden</button></div>}
    {message&&<p className="success" role="status">{message}</p>}
    {loading&&!page&&<p className="muted">Wird geladen…</p>}
  </>;
  const dialog=confirm&&<ConfirmDialog title={confirm.title} confirmLabel={confirm.label} danger={confirm.danger} onCancel={()=>setConfirm(null)} onConfirm={()=>{const b=confirm.body;setConfirm(null);void post(b);}}><p>Diese Aktion führt das Plugin sofort aus.</p></ConfirmDialog>;
  return {page,busy,round,send,notices,dialog};
}

/** Einrichtungsseite eines Plugins unter Einstellungen: Inhalt und Aktionen liefert das Plugin über `describe`; das Portal kennt kein einzelnes Plugin. */
export function PluginPageView({id}:{id:string}){
  const {page,busy,round,send,notices,dialog}=usePluginPage("/api/workforce/plugins/"+id);
  return <section className="stack plugins">
    <div className="plugin-breadcrumb"><Link href="/dashboard/plugins">Plugins</Link> / {page?.title??id}</div>
    <div className="plugin-page-head"><h1>{page?.title??"Plugin"}</h1>{page?.status&&<span className={chip(page.status.tone)}>{page.status.label}</span>}</div>
    <p className="muted">Inhalt und Aktionen dieser Seite liefert das Plugin. Eingaben gehen direkt an n8n; das Portal speichert sie nicht.</p>
    {notices}
    {page&&<div className="plugin-sections">{page.sections.map(s=><Section key={s.id+":"+round} section={s} busy={busy} send={send} href={()=>null}/>)}</div>}
    {dialog}
  </section>;
}

/** Hauptmenü-Seite eines Plugins mit Unterseiten als Reiter; mit `item` die Detailansicht eines Eintrags, Kennzahlen stehen dann rechts. */
export function PluginAppView({plugin,page:key,item}:{plugin:PluginNavItem;page:string;item?:string}){
  const router=useRouter();
  // Sprünge nur auf Seiten, die dieser Benutzer öffnen darf.
  const href:Href=t=>{const target=t.page??key;return plugin.pages.some(p=>p.key===target)?pluginHref(plugin.id,target,t.item):null;};
  const {page,busy,round,send,notices,dialog}=usePluginPage("/api/workforce/plugin-pages/"+plugin.id+"/"+key+(item?"?item="+item:""),t=>{const to=href(t);if(to)router.push(to);});
  const current=plugin.pages.find(p=>p.key===key),sections=page?.sections??[];
  const view=(s:PluginSection)=><Section key={s.id+":"+round} section={s} busy={busy} send={send} href={href}/>;
  const aside=item?sections.filter(s=>s.type==="status"):[];
  return <section className="stack plugins plugin-app">
    {item?<div className="plugin-breadcrumb"><Link href={pluginHref(plugin.id,key)}>{plugin.label} / {current?.label}</Link> / {page?.title??"…"}</div>:<h1>{plugin.label}</h1>}
    {item?<div className="plugin-page-head"><h1>{page?.title??"…"}</h1>{page?.status&&<span className={chip(page.status.tone)}>{page.status.label}</span>}</div>
      :plugin.pages.length>1&&<nav className="plugin-tabs" aria-label={plugin.label}>{plugin.pages.map(p=><Link key={p.key} href={pluginHref(plugin.id,p.key)} aria-current={p.key===key?"page":undefined}>{p.label}{!!page?.counts[p.key]&&<span className="plugin-count">{page.counts[p.key]}</span>}</Link>)}</nav>}
    {notices}
    {page&&(aside.length?<div className="plugin-detail"><div>{sections.filter(s=>s.type!=="status").map(view)}</div><aside>{aside.map(view)}</aside></div>
      :<div className="plugin-sections">{sections.map(view)}</div>)}
    {dialog}
  </section>;
}
