"use client";
import {useEffect,useState,type CSSProperties,type ReactNode} from "react";
import {validAddress,type AgentMailMode} from "@/lib/agent-mail";
import {ConfigDrawer} from "@/components/system-config-ui";
import "./email-mode.css";

/** Betriebsmodus der KI-Mitarbeiter-E-Mail (Entscheidung 2026-12-17): sichtbar wie die Autonomiestufen,
 *  als Ring mit vier Stufen, Kacheln M1–M4 und „Was gilt“. Gilt für alle KI-Mitarbeiter einer Installation. */
export const EMAIL_MODES:Record<AgentMailMode,{title:string;short:string;text:string;rules:[string,string,Tone][];consequence:string}>={
  1:{title:"Kein E-Mail-Versand",short:"Werkzeug für alle gesperrt",text:"KI-Mitarbeiter senden und empfangen keine E-Mails; das Werkzeug ist für alle gesperrt.",
    rules:[["Versand","Gesperrt","blocked"],["Absender","–","none"],["Empfang (Auslöser)","Nicht möglich","none"],["Whitelist","Ohne Wirkung","none"]],
    consequence:"Kein KI-Mitarbeiter kann danach E-Mails senden, auch bereits freigegebene nicht."},
  2:{title:"Ein gemeinsames Konto",short:"Systemkonto, Name des KI-Mitarbeiters",text:"Alle senden über das Systemkonto mit dessen Adresse; als Absendername steht der KI-Mitarbeiter. Keine eigene Adresse nötig.",
    rules:[["Versand","Nach Autonomiestufe","approval"],["Absender","Systemkonto","free"],["Empfang (Auslöser)","Nicht möglich","none"],["Whitelist","Aktiv","free"]],
    consequence:"Jeder KI-Mitarbeiter sendet danach über das Systemkonto."},
  3:{title:"Eigene Absenderadresse",short:"Systemkonto, Adresse aus der Personalakte",text:"Anmeldung über das Systemkonto, Absender ist die Adresse aus der Personalakte. Der Anbieter muss das Senden unter diesen Adressen erlauben.",
    rules:[["Versand","Nach Autonomiestufe","approval"],["Absender","Adresse der Personalakte","free"],["Empfang (Auslöser)","Nicht möglich","none"],["Whitelist","Aktiv","free"]],
    consequence:"KI-Mitarbeiter senden danach über das Systemkonto mit der Adresse aus ihrer Personalakte; wer keine Adresse hat, kann nicht senden. Lehnt der Anbieter eine Adresse ab, scheitert der Versand."},
  4:{title:"Eigenes Postfach",short:"Eigener Zugang je KI-Mitarbeiter, Empfang möglich",text:"Jeder sendet mit der Adresse aus seiner Personalakte und eigenem Zugang. Wer kein eingerichtetes Postfach hat, sendet nicht. Empfang über Auslöser in der Personalakte.",
    rules:[["Versand","Nach Autonomiestufe","approval"],["Absender","Eigenes Postfach","free"],["Empfang (Auslöser)","Möglich je Postfach","free"],["Whitelist","Aktiv","free"]],
    consequence:"KI-Mitarbeiter senden danach nur noch über ihr eigenes Postfach; wer keins hat, kann nicht senden."},
};
type Tone="free"|"approval"|"blocked"|"none";
export type ModeReadiness={label:string;ok:boolean};
const MODES=[1,2,3,4] as const;

/** Ring mit vier Segmenten; die Segmente bis zum aktuellen Modus leuchten. */
export function ModeRing({mode,size=96}:{mode:AgentMailMode;size?:number}){
  const c=2*Math.PI*22,seg=c/4;
  return <span className="email-mode-ring" style={{"--ring":size+"px"} as CSSProperties} role="img" aria-label={"E-Mail-Modus "+mode+" von 4"}>
    <svg viewBox="0 0 56 56" aria-hidden="true"><g transform="rotate(-90 28 28)">{MODES.map(m=><circle key={m} cx="28" cy="28" r="22" className={m<=mode?"on":undefined}
      strokeDasharray={(seg-3)+" "+(c-seg+3)} strokeDashoffset={-(m-1)*seg}/>)}</g></svg>
    <span aria-hidden="true">{mode}</span>
  </span>;
}

/** Kopf des Modus: im Reiter E-Mail mit „Modus ändern“, in der Übersicht kompakt als Sprung in den Reiter. */
export function EmailModeHero({mode,ready,recipient,onChange,onOpen,compact=false}:{mode:AgentMailMode;ready:ModeReadiness|null;recipient:string;onChange?:()=>void;onOpen?:()=>void;compact?:boolean}){
  const info=EMAIL_MODES[mode];
  const body=<>
    <ModeRing mode={mode} size={compact?72:96}/>
    <span className="email-mode-hero-text">
      <span className="email-mode-eyebrow">E-Mail-Modus · M{mode} / 4{compact?"":" · gilt für alle KI-Mitarbeiter"}</span>
      <strong>{info.title}</strong>
      <small>{compact?"Gilt für alle KI-Mitarbeiter · Freigabeempfänger "+(recipient||"nicht gesetzt"):info.text}</small>
    </span>
    <span className="email-mode-hero-side">
      {ready&&<span className={"email-mode-ready"+(ready.ok?" ok":"")}>{ready.label}</span>}
      {onChange&&<button type="button" onClick={onChange}>Modus ändern</button>}
      {compact&&<span className="email-mode-chevron" aria-hidden="true">›</span>}
    </span>
  </>;
  return compact&&onOpen
    ?<button type="button" className="email-mode-hero compact" onClick={onOpen} aria-label={"E-Mail-Modus M"+mode+": "+info.title+". Zum Reiter E-Mail"}>{body}</button>
    :<section className="email-mode-hero" aria-live="polite">{body}</section>;
}

/** Kacheln M1–M4; ein Klick öffnet den Wechsel mit diesem Modus vorausgewählt. */
export function EmailModeTiles({mode,onPick,disabled}:{mode:AgentMailMode;onPick:(m:AgentMailMode)=>void;disabled?:boolean}){
  return <div className="email-mode-tiles" role="group" aria-label="E-Mail-Modus wählen">
    {MODES.map(m=><button key={m} type="button" aria-pressed={m===mode} disabled={disabled} onClick={()=>onPick(m)}>
      <span className="email-mode-tile-number">M{m}</span>
      <strong>{EMAIL_MODES[m].title}</strong>
      <small>{EMAIL_MODES[m].short}</small>
      {m===mode&&<span className="email-mode-tile-check">✓ aktiv</span>}
    </button>)}
  </div>;
}

/** „Was in Modus X gilt“: Wirkung des Modus in vier Zeilen; wer ohne Freigabe senden darf, regelt die Autonomiestufe. */
export function EmailModeRules({mode,recipient}:{mode:AgentMailMode;recipient:string}){
  return <section className="config-card">
    <div className="email-mode-rules-head"><h2>Was in Modus {mode} gilt</h2><span>Freigabeempfänger: {recipient||"nicht gesetzt"}</span></div>
    <div className="email-mode-rules">{EMAIL_MODES[mode].rules.map(([label,value,tone])=><div key={label}><span>{label}</span><span className="email-mode-effect" data-effect={tone}>{value}</span></div>)}</div>
    <p className="config-note">Wer was ohne Freigabe senden darf, regelt die Autonomiestufe des KI-Mitarbeiters; der Modus legt fest, ob und worüber gesendet wird.</p>
  </section>;
}

/** Seitenpanel „E-Mail-Modus ändern“: zeigt vor dem Speichern, was sich ändert. Speichern geht nur mit gültigem Freigabeempfänger. */
export function EmailModeDrawer({current,initial,recipient,busy,error,onSave,onClose,extra}:{current:AgentMailMode;initial:AgentMailMode;recipient:string;busy:boolean;error:string;
  onSave:(mode:AgentMailMode,recipient:string)=>void;onClose:()=>void;extra?:(mode:AgentMailMode)=>ReactNode}){
  const [mode,setMode]=useState<AgentMailMode>(initial),[to,setTo]=useState(recipient);
  useEffect(()=>{setMode(initial);},[initial]);
  const changed=mode!==current||to.trim()!==recipient,valid=validAddress(to.trim());
  return <ConfigDrawer id="email-mode-drawer-title" title="E-Mail-Modus ändern" subtitle="Gilt sofort für alle KI-Mitarbeiter, auch für bereits freigegebene E-Mails." onClose={()=>{if(!busy)onClose();}}
    footer={<><button type="button" className="secondary" disabled={busy} onClick={onClose}>Abbrechen</button>
      <button type="submit" form="email-mode-form" disabled={!changed||!valid||busy}>{busy?"Wird gespeichert…":mode!==current?"M"+mode+" aktivieren":"Speichern"}</button></>}>
    <form id="email-mode-form" className="stack" onSubmit={e=>{e.preventDefault();if(changed&&valid&&!busy)onSave(mode,to.trim());}}>
      <fieldset className="email-mode-options"><legend className="chat-visually-hidden">E-Mail-Modus</legend>
        {MODES.map(m=><label key={m} className={m===mode?"selected":undefined}>
          <input type="radio" name="email-mode" checked={m===mode} onChange={()=>setMode(m)}/>
          <span><strong>M{m} · {EMAIL_MODES[m].title}{m===current&&<em>aktuell</em>}</strong><small>{EMAIL_MODES[m].text}</small></span>
        </label>)}
      </fieldset>
      {mode!==current&&<section className="email-mode-impact" role="status">
        <strong>Was sich durch M{current} → M{mode} ändert</strong>
        <p>{EMAIL_MODES[mode].consequence}</p>
        {extra?.(mode)}
      </section>}
      <label>Freigabeempfänger<input type="email" required value={to} onChange={e=>setTo(e.target.value)}/></label>
      <p className="config-note">Wer was ohne Freigabe senden darf, regelt weiter die Autonomiestufe des KI-Mitarbeiters.</p>
      {error&&<p role="alert" className="error">{error}</p>}
    </form>
  </ConfigDrawer>;
}
