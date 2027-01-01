"use client";
import {useEffect,type KeyboardEvent,type ReactNode} from "react";
import "./system-config.css";

/** Zustand eines Bereichs im System Setup. "pending" = noch unbekannt bzw. erst nach der Verbindung möglich;
 * "notice" = Hinweis ohne Blockade (z. B. optionaler Anbieter fehlgeschlagen); "info" = neutrale Kennzahl. */
export type SectionState="ok"|"warn"|"notice"|"info"|"pending";
export type SectionStatus={state:SectionState;detail:string;badge?:string};

const svg={width:26,height:26,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:1.7,strokeLinecap:"round" as const,strokeLinejoin:"round" as const,"aria-hidden":true};
export const icons={
  gear:<svg {...svg} width={36} height={36}><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>,
  grid:<svg {...svg} width={20} height={20}><rect x="4" y="4" width="6.5" height="6.5" rx="1.2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2"/></svg>,
  network:<svg {...svg}><circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="19" r="2.5"/><circle cx="19" cy="19" r="2.5"/><path d="M12 7.5v4M12 11.5l-5.5 5.5M12 11.5l5.5 5.5"/></svg>,
  chip:<svg {...svg}><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/></svg>,
  layers:<svg {...svg}><path d="m12 3 9 5-9 5-9-5z"/><path d="m3 12.5 9 5 9-5M3 16.5l9 5 9-5"/></svg>,
  mail:<svg {...svg}><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>,
  clock:<svg {...svg}><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>,
  improve:<svg {...svg}><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>,
  download:<svg {...svg}><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14"/></svg>,
  cube:<svg {...svg}><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/></svg>,
  lock:<svg {...svg} width={17} height={17}><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>,
  key:<svg {...svg} width={16} height={16}><circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 9.2-9.2M17 6l3 3M14 9l2 2"/></svg>,
  play:<svg {...svg} width={14} height={14} strokeWidth={2.2}><path d="M7 4v16l13-8z"/></svg>,
  info:<svg {...svg} width={16} height={16} strokeWidth={2}><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>,
  alert:<svg {...svg} width={22} height={22} strokeWidth={2}><path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/></svg>,
  external:<svg {...svg} width={14} height={14} strokeWidth={2}><path d="M7 17 17 7M8 7h9v9"/></svg>,
  chevron:<svg {...svg} width={18} height={18} strokeWidth={2}><path d="m9 6 6 6-6 6"/></svg>,
  search:<svg {...svg} width={16} height={16} strokeWidth={2}><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg>,
};

/** Kopf einer Konfigurationskarte: optionales Symbol, Titel, Beschreibung und Status bzw. Aktion rechts. */
export function ConfigCardHead({icon,title,text,aside}:{icon?:ReactNode;title:string;text:string;aside?:ReactNode}){
  return <div className="config-card-head">
    {icon&&<div className="config-icon">{icon}</div>}
    <div><h2>{title}</h2><p>{text}</p></div>
    {aside&&<div className="config-card-aside">{aside}</div>}
  </div>;
}

/** Badge passend zum Zustand eines Bereichs. */
export function StatusBadge({status}:{status:SectionStatus}){
  const tone=status.state==="ok"?"ok":status.state==="warn"||status.state==="notice"?"warn":status.state==="info"?"link":"";
  return <span className={"config-badge "+tone}>{status.badge??status.detail}</span>;
}

/** Hinweisbox unter Karten (fachliche Erläuterung, kein Fehler). */
export function SetupInfo({children}:{children:ReactNode}){
  return <p className="setup-info">{children}</p>;
}

export type SetupTab={id:string;label:string;icon:ReactNode};
/** Reiter des System Setup; Pfeiltasten wechseln wie bei nativen Tabs. */
export function SetupTabs({tabs,active,onSelect}:{tabs:SetupTab[];active:string;onSelect:(id:string)=>void}){
  function keys(e:KeyboardEvent<HTMLDivElement>){
    const i=tabs.findIndex(t=>t.id===active);
    const next=e.key==="ArrowRight"?i+1:e.key==="ArrowLeft"?i-1:e.key==="Home"?0:e.key==="End"?tabs.length-1:null;
    if(next===null)return;
    e.preventDefault();const t=tabs[(next+tabs.length)%tabs.length];onSelect(t.id);
    document.getElementById("setup-tab-"+t.id)?.focus();
  }
  return <div className="setup-tabs" role="tablist" aria-label="Bereiche des System Setup" onKeyDown={keys}>
    {tabs.map(t=><button key={t.id} id={"setup-tab-"+t.id} type="button" role="tab" aria-selected={t.id===active} aria-controls={"setup-panel-"+t.id}
      tabIndex={t.id===active?0:-1} onClick={()=>onSelect(t.id)}>{t.icon}<span>{t.label}</span></button>)}
  </div>;
}

/** Segmentschalter für Unterbereiche (z. B. E-Mail › Systemkonto | KI-Mitarbeiter | Whitelist). */
export function SetupSegments({items,active,onSelect,label}:{items:{id:string;label:string}[];active:string;onSelect:(id:string)=>void;label:string}){
  return <div className="setup-segments" role="group" aria-label={label}>
    {items.map(i=><button key={i.id} type="button" aria-pressed={i.id===active} onClick={()=>onSelect(i.id)}>{i.label}</button>)}
  </div>;
}

/** Suche und Filter über einer Tabelle. */
export function TableToolbar({query,onQuery,placeholder,filter,onFilter,options}:{query:string;onQuery:(v:string)=>void;placeholder:string;filter:string;onFilter:(v:string)=>void;options:{value:string;label:string}[]}){
  return <div className="setup-toolbar">
    <label className="setup-search">{icons.search}<span className="chat-visually-hidden">{placeholder}</span>
      <input type="search" value={query} placeholder={placeholder} onChange={e=>onQuery(e.target.value)}/></label>
    <select aria-label="Filter" value={filter} onChange={e=>onFilter(e.target.value)}>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>
  </div>;
}

export const PAGE_SIZE=10;
/** Seitenleiste unter Tabellen: „1–3 von 3 KI-Mitarbeitern“ und Blättern. */
export function TablePager({page,total,noun,onPage}:{page:number;total:number;noun:string;onPage:(p:number)=>void}){
  const pages=Math.max(1,Math.ceil(total/PAGE_SIZE)),from=total?page*PAGE_SIZE+1:0,to=Math.min(total,(page+1)*PAGE_SIZE);
  return <div className="setup-pager">
    <span>{from}–{to} von {total} {noun}</span>
    {pages>1&&<span className="setup-pager-nav">
      <button type="button" className="secondary" aria-label="Vorherige Seite" disabled={page===0} onClick={()=>onPage(page-1)}>‹</button>
      <span aria-live="polite">{page+1} / {pages}</span>
      <button type="button" className="secondary" aria-label="Nächste Seite" disabled={page>=pages-1} onClick={()=>onPage(page+1)}>›</button>
    </span>}
  </div>;
}
/** Seite nach Filterwechsel gültig halten. */
export const pageSlice=<T,>(list:T[],page:number)=>list.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
export const clampPage=(page:number,total:number)=>Math.min(page,Math.max(0,Math.ceil(total/PAGE_SIZE)-1));

/** Drawer am rechten Rand für Bearbeitungsdialoge. Escape schließt, solange kein Bestätigungsdialog offen ist. */
export function ConfigDrawer({id,title,subtitle,onClose,blockEscape,children,footer}:{id:string;title:string;subtitle?:ReactNode;onClose:()=>void;blockEscape?:boolean;children:ReactNode;footer?:ReactNode}){
  useEffect(()=>{
    const onKey=(e:globalThis.KeyboardEvent)=>{if(e.key==="Escape"&&!blockEscape)onClose();};
    document.addEventListener("keydown",onKey);return()=>document.removeEventListener("keydown",onKey);
  },[onClose,blockEscape]);
  return <div className="config-drawer-layer">
    <button type="button" className="config-drawer-backdrop" aria-label="Schließen" onClick={onClose}/>
    <aside className="config-drawer" role="dialog" aria-modal="true" aria-labelledby={id}>
      <div className="config-drawer-head"><div><h2 id={id}>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div>
        <button type="button" className="secondary" aria-label="Schließen" onClick={onClose}>×</button></div>
      <div className="config-drawer-body stack">{children}</div>
      {footer&&<div className="config-drawer-foot">{footer}</div>}
    </aside>
  </div>;
}
