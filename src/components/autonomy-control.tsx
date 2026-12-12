"use client";

import {useRef,type KeyboardEvent,type ReactNode} from "react";
import {AUTONOMY_ACTIONS,AUTONOMY_EFFECT_LABELS,AUTONOMY_LEVELS} from "@/lib/autonomy";
import "./autonomy-control.css";

const icons:Record<number,ReactNode>={
  1:<><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></>,
  2:<><path d="m18 5-2.414-2.414A2 2 0 0 0 14.172 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2"/><path d="M21.378 12.626a1 1 0 0 0-3.004-3.004l-4.01 4.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z"/><path d="M8 18h1"/></>,
  3:<><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></>,
  4:<><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M12 22V2"/></>,
  5:<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>,
};
const Icon=({children,size=16}:{children:ReactNode;size?:number})=><svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const SEGMENT=2*Math.PI*22/5;

/** Auswahl der Autonomiestufe (1–5) mit Status, Wirkung und Rückfall-Option.
 *  value null = Rückfall: fallback.level ist dann die wirksame Stufe (Systemstandard), ohne level ist sie unbekannt (Stufe der Personalakte). */
export function AutonomyControl({value,onChange,disabled=false,label,fallback,note}:{
  value:number|null;onChange:(value:number|null)=>void;disabled?:boolean;label:string;
  fallback:{label:string;level?:number;explicit:number;eyebrow:string;title?:string;description?:string};
  note?:ReactNode;
}){
  const buttons=useRef<(HTMLButtonElement|null)[]>([]);
  const effective=value??fallback.level??null;
  const current=AUTONOMY_LEVELS.find(l=>l.level===effective);
  const focusable=effective??AUTONOMY_LEVELS[0].level;
  const pick=(level:number)=>{if(!disabled&&level!==value)onChange(level);};
  const key=(e:KeyboardEvent<HTMLButtonElement>,level:number)=>{
    const next=e.key==="ArrowDown"||e.key==="ArrowRight"?level+1:e.key==="ArrowUp"||e.key==="ArrowLeft"?level-1:e.key==="Home"?1:e.key==="End"?5:0;
    if(!next)return;e.preventDefault();const target=Math.min(5,Math.max(1,next));pick(target);buttons.current[target-1]?.focus();
  };
  return <div className="autonomy-control">
    <section className="autonomy-status" data-level={effective??undefined} aria-live="polite">
      <div className="autonomy-status-text">
        <div className="autonomy-eyebrow">{value===null?fallback.eyebrow+(current?" · Stufe "+current.level+" / 5":""):"Autonomiestufe "+effective+" / 5"}</div>
        <strong>{current?.name??fallback.title}</strong>
        <p>{current?.description??fallback.description}</p>
      </div>
      {current&&<div className="autonomy-ring" role="img" aria-label={"Stufe "+current.level+" von 5"}>
        <svg viewBox="0 0 56 56" aria-hidden="true"><g transform="rotate(-90 28 28)">{AUTONOMY_LEVELS.map(l=><circle key={l.level} cx="28" cy="28" r="22" className={l.level<=current.level?"on":undefined} strokeDasharray={(SEGMENT-3)+" "+(SEGMENT*4+3)} strokeDashoffset={-SEGMENT*(l.level-1)}/>)}</g></svg>
        <span aria-hidden="true">{current.level}</span>
      </div>}
    </section>
    <div className="autonomy-levels" role="radiogroup" aria-label={label} aria-disabled={disabled||undefined}>
      {AUTONOMY_LEVELS.map(l=>{const checked=l.level===effective;return <button key={l.level} ref={el=>{buttons.current[l.level-1]=el;}} type="button" role="radio" aria-checked={checked} aria-label={"A"+l.level+" · "+l.name} data-level={l.level} disabled={disabled} tabIndex={l.level===focusable?0:-1} onClick={()=>pick(l.level)} onKeyDown={e=>key(e,l.level)}>
        <span className="autonomy-icon"><Icon>{icons[l.level]}</Icon></span>
        <span className="autonomy-number">A{l.level}</span>
        <span className="autonomy-name">{l.name}</span>
        <span className="autonomy-short">{l.short}</span>
        {value===null&&fallback.level===l.level&&<span className="autonomy-tag">Standard</span>}
        {checked&&<span className="autonomy-check"><Icon size={15}><path d="M20 6 9 17l-5-5"/></Icon></span>}
      </button>;})}
    </div>
    {current&&<div className="autonomy-permissions">
      <div className="autonomy-heading">Handlungsberechtigungen</div>
      {AUTONOMY_ACTIONS.map(([k,text])=><div key={k}><span>{text}</span><span className="autonomy-effect" data-effect={current.effects[k]}>{AUTONOMY_EFFECT_LABELS[current.effects[k]]}</span></div>)}
    </div>}
    {current?.level===5&&<div className="autonomy-warning" role="note"><Icon><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></Icon><span><b>Auch Außenwirkung ohne Freigabe.</b> E-Mails, Posts und andere Aktionen nach außen laufen ohne zusätzliche Rückfrage.</span></div>}
    <label className="autonomy-fallback"><input type="checkbox" checked={value===null} disabled={disabled} onChange={e=>onChange(e.target.checked?null:fallback.explicit)}/>{fallback.label}</label>
    <small className="autonomy-note">Die Stufe gilt für Werkzeuge mit Stufenprüfung und nur im gültigen Lauf mit zugewiesenen Werkzeugen; dort zählt unbekannte Wirkung als Außenwirkung. Die Wirkung je Werkzeug steht unter Fähigkeiten. {note}</small>
  </div>;
}

/** Autonomiestufe im Kopf der Personalakte; Klick führt zur Karte Autonomie. Ab 700px Ring rechts, darunter als Zeile. */
export function AutonomyBadge({level,standard,onOpen}:{level:number;standard:boolean;onOpen:()=>void}){
  const current=AUTONOMY_LEVELS.find(l=>l.level===level);
  if(!current)return null;
  const segment=2*Math.PI*40/5;
  return <button type="button" className="autonomy-badge" data-level={level} onClick={onOpen} title="Zur Autonomie im Profil" aria-label={"Autonomiestufe "+level+" von 5"+(standard?" (Systemstandard)":"")+": "+current.name+". Zur Autonomie im Profil"}>
    <span className="autonomy-badge-ring" aria-hidden="true">
      <svg viewBox="0 0 112 112"><circle className="autonomy-badge-orbit" cx="56" cy="56" r="52"/><g transform="rotate(-90 56 56)">{AUTONOMY_LEVELS.map(l=><circle key={l.level} cx="56" cy="56" r="40" className={l.level<=level?"on":undefined} strokeDasharray={(segment-6)+" "+(segment*4+6)} strokeDashoffset={-(3+segment*(l.level-1))}/>)}</g></svg>
      <span><b>{level}</b><small>von 5</small></span>
    </span>
    <span className="autonomy-badge-text" aria-hidden="true"><span className="autonomy-eyebrow">Autonomie{standard?" · Standard":""}<span className="autonomy-badge-count"> · {level} von 5</span></span><strong>{current.name}</strong></span>
    <svg className="autonomy-badge-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
  </button>;
}

/** Eigene Autonomiestufe eines Auftrags als Chip auf der Auftragskarte (nur wenn gesetzt; ohne gilt die Personalakte). */
export function AutonomyChip({level}:{level:number}){
  const current=AUTONOMY_LEVELS.find(l=>l.level===level);
  if(!current)return null;
  const segment=2*Math.PI*6/5;
  return <span className="autonomy-chip" data-level={level} title={"Eigene Autonomiestufe für diesen Auftrag: "+current.name+" – "+current.description}>
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><g transform="rotate(-90 8 8)">{AUTONOMY_LEVELS.map(l=><circle key={l.level} cx="8" cy="8" r="6" className={l.level<=level?"on":undefined} strokeDasharray={(segment-1.2)+" "+(segment*4+1.2)} strokeDashoffset={-(0.6+segment*(l.level-1))}/>)}</g></svg>
    <span className="autonomy-chip-label">Autonomie</span> A{level} · {current.short}
  </span>;
}
