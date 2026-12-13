import type {ReactNode} from "react";
import "./system-config.css";

/** Zustand eines Bereichs für die Statusleiste im n8n Setup. "pending" = noch unbekannt bzw. erst nach der Verbindung möglich. */
export type SectionState="ok"|"warn"|"info"|"pending";
export type SectionStatus={state:SectionState;detail:string};

const svg={width:26,height:26,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:1.7,strokeLinecap:"round" as const,strokeLinejoin:"round" as const,"aria-hidden":true};
export const icons={
  gear:<svg {...svg} width={36} height={36}><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>,
  network:<svg {...svg}><circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="19" r="2.5"/><circle cx="19" cy="19" r="2.5"/><path d="M12 7.5v4M12 11.5l-5.5 5.5M12 11.5l5.5 5.5"/></svg>,
  chip:<svg {...svg}><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/></svg>,
  layers:<svg {...svg}><path d="m12 3 9 5-9 5-9-5z"/><path d="m3 12.5 9 5 9-5M3 16.5l9 5 9-5"/></svg>,
  mail:<svg {...svg}><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>,
  cube:<svg {...svg}><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/></svg>,
  lock:<svg {...svg} width={17} height={17}><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>,
  key:<svg {...svg} width={16} height={16}><circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 9.2-9.2M17 6l3 3M14 9l2 2"/></svg>,
  play:<svg {...svg} width={14} height={14} strokeWidth={2.2}><path d="M7 4v16l13-8z"/></svg>,
  info:<svg {...svg} width={14} height={14} strokeWidth={2}><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>,
  external:<svg {...svg} width={14} height={14} strokeWidth={2}><path d="M7 17 17 7M8 7h9v9"/></svg>,
};

/** Kopf einer Konfigurationskarte: Symbol, Titel, Beschreibung und optionaler Status rechts. */
export function ConfigCardHead({icon,title,text,aside}:{icon:ReactNode;title:string;text:string;aside?:ReactNode}){
  return <div className="config-card-head">
    <div className="config-icon">{icon}</div>
    <div><h2>{title}</h2><p>{text}</p></div>
    {aside&&<div className="config-card-aside">{aside}</div>}
  </div>;
}

/** Statusleiste: fasst die Bereiche zusammen; Klick springt zur Karte. */
export function ConfigStatusBar({items}:{items:{id:string;label:string;status:SectionStatus}[]}){
  const known=items.filter(i=>i.status.state!=="pending");
  const ready=items.filter(i=>i.status.state==="ok").length,open=items.filter(i=>i.status.state==="warn").length;
  return <section className="config-status" aria-label="Einrichtungsstatus">
    <div className="config-status-summary" role="status">
      <strong>{known.length?ready+" von "+items.length+" Bereichen bereit":"Status wird geprüft…"}</strong>
      <span>{open?open+(open===1?" offene Aktion":" offene Aktionen"):known.length===items.length?"Keine offenen Aktionen":"Weitere Bereiche werden geprüft"}</span>
    </div>
    <div className="config-status-items">{items.map(i=><a key={i.id} href={"#"+i.id} className={"config-status-item "+i.status.state}>
      <span className={"config-dot "+i.status.state} aria-hidden="true">{i.status.state==="ok"?"✓":i.status.state==="warn"?"!":"·"}</span>
      <span><strong>{i.label}</strong><small title={i.status.detail}>{i.status.detail}</small></span>
    </a>)}</div>
  </section>;
}
