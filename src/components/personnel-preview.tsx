"use client";

import {useEffect,useId,useRef,useState,type CSSProperties} from "react";
import Link from "next/link";
import {useConfirmAction} from "@/components/confirm-dialog";
import {HireAgent} from "@/components/hire-agent";
import {providerForModel,providerLabel,descriptionForModel} from "@/lib/model-settings";
import {fields,parsePersonnel,type Personnel,type ProfileField} from "@/lib/personnel-preview";
import {basicAbilities,parseReadOnlyModel,headerModel,type ReadOnlyModel,editableFields,editablePersonnel,validEditableMail,applyEditable,capabilityKeys,capabilityDiff,sameCapabilityPolicy,capabilityPolicyWithinCatalog,capabilityDisplayLabel,capabilityMatchesQuery,parseLiveCapabilities,type CapabilityGroup,type CapabilityPolicy,type LiveCapabilities,type PersonnelHistory,isRuntimeAgentId,personnelDismissalAvailability,confirmedPersonnelDismissal} from "@/lib/personnel-management";
import "./personnel-preview.css";
import {workflowEditorUrl} from "@/lib/n8n-links";
import {avatarDataUrl} from "@/lib/avatar-image";
import {validPersonnelAvatar} from "@/lib/avatar-policy";
import {parseAvatarImages,avatarFileFromDataUrl,type AvatarStyle} from "@/lib/personnel-avatar";
import {AvatarDialog} from "@/components/avatar-dialog";
import {ImprovementLog} from "@/components/improvement-log";
import {MemoryPanel,MemoryTile} from "@/components/memory-panel";
import {DnaOverview,DnaTab,IdentityEditor,CardHead,EditLink,AiButton} from "@/components/personnel-dna";
import {suggestLabels,suggestTextTopics,parseSuggestion,applySuggestion,type SuggestTopic,type SuggestMode} from "@/lib/personnel-hire";
import {displayColor} from "@/lib/agent-identity";
import {personnelChanges,changeSummary,type PersonnelChange} from "@/lib/personnel-changes";
import {AUTONOMY_EFFECT_LABELS,DEFAULT_AUTONOMY,mailRecipients,toolEffectChip} from "@/lib/autonomy";
import {AutonomyBadge,AutonomyControl} from "@/components/autonomy-control";
import {AgentTriggers} from "@/components/agent-triggers";
import {agentFileName,buildAgentFile,exportCapabilities} from "@/lib/agent-file";

const tabs=["Übersicht","Profil","DNA","Fähigkeiten","Erinnerungen","Versionen"] as const;
type Tab=typeof tabs[number];
const capabilityLabels:Record<CapabilityGroup,string>={Tools:"Tools",Skills:"Skills",Stakeholder:"Stakeholder",Experts:"Experten"};
const capabilityOrder:CapabilityGroup[]=["Tools","Skills","Experts","Stakeholder"];
function CapabilityHelp({name,description}:{name:string;description?:string}){
 const id=useId();
 return <span className="personnel-role-help capability-help"><button type="button" className="personnel-role-help-button" aria-label={"Erklärung: "+name} aria-describedby={id} onClick={e=>e.currentTarget.focus()} onKeyDown={e=>{if(e.key==="Escape")e.currentTarget.blur();}}>?</button><span className="personnel-role-tooltip" role="tooltip" id={id}>{description||"Keine Beschreibung verfügbar."}</span></span>;
}
const PencilIcon=()=><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>;

function Avatar({p,large=false}:{p:Personnel;large?:boolean}){
  const [failed,setFailed]=useState(false);const url=p.profile.image;
  useEffect(()=>setFailed(false),[url]);
  const safe=/^https:\/\//i.test(url)||/^data:image\/(png|jpeg|webp|gif);base64,/i.test(url);
  const color=displayColor(p.profile.color);
  return <span className={"personnel-avatar"+(large?" large":"")+(color?" with-color":"")} style={color?{"--agent-color":color} as CSSProperties:undefined}>{safe&&!failed?<img src={url} alt="" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>:p.profile.name.slice(0,2).toUpperCase()}</span>;
}
function ChangeList({changes}:{changes:PersonnelChange[]}){
  if(!changes.length)return <p className="muted">Keine fachliche Änderung.</p>;
  return <div className="change-list">{changes.map(c=><div key={c.key} className={"change-item "+c.kind}><strong>{c.label}{c.from?": "+c.from+" → "+c.to:" "+c.to}</strong>{c.note&&<small>{c.note}</small>}</div>)}</div>;
}
/** embedded: Darstellung im Seitenfenster der Teams-Ansicht (Auswahl über die Personalakten-Spalte, Chat und Schließen oben). */
/** onDismissed: Seitenfenster schließen und die Meldung in der Ansicht darunter zeigen, statt die nächste Personalakte zu öffnen. */
export type PersonnelEmbedding={onClose:()=>void;onDismissed:(workflowId:string,message:string,purged:boolean)=>void;chatHref?:(workflowId:string)=>string|null;titleId?:string};
export function PersonnelPreview({initialAgent,initialCreate=false,admin,onEditState,onSaved,embedded}:{initialAgent?:string;initialCreate?:boolean;admin:boolean;onEditState?:(dirty:boolean,busy:boolean)=>void;onSaved?:()=>void;embedded?:PersonnelEmbedding}){
  const {confirmAction,confirmationDialog,confirmationOpen}=useConfirmAction();
  const [data,setData]=useState<Personnel[]>([]),[original,setOriginal]=useState<Personnel[]>([]),[id,setId]=useState<number|null>(null),[tab,setTab]=useState<Tab>("Übersicht"),[query,setQuery]=useState(""),[error,setError]=useState(""),[notice,setNotice]=useState(""),[masterVersion,setMasterVersion]=useState(""),[showImage,setShowImage]=useState(false),[preview,setPreview]=useState(""),[loading,setLoading]=useState(true),[reload,setReload]=useState(0);
  const [serverWriteEnabled,setWriteEnabled]=useState(false),[saving,setSaving]=useState(false),[confirmSave,setConfirmSave]=useState(false),[uncertain,setUncertain]=useState(false),[detailBusy,setDetailBusy]=useState(false),[detailError,setDetailError]=useState(""),[caps,setCaps]=useState<LiveCapabilities|null>(null),[history,setHistory]=useState<PersonnelHistory[]>([]);
  const capabilityLabel=(name:string,group:string)=>capabilityDisplayLabel(name,group,caps?.stakeholderLabels);
  const [showTriggers,setShowTriggers]=useState(false),[triggerCount,setTriggerCount]=useState<{active:number;total:number}|null>(null),[triggersMissing,setTriggersMissing]=useState(false);
  const [capDraft,setCapDraft]=useState<CapabilityPolicy|null>(null),[capCategory,setCapCategory]=useState<CapabilityGroup>("Tools"),[capQuery,setCapQuery]=useState(""),[capFilter,setCapFilter]=useState<"all"|"on"|"off">("all"),[compare,setCompare]=useState<string|null>(null);
  const [createEnabled,setCreateEnabled]=useState(false),[hiring,setHiring]=useState(false);
  const [avatarDialog,setAvatarDialog]=useState(false),[avatarUndo,setAvatarUndo]=useState<{memberId:number;image:string}|null>(null);
  const [aiUndo,setAiUndo]=useState<Partial<Record<SuggestTopic,{responsibility:string;behavior:string;dna:Personnel["dna"]}>>>({});
  const [aiBusy,setAiBusy]=useState<SuggestTopic|null>(null),[aiError,setAiError]=useState<{topic:SuggestTopic;message:string}|null>(null),[aiDone,setAiDone]=useState<SuggestTopic[]>([]);
  const [dismissEnabled,setDismissEnabled]=useState(false),[dismissibleIds,setDismissibleIds]=useState<number[]>([]),[dismissTarget,setDismissTarget]=useState<Personnel|null>(null),[purgeEnabled,setPurgeEnabled]=useState(false),[purge,setPurge]=useState(false);
  const [dismissHelpMember,setDismissHelpMember]=useState<number|null>(null);
  const [missionEdit,setMissionEdit]=useState(false),[exporting,setExporting]=useState(false);
  const lastLoad=useRef(0),hireRequested=useRef(initialCreate),avatarLock=useRef(false);
  const [teamNames,setTeamNames]=useState<Record<string,string>>({}),[teamBusy,setTeamBusy]=useState<string|null>(null);
  const [n8nMainUrl,setN8nMainUrl]=useState("");const [contactOptions,setContactOptions]=useState<{personId:string;name:string}[]>([]);
  const [customModel,setCustomModel]=useState<{memberId:number;model:ReadOnlyModel|null}|null>(null);
  const p=data.find(r=>r.memberId===id),base=original.find(r=>r.memberId===id);
  const showCustomModel=!!(admin&&base?.workflowId&&!base.modelConfiguration&&!isRuntimeAgentId(base.workflowId));
  const writeEnabled=admin&&serverWriteEnabled;
  const mailValid=!p?.mailConfiguration||validEditableMail({email:p.profile.email,signature:p.mailConfiguration.signature});
  const workflowUrl=admin&&!isRuntimeAgentId(base?.workflowId)?workflowEditorUrl(n8nMainUrl,base?.workflowId):null;
  const runtimeLabel=p?.modelConfiguration?"Universal Agent":"Custom Agent";
  const languages=[...new Set(["Deutsch","Englisch",p?.profile.language??""].filter(Boolean))];
  const timezones=(()=>{let list:string[]=[];try{list=Intl.supportedValuesOf("timeZone");}catch{}return [...new Set([p?.profile.timezone??"",...list].filter(Boolean))];})();
  function update(fn:(p:Personnel)=>Personnel){if(!writeEnabled||saving||uncertain||capDirty)return;setData(rows=>rows.map(r=>r.memberId===id?fn(r):r));setNotice("");setPreview("");}
  function field(key:ProfileField,value:string){update(r=>({...r,profile:{...r.profile,[key]:value}}));}
  useEffect(()=>{
    let cancelled=false;
    const controller=new AbortController();
    setLoading(true);setError("");
    void (async()=>{try{
      const response=await fetch("/api/workforce/personnel",{cache:"no-store",signal:controller.signal});
      const value=await response.json();
      if(!response.ok||value.version!==1||!Array.isArray(value.rows))throw Error(value.error||"Personalakten konnten nicht geladen werden.");
      if(admin&&value.admin!==true)throw Error("Verwaltungsberechtigung nicht mehr verfügbar. Bitte Seite neu laden.");
      const rows=value.rows.length?parsePersonnel(JSON.stringify(value.rows)):[];
      rows.sort((a,b)=>Number(a.profile.employeeType==="Human")-Number(b.profile.employeeType==="Human")||a.memberId-b.memberId);
      if(cancelled)return;
      setN8nMainUrl(typeof value.n8nMainUrl==="string"?value.n8nMainUrl:"");
      setContactOptions(Array.isArray(value.contactOptions)?value.contactOptions.filter((o:{personId?:unknown;name?:unknown})=>typeof o.personId==="string"&&/^portal:[a-f0-9]{40}$/.test(o.personId)&&typeof o.name==="string").slice(0,500):[]);
      setTeamNames(Object.fromEntries((Array.isArray(value.teams)?value.teams:[]).filter((t:{id?:unknown;name?:unknown})=>typeof t.id==="string"&&typeof t.name==="string").map((t:{id:string;name:string})=>[t.id,t.name])));
      setWriteEnabled(admin&&value.admin===true&&value.writeEnabled===true);setCreateEnabled(admin&&value.admin===true&&value.createEnabled===true);const dismissal=personnelDismissalAvailability(admin&&value.admin===true&&value.dismissEnabled===true,value.dismissibleMemberIds,rows);setDismissEnabled(dismissal.enabled);setDismissibleIds(dismissal.memberIds);setPurgeEnabled(dismissal.enabled&&value.dismissPurgeEnabled===true);setUncertain(false);lastLoad.current=Date.now();setData(rows);setOriginal(rows);setId(old=>rows.some(r=>r.memberId===old)?old:rows.find(r=>r.workflowId===initialAgent)?.memberId??rows[0]?.memberId??null);setPreview("");setShowImage(false);
      if(hireRequested.current){hireRequested.current=false;if(admin&&value.admin===true&&value.createEnabled===true&&value.writeEnabled===true)setHiring(true);else setError("Diese AI-Workforce unterstützt die Einstellung derzeit nicht.");}
    }catch(e){if(!cancelled){setData([]);setOriginal([]);setId(null);setCaps(null);setHistory([]);setCapDraft(null);setPreview("");setWriteEnabled(false);setCreateEnabled(false);setDismissEnabled(false);setDismissibleIds([]);setError(e instanceof Error?e.message:"Laden fehlgeschlagen.");}}
    finally{if(!cancelled)setLoading(false);}})();
    return ()=>{cancelled=true;controller.abort();};
  },[reload,initialAgent,admin]);
  useEffect(()=>{
    setCustomModel(null);
    if(!id||loading||!showCustomModel)return;
    const controller=new AbortController();let cancelled=false;
    void (async()=>{try{const res=await fetch("/api/workforce/personnel?view=model&memberId="+id,{cache:"no-store",signal:controller.signal});if(!res.ok)throw Error("Modellansicht nicht verfügbar.");const model=parseReadOnlyModel(await res.json(),id);if(!cancelled)setCustomModel({memberId:id,model});}catch{if(!cancelled)setCustomModel({memberId:id,model:null});}})();
    return ()=>{cancelled=true;controller.abort();};
  },[id,loading,showCustomModel,base?.workflowId,base?.version]);
  const currentCustomModel=customModel?.memberId===id?customModel:null;
  const profileDirty=JSON.stringify(data)!==JSON.stringify(original);
  const capDirty=!!(caps?.policyEditable&&capDraft&&!sameCapabilityPolicy(caps.policy,capDraft));
  const dirty=profileDirty||capDirty;
  const locked=!writeEnabled||saving||uncertain||capDirty;
  const canEdit=(k:ProfileField)=>editableFields.some(f=>f===k)&&!locked;
  // Auslöser-Kachel: Anzahl unabhängig vom versionierten Fähigkeiten-Entwurf (Auslöser gelten sofort).
  const triggerMember=tab==="Fähigkeiten"&&p?.workflowId&&p.profile.employeeType==="AI"?p.memberId:null;
  useEffect(()=>{
    // Auslöser ist beim Öffnen der Fähigkeiten (und beim Wechsel des Mitarbeiters) vorausgewählt.
    setTriggerCount(null);setTriggersMissing(false);setShowTriggers(triggerMember!==null);if(triggerMember===null)return;
    const controller=new AbortController();
    // 404: Workforce ohne Auslöser-Fassade (nicht unterstütztes Modul) → Kachel ausblenden, Tools vorauswählen. Andere Fehler zeigt die Kachel ehrlich an.
    void fetch("/api/workforce/triggers?memberId="+triggerMember,{cache:"no-store",signal:controller.signal}).then(r=>{if(r.status===404){setTriggersMissing(true);setShowTriggers(false);}return r.ok?r.json():null;}).then(d=>{if(Array.isArray(d?.triggers))setTriggerCount({active:d.triggers.filter((t:{status?:string})=>t.status==="active").length,total:d.triggers.length});}).catch(()=>{});
    return()=>controller.abort();
  },[triggerMember]);
  useEffect(()=>{onEditState?.(dirty||hiring,saving||detailBusy||confirmSave||hiring||!!dismissTarget||confirmationOpen||!!aiBusy);return()=>onEditState?.(false,false);},[dirty,saving,detailBusy,confirmSave,hiring,dismissTarget,confirmationOpen,onEditState]);
  useEffect(()=>{if(!dirty&&!hiring)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);},[dirty,hiring]);
  const capEditable=!!(writeEnabled&&caps?.policyEditable&&capDraft&&caps.personnelVersion===base?.version&&!profileDirty&&!saving&&!uncertain&&!detailBusy);
  const capValid=!!(caps?.policyEditable&&capDraft&&capabilityPolicyWithinCatalog(capDraft,caps.catalog));
  // Kachelzeile schon während des Lesens zeigen (Anzahlen aus der Personalakte), damit nichts nach unten rutscht.
  const capsPending=!!p?.workflowId&&!caps&&!detailError;
  const capTiles=!!(caps?.policyEditable&&capDraft)||!!(capsPending&&admin&&p?.capabilityCounts);
  const capChanges=caps?.policyEditable&&capDraft?capabilityDiff(caps.policy,capDraft):[];
  function selectTab(t:Tab,confirmed=false){
    if(t===tab||saving||detailBusy||confirmSave||(!admin&&t==="Versionen"))return;
    if(capDirty&&t!=="Fähigkeiten"&&!confirmed){confirmAction({title:"Fähigkeitenänderungen verwerfen?",description:"Ungespeicherte Änderungen an Tools, Skills oder anderen Fähigkeiten gehen verloren.",confirmLabel:"Verwerfen & wechseln",danger:true,onConfirm:()=>selectTab(t,true)});return;}
    if(t!=="Fähigkeiten"){setCapDraft(null);setCaps(null);}else setShowImage(false);
    setTab(t);setPreview("");
  }
  function toggleCapability(group:CapabilityGroup,name:string){
    if(!capEditable||!capDraft||!caps?.policyEditable)return;
    const active=capDraft.groups[group].includes(name);
    if(!active&&!caps.catalog[group].includes(name))return;
    setCapDraft({...capDraft,groups:{...capDraft.groups,[group]:active?capDraft.groups[group].filter(t=>t!==name):[...capDraft.groups[group],name].sort()}});setNotice("");
  }
  useEffect(()=>{
    function visible(){if(document.visibilityState==="visible"&&!dirty&&!saving&&!detailBusy&&!confirmSave&&!hiring&&!dismissTarget&&!confirmationOpen&&!showImage&&!avatarDialog&&!avatarLock.current&&Date.now()-lastLoad.current>=30000)setReload(v=>v+1);}
    document.addEventListener("visibilitychange",visible);return ()=>document.removeEventListener("visibilitychange",visible);
  },[dirty,saving,detailBusy,confirmSave,hiring,dismissTarget,confirmationOpen,showImage]);
  useEffect(()=>{
    setCaps(null);setCapDraft(null);setCapQuery("");setHistory([]);setDetailError("");setPreview("");setDetailBusy(false);
    if(!id||loading||!["Fähigkeiten","Versionen"].includes(tab)||(!admin&&tab==="Versionen"))return;
    if(tab==="Fähigkeiten"&&!base?.workflowId)return;
    const controller=new AbortController();let cancelled=false;setDetailBusy(true);
    void (async()=>{try{const view=tab==="Fähigkeiten"?"capabilities":"history";const res=await fetch("/api/workforce/personnel?view="+view+"&memberId="+id,{cache:"no-store",signal:controller.signal});const v=await res.json();if(!res.ok||v.memberId!==id){if(cancelled)return;if(!admin&&(res.status===401||res.status===403||res.status===404)){setData([]);setOriginal([]);setId(null);setReload(n=>n+1);}throw Error(v.error||"Detailansicht nicht verfügbar.");}if(cancelled)return;if(view==="capabilities"){setCaps(v);if(v.policyEditable===true)setCapDraft(v.policy);}else setHistory(Array.isArray(v.history)?v.history:[]);}catch(e){if(!cancelled)setDetailError(e instanceof Error?e.message:"Detailansicht nicht verfügbar.");}finally{if(!cancelled)setDetailBusy(false);}})();
    return ()=>{cancelled=true;controller.abort();};
  },[id,tab,loading,base?.version,base?.workflowId,admin]);
  function reloadPersonnel(){const reload=()=>{setConfirmSave(false);setCaps(null);setCapDraft(null);setReload(v=>v+1);};if(dirty){confirmAction({title:"Ungespeicherte Änderungen verwerfen?",description:"Die Personalakte wird neu geladen. Deine ungespeicherten Änderungen gehen verloren.",confirmLabel:"Verwerfen & neu laden",danger:true,onConfirm:reload});return;}reload();}
  function goAutonomy(){selectTab("Profil");window.setTimeout(()=>{const el=document.getElementById("profile-autonomy");if(!el)return;el.scrollIntoView({behavior:"smooth",block:"start"});el.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]:not(:disabled)')?.focus({preventScroll:true});},60);}
  function goEdit(t:"Profil"|"DNA",anchor:string){selectTab(t);window.setTimeout(()=>{const el=document.getElementById(anchor);if(!el)return;el.scrollIntoView({behavior:"smooth",block:"start"});el.querySelector<HTMLElement>("input:not([type=hidden]),textarea,select,button")?.focus({preventScroll:true});},60);}
  function selectMember(memberId:number,confirmed=false){if(memberId===id||saving||dismissTarget)return;if(dirty&&!confirmed){confirmAction({title:"Ungespeicherte Änderungen verwerfen?",description:"Beim Wechsel der Personalakte gehen deine ungespeicherten Änderungen verloren.",confirmLabel:"Verwerfen & wechseln",danger:true,onConfirm:()=>selectMember(memberId,true)});return;}setData(original);setCapDraft(null);setCaps(null);setCapCategory("Tools");setConfirmSave(false);setId(memberId);setDismissHelpMember(null);setTab("Übersicht");setShowImage(false);setPreview("");setNotice("");setMissionEdit(false);}
  async function suggest(topic:SuggestTopic,instruction="",mode:SuggestMode="replace"){
    if(!p||!writeEnabled||saving||uncertain||capDirty||aiBusy)return;
    const memberId=p.memberId,before={responsibility:p.responsibility,behavior:p.behavior,dna:p.dna};
    const current={name:p.profile.name,jobTitle:p.profile.jobTitle,summary:p.profile.summary,mission:p.profile.mission,responsibility:p.responsibility,behavior:p.behavior,dna:p.dna,teamIds:p.teamIds??[]};
    const extend=mode==="extend"&&suggestTextTopics.includes(topic)&&!!current[topic as "responsibility"|"behavior"].trim();
    setAiBusy(topic);setAiError(null);setAiDone(d=>d.filter(x=>x!==topic));
    try{
      const res=await fetch("/api/workforce/personnel",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"suggestPersonnelField",request:{version:1,field:topic,current,...(instruction?{instruction}:{}),...(extend?{mode:"extend"}:{})}})});
      const v=await res.json().catch(()=>({}));
      if(!res.ok)throw Error(typeof v.error==="string"?v.error:"KI-Vorschlag fehlgeschlagen.");
      const value=parseSuggestion(v,topic);
      setData(rows=>rows.map(r=>r.memberId===memberId?applySuggestion(r,topic,value):r));setNotice("");setPreview("");setAiDone(d=>d.includes(topic)?d:[...d,topic]);setAiUndo(u=>({...u,[topic]:before}));
    }catch(e){setAiError({topic,message:e instanceof Error?e.message:"KI-Vorschlag fehlgeschlagen."});}
    finally{setAiBusy(null);}
  }
  function undoSuggestion(topic:SuggestTopic){
    const before=aiUndo[topic];if(!p||!before||aiBusy||saving)return;
    const memberId=p.memberId;
    setData(rows=>rows.map(r=>r.memberId!==memberId?r:topic==="responsibility"||topic==="behavior"?{...r,[topic]:before[topic]}:{...r,dna:before.dna}));
    setAiUndo(u=>{const next={...u};delete next[topic];return next;});setAiDone(d=>d.filter(x=>x!==topic));setPreview("");
  }
  useEffect(()=>{setAiError(null);setAiDone([]);setAiUndo({});setAvatarDialog(false);setAvatarUndo(null);},[id]);
  useEffect(()=>{if(!profileDirty){setAiDone([]);setAiUndo({});}},[profileDirty]);
  const ai=(topic:SuggestTopic)=>writeEnabled&&<AiButton label={suggestLabels[topic]} busy={aiBusy===topic} done={aiDone.includes(topic)} disabled={!!aiBusy||saving||uncertain||capDirty} error={aiError?.topic===topic?aiError.message:undefined} textMode={suggestTextTopics.includes(topic)} hasText={!!p&&suggestTextTopics.includes(topic)&&!!p[topic as "responsibility"|"behavior"].trim()} onRun={(instruction,mode)=>void suggest(topic,instruction,mode)} onUndo={aiUndo[topic]?()=>undoSuggestion(topic):undefined}/>;
  function beginDismiss(){
    if(!admin||!dismissEnabled||!base||!dismissibleIds.includes(base.memberId)||dirty||saving||uncertain||loading||detailBusy||confirmSave||hiring)return;
    setError("");setPurge(false);setDismissTarget(base);
  }
  async function dismissAgent(){
    const target=dismissTarget,wipe=purgeEnabled&&purge;
    if(!admin||!dismissEnabled||!target||!dismissibleIds.includes(target.memberId)||saving||dirty||uncertain)return;
    setSaving(true);setError("");setNotice("");
    try{
      const res=await fetch("/api/workforce/personnel",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"dismissRuntimeAgent",memberId:target.memberId,expectedVersion:target.version,...(wipe?{purge:true}:{})})});
      const v=await res.json();
      if(!res.ok||!confirmedPersonnelDismissal(v,target))throw Error(v.error||"Entlassung nicht eindeutig bestätigt. Bitte Stand prüfen.");
      const message=target.profile.name+(wipe?" wurde entlassen. Alle Daten wurden gelöscht.":" wurde entlassen. Die Personalakte wurde archiviert.");
      if(embedded){onSaved?.();embedded.onDismissed(target.workflowId??"",message,wipe);return;}
      setData(old=>old.filter(r=>r.memberId!==target.memberId));setOriginal(old=>old.filter(r=>r.memberId!==target.memberId));setDismissibleIds(old=>old.filter(id=>id!==target.memberId));setId(null);setTab("Übersicht");setQuery("");setNotice(message);setCaps(null);setCapDraft(null);setPreview("");setShowImage(false);setDismissTarget(null);setReload(v=>v+1);onSaved?.();
    }catch(e){setUncertain(true);setError(e instanceof Error?e.message:"Entlassung nicht bestätigt. Bitte Stand prüfen, nicht erneut ausführen.");setDismissTarget(null);}
    finally{setSaving(false);}
  }
  const teamEditable=!!(writeEnabled&&p?.workflowId&&p.profile.employeeType==="AI"&&Object.keys(teamNames).length&&!uncertain&&!loading&&!hiring&&!dismissTarget);
  const avatarEditable=!!(admin&&writeEnabled&&base&&!dirty&&!saving&&!uncertain&&!detailBusy&&!loading&&!confirmSave&&!hiring&&!dismissTarget);
  /** Teamzugehörigkeit direkt in n8n ändern (Team-Fassade), unabhängig vom Entwurf der Personalakte. */
  async function toggleTeam(teamId:string,member:boolean){
    const target=p;if(!target?.workflowId||teamBusy)return;
    setTeamBusy(teamId);setError("");setNotice("");
    try{
      const res=await fetch("/api/workforce/teams",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"membership",id:teamId,agentId:target.workflowId,member})});
      const value=await res.json().catch(()=>({})) as {error?:string};
      if(!res.ok){setError(value.error??"Teamzuordnung konnte nicht gespeichert werden.");return;}
      const apply=(r:Personnel)=>r.memberId===target.memberId?{...r,teamIds:member?[...new Set([...(r.teamIds??[]),teamId])]:(r.teamIds??[]).filter(t=>t!==teamId)}:r;
      setData(old=>old.map(apply));setOriginal(old=>old.map(apply));
      setNotice(target.profile.name+(member?" ist jetzt im Team ":" ist nicht mehr im Team ")+(teamNames[teamId]??teamId)+".");onSaved?.();
    }catch{setError("Teamzuordnung konnte nicht gespeichert werden. Bitte neu laden und prüfen.");}
    finally{setTeamBusy(null);}
  }
  /** Veröffentlicht ein Profilbild: Datei (Upload oder KI-Vorschlag, mit Zuschnitt), fertiges Bild (Rückgängig) oder Entfernen. */
  async function changeAvatar(source:{file:File;zoom?:number}|{image:string}|{remove:true}):Promise<boolean>{
    if(!avatarEditable||!base||avatarLock.current)return false;
    const target=base,previous=base.profile.image;avatarLock.current=true;setSaving(true);setError("");setNotice("");
    let sent=false,ok=false;
    try{
      const image="file" in source?await avatarDataUrl(source.file,source.zoom):"image" in source?source.image:"";
      sent=true;
      const res=await fetch("/api/workforce/personnel",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"publishAvatar",memberId:target.memberId,expectedVersion:target.version,image})});
      const v=await res.json();
      if(!res.ok){if([400,413].includes(res.status))sent=false;throw Error(v.error||"Profilbild konnte nicht gespeichert werden.");}
      if(v.ok!==true||!v.record)throw Error("Profilbild nicht eindeutig bestätigt. Bitte Stand prüfen.");
      const next=parsePersonnel(JSON.stringify([v.record]))[0];
      if(next.memberId!==target.memberId||next.workflowId!==target.workflowId||next.profile.image!==image)throw Error("Profilbild nicht eindeutig bestätigt. Bitte Stand prüfen.");
      setData(old=>old.map(r=>r.memberId===next.memberId?next:r));setOriginal(old=>old.map(r=>r.memberId===next.memberId?next:r));setNotice(image?"Profilbild gespeichert.":"Profilbild entfernt.");setCaps(null);setCapDraft(null);setPreview("");setShowImage(false);setReload(v=>v+1);onSaved?.();
      setAvatarUndo("image" in source||!validPersonnelAvatar(previous)?null:{memberId:next.memberId,image:previous});ok=true;
    }catch(e){if(sent)setUncertain(true);setError(e instanceof Error?e.message:"Profilbild konnte nicht gespeichert werden.");}
    finally{avatarLock.current=false;setSaving(false);}
    return ok;
  }
  async function generateAvatar(style:AvatarStyle,instruction:string,signal:AbortSignal):Promise<string[]>{
    if(!base)throw Error("Personalakte nicht geladen.");
    const res=await fetch("/api/workforce/personnel",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"generateAvatar",memberId:base.memberId,request:{style,instruction}}),signal});
    const v=await res.json().catch(()=>({}));
    if(!res.ok)throw Error(typeof v.error==="string"?v.error:"Die Bildgenerierung ist fehlgeschlagen.");
    if(v.memberId!==base.memberId)throw Error("Die Bildgenerierung ist fehlgeschlagen.");
    return parseAvatarImages(v);
  }
  async function savePersonnel(){
    if(!p||!base||!dirty||!writeEnabled||saving||uncertain||!mailValid||(capDirty&&(!capEditable||!capValid||profileDirty)))return;
    setSaving(true);setError("");setNotice("");let knownRejection=false;
    try{const res=await fetch("/api/workforce/personnel",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(capDirty&&caps?.policyEditable&&capDraft?{action:"publishCapabilities",memberId:p.memberId,expectedVersion:base.version,expectedWorkflowVersion:caps.workflowVersion,expected:caps.policy,changes:capDraft}:{action:"publish",memberId:p.memberId,expectedVersion:base.version,expected:editablePersonnel(base),changes:editablePersonnel(p)})});const v=await res.json();if(!res.ok){knownRejection=res.status===400||res.status===413;if(!knownRejection)setUncertain(true);throw Error(v.error||"Speichern nicht bestätigt.");}if(v.ok!==true||!v.record||v.record.memberId!==p.memberId){setUncertain(true);throw Error("Speichern nicht eindeutig bestätigt.");}const next=parsePersonnel(JSON.stringify([v.record]))[0];setData(old=>old.map(r=>r.memberId===next.memberId?next:r));setOriginal(old=>old.map(r=>r.memberId===next.memberId?next:r));setNotice("Version "+next.version+" in n8n gespeichert.");setCapDraft(null);setCaps(null);setConfirmSave(false);setReload(v=>v+1);onSaved?.();}
    catch(e){if(!knownRejection)setUncertain(true);setError(e instanceof Error?e.message:"Speichern fehlgeschlagen. Bitte aktuellen Stand prüfen.");setConfirmSave(false);}
    finally{setSaving(false);}
  }
  /** Gespeicherter Stand als Datei; ohne vollständig gelesene Fähigkeiten entsteht keine. */
  async function exportAgent(){
    if(!admin||!base?.workflowId||dirty||saving||exporting)return;
    const target=base;setExporting(true);setError("");setNotice("");
    try{
      const res=await fetch("/api/workforce/personnel?view=capabilities&memberId="+target.memberId,{cache:"no-store"});
      const v=await res.json();if(!res.ok)throw Error(v.error||"Fähigkeiten konnten nicht gelesen werden.");
      const {groups,incomplete}=exportCapabilities(parseLiveCapabilities(v,target.memberId));
      const url=URL.createObjectURL(new Blob([JSON.stringify(buildAgentFile(target,groups,teamNames),null,2)],{type:"application/json"}));
      const link=document.createElement("a");link.href=url;link.download=agentFileName(target.profile.name);link.click();window.setTimeout(()=>URL.revokeObjectURL(url),10000);
      setNotice(target.profile.name+" wurde exportiert."+(incomplete.length?" Ohne feste Auswahl und deshalb nicht enthalten: "+incomplete.join(", ")+".":""));
    }catch(e){setError("Export nicht möglich. "+(e instanceof Error?e.message:""));}
    finally{setExporting(false);}
  }
  async function loadPrompt(){if(!admin||!p?.workflowId||detailBusy)return;const member=p.memberId;setDetailBusy(true);setDetailError("");setPreview("");try{const res=await fetch("/api/workforce/personnel?view=prompt&memberId="+member,{cache:"no-store"});const v=await res.json();if(!res.ok||v.memberId!==member||typeof v.content!=="string")throw Error(v.error||"Operativer Prompt nicht verfügbar.");setMasterVersion(v.masterVersion);setPreview(v.content);}catch(e){setDetailError(e instanceof Error?e.message:"Vorschau nicht verfügbar.");}finally{setDetailBusy(false);}}
  function textField(key:"responsibility"|"behavior",label:string){return p&&<label>{label}<textarea rows={12} value={p[key]} readOnly={!writeEnabled||saving||uncertain} onChange={e=>update(r=>({...r,[key]:e.target.value}))}/></label>;}
  return <section className="personnel stack">
    {confirmationDialog}
    {embedded?<div className="personnel-drawer-bar"><span className="eyebrow" id={embedded.titleId}>AI-XFORCE · PERSONALAKTE{p?" · "+p.profile.name:""}</span><span className="personnel-test-label">{writeEnabled?(dirty?"Ungespeichert":"Verwaltung"):"Nur lesen"}</span>{(error||uncertain)&&<button className="secondary" disabled={loading||saving} onClick={reloadPersonnel}>Stand prüfen</button>}{p&&embedded.chatHref&&p.workflowId&&embedded.chatHref(p.workflowId)?(dirty?<span className="personnel-chat disabled" title="Erst speichern oder verwerfen">Chat starten</span>:<Link className="personnel-chat" href={embedded.chatHref(p.workflowId)!}>Chat starten</Link>):null}<button type="button" className="secondary personnel-close" aria-label="Personalakte schließen" onClick={embedded.onClose}>×</button></div>:<div className="personnel-crumbs"><nav aria-label="Brotkrumen"><span>Teams</span><span aria-hidden="true">/</span><span>Personalakten</span>{p&&<><span aria-hidden="true">/</span><select aria-label="Personalakte wählen" value={p.memberId} disabled={saving||detailBusy||confirmSave||loading} onChange={e=>selectMember(Number(e.target.value))}>{data.map(r=><option key={r.memberId} value={r.memberId}>{r.profile.name}{r.profile.employeeType==="Human"?" (Mensch)":""}</option>)}</select></>}</nav><div className="personnel-heading-actions"><span className="personnel-test-label">{writeEnabled?(dirty?"Ungespeichert":"Verwaltung"):"Nur lesen"}</span>{(error||uncertain)&&<button className="secondary" disabled={loading||saving} onClick={reloadPersonnel}>Stand prüfen</button>}</div></div>}
    {error&&<p className="error" role="alert">{error}</p>}{notice&&<p className="success" role="status">{notice}</p>}
    {avatarDialog&&p&&<AvatarDialog name={p.profile.name} generate={generateAvatar} onAccept={choice=>changeAvatar("dataUrl" in choice?{file:avatarFileFromDataUrl(choice.dataUrl)}:choice)} onClose={()=>setAvatarDialog(false)}/>}
    {hiring&&<HireAgent existing={original} teams={Object.entries(teamNames).map(([id,name])=>({id,name}))} chatHref={embedded?.chatHref} onClose={()=>{setHiring(false);setReload(v=>v+1);}} onCreated={next=>{setData(old=>[...old.filter(r=>r.memberId!==next.memberId),next]);setOriginal(old=>[...old.filter(r=>r.memberId!==next.memberId),next]);setId(next.memberId);setTab("Übersicht");setQuery("");setNotice(next.profile.name+" wurde eingestellt.");setCaps(null);setCapDraft(null);onSaved?.();}}/>}
    {loading&&<div className="panel" role="status">Personalakten werden aus der AI-Workforce geladen …</div>}
    {!loading&&!error&&!data.length&&<div className="panel">Keine Personalakten in der AI-Workforce vorhanden.</div>}
    {!loading&&p&&base&&<div className="personnel-layout single">
      
      <div className="stack personnel-detail">
        <div className="personnel-hero"><div className="personnel-picture">{writeEnabled?<><button type="button" className="personnel-picture-edit" disabled={!avatarEditable} aria-label="Profilbild ändern" aria-haspopup="dialog" title={dirty?"Erst andere Änderungen speichern oder verwerfen.":saving?"Speichert …":"Profilbild ändern"} onClick={()=>setAvatarDialog(true)}><Avatar p={p} large/><span className="personnel-pencil" aria-hidden="true"><PencilIcon/></span></button>{p.profile.image&&<button type="button" className="personnel-picture-remove" disabled={!avatarEditable} aria-label="Profilbild entfernen" title="Profilbild entfernen" onClick={()=>confirmAction({title:"Profilbild entfernen?",description:"Das Profilbild von "+p.profile.name+" wird entfernt.",confirmLabel:"Entfernen",danger:true,onConfirm:()=>void changeAvatar({remove:true})})}>×</button>}</>:<Avatar p={p} large/>}</div><div className="personnel-hero-text"><div className="personnel-hero-identity"><div className="eyebrow">AGENT DNA · {p.profile.employeeType==="AI"?"KI-MITARBEITER":"MITARBEITER"}</div><h1>{p.profile.name} {p.profile.symbol}</h1><h2>{p.profile.jobTitle}</h2></div>{p.profile.summary&&<p>{p.profile.summary}</p>}<div className="personnel-hero-chips">{p.profile.employeeType==="AI"&&<span>{runtimeLabel}</span>}{p.profile.employeeType==="AI"&&(m=>m&&<span title={m.title}>Modell {m.label}</span>)(headerModel(p,currentCustomModel?.model))}<span>Version {p.version}</span>{dirty&&<span className="draft">Entwurf</span>}{avatarUndo?.memberId===p.memberId&&<button type="button" className="personnel-avatar-undo" disabled={!avatarEditable} onClick={()=>void changeAvatar({image:avatarUndo.image})}>Profilbild rückgängig</button>}</div></div>{p.profile.employeeType==="AI"&&p.autonomy!==undefined?<AutonomyBadge level={p.autonomy??DEFAULT_AUTONOMY} standard={p.autonomy===null} onOpen={goAutonomy}/>:<div className="personnel-version"><svg viewBox="0 0 180 150" className="personnel-network" aria-hidden="true"><g fill="none" stroke="#d99b7b" strokeOpacity=".45"><circle cx="94" cy="72" r="65"/><circle cx="94" cy="72" r="49"/><path d="M20 40L64 20L137 18L164 59L131 100L85 130L22 115L49 82L20 40M64 20L94 72L137 18M49 82L94 72L164 59M22 115L94 72L85 130M131 100L94 72"/></g>{[[20,40],[64,20],[137,18],[164,59],[131,100],[85,130],[22,115],[49,82],[94,72]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r={i===8?5:2.8} fill="#f5a270"/>)}</svg></div>}{(p.profile.mission||writeEnabled)&&<div className="dna-mission">{missionEdit&&canEdit("mission")?<><div className="eyebrow"><span>◎ MEINE MISSION</span><small>erscheint im Kopfbereich und im Prompt</small></div><textarea className="dna-mission-input" autoFocus rows={3} maxLength={1000} aria-label="Mission" placeholder="Wofür steht dieser KI-Mitarbeiter?" value={p.profile.mission} onChange={e=>field("mission",e.target.value)} onBlur={()=>setMissionEdit(false)} onKeyDown={e=>{if(e.key==="Escape")setMissionEdit(false);}}/></>:canEdit("mission")?<button type="button" className="dna-mission-edit" title="Mission bearbeiten" onClick={()=>setMissionEdit(true)}><span className="eyebrow"><span>◎ MEINE MISSION</span><span className="dna-mission-pencil" aria-hidden="true"><PencilIcon/></span></span><span className="dna-mission-text">{p.profile.mission||"Noch keine Mission formuliert."}</span></button>:<><div className="eyebrow"><span>◎ MEINE MISSION</span></div><p>{p.profile.mission||"Noch keine Mission formuliert."}</p></>}</div>}</div>
        <nav className="personnel-tabs" aria-label="Personalakte">{tabs.filter(t=>admin||t!=="Versionen").map(t=><button key={t} aria-current={tab===t?"page":undefined} disabled={saving||detailBusy||confirmSave} className={tab===t?"active":""} onClick={()=>selectTab(t)}>{t}</button>)}</nav>
        {tab==="Übersicht"&&<><div className="personnel-section-heading"><div><h2>Was {p.profile.name} ausmacht</h2><p className="muted">Persönlichkeit, Zusammenarbeit und Kompetenz auf einen Blick.</p></div></div><div className="stack">
          <DnaOverview p={p} onEdit={writeEnabled?goEdit:undefined} aside={<article className="panel dna-card"><CardHead icon="↗" title="Rolle und Verantwortung" sub="Auftrag und Zuständigkeiten" action={writeEnabled&&<EditLink onClick={()=>goEdit("Profil","profile-role")}/>}/><p className="personnel-excerpt">{p.responsibility||"Keine Rollenbeschreibung hinterlegt."}</p><button className="personnel-link" onClick={()=>selectTab("Profil")}>Profil ansehen →</button></article>}/>
          <div className="profile-grid">
          <article className="panel dna-card"><CardHead icon="⌘" title="Fähigkeiten" sub="Freigaben je Kategorie" action={writeEnabled?<EditLink onClick={()=>selectTab("Fähigkeiten")}/>:<button type="button" className="dna-edit-link" onClick={()=>selectTab("Fähigkeiten")}>Ansehen ›</button>}/>{p.capabilityCounts?<div className="overview-counts">{([["Tools","Tools"],["Skills","Skills"],["Experts","Experten"],["Stakeholder","Stakeholder"]] as const).map(([k,l])=><div key={k}><strong>{p.capabilityCounts?.[k]}</strong><small>{l}</small></div>)}</div>:<p className="muted">Freigegebene Tools, Skills, Experten und Stakeholder.</p>}</article>
          {p.workflowId&&<MemoryTile agentId={p.workflowId} agentName={p.profile.name} onOpen={()=>selectTab("Erinnerungen")}/>}
        </div></div></>}
        {tab==="Profil"&&<div className="stack">
          <div className="personnel-section-heading"><div><h2>Profil</h2><p className="muted">Wer {p.profile.name} ist, welchen Auftrag {p.profile.employeeType==="AI"?"der KI-Mitarbeiter":"die Person"} erfüllt und wie {p.profile.name} erreichbar ist.</p></div></div>
          <article className="panel dna-card" id="profile-fields"><CardHead icon="◎" title="Persönliche Angaben" sub="Identität und organisatorischer Bezug"/>
            <div className="personnel-fields">
              <label>Name<input readOnly className="readonly" value={p.profile.name}/></label>
              <label>Jobtitel<input readOnly={!canEdit("jobTitle")} maxLength={120} value={p.profile.jobTitle} onChange={e=>field("jobTitle",e.target.value)}/></label>
              <label>Mitarbeitertyp<input readOnly className="readonly" value={p.profile.employeeType==="AI"?"KI-Mitarbeiter":"Mensch"}/></label>
              {admin&&(p.contactPersonId!==undefined&&contactOptions.length?<label>Bezugsperson<select disabled={!canEdit("contactPerson")} value={p.contactPersonId??(p.profile.contactPerson?"unassigned":"")} onChange={e=>{const o=contactOptions.find(x=>x.personId===e.target.value);update(r=>({...r,contactPersonId:o?o.personId:null,profile:{...r.profile,contactPerson:o?o.name:""}}));}}><option value="">Keine</option>{!p.contactPersonId&&p.profile.contactPerson&&<option value="unassigned" disabled>{p.profile.contactPerson} (nicht zugeordnet)</option>}{p.contactPersonId&&!contactOptions.some(o=>o.personId===p.contactPersonId)&&<option value={p.contactPersonId} disabled>{p.profile.contactPerson||"Unbekannt"} (kein Portal-Benutzer mehr)</option>}{contactOptions.map(o=><option key={o.personId} value={o.personId}>{o.name}</option>)}</select><small className="muted">Erhält Freigaben, wenn kein Mensch den Lauf ausgelöst hat, etwa bei geplanten Aufgaben.</small></label>:<label>Bezugsperson<input readOnly={!canEdit("contactPerson")} maxLength={120} value={p.profile.contactPerson} onChange={e=>field("contactPerson",e.target.value)}/></label>)}
              {admin&&<div className="stack personnel-phone-field"><label><span className="profile-label-row">Telefonnummer<small className="profile-optional">Optional</small></span><input type="tel" inputMode="tel" maxLength={16} placeholder="+49…" readOnly={!canEdit("phone")} value={p.profile.phone} onChange={e=>field("phone",e.target.value.replace(/[\s()/-]/g,""))}/></label><small className="muted">Internationales Format (+49…), unabhängig von Telefonie, WhatsApp oder SMS.</small></div>}
              <div className="personnel-team-field"><span>Teamzugehörigkeit</span>{teamEditable?<><div className="personnel-team-options" role="group" aria-label="Teamzugehörigkeit">{Object.entries(teamNames).map(([tid,name])=>{const on=(p.teamIds??[]).includes(tid);return <button type="button" key={tid} aria-pressed={on} className={on?"on":""} disabled={!!teamBusy} onClick={()=>void toggleTeam(tid,!on)}>{teamBusy===tid?"…":on?"✓":"+"} {name}</button>;})}</div><small className="muted">Klick ordnet zu oder entfernt, gilt sofort. Teams anlegen im Bereich Teams.</small></>:<><div className="personnel-chips">{(p.teamIds??[]).length?(p.teamIds??[]).map(t=><small key={t}>{teamNames[t]??t}</small>):<span className="muted">Keine Teamzuordnung.</span>}</div>{admin&&<small className="muted">Teams verwaltest du im Bereich Teams.</small>}</>}</div>
            </div>
            <label>Kurzbeschreibung <small className="muted">erscheint im Kopfbereich unter dem Jobtitel</small><textarea rows={2} maxLength={1000} readOnly={!canEdit("summary")} value={p.profile.summary} onChange={e=>field("summary",e.target.value)}/></label>
          </article>
          <div className="profile-grid profile-top-grid">
            {p.profile.employeeType==="AI"&&p.autonomy!==undefined&&<article className="panel dna-card" id="profile-autonomy"><CardHead icon="◇" title="Autonomie" sub={"Handlungsspielraum von "+p.profile.name}/>
              <AutonomyControl label="Autonomiestufe" value={p.autonomy} disabled={!admin||locked} onChange={v=>update(r=>({...r,autonomy:v}))} fallback={{label:"Systemstandard verwenden · A2",level:DEFAULT_AUTONOMY,explicit:DEFAULT_AUTONOMY,eyebrow:"Standard"}} note="Eine Aufgabe kann für ihre Läufe eine andere Stufe festlegen. Freigaben erscheinen in deiner Nachrichtenzentrale."/>
            </article>}
            {p.profile.employeeType==="AI"&&p.reachability!==undefined&&<article className="panel dna-card" id="profile-reachability"><CardHead icon="⇄" title="Erreichbarkeit" sub={"Wer "+p.profile.name+" per E-Mail beauftragen darf"}/>
              <fieldset className="reach-choice" aria-label="Erreichbarkeit" disabled={!admin||locked}>
                {([["internal","Intern","Nur interne Einträge der Whitelist, etwa die Portal-Benutzer. Standard."],["public","Public","Zusätzlich externe Einträge der Whitelist. Nach außen geht nichts ohne Freigabe."]] as const).map(([v,l,d])=><label key={v}><input type="radio" name="reachability" value={v} checked={p.reachability===v} onChange={()=>update(r=>({...r,reachability:v}))}/><span><strong>{l}</strong><small>{d}</small></span></label>)}
              </fieldset>
              {p.autonomy!==undefined&&<div className="autonomy-permissions">
                <div className="autonomy-heading">{p.profile.name} schreibt E-Mails an</div>
                {mailRecipients(p.autonomy??DEFAULT_AUTONOMY,p.reachability).map(r=><div key={r.who}><span>{r.who}</span><span className="autonomy-effect" data-effect={r.effect}>{AUTONOMY_EFFECT_LABELS[r.effect]}</span></div>)}
              </div>}
              <small className="muted">Ob {p.profile.name} beim Schreiben eine Freigabe braucht, folgt aus der Autonomiestufe. Adressen pflegst du unter System Setup › E-Mail › Whitelist.</small>
            </article>}
            <article className="panel dna-card" id="profile-runtime"><CardHead icon="▤" title="KI-Modell und Arbeitsumgebung" sub="Modell, Sprache und Laufzeit"/>
              {admin&&p.modelConfiguration&&<><label>Sprachmodell<select disabled={locked} value={p.modelConfiguration.selectedModelId??""} onChange={e=>update(r=>r.modelConfiguration?{...r,modelConfiguration:{...r.modelConfiguration,selectedModelId:e.target.value||null}}:r)}><option value="">Systemstandard · {providerLabel(providerForModel(p.modelConfiguration.defaultModelId))} · {p.modelConfiguration.defaultModelId}</option>{p.modelConfiguration.selectedModelId&&!p.modelConfiguration.allowedModelIds.includes(p.modelConfiguration.selectedModelId)&&<option disabled value={p.modelConfiguration.selectedModelId}>{p.modelConfiguration.selectedModelId} (nicht mehr freigegeben)</option>}{p.modelConfiguration.allowedModelIds.map(id=><option key={id} value={id}>{providerLabel(providerForModel(id))} · {id}</option>)}</select></label>{descriptionForModel(p.modelDescriptions,p.modelConfiguration.selectedModelId??p.modelConfiguration.defaultModelId)&&<small className="muted">{descriptionForModel(p.modelDescriptions,p.modelConfiguration.selectedModelId??p.modelConfiguration.defaultModelId)}</small>}</>}
              {showCustomModel&&<><label>Sprachmodell<input readOnly className="readonly" value={!currentCustomModel?"Wird gelesen …":currentCustomModel.model?.status==="static"?(currentCustomModel.model.provider??"")+" · "+(currentCustomModel.model.modelId??"–"):currentCustomModel.model?.status==="dynamic"?"Dynamisch im Workflow":currentCustomModel.model?.status==="ambiguous"?"Mehrere Modelle":"Nicht eindeutig verfügbar"}/></label><small className="muted">Wird im individuellen n8n-Workflow verwaltet.</small></>}
              <div className="personnel-fields">
                <label>Sprache<select disabled={!canEdit("language")} value={p.profile.language} onChange={e=>field("language",e.target.value)}>{languages.map(l=><option key={l} value={l}>{l}</option>)}</select></label>
                <label>Zeitzone<select disabled={!canEdit("timezone")} value={p.profile.timezone} onChange={e=>field("timezone",e.target.value)}>{timezones.map(z=><option key={z} value={z}>{z}</option>)}</select></label>
              </div>
              {p.profile.employeeType==="AI"&&<div className="profile-label-row"><strong>Laufzeitumgebung</strong><span className="profile-runtime"><small className="profile-optional">{runtimeLabel}</small>{workflowUrl&&<a href={workflowUrl} target="_blank" rel="noopener noreferrer">Workflow in n8n öffnen ↗</a>}</span></div>}
            </article>
            {admin&&<IdentityEditor p={p} disabled={locked} onColor={v=>field("color",v)} onSymbol={v=>field("symbol",v)}/>}
          </div>
          <article className="panel dna-card" id="profile-role"><CardHead icon="↗" title="Rolle und Verantwortung" sub="Auftrag, Zuständigkeiten und Ergebnisstandard" action={ai("responsibility")}/>{textField("responsibility","Verantwortung")}</article>
          <article className="panel dna-card" id="profile-contact"><CardHead icon="✉" title="E-Mail" sub="E-Mail-Konfiguration"/>
            <label>E-Mail-Adresse<input type="email" maxLength={254} readOnly={!(admin&&p.mailConfiguration?.addressEditable)||locked} className={admin&&p.mailConfiguration?.addressEditable?"":"readonly"} value={p.profile.email} onChange={e=>field("email",e.target.value.trim().toLowerCase())}/></label>
            {admin&&p.mailConfiguration&&<small className="muted">{p.mailConfiguration.addressEditable?"Die Adresse ist optional. Zugangsdaten und Empfangsfreigaben bleiben in n8n.":"Mit dem bestehenden Postfach verbunden; wird in n8n verwaltet."}</small>}
            {admin&&p.mailConfiguration&&<label>E-Mail-Signatur <small className="muted">optional · Klartext, maximal 2.000 Zeichen</small><textarea rows={4} maxLength={2000} value={p.mailConfiguration.signature} readOnly={locked} onChange={e=>update(r=>r.mailConfiguration?{...r,mailConfiguration:{...r.mailConfiguration,signature:e.target.value}}:r)} placeholder="Viele Grüße …"/></label>}
            {!mailValid&&<p className="error">Bitte gültige E-Mail-Adresse oder leeres Feld und eine gültige Signatur angeben.</p>}
          </article>
        </div>}
        {tab==="DNA"&&<DnaTab p={p} disabled={!writeEnabled||saving||uncertain||capDirty} onDna={dna=>update(r=>({...r,dna}))} onBehavior={text=>update(r=>({...r,behavior:text}))} ai={ai}/>}
        {tab==="Fähigkeiten"&&<div className="stack">
          <div className="personnel-section-heading"><div><h2>Was {p.profile.name} nutzen darf</h2><p className="muted">{admin?"Auslöser, Werkzeuge, Skills und Zugriff auf Spezialisten. Freigaben gelten ab dem nächsten Auftrag, Auslöser sofort.":"Fachliche Fähigkeiten dieses KI-Mitarbeiters · nur lesen."}</p></div></div>
          {capsPending&&<p role="status" className={capTiles?"chat-visually-hidden":undefined}>Aktive Konfiguration und Katalog werden gelesen …</p>}{detailError&&<p className="error">{detailError}</p>}{!p.workflowId&&<p>Kein ausführbarer Agent.</p>}
          {capTiles&&<>
            {profileDirty&&<p className="muted">Speichere oder verwirf zuerst deine Profiländerungen.</p>}
            {caps?.policyEditable&&caps.personnelVersion!==base.version&&<p className="error">Die Personalakte wurde zwischenzeitlich geändert. <button className="secondary" onClick={reloadPersonnel}>Stand prüfen</button></p>}
            <div className={"capability-tiles"+(p.profile.employeeType==="AI"&&!triggersMissing?" with-triggers":"")} role="group" aria-label="Fähigkeitskategorien" aria-busy={capsPending}>{p.profile.employeeType==="AI"&&!triggersMissing&&<button type="button" className={showTriggers?"active":""} aria-pressed={showTriggers} onClick={()=>setShowTriggers(true)}><span><strong>Auslöser</strong><small>{!triggerCount?"Was ohne Chat startet":triggerCount.total?triggerCount.active+" von "+triggerCount.total+" aktiv":"keiner eingerichtet"}</small></span><b>{triggerCount?.total??"–"}</b></button>}{capabilityOrder.map(k=><button type="button" className={!showTriggers&&capCategory===k?"active":""} aria-pressed={!showTriggers&&capCategory===k} key={k} onClick={()=>{setShowTriggers(false);setCapCategory(k);setCapQuery("");setCapFilter("all");}}><span><strong title={capabilityLabels[k]}>{capabilityLabels[k]}</strong><small>{caps?.policyEditable&&capDraft?capDraft.groups[k].filter(t=>caps.catalog[k].includes(t)).length+" von "+caps.catalog[k].length+" freigegeben":"freigegeben"}</small></span><b>{caps?.policyEditable&&capDraft?capDraft.groups[k].filter(t=>caps.catalog[k].includes(t)).length:p.capabilityCounts?.[k]??"–"}</b></button>)}</div>
            {showTriggers?<AgentTriggers memberId={p.memberId} agentName={p.profile.name} address={p.profile.email} reachability={p.reachability} contactPerson={p.profile.contactPerson} onLoaded={t=>setTriggerCount({active:t.filter(x=>x.status==="active").length,total:t.length})}/>:!(caps?.policyEditable&&capDraft)?<article className="panel dna-card"><CardHead icon="⌘" title={capabilityLabels[capCategory]} sub="Katalog wird gelesen …"/></article>:<article className="panel dna-card"><CardHead icon="⌘" title={capabilityLabels[capCategory]} sub={"Katalog · "+capDraft.groups[capCategory].length+" freigegeben"}/>
              <input aria-label="Suchen" placeholder={capabilityLabels[capCategory]+" suchen …"} value={capQuery} onChange={e=>setCapQuery(e.target.value)}/>
              <div className="capability-filter" role="radiogroup" aria-label="Filter">{([["all","Alle"],["on","Freigegeben"],["off","Nicht freigegeben"]] as const).map(([v,l])=><button type="button" role="radio" key={v} aria-checked={capFilter===v} className={capFilter===v?"on":""} onClick={()=>setCapFilter(v)}>{l}</button>)}</div>
              <div className="capability-tool-list">{[...new Set([...caps.catalog[capCategory],...capDraft.groups[capCategory]])].sort((a,b)=>capabilityLabel(a,capCategory).localeCompare(capabilityLabel(b,capCategory),"de")).filter(t=>capabilityMatchesQuery(t,capCategory,capQuery,caps.stakeholderLabels)).filter(t=>capFilter==="all"||(capFilter==="on")===capDraft.groups[capCategory].includes(t)).map(t=>{
                const available=caps.catalog[capCategory].includes(t),active=capDraft.groups[capCategory].includes(t);
                const inputId="capability-"+capCategory+"-"+t;
                const chip=capCategory==="Tools"&&p.autonomy!==undefined&&caps.effects&&Object.hasOwn(caps.effects,t)?toolEffectChip(caps.effects[t],p.autonomy??DEFAULT_AUTONOMY):null;
                return <div key={t} className={"capability-tool-row"+(active?" enabled":"")+(!available?" unavailable":"")}><span><label htmlFor={inputId}><strong>{capabilityLabel(t,capCategory)}</strong></label><small>{!available?"Nicht mehr im Katalog · bitte entfernen, bevor du speicherst":caps.descriptions?.[capCategory]?.[t]||"Keine Beschreibung verfügbar."}</small>{chip&&<span className="capability-effect">{chip.text&&<em>{chip.text}</em>}<b className="autonomy-effect" data-effect={chip.status}>{chip.label}</b></span>}</span><input id={inputId} type="checkbox" role="switch" className="capability-toggle" aria-label={capabilityLabel(t,capCategory)} checked={active} disabled={!capEditable||(!available&&!active)} onChange={()=>toggleCapability(capCategory,t)}/></div>;
              })}</div>
              {capCategory==="Tools"&&caps.integratedTools.length>0&&<p className="muted"><strong>Grundfähigkeiten:</strong> {basicAbilities(caps.integratedTools)}</p>}
              {!capValid&&<p className="error">Entferne nicht mehr verfügbare Freigaben, bevor du veröffentlichst.</p>}
              <small className="muted">Neue Fähigkeiten sind standardmäßig nicht freigegeben. Eine leere Kategorie gewährt keinen Zugriff.</small>
            </article>}
          </>}
          {caps&&!caps.policyEditable&&<article className="panel dna-card">{caps&&!caps.policyEditable&&<><p className="muted">{admin?(caps.catalogError||"Die verbundene Installation bestätigt keine bearbeitbare dynamische Freigabekonfiguration. Die Fähigkeiten werden nur angezeigt."):"Freigegebene Fähigkeiten · nur lesen"}</p>{admin&&<p className="muted">Workflow-Version {caps.workflowVersion}</p>}{caps.capabilities.map(c=><div className="personnel-capability" key={c.id}><h3>{capabilityLabels[c.name as CapabilityGroup]||c.name}</h3><p className="muted">{c.mode==="all"?"Alle verfügbaren Fähigkeiten":c.mode==="except"?(admin?"Alle außer den folgenden":"Ausnahmen konfiguriert"):"Explizite Auswahl"}</p>{(c.mode==="except"?c.excluded:c.selected).map(n=><div className="personnel-check capability-read-row" key={n}><input type="checkbox" aria-label={capabilityLabel(n,c.name)} checked={c.mode!=="except"} disabled/><span className="capability-name">{capabilityLabel(n,c.name)}<CapabilityHelp name={capabilityLabel(n,c.name)} description={caps.descriptions?.[c.name as CapabilityGroup]?.[n]}/></span></div>)}{c.mode==="selected"&&!c.selected.length&&<p className="muted">Keine expliziten Einträge.</p>}</div>)}</>}
          {caps.integratedTools.length>0&&<p className="muted"><strong>Grundfähigkeiten:</strong> {basicAbilities(caps.integratedTools)}</p>}</article>}
          {p.profile.employeeType==="AI"&&p.workflowId&&!capsPending&&!capTiles&&<AgentTriggers memberId={p.memberId} agentName={p.profile.name} address={p.profile.email} reachability={p.reachability} contactPerson={p.profile.contactPerson}/>}
        </div>}
        {tab==="Erinnerungen"&&p.workflowId&&<><MemoryPanel agentId={p.workflowId} agentName={p.profile.name} admin={admin}/>{admin&&p.profile.employeeType==="AI"&&<ImprovementLog key={p.memberId} memberId={p.memberId} agentName={p.profile.name}/>}</>}
        {admin&&tab==="Versionen"&&<div className="stack">
          <div className="personnel-section-heading"><div><h2>Versionen</h2><p className="muted">Aktiver Stand und nachvollziehbare Änderungen.</p></div></div>
          {detailBusy&&<p role="status">Daten werden gelesen …</p>}{detailError&&<p className="error">{detailError}</p>}
          <div className="profile-grid versions-top">
            <article className="panel dna-card"><CardHead icon="◷" title="Operative Version" sub="Aktiv im nächsten Agentenlauf"/>
              <span className="version-badge">{base.version} · Operativ</span>
              {(()=>{const h=history.find(x=>x.version===base.version);return h?<span className="muted">{h.status==="published"?"Veröffentlicht":"Beobachtet"} am {new Date(h.recordedAt).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"})} · {h.changedBy}</span>:null;})()}
              <button className="secondary" disabled={!p.workflowId||detailBusy} onClick={()=>void loadPrompt()}>Operativen Systemprompt ansehen</button>
              {preview&&<><p className="muted">Master-Version {masterVersion} · globaler Basiskontext, ohne persönlichen Gesprächskontext</p><textarea readOnly rows={22} value={preview}/></>}
            </article>
            <article className="panel dna-card"><CardHead icon="✓" title="Änderungen wirksam machen" sub="Der nächste Agentenlauf nutzt den veröffentlichten Stand"/><p className="muted">Laufende Aufträge behalten ihre bisherige Version. Eine Wiederherstellung erzeugt einen neuen Entwurf, keine stille Veröffentlichung.</p></article>
          </div>
          <article className="panel dna-card"><CardHead icon="≡" title="Versionshistorie" sub="Ansehen, vergleichen oder als Entwurf übernehmen"/>
            {!detailBusy&&!history.length&&!detailError&&<p className="muted">Noch keine aufgezeichneten Versionen.</p>}
            {history.map((h,i)=>{const key=h.version+":"+h.revision,older=history.slice(i+1).find(x=>x.version!==h.version),changes=older?personnelChanges(older.editable,h.editable):[],current=h.version===base.version,diff=compare===key?personnelChanges(h.editable,editablePersonnel(base)):null;return <div className="version-item" key={key}>
              <div className="version-head"><strong>{h.version}</strong><small className="muted">{new Date(h.recordedAt).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"})} · {h.changedBy}</small></div>
              <span>{current?"Aktiver Stand"+(older?" · "+changeSummary(changes):""):older?changeSummary(changes):"Erster aufgezeichneter Stand"}</span>
              {!current&&<div className="memory-actions"><button type="button" className="memory-action" aria-expanded={compare===key} onClick={()=>setCompare(c=>c===key?null:key)}>{compare===key?"Vergleich schließen":"Mit aktuellem Stand vergleichen"}</button><span aria-hidden="true">·</span><button type="button" className="memory-action" disabled={!writeEnabled||saving||uncertain} onClick={()=>{const restore=()=>{update(r=>applyEditable(r,h.editable));setNotice("Version "+h.version+" als Entwurf übernommen. Noch nicht veröffentlicht.");};if(dirty){confirmAction({title:"Aktuellen Entwurf ersetzen?",description:"Version "+h.version+" wird als neuer Entwurf übernommen. Ungespeicherte Änderungen gehen verloren.",confirmLabel:"Version übernehmen",danger:true,onConfirm:restore});return;}restore();}}>Als Entwurf übernehmen ›</button></div>}
              {diff&&<div className="version-compare"><small className="muted">Was sich von {h.version} zu {base.version} geändert hat</small><ChangeList changes={diff}/></div>}
            </div>;})}
          </article>
        </div>}
        {!writeEnabled&&<p className="muted">{admin?"Die verbundene Installation bestätigt keine operative Schreibschnittstelle. Die Personalakte wird nur angezeigt.":"Du hast Leserechte für die dir freigegebenen KI-Mitarbeiter."}</p>}
        {(writeEnabled||(admin&&dismissEnabled))&&<div className="personnel-savebar" aria-label="Personalakte Aktionen">
          {admin&&dismissEnabled&&<div className="personnel-offboard-action">
            <button type="button" className="personnel-dismiss personnel-dismiss-link" aria-label="Teammitglied entlassen" disabled={!dismissibleIds.includes(base.memberId)||dirty||saving||uncertain||loading||detailBusy||confirmSave||hiring||!!dismissTarget} onClick={beginDismiss}><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="7" r="4"/><path d="M2 21v-2a7 7 0 0 1 14 0v2M17 11h5"/></svg>Entlassen</button>
            {(!dismissibleIds.includes(base.memberId)||dirty||uncertain)&&<span className="personnel-action-help"><button type="button" className="personnel-action-info" aria-label="Hinweis zur Entlassung" aria-describedby="personnel-dismiss-help" aria-expanded={dismissHelpMember===base.memberId} onClick={()=>setDismissHelpMember(open=>open===base.memberId?null:base.memberId)}>ⓘ</button><span id="personnel-dismiss-help" className="personnel-action-tooltip" role="tooltip" data-open={dismissHelpMember===base.memberId}>{uncertain?"Der letzte Vorgang ist nicht eindeutig bestätigt. Bitte Stand prüfen.":!dismissibleIds.includes(base.memberId)?"Hier nicht möglich: Dieser KI-Mitarbeiter hat einen eigenen n8n-Workflow oder zusätzliche E-Mail-Adressen (Aliasse).":"Bitte zuerst Änderungen speichern oder verwerfen."}</span></span>}
          </div>}
          {admin&&base.profile.employeeType==="AI"&&base.workflowId&&<button type="button" className="secondary personnel-export" title={dirty?"Erst speichern oder verwerfen":"Personalakte als Datei sichern; Import über ＋ Neues Teammitglied"} disabled={dirty||saving||uncertain||loading||exporting} onClick={()=>void exportAgent()}>{exporting?"Wird exportiert …":"Exportieren"}</button>}
          {writeEnabled&&<div className="personnel-save-actions">
            <span className={"personnel-save-status "+(uncertain?"uncertain":dirty?"dirty":"clean")} role="status" title={uncertain?"Bitte Stand prüfen.":dirty?"Veröffentlichung wird beim nächsten Agentenaufruf wirksam.":"Die strukturierte Agent DNA wird in n8n verwaltet."}><span aria-hidden="true">{uncertain?"!":saving?"…":dirty?"●":"✓"}</span>{uncertain?"Stand prüfen":saving?"Speichert …":dirty?"Ungespeichert":"Alles gespeichert"}</span>
            <button type="button" className="secondary" disabled={!dirty||saving||uncertain} onClick={()=>{setData(original);setCapDraft(caps?.policyEditable?caps.policy:null);setPreview("");setConfirmSave(false);setNotice("Änderungen verworfen.");}}>Verwerfen</button>
            <button type="button" className="personnel-save-primary" disabled={!dirty||saving||uncertain||!mailValid||(capDirty&&(!capEditable||!capValid))} onClick={()=>setConfirmSave(true)}>{saving?"Speichert …":"Speichern"}</button>
          </div>}
        </div>}
        {dismissTarget&&<div className="personnel-dialog-backdrop" role="presentation"><article className="panel stack personnel-dialog" role="dialog" aria-modal="true" aria-labelledby="personnel-dismiss-title"><h2 id="personnel-dismiss-title">Teammitglied entlassen?</h2><p>Möchtest du <strong>{dismissTarget.profile.name}</strong> wirklich entlassen?</p><p>{purge?"Personalakte mit Versionen, Chats aller Benutzer mit diesem KI-Mitarbeiter, Erinnerungen, seine Aufgaben mit Ergebnissen, Freigaben und Protokolle werden gelöscht. Verbrauchsdaten bleiben für Kosten und Limits erhalten.":"Die Personalakte wird archiviert. Chats, Erinnerungen und Arbeitsergebnisse bleiben erhalten."} Ein eigenes Postfach wird getrennt: Zugangsdaten und Auslöser werden entfernt, das Postfach beim Anbieter bleibt. Bereits gestartete Anfragen können noch abgeschlossen werden.</p>{purgeEnabled&&<label className="checkbox-label"><input type="checkbox" checked={purge} disabled={saving} onChange={e=>setPurge(e.target.checked)}/> Auch alle Daten endgültig löschen (nicht umkehrbar)</label>}<p className="muted">Offene oder geplante Aufgaben müssen zuerst neu zugeordnet oder beendet werden.</p><div className="personnel-actions"><button type="button" autoFocus className="secondary" disabled={saving} onClick={()=>setDismissTarget(null)}>Abbrechen</button><button type="button" className="personnel-dismiss confirm" disabled={saving} onClick={()=>void dismissAgent()}>{saving?"Wird entlassen …":purge?"Entlassen und alles löschen":"Teammitglied entlassen"}</button></div></article></div>}
        {confirmSave&&<div className="personnel-dialog-backdrop" role="presentation"><article className="panel stack personnel-dialog" role="dialog" aria-modal="true" aria-labelledby="personnel-save-title"><div className="dna-card-head"><span className="dna-card-icon" aria-hidden="true">✓</span><div><h3 id="personnel-save-title">{capDirty?"Fähigkeiten veröffentlichen":"Änderungen veröffentlichen"}</h3><small>{p.profile.name} · Version {base.version} → neue Version</small></div></div>{!capDirty&&<ChangeList changes={personnelChanges(editablePersonnel(base),editablePersonnel(p))}/>}{capDirty&&<div className="capability-diff">{capChanges.map(c=><div key={c.group+":"+c.name}><span className={c.kind==="add"?"capability-add":"capability-remove"}>{c.kind==="add"?"+":"−"}</span><span>{capabilityLabel(c.name,c.group)} <small>· {capabilityLabels[c.group]}</small></span></div>)}</div>}<p className="muted">Ab dem nächsten Auftrag wirksam. Laufende Aufträge bleiben auf ihrer bisherigen Version. Bei unklarem Ergebnis zuerst den aktuellen Stand abrufen.</p><div className="personnel-actions"><button className="secondary" disabled={saving} onClick={()=>setConfirmSave(false)}>Abbrechen</button><button className="personnel-save-primary" disabled={saving} onClick={()=>void savePersonnel()}>{saving?"Wird gespeichert …":"Veröffentlichen"}</button></div></article></div>}
      </div>
    </div>}
  </section>;
}
