"use client";
import Link from "next/link";
import {useCallback,useEffect,useRef,useState} from "react";
import {ConfirmDialog} from "@/components/confirm-dialog";
import {shouldAutoSync} from "@/lib/config-auto-sync";
import {compareVersions,type CatalogPlugin,type InstalledPlugin} from "@/lib/plugins";
import "./plugins.css";

type Overview={installed:InstalledPlugin[];catalog:CatalogPlugin[];catalogError:string|null};
type Pending={kind:"install"|"update";plugin:CatalogPlugin}|{kind:"remove";plugin:InstalledPlugin};
const when=(iso:string|null)=>iso?new Date(iso).toLocaleDateString("de-DE",{dateStyle:"medium"}):"";
const label=(tool:string)=>tool.replace(/_/g," ");

function Access({plugin}:{plugin:CatalogPlugin}){
  const items=[
    "Legt eigene Workflows in n8n an und veröffentlicht sie (laufen mit denselben Rechten wie die Kern-Workflows).",
    ...(plugin.tools.length?["Trägt "+(plugin.tools.length===1?"das Werkzeug ":"die Werkzeuge ")+plugin.tools.map(label).join(", ")+" in den Katalog ein; nutzbar erst nach Freigabe in einer Personalakte."]:[]),
    ...plugin.access.coreData.map(d=>"Liest Kerndaten: "+d),
    ...(plugin.access.internet.length?["Verbindet sich ins Internet: "+plugin.access.internet.join(", ")]:["Keine Internetziele angegeben."]),
    ...plugin.access.notes,
  ];
  return <>
    <p>Plugins laufen in n8n mit vollem Vertrauen. Dieses Plugin wird:</p>
    <ul className="plugin-access">{items.map((t,i)=><li key={i}>{t}</li>)}</ul>
    <p className="plugin-hash">Version {plugin.version} · {plugin.author} · {plugin.license} · Prüfsumme {plugin.sha256.slice(0,8)}…</p>
  </>;
}

/** Einstellungen → Plugins: installierte Plugins und der geprüfte Katalog. Installation läuft in n8n (`plugins-api`). */
export function PluginsPanel(){
  const [data,setData]=useState<Overview|null>(null);
  const [tab,setTab]=useState<"installed"|"catalog">("installed");
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState("");
  const [error,setError]=useState(""),[message,setMessage]=useState(""),[details,setDetails]=useState<string[]>([]);
  const [pending,setPending]=useState<Pending|null>(null),[purge,setPurge]=useState(false);
  const lastAttempt=useRef(0),sequence=useRef(0),blocked=useRef(true);
  blocked.current=loading||!!busy||!!pending;

  const load=useCallback(async()=>{
    const seq=++sequence.current;lastAttempt.current=Date.now();setLoading(true);setError("");
    try{
      const res=await fetch("/api/workforce/plugins",{cache:"no-store"}),body=await res.json();
      if(!res.ok)throw Error(body.error||"Plugins nicht verfügbar.");
      if(seq===sequence.current)setData(body);
    }catch(e){if(seq===sequence.current)setError(e instanceof Error?e.message:"Plugins nicht verfügbar.");}
    finally{if(seq===sequence.current)setLoading(false);}
  },[]);
  useEffect(()=>{void load();const onVisible=()=>{if(shouldAutoSync({now:Date.now(),lastAttempt:lastAttempt.current,visible:document.visibilityState==="visible",blocked:blocked.current}))void load();};
    document.addEventListener("visibilitychange",onVisible);return()=>{++sequence.current;document.removeEventListener("visibilitychange",onVisible);};},[load]);

  async function run(p:Pending){
    const id="pluginId" in p.plugin?p.plugin.pluginId:p.plugin.id;
    setPending(null);setBusy(id);setError("");setMessage("");setDetails([]);
    try{
      const res=await fetch("/api/workforce/plugins",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:p.kind,pluginId:id,...(p.kind==="remove"?{purge}:{})})});
      const body=await res.json();
      if(!res.ok){setDetails(Array.isArray(body.details)?body.details:[]);throw Error(body.error||"Nicht bestätigt.");}
      setData(body);setMessage(p.kind==="remove"?p.plugin.name+" wurde entfernt.":p.plugin.name+(p.kind==="install"?" wurde installiert.":" wurde aktualisiert."));
      if(p.kind==="install")setTab("installed");
    }catch(e){setError(e instanceof Error?e.message:"Nicht bestätigt.");}
    finally{setBusy("");setPurge(false);}
  }

  const catalogById=new Map((data?.catalog??[]).map(p=>[p.id,p]));
  const available=(data?.catalog??[]).filter(p=>!p.installedVersion);
  return <section className="plugins">
    <nav className="plugin-tabs" aria-label="Plugins">
      <button type="button" aria-pressed={tab==="installed"} onClick={()=>setTab("installed")}>Installiert ({data?.installed.length??"…"})</button>
      <button type="button" aria-pressed={tab==="catalog"} onClick={()=>setTab("catalog")}>Verfügbar ({data?available.length:"…"})</button>
    </nav>
    {error&&<div className="error" role="alert">{error}{details.length>0&&<ul>{details.map(d=><li key={d}>{d}</li>)}</ul>}<button type="button" className="link-button" onClick={()=>void load()}>Stand neu abrufen</button></div>}
    {message&&<p className="success" role="status">{message}</p>}
    {loading&&!data&&<p className="muted">Plugins werden geladen…</p>}
    {data&&tab==="installed"&&(data.installed.length?<div className="plugin-list">{data.installed.map(p=>{
      const entry=catalogById.get(p.pluginId),update=entry&&compareVersions(entry.version,p.version)>0?entry:null;
      const withdrawn=!data.catalogError&&!entry;
      return <article key={p.pluginId} className="plugin-card">
        <div className="plugin-card-main">
          <div className="plugin-title"><h2>{p.name}</h2>{entry&&<span className={"plugin-chip "+entry.tier}>{entry.tier==="official"?"Offiziell":"Community"}</span>}<span className="muted">Version {p.version}</span></div>
          {entry&&<p>{entry.description}</p>}
          <p className="plugin-meta">{p.tools.length?"Werkzeuge: "+p.tools.map(label).join(", ")+" · ":""}Installiert {when(p.installedAt)}{p.installedBy?" von "+p.installedBy:""}</p>
          {update&&<p className="plugin-note">Update auf {update.version} verfügbar.</p>}
          {withdrawn&&<p className="plugin-note warn">Nicht mehr im Katalog: läuft weiter, erhält aber keine Updates. Entfernen empfohlen.</p>}
        </div>
        <div className="plugin-card-actions">
          <span className={"plugin-chip "+(withdrawn?"error":update?"info":"ok")}>{withdrawn?"Zurückgezogen":update?"Update":"Bereit"}</span>
          {p.hasPage&&<Link className="plugin-open" href={"/dashboard/plugins/"+p.pluginId}>Öffnen</Link>}
          {update&&<button type="button" disabled={!!busy} onClick={()=>setPending({kind:"update",plugin:update})}>{busy===p.pluginId?"Läuft…":"Aktualisieren"}</button>}
          <button type="button" className="secondary" disabled={!!busy} onClick={()=>{setPurge(false);setPending({kind:"remove",plugin:p});}}>Entfernen</button>
        </div>
      </article>;})}</div>:<p className="muted">Noch keine Plugins installiert. Verfügbare Plugins stehen im Reiter „Verfügbar“.</p>)}
    {data&&tab==="catalog"&&<>
      {data.catalogError?<p className="error">{data.catalogError}</p>:available.length?<div className="plugin-grid">{available.map(p=><article key={p.id} className="plugin-card column">
        <div className="plugin-title"><h2>{p.name}</h2><span className={"plugin-chip "+p.tier}>{p.tier==="official"?"Offiziell":"Community"}</span></div>
        <p className="plugin-meta">{p.author} · {p.license} · Version {p.version}</p>
        <p>{p.description}</p>
        {p.supported?<button type="button" disabled={!!busy} onClick={()=>setPending({kind:"install",plugin:p})}>{busy===p.id?"Wird installiert…":"Installieren"}</button>
          :<p className="plugin-note warn">Benötigt eine neuere AI-XForce-Version.</p>}
      </article>)}</div>:<p className="muted">Alle Plugins des Katalogs sind installiert.</p>}
      <p className="config-note">Die Liste kommt aus dem geprüften Katalog <code>ai-xforce-plugins</code>. Jedes Plugin wurde beim Aufnehmen geprüft und ist auf eine Prüfsumme festgelegt; „Community“ heißt: von Dritten entwickelt, von AI-XForce geprüft. Andere Quellen lassen sich nicht installieren.</p>
    </>}
    {pending&&pending.kind!=="remove"&&<ConfirmDialog title={(pending.kind==="install"?"Plugin installieren: ":"Plugin aktualisieren: ")+pending.plugin.name} confirmLabel={pending.kind==="install"?"Zugriffe geprüft, installieren":"Zugriffe geprüft, aktualisieren"} onCancel={()=>setPending(null)} onConfirm={()=>void run(pending)}>
      <Access plugin={pending.plugin}/>
    </ConfirmDialog>}
    {pending&&pending.kind==="remove"&&<ConfirmDialog title={"Plugin entfernen: "+pending.plugin.name} confirmLabel="Plugin entfernen" danger onCancel={()=>setPending(null)} onConfirm={()=>void run(pending)}>
      <p>Die Werkzeuge werden zuerst aus allen Personalakten genommen, offene Freigaben abgelehnt, dann die Workflows gelöscht.</p>
      <label className="plugin-purge"><input type="checkbox" checked={purge} onChange={e=>setPurge(e.target.checked)}/> Auch Daten und Zugänge des Plugins löschen (nicht umkehrbar)</label>
    </ConfirmDialog>}
  </section>;
}
