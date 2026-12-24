"use client";

import {useEffect,useRef,useState,type CSSProperties} from "react";
import Link from "next/link";
import {useConfirmAction} from "@/components/confirm-dialog";
import {EmojiPicker} from "@/components/personnel-dna";
import {ImportAgent} from "@/components/import-agent";
import {parsePersonnel,type Personnel} from "@/lib/personnel-preview";
import {normalizeRuntimeAgentCreate,type RuntimeAgentCreate,type CapabilityGroup} from "@/lib/personnel-management";
import {parseHireDraftResponse,hireCreateBody,type HireDraft} from "@/lib/personnel-hire";
import {dnaTraits,dnaStyles,dnaTeamRoles,dnaTraitLabels,dnaTraitAxis,dnaLevelLabels,dnaStyleLabels,type DnaTrait,type DnaStyle,type DnaTeamRole} from "@/lib/agent-dna";
import {identityColors} from "@/lib/agent-identity";
import "./hire-agent.css";

type Step="describe"|"review"|"confirm"|"done"|"manual"|"import";
type Team={id:string;name:string};
const examples:[string,string][]=[
  ["Kundenservice für Seminare","Jemand, der Anfragen zu unseren Seminaren beantwortet: Termine, Preise, freie Plätze und Anmeldung. Freundlich, aber verbindlich. Sonderwünsche und Rabatte gehen an die Leitung."],
  ["Social-Media-Redaktion","Jemand, der aus unseren Themen regelmäßig LinkedIn-Beiträge entwirft, einen Redaktionsplan pflegt und erst nach Freigabe veröffentlicht."],
  ["Recherche-Assistenz","Jemand, der zu vorgegebenen Fragen gründlich recherchiert, Quellen prüft und die Ergebnisse als kurze, belegte Zusammenfassung liefert."],
  ["Buchhaltungs-Vorbereitung","Jemand, der Belege und Rechnungen sortiert, fehlende Angaben nachhält und die monatliche Übergabe an die Steuerberatung vorbereitet."],
];
const groupLabels:Record<CapabilityGroup,string>={Tools:"Tool",Skills:"Skill",Stakeholder:"Stakeholder",Experts:"Experte"};
const traitLabel=(t:DnaTrait)=>t==="composure"?dnaTraitAxis.composure:dnaTraitLabels[t];
const emptyManual=():RuntimeAgentCreate=>({name:"",jobTitle:"",summary:"",responsibility:"",behavior:""});

/** KI-gestützte Einstellung: Rolle beschreiben → Entwurf prüfen und anpassen → bestätigen. Der Entwurf schreibt nichts. */
export function HireAgent({teams,existing,onClose,onCreated,chatHref}:{teams:Team[];existing:Personnel[];onClose:()=>void;onCreated:(p:Personnel)=>void;chatHref?:(workflowId:string)=>string|null}){
  const {confirmAction,confirmationDialog}=useConfirmAction();
  const [step,setStep]=useState<Step>("describe"),[description,setDescription]=useState(""),[teamIds,setTeamIds]=useState<string[]>([]);
  const [busy,setBusy]=useState<""|"draft"|"revise"|"create">(""),[error,setError]=useState(""),[unavailable,setUnavailable]=useState(false),[uncertain,setUncertain]=useState(false);
  const [draft,setDraft]=useState<HireDraft|null>(null),[name,setName]=useState(""),[custom,setCustom]=useState(false),[revision,setRevision]=useState("");
  const [open,setOpen]=useState<{dna?:boolean;role?:boolean;behavior?:boolean;identity?:boolean;emoji?:boolean}>({});
  const [importing,setImporting]=useState(false),[importNotes,setImportNotes]=useState<string[]>([]);
  const [manual,setManual]=useState<RuntimeAgentCreate>(emptyManual),[created,setCreated]=useState<Personnel|null>(null);
  const abort=useRef<AbortController|null>(null);
  useEffect(()=>()=>abort.current?.abort(),[]);
  const teamNames=(ids:string[])=>ids.map(id=>teams.find(t=>t.id===id)?.name).filter(Boolean).join(" · ");
  const toggleTeam=(id:string)=>setTeamIds(v=>v.includes(id)?v.filter(x=>x!==id):[...v,id]);
  const teamChips=teams.map(t=><button type="button" key={t.id} aria-pressed={teamIds.includes(t.id)} className={"hire-chip"+(teamIds.includes(t.id)?" on":"")} disabled={!!busy} onClick={()=>toggleTeam(t.id)}>{t.name}</button>);
  const dirty=!!draft||description.trim().length>0||Object.values(manual).some(v=>typeof v==="string"&&v.trim());
  function close(){
    if(busy==="create"||importing)return;
    if(step==="done"||uncertain||!dirty){abort.current?.abort();onClose();return;}
    confirmAction({title:"Einstellung abbrechen?",description:"Beschreibung und Entwurf gehen verloren. Es wurde noch niemand eingestellt.",confirmLabel:"Abbrechen und verwerfen",danger:true,onConfirm:()=>{abort.current?.abort();onClose();}});
  }
  function patch(fn:(d:HireDraft)=>HireDraft){setDraft(d=>d?fn(d):d);}
  async function requestDraft(revise:boolean){
    if(busy)return;
    const teamId=teamIds[0]??"";
    const body=revise&&draft?{version:1,description,teamId,revision,previous:draft}:{version:1,description,teamId};
    abort.current?.abort();const controller=new AbortController();abort.current=controller;
    setBusy(revise?"revise":"draft");setError("");setUnavailable(false);
    try{
      const res=await fetch("/api/workforce/personnel",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"draftRuntimeAgent",request:body}),signal:controller.signal});
      const v=await res.json().catch(()=>({}));
      if(!res.ok){if(res.status===404)setUnavailable(true);throw Error(typeof v.error==="string"?v.error:"KI-Entwurf fehlgeschlagen. Bitte erneut versuchen.");}
      const next=parseHireDraftResponse(v);
      setDraft(next);setRevision("");setOpen({});
      if(next.teamId)setTeamIds(v=>v.length?v:[next.teamId]);
      if(!revise||!next.names.includes(name)){setName(next.names[0]);setCustom(false);}
      setStep("review");
    }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:"KI-Entwurf fehlgeschlagen.");}
    finally{if(abort.current===controller){abort.current=null;setBusy("");}}
  }
  async function create(body:RuntimeAgentCreate){
    if(busy||uncertain)return;
    let request:RuntimeAgentCreate;try{request=normalizeRuntimeAgentCreate(body);}catch(e){setError(e instanceof Error?e.message:"Ungültige Eingabe.");return;}
    setBusy("create");setError("");
    try{
      const res=await fetch("/api/workforce/personnel",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"createRuntimeAgent",draft:request})});
      const v=await res.json().catch(()=>({}));
      if(!res.ok){if(![400,413].includes(res.status))setUncertain(true);setError(typeof v.error==="string"?v.error:"Anlage nicht bestätigt.");return;}
      if(v.ok!==true||!v.record)throw Error("Anlage nicht eindeutig bestätigt.");
      const next=parsePersonnel(JSON.stringify([v.record]))[0];
      if(next.profile.name!==request.name||next.workflowId!=="runtime-"+next.memberId)throw Error("Anlage nicht eindeutig bestätigt.");
      setCreated(next);setStep("done");onCreated(next);
    }catch(e){setUncertain(true);setError((e instanceof Error?e.message:"Anlage fehlgeschlagen.")+" Bitte Stand prüfen, nicht erneut anlegen.");}
    finally{setBusy("");}
  }
  const chosen=name.trim();
  const selected=draft?.capabilities.filter(c=>c.selected)??[];
  const counts=(["Tools","Skills","Experts","Stakeholder"] as CapabilityGroup[]).map(g=>[g,selected.filter(c=>c.group===g).length] as const).filter(([,n])=>n>0);
  const swatch=(c:string)=>({"--hire-color":c}) as CSSProperties;
  const eyebrow={describe:"ROLLE BESCHREIBEN",review:"KI-ENTWURF PRÜFEN",confirm:"EINSTELLEN",done:"EINGESTELLT",manual:"MANUELL ANLEGEN",import:"IMPORTIEREN"}[step];

  return <div className="hire-backdrop" role="presentation">
    <section className="hire-panel" role="dialog" aria-modal="true" aria-labelledby="hire-title">
      <div className="hire-bar"><span className="eyebrow" id="hire-title">AI-XFORCE · NEUES TEAMMITGLIED · {eyebrow}</span>{(step==="describe"||step==="review")&&<small className="muted">Schritt {step==="describe"?1:2} von 2</small>}<button type="button" className="hire-close" aria-label="Schließen" disabled={busy==="create"||importing} onClick={close}>×</button></div>

      {step==="describe"&&<form className="hire-describe" onSubmit={e=>{e.preventDefault();void requestDraft(false);}}>
        <article className="hire-card stack">
          <span className="hire-kicker">✨ KI-GESTÜTZT EINSTELLEN</span>
          <h2>Wen brauchst du im Team?</h2>
          <p className="muted">Beschreib in ein paar Sätzen, was das neue Teammitglied für euch tun soll. Die KI entwirft daraus eine vollständige Personalakte – du prüfst und änderst alles, bevor jemand eingestellt wird.</p>
          <label>Aufgabe und Erwartung<textarea autoFocus rows={6} maxLength={2000} disabled={!!busy} value={description} placeholder="z. B. Jemand, der Anfragen zu unseren Seminaren beantwortet …" onChange={e=>setDescription(e.target.value)}/></label>
          <div className="hire-hint"><small className="muted">Tipp: Was soll die Person tun, für wen, was ist ihr wichtig, was darf sie nicht?</small><small className="muted">{description.length.toLocaleString("de-DE")} / 2.000</small></div>
          <div className="hire-chips" aria-label="Beispiele"><small className="muted">Beispiele:</small>{examples.map(([label,text])=><button type="button" key={label} className="hire-chip" disabled={!!busy} onClick={()=>setDescription(text)}>{label}</button>)}</div>
          {teams.length>0&&<div className="stack hire-teams"><span className="hire-label">Teams <small className="muted">optional, mehrere möglich</small></span><div className="hire-chips">{teamChips}</div><small className="muted">Die KI berücksichtigt, wer schon im Team ist, und grenzt die Rolle ab.</small></div>}
          <div className="hire-info"><strong>Was die KI vorschlägt</strong><small>Name · Jobtitel · Mission · Rolle und Verantwortung · Verhaltensregeln · Verhaltens-DNA · Symbol und Farbe · passende Fähigkeiten aus eurem Katalog</small></div>
          {error&&<p role="alert" className="error">{error}{unavailable&&<> <button type="button" className="link-button" onClick={()=>{setError("");setStep("manual");}}>Manuell anlegen</button></>}</p>}
          {busy==="draft"&&<p className="muted" role="status">Der Entwurf entsteht – das dauert meist etwa 20 Sekunden.</p>}
        </article>
        <div className="hire-foot"><button type="button" className="link-button" disabled={!!busy} onClick={()=>{setError("");setStep("manual");}}>Ohne KI manuell anlegen</button><button type="button" className="link-button" disabled={!!busy} onClick={()=>{setError("");setStep("import");}}>Aus Datei importieren</button><small className="muted">Noch wird nichts gespeichert.</small><span/><button type="button" className="secondary" disabled={busy==="draft"} onClick={close}>Abbrechen</button><button type="submit" className="hire-primary" disabled={!!busy||description.trim().length<20}>{busy==="draft"?"Entwurf wird erstellt …":"✨ Entwurf erstellen"}</button></div>
      </form>}

      {step==="review"&&draft&&<div className="hire-review">
        <div className="hire-banner"><span aria-hidden="true">✨</span><span><strong>KI-Entwurf – noch nicht eingestellt.</strong> Alles ist bearbeitbar; Begründungen stehen kursiv darunter.</span><button type="button" className="link-button" disabled={!!busy} onClick={()=>{setError("");setStep("describe");}}>‹ Beschreibung ändern</button></div>
        <div className="hire-hero" style={swatch(draft.color)}>
          <button type="button" className="hire-symbol" aria-label="Symbol und Farbe ändern" onClick={()=>setOpen(o=>({...o,identity:!o.identity,emoji:false}))}>{draft.symbol}</button>
          <div className="hire-identity stack">
            <span className="hire-hero-kicker">NAME WÄHLEN</span>
            <div className="hire-names" role="radiogroup" aria-label="Name">{draft.names.map(n=><button type="button" role="radio" key={n} aria-checked={!custom&&name===n} className={!custom&&name===n?"on":""} onClick={()=>{setCustom(false);setName(n);}}>{n}</button>)}{custom?<input aria-label="Eigener Name" autoFocus maxLength={100} value={name} onChange={e=>setName(e.target.value)}/>:<button type="button" role="radio" aria-checked={false} onClick={()=>{setCustom(true);setName("");}}>Eigener Name …</button>}</div>
            <input className="hire-jobtitle" aria-label="Jobtitel" maxLength={120} value={draft.jobTitle} onChange={e=>patch(d=>({...d,jobTitle:e.target.value}))}/>
            {draft.namingNote&&<small className="hire-why">{draft.namingNote}</small>}
          </div>
          <label className="hire-mission"><span className="hire-hero-kicker">◎ MISSION</span><textarea rows={4} maxLength={1000} value={draft.mission} onChange={e=>patch(d=>({...d,mission:e.target.value}))}/></label>
        </div>
        {open.identity&&<article className="hire-card stack"><span className="hire-label">Farbkennung</span><div className="hire-swatches" role="radiogroup" aria-label="Farbkennung">{identityColors.map(c=><button type="button" role="radio" key={c} aria-checked={draft.color===c} aria-label={"Farbe "+c} className={draft.color===c?"on":""} style={swatch(c)} onClick={()=>patch(d=>({...d,color:c}))}>{draft.color===c?"✓":""}</button>)}</div><div className="hire-chips"><span className="hire-label">Symbol {draft.symbol}</span><button type="button" className="secondary" onClick={()=>setOpen(o=>({...o,emoji:!o.emoji}))}>Emoji auswählen ›</button></div>{open.emoji&&<EmojiPicker value={draft.symbol} onPick={v=>{patch(d=>({...d,symbol:v}));setOpen(o=>({...o,emoji:false}));}} onClose={()=>setOpen(o=>({...o,emoji:false}))}/>}</article>}
        <div className="hire-grid">
          <div className="stack">
            <article className="hire-card stack">
              <div className="hire-card-head"><span className="hire-icon" aria-hidden="true">✧</span><div><h3>Verhaltens-DNA</h3><small className="muted">{[dnaStyleLabels[draft.dna.communication.primary],draft.dna.communication.secondary&&dnaStyleLabels[draft.dna.communication.secondary]].filter(Boolean).join(" · ")}{draft.dna.team.primary?" · Teamrolle "+[draft.dna.team.primary,draft.dna.team.secondary].filter(Boolean).join(" / "):""}</small></div><button type="button" className="link-button" onClick={()=>setOpen(o=>({...o,dna:!o.dna}))}>{open.dna?"Fertig":"Bearbeiten ›"}</button></div>
              <div className="hire-traits">{dnaTraits.map(t=><div key={t}><div className="hire-trait-head"><strong>{traitLabel(t)}</strong><small className="muted">{dnaLevelLabels[draft.dna.traits[t]-1]}</small></div>
                {open.dna?<div className="hire-steps" role="radiogroup" aria-label={traitLabel(t)}>{[1,2,3,4,5].map(n=><button type="button" role="radio" key={n} aria-checked={draft.dna.traits[t]===n} aria-label={dnaLevelLabels[n-1]} className={n<=draft.dna.traits[t]?"on":""} onClick={()=>patch(d=>({...d,dna:{...d.dna,traits:{...d.dna.traits,[t]:n}}}))}/>)}</div>:<div className="hire-bar-track"><div style={{"--hire-level":draft.dna.traits[t]*20+"%"} as CSSProperties}/></div>}
                {draft.dnaReasons[t]&&<small className="hire-why">{draft.dnaReasons[t]}</small>}</div>)}</div>
              {open.dna&&<div className="hire-dna-selects">
                <label>Kommunikation<select value={draft.dna.communication.primary} onChange={e=>{const p=e.target.value as DnaStyle;patch(d=>({...d,dna:{...d.dna,communication:{primary:p,secondary:d.dna.communication.secondary===p?null:d.dna.communication.secondary}}}));}}>{dnaStyles.map(s=><option key={s} value={s}>{dnaStyleLabels[s]}</option>)}</select></label>
                <label>Zweitstil<select value={draft.dna.communication.secondary??""} onChange={e=>{const s=(e.target.value||null) as DnaStyle|null;patch(d=>({...d,dna:{...d.dna,communication:{...d.dna.communication,secondary:s}}}));}}><option value="">Keiner</option>{dnaStyles.filter(s=>s!==draft.dna.communication.primary).map(s=><option key={s} value={s}>{dnaStyleLabels[s]}</option>)}</select></label>
                <label>Teamrolle<select value={draft.dna.team.primary??""} onChange={e=>{const p=(e.target.value||null) as DnaTeamRole|null;patch(d=>({...d,dna:{...d.dna,team:{primary:p,secondary:p&&d.dna.team.secondary!==p?d.dna.team.secondary:null}}}));}}><option value="">Keine</option>{dnaTeamRoles.map(r=><option key={r}>{r}</option>)}</select></label>
                <label>Zweitrolle<select disabled={!draft.dna.team.primary} value={draft.dna.team.secondary??""} onChange={e=>{const s=(e.target.value||null) as DnaTeamRole|null;patch(d=>({...d,dna:{...d.dna,team:{...d.dna.team,secondary:s}}}));}}><option value="">Keine</option>{dnaTeamRoles.filter(r=>r!==draft.dna.team.primary).map(r=><option key={r}>{r}</option>)}</select></label>
              </div>}
              {!open.dna&&(draft.dnaReasons.communication||draft.dnaReasons.team)&&<small className="hire-why">{[draft.dnaReasons.communication,draft.dnaReasons.team].filter(Boolean).join(" · ")}</small>}
            </article>
            <article className="hire-card stack">
              <div className="hire-card-head"><span className="hire-icon" aria-hidden="true">↗</span><div><h3>Rolle und Verantwortung</h3><small className="muted">Kernaufgaben, Grenzen, Übergaben</small></div><button type="button" className="link-button" onClick={()=>setOpen(o=>({...o,role:!o.role}))}>{open.role?"Fertig":"Ganz anzeigen ›"}</button></div>
              {open.role?<><label>Kurzbeschreibung<textarea rows={2} maxLength={1000} value={draft.summary} onChange={e=>patch(d=>({...d,summary:e.target.value}))}/></label><label>Rolle und Verantwortung<textarea rows={14} maxLength={20000} value={draft.responsibility} onChange={e=>patch(d=>({...d,responsibility:e.target.value}))}/></label></>:<p className="hire-clamp">{draft.responsibility}</p>}
            </article>
            <article className="hire-card stack">
              <div className="hire-card-head"><span className="hire-icon" aria-hidden="true">❝</span><div><h3>Verhaltensregeln</h3><small className="muted">Nur das Individuelle – Grundregeln gelten ohnehin</small></div><button type="button" className="link-button" onClick={()=>setOpen(o=>({...o,behavior:!o.behavior}))}>{open.behavior?"Fertig":"Bearbeiten ›"}</button></div>
              {open.behavior?<textarea aria-label="Verhaltensregeln" rows={12} maxLength={20000} value={draft.behavior} onChange={e=>patch(d=>({...d,behavior:e.target.value}))}/>:<p className="hire-clamp">{draft.behavior}</p>}
            </article>
          </div>
          <div className="stack">
            <article className="hire-card stack">
              <div className="hire-card-head"><span className="hire-icon" aria-hidden="true">⚙</span><div><h3>Fähigkeiten</h3><small className="muted">{selected.length} von {draft.capabilities.length} Vorschlägen ausgewählt · nur aus eurem Katalog</small></div></div>
              {draft.capabilities.length?draft.capabilities.map((c,i)=><label key={c.group+c.name} className="hire-cap"><input type="checkbox" checked={c.selected} onChange={e=>patch(d=>({...d,capabilities:d.capabilities.map((x,j)=>j===i?{...x,selected:e.target.checked}:x)}))}/><span><strong>{c.name}</strong> <small className="muted">· {groupLabels[c.group]}</small>{c.reason&&<small className="hire-why">{c.reason}</small>}</span></label>):<p className="muted">Keine Fähigkeiten vorgeschlagen. Sie lassen sich später in der Personalakte freigeben.</p>}
            </article>
            <article className="hire-card stack">
              <div className="hire-card-head"><span className="hire-icon" aria-hidden="true">♧</span><div><h3>Teams</h3><small className="muted">{teamNames(teamIds)||"Kein Team"}</small></div></div>
              {teams.length>0&&<div className="hire-chips" role="group" aria-label="Teams">{teamChips}</div>}
              {draft.teamNote&&<small className="hire-why">{draft.teamNote}</small>}
            </article>
          </div>
        </div>
        {error&&<p role="alert" className="error">{error}</p>}
        <div className="hire-foot hire-revise"><input aria-label="Anpassungswunsch" maxLength={500} disabled={!!busy} placeholder="Anpassungswunsch, z. B. „etwas förmlicher“ oder „ohne Kalender“ …" value={revision} onChange={e=>setRevision(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&revision.trim()){e.preventDefault();void requestDraft(true);}}}/><button type="button" className="secondary" disabled={!!busy||!revision.trim()} onClick={()=>void requestDraft(true)}>{busy==="revise"?"Wird überarbeitet …":"↻ Überarbeiten"}</button><button type="button" className="secondary" disabled={!!busy} onClick={()=>confirmAction({title:"Entwurf verwerfen?",description:"Der KI-Entwurf geht verloren. Die Beschreibung bleibt erhalten.",confirmLabel:"Verwerfen",danger:true,onConfirm:()=>{setDraft(null);setStep("describe");}})}>Verwerfen</button><button type="button" className="hire-primary" disabled={!!busy||!chosen} onClick={()=>{setError("");try{normalizeRuntimeAgentCreate(hireCreateBody(draft,chosen,teamIds));setStep("confirm");}catch(e){setError(e instanceof Error?e.message:"Ungültige Angaben.");}}}>{chosen?chosen+" einstellen":"Name wählen"}</button></div>
      </div>}

      {step==="confirm"&&draft&&<article className="hire-card hire-confirm stack">
        <h2>{chosen} {draft.symbol} einstellen?</h2>
        <dl><dt>Jobtitel</dt><dd>{draft.jobTitle}</dd><dt>Personalakte</dt><dd>Version 1.0 mit Mission und DNA</dd><dt>Fähigkeiten</dt><dd>{counts.length?counts.map(([g,n])=>n+" "+(g==="Experts"?(n===1?"Experte":"Experten"):g==="Stakeholder"?"Stakeholder":g==="Tools"?(n===1?"Tool":"Tools"):(n===1?"Skill":"Skills"))).join(" · "):"Keine"}</dd><dt>{teamIds.length>1?"Teams":"Team"}</dt><dd>{teamNames(teamIds)||"Kein Team"}</dd><dt>Laufzeit</dt><dd>Gemeinsame Agent-Runtime</dd></dl>
        <p className="muted">{chosen} ist danach sofort im Chat erreichbar. Externe E-Mails werden weiterhin nur nach deiner Freigabe versendet.</p>
        {error&&<p role="alert" className="error">{error}</p>}
        <div className="hire-actions"><button type="button" className="secondary" disabled={busy==="create"||uncertain} onClick={()=>{setError("");setStep("review");}}>Zurück</button>{uncertain?<button type="button" className="secondary" onClick={onClose}>Schließen und Stand prüfen</button>:<button type="button" className="hire-primary" disabled={busy==="create"} onClick={()=>void create(hireCreateBody(draft,chosen,teamIds))}>{busy==="create"?"Wird eingestellt …":"Jetzt einstellen"}</button>}</div>
      </article>}

      {step==="manual"&&<form className="hire-card hire-manual stack" onSubmit={e=>{e.preventDefault();void create(manual);}}>
        <h2>Neues Teammitglied manuell anlegen</h2>
        <p className="muted">Der neue Mitarbeiter nutzt die gemeinsame Agent Runtime. Mission, DNA, Fähigkeiten und Team lassen sich anschließend in der Personalakte festlegen.</p>
        <label>Name<input autoFocus required maxLength={100} disabled={!!busy||uncertain} value={manual.name} onChange={e=>setManual(d=>({...d,name:e.target.value}))}/></label>
        <label>Jobtitel<input required maxLength={120} disabled={!!busy||uncertain} value={manual.jobTitle} onChange={e=>setManual(d=>({...d,jobTitle:e.target.value}))}/></label>
        <label>Kurzbeschreibung<textarea rows={2} maxLength={1000} disabled={!!busy||uncertain} value={manual.summary} onChange={e=>setManual(d=>({...d,summary:e.target.value}))}/></label>
        <label>Verantwortung und Auftrag<textarea required rows={4} maxLength={20000} disabled={!!busy||uncertain} value={manual.responsibility} onChange={e=>setManual(d=>({...d,responsibility:e.target.value}))}/></label>
        <label>Verhaltensregeln und Tonalität<textarea required rows={4} maxLength={20000} disabled={!!busy||uncertain} value={manual.behavior} onChange={e=>setManual(d=>({...d,behavior:e.target.value}))}/></label>
        {error&&<p role="alert" className="error">{error}</p>}
        <div className="hire-actions">{!unavailable&&!uncertain&&<button type="button" className="link-button" disabled={!!busy} onClick={()=>{setError("");setStep("describe");}}>‹ Mit KI-Unterstützung</button>}<span/>{uncertain?<button type="button" className="secondary" onClick={onClose}>Schließen und Stand prüfen</button>:<button type="submit" className="hire-primary" disabled={!!busy}>{busy==="create"?"Wird eingestellt …":"Neues Teammitglied einstellen"}</button>}</div>
      </form>}

      {step==="import"&&<ImportAgent teams={teams} existing={existing} onBack={()=>setStep("describe")} onClose={onClose} onBusy={setImporting} onImported={(next,notes)=>{setCreated(next);setImportNotes(notes);setStep("done");onCreated(next);}}/>}

      {step==="done"&&created&&<article className="hire-card hire-done stack">
        <span className="hire-done-icon" aria-hidden="true">✓</span>
        <h2>{created.profile.name} ist eingestellt.</h2>
        <p className="muted">Personalakte {created.version} · Ansicht und Pflege wie bei allen Teammitgliedern</p>
        {importNotes.map(n=><p key={n} role="alert" className="error">{n}</p>)}
        <div className="hire-actions">{created.workflowId&&chatHref?.(created.workflowId)&&<Link className="hire-primary hire-link" href={chatHref(created.workflowId)!}>Chat starten</Link>}<button type="button" className="secondary" onClick={onClose}>Personalakte öffnen</button></div>
      </article>}
    </section>
    {confirmationDialog}
  </div>;
}
