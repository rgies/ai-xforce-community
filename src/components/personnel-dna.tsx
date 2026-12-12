"use client";

import {useEffect,useId,useMemo,useRef,useState,type CSSProperties,type ReactNode} from "react";
import type {Personnel} from "@/lib/personnel-preview";
import {dnaTraits,dnaStyles,dnaTeamRoles,dnaTraitLabels,dnaTraitAxis,dnaTraitPoles,dnaAnchors,dnaLevelLabels,dnaStyleLabels,dnaStyleMeta,dnaStyleText,dnaRoleShort,defaultDna,renderDnaPreview,chooseStyle,chooseTeam,type AgentDna,type DnaStyle,type DnaTeamRole} from "@/lib/agent-dna";
import {identityColors,displayColor,validHexColor,validSymbol} from "@/lib/agent-identity";
import {AIGenerateButton} from "@/components/ai-generate-button";
import {MAX_SUGGEST_INSTRUCTION,type SuggestMode} from "@/lib/personnel-hire";
import "./personnel-dna.css";

type Edit=(tab:"Profil"|"DNA",anchor:string)=>void;
const styleVars=(s:DnaStyle)=>({"--dna-color":dnaStyleMeta[s].color,"--dna-soft":dnaStyleMeta[s].soft}) as CSSProperties;

export function CardHead({icon,title,sub,action}:{icon:string;title:string;sub:string;action?:ReactNode}){
  return <div className="dna-card-head"><span className="dna-card-icon" aria-hidden="true">{icon}</span><div><h3>{title}</h3><small>{sub}</small></div>{action}</div>;
}
export function EditLink({onClick}:{onClick:()=>void}){return <button type="button" className="dna-edit-link" onClick={onClick}>Bearbeiten ›</button>;}
/** KI-Button (AI-XForce Generate Button) oben rechts einer bearbeitbaren Karte. Der Klick öffnet den KI-Ausfüllagenten mit optionaler Anweisung;
 * bei Textabschnitten mit Inhalt wählt man Ergänzen (Standard) oder Ersetzen. Der Vorschlag landet ungespeichert im Feld. */
export function AiButton({label,busy,done=false,disabled,error,textMode=false,hasText=false,onRun,onUndo}:{label:string;busy:boolean;done?:boolean;disabled:boolean;error?:string;textMode?:boolean;hasText?:boolean;onRun:(instruction:string,mode:SuggestMode)=>void;onUndo?:()=>void}){
  const [open,setOpen]=useState(false),[instruction,setInstruction]=useState(""),[mode,setMode]=useState<SuggestMode>("extend");
  const root=useRef<HTMLSpanElement>(null),id=useId();
  const showMode=textMode&&hasText;
  useEffect(()=>{if(!open)return;const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!root.current?.contains(e.target))setOpen(false);};document.addEventListener("pointerdown",outside);return()=>document.removeEventListener("pointerdown",outside);},[open]);
  useEffect(()=>{if(busy||disabled)setOpen(false);},[busy,disabled]);
  const run=()=>{if(busy||disabled)return;setOpen(false);onRun(instruction.trim(),showMode?mode:"replace");};
  const close=()=>{setOpen(false);root.current?.querySelector<HTMLButtonElement>(".xfg-button")?.focus();};
  return <span className="ai-suggest" ref={root}>
    {error&&<small className="ai-suggest-error" role="alert">{error}</small>}
    {done&&onUndo&&!busy&&<button type="button" className="ai-suggest-undo" onClick={onUndo}>Rückgängig</button>}
    <AIGenerateButton state={busy?"loading":error?"error":done?"success":"idle"} label={"KI-Vorschlag für "+label} disabled={disabled&&!busy} onGenerate={()=>setOpen(v=>!v)}/>
    {open&&<div className="ai-instruct" role="dialog" aria-labelledby={id} onKeyDown={e=>{if(e.key==="Escape"){e.stopPropagation();close();}}}>
      <div className="ai-instruct-head"><div><strong id={id}>KI-Ausfüllagent</strong><small>{label}</small></div><button type="button" className="ai-instruct-close" aria-label="Schließen" onClick={close}>×</button></div>
      <label className="ai-instruct-field">Anweisung <span>(optional)</span>
        <textarea autoFocus rows={3} maxLength={MAX_SUGGEST_INSTRUCTION} value={instruction} placeholder="z. B. „Fokus auf Kundenkommunikation, höchstens drei Sätze“ – leer lassen für den Standard" onChange={e=>setInstruction(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)){e.preventDefault();run();}}}/>
      </label>
      {showMode&&<div className="ai-instruct-mode"><span id={id+"-mode"}>Vorhandener Text</span><div className="ai-instruct-segment" role="radiogroup" aria-labelledby={id+"-mode"}>
        {([["extend","Ergänzen"],["replace","Ersetzen"]] as const).map(([v,l])=><button key={v} type="button" role="radio" aria-checked={mode===v} className={mode===v?"on":""} onClick={()=>setMode(v)}>{l}</button>)}
      </div></div>}
      <div className="ai-instruct-foot"><small><kbd>Strg</kbd> + <kbd>Enter</kbd> startet</small><span><button type="button" className="secondary" onClick={close}>Abbrechen</button><button type="button" disabled={disabled} onClick={run}>{instruction.trim()?"Mit Anweisung ausfüllen":"Ausfüllen"}</button></span></div>
    </div>}
  </span>;
}

/** Radar der fünf Arbeitsweise-Stufen (nur Big Five, UI-01). */
export function TraitRadar({dna}:{dna:AgentDna}){
  const pt=(i:number,v:number)=>[160+80*v/5*Math.sin(i*2*Math.PI/5),105-80*v/5*Math.cos(i*2*Math.PI/5)];
  return <svg className="dna-radar" viewBox="0 0 320 215" role="img" aria-label="Verhaltens-DNA">
    {[1,2,3,4,5].map(n=><polygon key={n} points={dnaTraits.map((_,i)=>pt(i,n).join(",")).join(" ")} className="dna-radar-grid"/>)}
    {dnaTraits.map((t,i)=>{const [x,y]=pt(i,5),[lx,ly]=pt(i,6.1);return <g key={t}><line x1="160" y1="105" x2={x} y2={y} className="dna-radar-grid"/><text x={lx} y={ly+3} textAnchor={i===0?"middle":i<3?"start":"end"}>{dnaTraitAxis[t]}</text></g>;})}
    <polygon points={dnaTraits.map((t,i)=>pt(i,dna.traits[t]).join(",")).join(" ")} className="dna-radar-shape"/>
    {dnaTraits.map((t,i)=><circle key={t} cx={pt(i,dna.traits[t])[0]} cy={pt(i,dna.traits[t])[1]} r="3.5" className="dna-radar-dot"/>)}
  </svg>;
}

/** Übersichtskarten: Verhaltens-DNA, Kommunikation, Teambeitrag (Mockup 01). */
export function DnaOverview({p,onEdit,aside}:{p:Personnel;onEdit?:Edit;aside?:ReactNode}){
  const d=p.dna;
  const edit=(anchor:string)=>onEdit&&<EditLink onClick={()=>onEdit("DNA",anchor)}/>;
  if(!d)return <><article className="panel dna-card"><CardHead icon="✧" title="Verhaltens-DNA" sub="Individuelles Verhaltensprofil" action={edit("dna-traits")}/><p className="muted">Noch keine Agenten-DNA festgelegt. {p.profile.name} arbeitet nach den allgemeinen Regeln; Fehler, Risiken und Widerspruch werden immer klar benannt.</p></article>{aside}</>;
  const styles=[d.communication.primary,...(d.communication.secondary?[d.communication.secondary]:[])];
  return <>
    <article className="panel dna-card"><CardHead icon="✧" title="Verhaltens-DNA" sub="Individuelles Verhaltensprofil" action={edit("dna-traits")}/>
      <div className="dna-overview-traits"><TraitRadar dna={d}/><div className="dna-bars">{dnaTraits.map(t=><div key={t} className="dna-bar"><div><span>{dnaTraitLabels[t]}</span><small>{dnaLevelLabels[d.traits[t]-1]}</small></div><i><b style={{width:d.traits[t]*20+"%"}}/></i></div>)}</div></div>
    </article>
    <article className="panel dna-card"><CardHead icon="❝" title={"So kommuniziert "+p.profile.name} sub="Bevorzugte Kommunikationsstile" action={edit("dna-style")}/>
      <div className="dna-style-grid">{styles.map((s,i)=><div key={s} className="dna-style-card selected" style={styleVars(s)}><div className="dna-style-title"><span className="dna-style-letter">{s}</span><div><strong>{dnaStyleLabels[s]}</strong><small className="dna-pill">{i===0?"Primär":"Sekundär"}</small></div></div><small className="muted">{dnaStyleMeta[s].traits}</small><blockquote>{dnaStyleMeta[s].example}<cite>Beispiel · illustrativ</cite></blockquote></div>)}</div>
    </article>
    <div className="profile-grid"><article className="panel dna-card"><CardHead icon="♧" title="Beitrag im Team" sub="Situative Rollenpräferenzen" action={edit("dna-team")}/>
      {d.team.primary?<div className="dna-team-grid">{[["Primär",d.team.primary],["Sekundär",d.team.secondary]].filter((x):x is [string,DnaTeamRole]=>!!x[1]).map(([k,r],i)=><div key={k} className={"dna-team-card"+(i===0?" primary":"")}><small>{k}</small><strong>{r}</strong><span>{dnaRoleShort[r]}</span></div>)}</div>:<p className="muted">Keine Teampräferenz festgelegt.</p>}
      <small className="muted">ⓘ Wird ausschließlich bei gemeinsamer Teamarbeit berücksichtigt.</small>
    </article>{aside}</div>
  </>;
}

/** Reiter „DNA“ (Mockup 03): Regler, Stilkarten, Teampräferenz, Verhaltensregeln. */
export function DnaTab({p,disabled,onDna,onBehavior,ai}:{p:Personnel;disabled:boolean;onDna:(dna:AgentDna|null)=>void;onBehavior:(text:string)=>void;ai?:(topic:"traits"|"communication"|"team"|"behavior")=>ReactNode}){
  const d=p.dna;
  const set=(fn:(d:AgentDna)=>AgentDna)=>{if(d&&!disabled)onDna(fn(d));};
  return <div className="stack dna-tab">
    <div><h2>Wie {p.profile.name} arbeitet</h2><p className="muted">Verhalten und Kommunikation in konkreten Einstellungen. Stil prägt Ton und Arbeitsweise, nicht den Inhalt.</p></div>
    <article className="panel dna-card" id="dna-traits"><CardHead icon="✧" title="Verhaltens-DNA" sub="Individuelles Verhaltensprofil" action={<span className="dna-card-actions">{!disabled&&!d&&<button type="button" className="secondary" onClick={()=>onDna(defaultDna())}>DNA festlegen</button>}{ai?.("traits")}</span>}/>
      {!d&&<p className="muted">Noch keine DNA festgelegt. Im Prompt steht dann nur der Grundsatz, dass Fehler, Risiken und Widerspruch immer klar benannt werden.</p>}
      {d&&dnaTraits.map(t=><div key={t} className="dna-slider"><div className="dna-slider-head"><label htmlFor={"dna-"+t}>{dnaTraitLabels[t]}</label><span>{dnaLevelLabels[d.traits[t]-1]}</span></div>
        <div className="dna-steps" style={{"--dna-value":(d.traits[t]-1)/4} as CSSProperties}><input id={"dna-"+t} type="range" min={1} max={5} step={1} disabled={disabled} value={d.traits[t]} aria-valuetext={dnaLevelLabels[d.traits[t]-1]} onChange={e=>set(x=>({...x,traits:{...x.traits,[t]:Number(e.target.value)}}))}/>{[1,2,3,4,5].map(v=><i key={v} className={v<=d.traits[t]?"on":""}/>)}</div>
        <div className="dna-poles"><small>{dnaTraitPoles[t][0]}</small><small>{dnaTraitPoles[t][1]}</small></div><p className="dna-anchor">{dnaAnchors[t][d.traits[t]-1]}</p></div>)}
    </article>
    {d&&<article className="panel dna-card" id="dna-style"><CardHead icon="▣" title="Kommunikationsstil" sub="Primär und sekundär direkt auf der gleichen Karte auswählen" action={ai?.("communication")}/>
      <div className="dna-style-grid">{dnaStyles.map(s=>{const role=s===d.communication.primary?"primary":s===d.communication.secondary?"secondary":"none";return <div key={s} className={"dna-style-card"+(role!=="none"?" selected":"")} style={styleVars(s)}>
        <div className="dna-style-title"><span className="dna-style-letter">{s}</span><div><strong>{dnaStyleLabels[s]}</strong><small>{dnaStyleMeta[s].tagline}</small></div></div>
        <div className="dna-style-choice" role="group" aria-label={dnaStyleLabels[s]}>
          <button type="button" aria-pressed={role==="primary"} className={role==="primary"?"on":""} disabled={disabled} onClick={()=>set(x=>chooseStyle(x,s,"primary"))}>Primär</button>
          <button type="button" aria-pressed={role==="secondary"} className={role==="secondary"?"on":""} disabled={disabled||(role==="primary"&&!d.communication.secondary)} title={role==="secondary"?"Erneut klicken entfernt den Sekundärstil.":role==="primary"&&d.communication.secondary?"Tauscht Primär- und Sekundärstil.":undefined} onClick={()=>set(x=>chooseStyle(x,s,"secondary"))}>Sekundär</button>
        </div><small className="muted">{dnaStyleText[s]}</small></div>;})}</div>
    </article>}
    {d&&<article className="panel dna-card" id="dna-team"><CardHead icon="♧" title={"Beitrag im Team"} sub="Situative Rollenpräferenzen · ausschließlich bei Teamarbeit" action={ai?.("team")}/>
      <div className="personnel-fields">
        <label>Primär<select disabled={disabled} value={d.team.primary??""} onChange={e=>set(x=>chooseTeam(x,(e.target.value||null) as DnaTeamRole|null,x.team.secondary))}><option value="">Keine</option>{dnaTeamRoles.map(r=><option key={r} value={r}>{r}</option>)}</select>{d.team.primary&&<small className="muted">{dnaRoleShort[d.team.primary]}</small>}</label>
        <label>Sekundär<select disabled={disabled||!d.team.primary} value={d.team.secondary??""} onChange={e=>set(x=>chooseTeam(x,x.team.primary,(e.target.value||null) as DnaTeamRole|null))}><option value="">Keine</option>{dnaTeamRoles.filter(r=>r!==d.team.primary).map(r=><option key={r} value={r}>{r}</option>)}</select>{d.team.secondary&&<small className="muted">{dnaRoleShort[d.team.secondary]}</small>}</label>
      </div>
    </article>}
    <article className="panel dna-card" id="dna-behavior"><CardHead icon="✎" title="Individuelle Verhaltensregeln" sub="Ergänzende, aufgabenspezifische Vorgaben" action={ai?.("behavior")}/>
      <label>Verhalten<textarea rows={6} value={p.behavior} readOnly={disabled} onChange={e=>onBehavior(e.target.value)}/></label>
    </article>
    <details className="panel dna-card"><summary>So steht es im Prompt</summary><pre className="personnel-dna-preview" aria-label="Vorschau working_style">{"<working_style>\n"+renderDnaPreview(d)+"\n- Verhaltensregeln & Tonalität:\n"+p.behavior+"\n</working_style>"}</pre></details>
  </div>;
}

type EmojiEntry={u:string;l:string;t:string;g:number;s?:string[]};
type EmojiCatalog={groups:{key:number;name:string}[];items:EmojiEntry[]};
let catalog:Promise<EmojiCatalog>|null=null;
function loadCatalog(){
  catalog??=Promise.all([import("emojibase-data/de/compact.json"),import("emojibase-data/de/messages.json")]).then(([c,m])=>{
    const data=(c.default??c) as {unicode:string;label:string;tags?:string[];group?:number;skins?:{unicode:string}[]}[];
    const messages=(m.default??m) as {groups:{key:string;message:string;order:number}[]};
    const items=data.filter(e=>typeof e.group==="number"&&e.group!==2&&validSymbol(e.unicode)).map(e=>({u:e.unicode,l:e.label,t:(e.tags??[]).join(" "),g:e.group as number,...(e.skins?.length?{s:e.skins.map(x=>x.unicode).filter(validSymbol)}:{})}));
    return {groups:messages.groups.filter(g=>g.order!==2).sort((a,b)=>a.order-b.order).map(g=>({key:g.order,name:g.message})),items};
  });
  return catalog;
}
const RECENT_KEY="ai-xforce.recent-emoji";
const readRecent=():string[]=>{try{const v=JSON.parse(localStorage.getItem(RECENT_KEY)??"[]");return Array.isArray(v)?v.filter(validSymbol).slice(0,16):[];}catch{return [];}};
const rememberRecent=(u:string)=>{try{localStorage.setItem(RECENT_KEY,JSON.stringify([u,...readRecent().filter(x=>x!==u)].slice(0,16)));}catch{}};
export function EmojiPicker({value,onPick,onClose}:{value:string;onPick:(v:string)=>void;onClose:()=>void}){
  const [data,setData]=useState<EmojiCatalog|null>(null),[error,setError]=useState(""),[query,setQuery]=useState(""),[group,setGroup]=useState(-1),[selected,setSelected]=useState<EmojiEntry|null>(null),[choice,setChoice]=useState(value);
  const [recent]=useState(readRecent);
  useEffect(()=>{let live=true;loadCatalog().then(d=>{if(live){setData(d);if(!recent.length)setGroup(d.groups[0]?.key??0);}}).catch(()=>{if(live)setError("Emoji-Katalog konnte nicht geladen werden.");});return ()=>{live=false;};},[recent.length]);
  const list=useMemo(()=>{if(!data)return [];const q=query.trim().toLowerCase();if(q)return data.items.filter(e=>e.l.toLowerCase().includes(q)||e.t.toLowerCase().includes(q)).slice(0,240);if(group===-1)return recent.map(u=>data.items.find(e=>e.u===u||e.s?.includes(u))??{u,l:u,t:"",g:-1});return data.items.filter(e=>e.g===group).slice(0,600);},[data,query,group,recent]);
  const pick=(e:EmojiEntry)=>{setSelected(e);setChoice(e.u);};
  return <div className="dna-emoji" role="dialog" aria-label="Persönliches Symbol auswählen">
    <input type="search" placeholder="Emoji suchen, z. B. Sonne" value={query} onChange={e=>setQuery(e.target.value)} autoFocus/>
    {!query&&data&&<div className="dna-emoji-groups">{recent.length>0&&<button type="button" className={group===-1?"on":""} onClick={()=>setGroup(-1)}>Kürzlich</button>}{data.groups.map(g=><button type="button" key={g.key} className={g.key===group?"on":""} onClick={()=>setGroup(g.key)}>{g.name}</button>)}</div>}
    {error&&<p className="error">{error}</p>}{!data&&!error&&<p className="muted" role="status">Katalog wird geladen …</p>}
    <div className="dna-emoji-grid">{list.map(e=><button type="button" key={e.u} title={e.l} aria-label={e.l} aria-pressed={choice===e.u} className={choice===e.u?"on":""} onClick={()=>pick(e)}>{e.u}</button>)}</div>
    {data&&!list.length&&<p className="muted">Kein Emoji gefunden.</p>}
    {selected?.s&&<div className="dna-emoji-variants"><small>Hautton für {selected.u}</small><div>{[selected.u,...selected.s].map(u=><button type="button" key={u} aria-label={selected.l} aria-pressed={choice===u} className={choice===u?"on":""} onClick={()=>setChoice(u)}>{u}</button>)}</div></div>}
    <div className="dna-emoji-actions"><span className="muted">Auswahl: <strong>{choice||"–"}</strong></span><button type="button" className="secondary" onClick={onClose}>Abbrechen</button><button type="button" disabled={!choice||choice===value} onClick={()=>{rememberRecent(choice);onPick(choice);}}>Symbol übernehmen</button></div>
  </div>;
}

/** Visuelle Identität im Profil (UI-03): Farbpalette, eigene Hex-Farbe, Emoji mit Katalog. Das Profilbild wird im Kopfbereich geändert. */
export function IdentityEditor({p,disabled,onColor,onSymbol}:{p:Personnel;disabled:boolean;onColor:(v:string)=>void;onSymbol:(v:string)=>void}){
  const current=displayColor(p.profile.color);
  const [hex,setHex]=useState(current??"");const [picker,setPicker]=useState(false);
  useEffect(()=>setHex(displayColor(p.profile.color)??""),[p.profile.color]);
  return <article className="panel dna-card" id="profile-identity"><CardHead icon="✦" title="Visuelle Identität" sub={"Die individuelle visuelle Signatur von "+p.profile.name}/>
    <div className="identity-body">
      <div className="stack identity-colors"><div className="profile-label-row"><span className="dna-label">Farbkennung</span><small className="muted">{current?current.toUpperCase():"Keine"}</small></div>
        <div className="dna-swatches" role="radiogroup" aria-label="Farbkennung">{identityColors.map(c=><button type="button" role="radio" key={c} aria-checked={current===c} aria-label={"Farbe "+c} disabled={disabled} className={current===c?"on":""} style={{"--swatch":c} as CSSProperties} onClick={()=>onColor(c)}>{current===c?"✓":""}</button>)}</div>
        <label className="dna-hex">Individuelle Farbe<span><i style={{"--swatch":validHexColor(hex)?hex:"transparent"} as CSSProperties}/><input value={hex} maxLength={7} placeholder="#E68A40" readOnly={disabled} onChange={e=>{const v=e.target.value.trim();setHex(v);if(validHexColor(v))onColor(v.toLowerCase());}}/></span>{hex&&!validHexColor(hex)&&<small className="error">Format #RRGGBB</small>}</label>
      </div>
    </div>
    <div className="dna-symbol profile-divider"><span className="dna-label">Persönliches Symbol</span><div><span className="identity-symbol-tile">{p.profile.symbol||"–"}</span><button type="button" className="secondary" disabled={disabled} onClick={()=>setPicker(v=>!v)}>Emoji auswählen ›</button>{p.profile.symbol&&!disabled&&<button type="button" className="link-button" onClick={()=>onSymbol("")}>Entfernen</button>}</div><small className="muted">Vollständiger Unicode-Katalog mit Suche, Kategorien, Hauttönen und Flaggen.</small></div>
    {picker&&!disabled&&<EmojiPicker value={p.profile.symbol} onPick={v=>{onSymbol(v);setPicker(false);}} onClose={()=>setPicker(false)}/>}
  </article>;
}
