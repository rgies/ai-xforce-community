"use client";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {useCallback,useEffect,useRef,useState} from "react";
import {ConfirmDialog} from "@/components/confirm-dialog";
import {shouldAutoSync} from "@/lib/config-auto-sync";
import {compareVersions,type CatalogPlugin,type InstalledPlugin} from "@/lib/plugins";
import "./plugins.css";

type Overview={installed:InstalledPlugin[];catalog:CatalogPlugin[];catalogError:string|null};
type Pending={kind:"install"|"update";plugin:CatalogPlugin}|{kind:"remove"|"repair"|"rollback";plugin:InstalledPlugin}|{kind:"cleanup";plugin:CatalogPlugin};
const when=(iso:string|null)=>iso?new Date(iso).toLocaleDateString("de-DE",{dateStyle:"medium"}):"";
const label=(tool:string)=>tool.replace(/_/g," ");
const major=(v:string)=>v.split(".")[0];
const DONE={install:" wurde installiert.",update:" wurde aktualisiert.",repair:" wurde repariert.",rollback:" ist auf die vorige Version zurückgesetzt.",remove:" wurde entfernt.",cleanup:": Reste der früheren Installation gelöscht."};
/** Icon aus dem Katalog (PNG als data-URL, geprüft); sonst ein neutrales Puzzle-Symbol. */
function PluginIcon({icon}:{icon:string|null|undefined}){
  return icon?<img className="plugin-icon" src={icon} alt="" width={40} height={40}/>:<span className="plugin-icon plugin-icon-default" aria-hidden="true">🧩</span>;
}

function Access({plugin}:{plugin:CatalogPlugin}){
  const items=[
    "Legt eigene Workflows in n8n an und veröffentlicht sie (laufen mit denselben Rechten wie die Kern-Workflows).",
    ...(plugin.tools.length?["Trägt "+(plugin.tools.length===1?"das Werkzeug ":"die Werkzeuge ")+plugin.tools.map(label).join(", ")+" in den Katalog ein; nutzbar erst nach Freigabe in einer Personalakte."]:[]),
    ...(plugin.skills.length?["Trägt "+(plugin.skills.length===1?"den Skill ":"die Skills ")+plugin.skills.map(label).join(", ")+" ein (nur lesbar); nutzbar erst nach Freigabe in einer Personalakte."]:[]),
    ...(plugin.packages.length?["Installiert in n8n "+(plugin.packages.length===1?"das freie Zusatzpaket ":"die freien Zusatzpakete ")+plugin.packages.join(", ")+" (fremder Code von npm), falls es fehlt oder älter ist. Beim Entfernen des Plugins bleibt es in n8n."]:[]),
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
  const router=useRouter();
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
      const action=p.kind==="cleanup"?"remove":p.kind;
      const res=await fetch("/api/workforce/plugins",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,pluginId:id,...(p.kind==="remove"?{purge}:p.kind==="cleanup"?{purge:true}:{})})});
      const body=await res.json();
      if(!res.ok){setDetails(Array.isArray(body.details)?body.details:[]);throw Error(body.error||"Nicht bestätigt.");}
      setData(body);setMessage(p.plugin.name+DONE[p.kind]);
      // Das Hauptmenü baut der Server: Ein neuer oder entfernter Menüpunkt soll ohne Neuladen stimmen.
      router.refresh();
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
        <PluginIcon icon={entry?.icon}/>
        <div className="plugin-card-main">
          <div className="plugin-title"><h2>{p.name}</h2>{entry&&<span className={"plugin-chip "+entry.tier}>{entry.tier==="official"?"Offiziell":"Community"}</span>}<span className="muted">Version {p.version}</span></div>
          {entry&&<p>{entry.description}</p>}
          <p className="plugin-meta">{p.tools.length?"Werkzeuge: "+p.tools.map(label).join(", ")+" · ":""}{p.skills.length?"Skills: "+p.skills.map(label).join(", ")+" · ":""}Installiert {when(p.installedAt)}{p.installedBy?" von "+p.installedBy:""}</p>
          {update&&<p className="plugin-note">Update auf {update.version} verfügbar.</p>}
          {withdrawn&&<p className="plugin-note warn">Nicht mehr im Katalog: läuft weiter, erhält aber keine Updates. Entfernen empfohlen.</p>}
        </div>
        <div className="plugin-card-actions">
          <span className={"plugin-chip "+(withdrawn?"error":update?"info":"ok")}>{withdrawn?"Zurückgezogen":update?"Update":"Bereit"}</span>
          {p.hasPage&&<Link className="plugin-open" href={"/dashboard/plugins/"+p.pluginId}>Setup</Link>}
          {update&&<button type="button" disabled={!!busy} onClick={()=>setPending({kind:"update",plugin:update})}>{busy===p.pluginId?"Läuft…":"Aktualisieren"}</button>}
          <button type="button" className="secondary" disabled={!!busy} onClick={()=>setPending({kind:"repair",plugin:p})}>Reparieren</button>
          {p.previousVersion&&<button type="button" className="secondary" disabled={!!busy} onClick={()=>setPending({kind:"rollback",plugin:p})}>Vorige Version ({p.previousVersion})</button>}
          <button type="button" className="secondary" disabled={!!busy} onClick={()=>{setPurge(false);setPending({kind:"remove",plugin:p});}}>Entfernen</button>
        </div>
      </article>;})}</div>:<p className="muted">Noch keine Plugins installiert. Verfügbare Plugins stehen im Reiter „Verfügbar“.</p>)}
    {data&&tab==="catalog"&&<>
      {data.catalogError?<p className="error">{data.catalogError}</p>:available.length?<div className="plugin-grid">{available.map(p=><article key={p.id} className="plugin-card column">
        <div className="plugin-title"><PluginIcon icon={p.icon}/><h2>{p.name}</h2><span className={"plugin-chip "+p.tier}>{p.tier==="official"?"Offiziell":"Community"}</span></div>
        <p className="plugin-meta">{p.author} · {p.license} · Version {p.version}</p>
        <p>{p.description}</p>
        {p.leftoverVersion&&(major(p.leftoverVersion)===major(p.version)
          ?<p className="plugin-note">Daten einer früheren Installation (Version {p.leftoverVersion}) sind vorhanden und werden übernommen.</p>
          :<p className="plugin-note warn">Daten einer früheren Installation (Version {p.leftoverVersion}) passen nicht zu dieser Version. Erst die Reste löschen.</p>)}
        {!p.supported?<p className="plugin-note warn">Benötigt eine neuere AI-XForce-Version.</p>
          :p.leftoverVersion&&major(p.leftoverVersion)!==major(p.version)?<button type="button" className="secondary danger" disabled={!!busy} onClick={()=>setPending({kind:"cleanup",plugin:p})}>Reste löschen</button>
          :<button type="button" disabled={!!busy} onClick={()=>setPending({kind:"install",plugin:p})}>{busy===p.id?"Wird installiert…":"Installieren"}</button>}
      </article>)}</div>:<p className="muted">Alle Plugins des Katalogs sind installiert.</p>}
      <p className="config-note">Die Liste kommt aus dem geprüften Katalog <code>ai-xforce-plugins</code>. Jedes Plugin wurde beim Aufnehmen geprüft und ist auf eine Prüfsumme festgelegt; „Community“ heißt: von Dritten entwickelt, von AI-XForce geprüft. Andere Quellen lassen sich nicht installieren.</p>
    </>}
    {pending&&(pending.kind==="repair"||pending.kind==="rollback")&&<ConfirmDialog title={(pending.kind==="repair"?"Plugin reparieren: ":"Vorige Version: ")+pending.plugin.name}
      confirmLabel={pending.kind==="repair"?"Version "+pending.plugin.version+" neu einspielen":"Auf "+pending.plugin.previousVersion+" zurücksetzen"} onCancel={()=>setPending(null)} onConfirm={()=>void run(pending)}>
      <p>{pending.kind==="repair"?"Spielt die installierte Version neu ein (Workflows und Werkzeuge). Schlüssel, Zuordnungen und Freigaben bleiben erhalten."
        :"Spielt die vorige Version ein. Schlüssel, Zuordnungen und Freigaben bleiben erhalten; neue Tabellenspalten bleiben stehen."}</p>
    </ConfirmDialog>}
    {pending&&pending.kind==="cleanup"&&<ConfirmDialog title={"Reste löschen: "+pending.plugin.name} confirmLabel="Reste löschen" danger onCancel={()=>setPending(null)} onConfirm={()=>void run(pending)}>
      <p>Löscht Tabellen, Zugänge und Auslöser der früheren Installation (Version {pending.plugin.leftoverVersion}). Nicht umkehrbar.</p>
    </ConfirmDialog>}
    {pending&&(pending.kind==="install"||pending.kind==="update")&&<ConfirmDialog title={(pending.kind==="install"?"Plugin installieren: ":"Plugin aktualisieren: ")+pending.plugin.name} confirmLabel={pending.kind==="install"?"Zugriffe geprüft, installieren":"Zugriffe geprüft, aktualisieren"} onCancel={()=>setPending(null)} onConfirm={()=>void run(pending)}>
      <Access plugin={pending.plugin}/>
    </ConfirmDialog>}
    {pending&&pending.kind==="remove"&&<ConfirmDialog title={"Plugin entfernen: "+pending.plugin.name} confirmLabel="Plugin entfernen" danger onCancel={()=>setPending(null)} onConfirm={()=>void run(pending)}>
      <p>Die Werkzeuge werden zuerst aus allen Personalakten genommen, offene Freigaben abgelehnt, dann die Workflows gelöscht.</p>
      <label className="plugin-purge"><input type="checkbox" checked={purge} onChange={e=>setPurge(e.target.checked)}/> Auch Daten, Zugänge und Auslöser des Plugins löschen (nicht umkehrbar)</label>
      {!purge&&<p className="muted">Ohne Häkchen bleiben Schlüssel, Daten und eingerichtete Auslöser erhalten; eine spätere Installation derselben Hauptversion übernimmt sie.</p>}
    </ConfirmDialog>}
  </section>;
}
