"use client";

import {useEffect,useId,useRef,useState,type CSSProperties} from "react";
import Link from "next/link";
import {useConfirmAction} from "@/components/confirm-dialog";
import {providerForModel,providerLabel,descriptionForModel} from "@/lib/model-settings";
import {fields,roles,roleDescriptions,parsePersonnel,type Personnel,type ProfileField} from "@/lib/personnel-preview";
import {parseReadOnlyModel,type ReadOnlyModel,editableFields,editablePersonnel,validEditableMail,applyEditable,capabilityKeys,capabilityDiff,sameCapabilityPolicy,capabilityPolicyWithinCatalog,capabilityDisplayLabel,capabilityMatchesQuery,type CapabilityGroup,type CapabilityPolicy,type LiveCapabilities,type PersonnelHistory,type RuntimeAgentCreate,isRuntimeAgentId,normalizeRuntimeAgentCreate,personnelDismissalAvailability,confirmedPersonnelDismissal} from "@/lib/personnel-management";
import "./personnel-preview.css";
import {workflowEditorUrl} from "@/lib/n8n-links";
import {avatarDataUrl} from "@/lib/avatar-image";
import {MemoryPanel,MemoryTile} from "@/components/memory-panel";
import {DnaOverview,DnaTab,IdentityEditor,CardHead,EditLink} from "@/components/personnel-dna";
import {displayColor} from "@/lib/agent-identity";
import {personnelChanges,changeSummary,type PersonnelChange} from "@/lib/personnel-changes";

const tabs=["Übersicht","Profil","DNA","Fähigkeiten","Erinnerungen","Versionen"] as const;
type Tab=typeof tabs[number];
const capabilityLabels:Record<CapabilityGroup,string>={Tools:"Tools",Skills:"Skills",Stakeholder:"Stakeholder",Experts:"Experten"};
const capabilityOrder:CapabilityGroup[]=["Tools","Skills","Experts","Stakeholder"];
function CapabilityHelp({name,description}:{name:string;description?:string}){
 const id=useId();
 return <span className="personnel-role-help capability-help"><button type="button" className="personnel-role-help-button" aria-label={"Erklärung: "+name} aria-describedby={id} onClick={e=>e.currentTarget.focus()} onKeyDown={e=>{if(e.key==="Escape")e.currentTarget.blur();}}>?</button><span className="personnel-role-tooltip" role="tooltip" id={id}>{description||"Keine Beschreibung verfügbar."}</span></span>;
}
function Avatar({p,large=false}:{p:Personnel;large?:boolean}){
  const [failed,setFailed]=useState(false);const url=p.profile.image;
  useEffect(()=>setFailed(false),[url]);
  const safe=/^https:\/\//i.test(url)||/^data:image\/(png|jpeg|webp|gif);base64,/i.test(url);
  const color=displayColor(p.profile.color);
  return <span className={"personnel-avatar"+(large?" large":"")+(color?" with-color":"")} style={color?{"--agent-color":color} as CSSProperties:undefined}>{safe&&!failed?<img src={url} alt="" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>:p.profile.name.slice(0,2).toUpperCase()}</span>;
}
function Radar({p}:{p:Personnel}){
  const pt=(i:number,n:number)=>[180+100*n/5*Math.sin(i*2*Math.PI/9),137-100*n/5*Math.cos(i*2*Math.PI/9)];
  return <svg className="personnel-radar" viewBox="0 0 360 280" role="img" aria-label="Belbin Teamrollenprofil">
    {[1,2,3,4,5].map(n=><polygon key={n} points={roles.map((_,i)=>pt(i,n).join(",")).join(" ")} fill="none" stroke="#d8dfe8"/>)}
    {roles.map((r,i)=>{const [x,y]=pt(i,5),[lx,ly]=pt(i,5.65);return <g key={r}><line x1="180" y1="137" x2={x} y2={y} stroke="#d8dfe8"/><text x={lx} y={ly+3} textAnchor={i===0?"middle":i<5?"start":"end"} fontSize="10" fill="#475569">{r}</text></g>;})}
    <polygon points={roles.map((r,i)=>pt(i,p.belbin[r]).join(",")).join(" ")} fill="#f4783629" stroke="#f47836" strokeWidth="2.4"/>
    {roles.map((r,i)=><circle key={r} cx={pt(i,p.belbin[r])[0]} cy={pt(i,p.belbin[r])[1]} r="4" fill="#f47836" stroke="white"/>)}
  </svg>;
}
function ChangeList({changes}:{changes:PersonnelChange[]}){
  if(!changes.length)return <p className="muted">Keine fachliche Änderung.</p>;
  return <div className="change-list">{changes.map(c=><div key={c.key} className={"change-item "+c.kind}><strong>{c.label}{c.from?": "+c.from+" → "+c.to:" "+c.to}</strong>{c.note&&<small>{c.note}</small>}</div>)}</div>;
}
/** embedded: Darstellung im Seitenfenster der Teams-Ansicht (Auswahl über die Personalakten-Spalte, Chat und Schließen oben). */
export type PersonnelEmbedding={onClose:()=>void;chatHref?:(workflowId:string)=>string|null;titleId?:string};
export function PersonnelPreview({initialAgent,initialCreate=false,admin,onEditState,onSaved,embedded}:{initialAgent?:string;initialCreate?:boolean;admin:boolean;onEditState?:(dirty:boolean,busy:boolean)=>void;onSaved?:()=>void;embedded?:PersonnelEmbedding}){
  const {confirmAction,confirmationDialog,confirmationOpen}=useConfirmAction();
  const [data,setData]=useState<Personnel[]>([]),[original,setOriginal]=useState<Personnel[]>([]),[id,setId]=useState<number|null>(null),[tab,setTab]=useState<Tab>("Übersicht"),[query,setQuery]=useState(""),[error,setError]=useState(""),[notice,setNotice]=useState(""),[masterVersion,setMasterVersion]=useState(""),[showImage,setShowImage]=useState(false),[preview,setPreview]=useState(""),[loading,setLoading]=useState(true),[reload,setReload]=useState(0);
  const [serverWriteEnabled,setWriteEnabled]=useState(false),[saving,setSaving]=useState(false),[confirmSave,setConfirmSave]=useState(false),[uncertain,setUncertain]=useState(false),[detailBusy,setDetailBusy]=useState(false),[detailError,setDetailError]=useState(""),[caps,setCaps]=useState<LiveCapabilities|null>(null),[history,setHistory]=useState<PersonnelHistory[]>([]);
  const capabilityLabel=(name:string,group:string)=>capabilityDisplayLabel(name,group,caps?.stakeholderLabels);
  const [capDraft,setCapDraft]=useState<CapabilityPolicy|null>(null),[capCategory,setCapCategory]=useState<CapabilityGroup>("Tools"),[capQuery,setCapQuery]=useState(""),[capFilter,setCapFilter]=useState<"all"|"on"|"off">("all"),[compare,setCompare]=useState<string|null>(null);
  const [createEnabled,setCreateEnabled]=useState(false),[createDraft,setCreateDraft]=useState<RuntimeAgentCreate|null>(null),[createError,setCreateError]=useState(""),[createUncertain,setCreateUncertain]=useState(false);
  const [dismissEnabled,setDismissEnabled]=useState(false),[dismissibleIds,setDismissibleIds]=useState<number[]>([]),[dismissTarget,setDismissTarget]=useState<Personnel|null>(null);
  const [dismissHelpMember,setDismissHelpMember]=useState<number|null>(null);
  const lastLoad=useRef(0),hireRequested=useRef(initialCreate),avatarInput=useRef<HTMLInputElement>(null),avatarLock=useRef(false);
  const [teamNames,setTeamNames]=useState<Record<string,string>>({});
  const [n8nMainUrl,setN8nMainUrl]=useState("");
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
      setTeamNames(Object.fromEntries((Array.isArray(value.teams)?value.teams:[]).filter((t:{id?:unknown;name?:unknown})=>typeof t.id==="string"&&typeof t.name==="string").map((t:{id:string;name:string})=>[t.id,t.name])));
      setWriteEnabled(admin&&value.admin===true&&value.writeEnabled===true);setCreateEnabled(admin&&value.admin===true&&value.createEnabled===true);const dismissal=personnelDismissalAvailability(admin&&value.admin===true&&value.dismissEnabled===true,value.dismissibleMemberIds,rows);setDismissEnabled(dismissal.enabled);setDismissibleIds(dismissal.memberIds);setUncertain(false);lastLoad.current=Date.now();setData(rows);setOriginal(rows);setId(old=>rows.some(r=>r.memberId===old)?old:rows.find(r=>r.workflowId===initialAgent)?.memberId??rows[0]?.memberId??null);setPreview("");setShowImage(false);
      if(hireRequested.current){hireRequested.current=false;if(admin&&value.admin===true&&value.createEnabled===true&&value.writeEnabled===true){setCreateError("");setCreateUncertain(false);setCreateDraft({name:"",jobTitle:"",summary:"",responsibility:"",behavior:""});}else setError("Diese AI-Workforce unterstützt die Einstellung derzeit nicht.");}
    }catch(e){if(!cancelled){setData([]);setOriginal([]);setId(null);setCaps(null);setHistory([]);setCapDraft(null);setPreview("");setWriteEnabled(false);setCreateEnabled(false);setDismissEnabled(false);setDismissibleIds([]);setError(e instanceof Error?e.message:"Laden fehlgeschlagen.");}}
    finally{if(!cancelled)setLoading(false);}})();
    return ()=>{cancelled=true;controller.abort();};
  },[reload,initialAgent,admin]);
  useEffect(()=>{
    setCustomModel(null);
    if(!id||loading||tab!=="Profil"||!showCustomModel)return;
    const controller=new AbortController();let cancelled=false;
    void (async()=>{try{const res=await fetch("/api/workforce/personnel?view=model&memberId="+id,{cache:"no-store",signal:controller.signal});if(!res.ok)throw Error("Modellansicht nicht verfügbar.");const model=parseReadOnlyModel(await res.json(),id);if(!cancelled)setCustomModel({memberId:id,model});}catch{if(!cancelled)setCustomModel({memberId:id,model:null});}})();
    return ()=>{cancelled=true;controller.abort();};
  },[id,tab,loading,showCustomModel,base?.workflowId,base?.version]);
  const currentCustomModel=customModel?.memberId===id?customModel:null;
  const profileDirty=JSON.stringify(data)!==JSON.stringify(original);
  const capDirty=!!(caps?.policyEditable&&capDraft&&!sameCapabilityPolicy(caps.policy,capDraft));
  const dirty=profileDirty||capDirty;
  const locked=!writeEnabled||saving||uncertain||capDirty;
  const canEdit=(k:ProfileField)=>editableFields.some(f=>f===k)&&!locked;
  useEffect(()=>{onEditState?.(dirty||!!createDraft,saving||detailBusy||confirmSave||!!createDraft||!!dismissTarget||confirmationOpen);return()=>onEditState?.(false,false);},[dirty,saving,detailBusy,confirmSave,createDraft,dismissTarget,confirmationOpen,onEditState]);
  useEffect(()=>{if(!dirty&&!createDraft)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);},[dirty,createDraft]);
  const capEditable=!!(writeEnabled&&caps?.policyEditable&&capDraft&&caps.personnelVersion===base?.version&&!profileDirty&&!saving&&!uncertain&&!detailBusy);
  const capValid=!!(caps?.policyEditable&&capDraft&&capabilityPolicyWithinCatalog(capDraft,caps.catalog));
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
    function visible(){if(document.visibilityState==="visible"&&!dirty&&!saving&&!detailBusy&&!confirmSave&&!createDraft&&!dismissTarget&&!confirmationOpen&&!showImage&&!avatarLock.current&&Date.now()-lastLoad.current>=30000)setReload(v=>v+1);}
    document.addEventListener("visibilitychange",visible);return ()=>document.removeEventListener("visibilitychange",visible);
  },[dirty,saving,detailBusy,confirmSave,createDraft,dismissTarget,confirmationOpen,showImage]);
  useEffect(()=>{
    setCaps(null);setCapDraft(null);setCapQuery("");setHistory([]);setDetailError("");setPreview("");setDetailBusy(false);
    if(!id||loading||!["Fähigkeiten","Versionen"].includes(tab)||(!admin&&tab==="Versionen"))return;
    if(tab==="Fähigkeiten"&&!base?.workflowId)return;
    const controller=new AbortController();let cancelled=false;setDetailBusy(true);
    void (async()=>{try{const view=tab==="Fähigkeiten"?"capabilities":"history";const res=await fetch("/api/workforce/personnel?view="+view+"&memberId="+id,{cache:"no-store",signal:controller.signal});const v=await res.json();if(!res.ok||v.memberId!==id){if(cancelled)return;if(!admin&&(res.status===401||res.status===403||res.status===404)){setData([]);setOriginal([]);setId(null);setReload(n=>n+1);}throw Error(v.error||"Detailansicht nicht verfügbar.");}if(cancelled)return;if(view==="capabilities"){setCaps(v);if(v.policyEditable===true)setCapDraft(v.policy);}else setHistory(Array.isArray(v.history)?v.history:[]);}catch(e){if(!cancelled)setDetailError(e instanceof Error?e.message:"Detailansicht nicht verfügbar.");}finally{if(!cancelled)setDetailBusy(false);}})();
    return ()=>{cancelled=true;controller.abort();};
  },[id,tab,loading,base?.version,base?.workflowId,admin]);
  function reloadPersonnel(){const reload=()=>{setConfirmSave(false);setCaps(null);setCapDraft(null);setReload(v=>v+1);};if(dirty){confirmAction({title:"Ungespeicherte Änderungen verwerfen?",description:"Die Personalakte wird neu geladen. Deine ungespeicherten Änderungen gehen verloren.",confirmLabel:"Verwerfen & neu laden",danger:true,onConfirm:reload});return;}reload();}
  function goEdit(t:"Profil"|"DNA",anchor:string){selectTab(t);window.setTimeout(()=>{const el=document.getElementById(anchor);if(!el)return;el.scrollIntoView({behavior:"smooth",block:"start"});el.querySelector<HTMLElement>("input:not([type=hidden]),textarea,select,button")?.focus({preventScroll:true});},60);}
  function selectMember(memberId:number,confirmed=false){if(memberId===id||saving||dismissTarget)return;if(dirty&&!confirmed){confirmAction({title:"Ungespeicherte Änderungen verwerfen?",description:"Beim Wechsel der Personalakte gehen deine ungespeicherten Änderungen verloren.",confirmLabel:"Verwerfen & wechseln",danger:true,onConfirm:()=>selectMember(memberId,true)});return;}setData(original);setCapDraft(null);setCaps(null);setCapCategory("Tools");setConfirmSave(false);setId(memberId);setDismissHelpMember(null);setTab("Übersicht");setShowImage(false);setPreview("");setNotice("");}
  async function createAgent(){
    if(!admin||!createEnabled||!createDraft||saving||createUncertain)return;
    let draft:RuntimeAgentCreate;try{draft=normalizeRuntimeAgentCreate(createDraft);}catch(e){setCreateError(e instanceof Error?e.message:"Ungültige Eingabe.");return;}
    setSaving(true);setCreateError("");setNotice("");
    try{
      const res=await fetch("/api/workforce/personnel",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"createRuntimeAgent",draft})});
      const v=await res.json();
      if(!res.ok){if(![400,413].includes(res.status))setCreateUncertain(true);setCreateError(v.error||"Anlage nicht bestätigt.");return;}
      if(v.ok!==true||!v.record)throw Error("Anlage nicht eindeutig bestätigt.");
      const next=parsePersonnel(JSON.stringify([v.record]))[0];
      if(next.profile.name!==draft.name||next.workflowId!=="runtime-"+next.memberId)throw Error("Anlage nicht eindeutig bestätigt.");
      setData(old=>[...old,next]);setOriginal(old=>[...old,next]);setId(next.memberId);setTab("Übersicht");setQuery("");setCreateDraft(null);setNotice(next.profile.name+" wurde eingestellt.");setCaps(null);setCapDraft(null);setReload(v=>v+1);onSaved?.();
    }catch(e){setCreateUncertain(true);setCreateError((e instanceof Error?e.message:"Anlage fehlgeschlagen.")+" Bitte Stand prüfen, nicht erneut anlegen.");}
    finally{setSaving(false);}
  }
  function beginDismiss(){
    if(!admin||!dismissEnabled||!base||!dismissibleIds.includes(base.memberId)||dirty||saving||uncertain||loading||detailBusy||confirmSave||createDraft)return;
    setError("");setDismissTarget(base);
  }
  async function dismissAgent(){
    const target=dismissTarget;
    if(!admin||!dismissEnabled||!target||!dismissibleIds.includes(target.memberId)||saving||dirty||uncertain)return;
    setSaving(true);setError("");setNotice("");
    try{
      const res=await fetch("/api/workforce/personnel",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"dismissRuntimeAgent",memberId:target.memberId,expectedVersion:target.version})});
      const v=await res.json();
      if(!res.ok||!confirmedPersonnelDismissal(v,target))throw Error(v.error||"Entlassung nicht eindeutig bestätigt. Bitte Stand prüfen.");
      setData(old=>old.filter(r=>r.memberId!==target.memberId));setOriginal(old=>old.filter(r=>r.memberId!==target.memberId));setDismissibleIds(old=>old.filter(id=>id!==target.memberId));setId(null);setTab("Übersicht");setQuery("");setNotice(target.profile.name+" wurde entlassen. Die Personalakte wurde archiviert.");setCaps(null);setCapDraft(null);setPreview("");setShowImage(false);setDismissTarget(null);setReload(v=>v+1);onSaved?.();
    }catch(e){setUncertain(true);setError(e instanceof Error?e.message:"Entlassung nicht bestätigt. Bitte Stand prüfen, nicht erneut ausführen.");setDismissTarget(null);}
    finally{setSaving(false);}
  }
  const avatarEditable=!!(admin&&writeEnabled&&base&&!dirty&&!saving&&!uncertain&&!detailBusy&&!loading&&!confirmSave&&!createDraft&&!dismissTarget);
  async function changeAvatar(file?:File,remove=false){
    if(!avatarEditable||!base||avatarLock.current||(!file&&!remove))return;
    const target=base;avatarLock.current=true;setSaving(true);setError("");setNotice("");
    let sent=false;
    try{
      const image=remove?"":await avatarDataUrl(file!);
      sent=true;
      const res=await fetch("/api/workforce/personnel",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"publishAvatar",memberId:target.memberId,expectedVersion:target.version,image})});
      const v=await res.json();
      if(!res.ok){if([400,413].includes(res.status))sent=false;throw Error(v.error||"Profilbild konnte nicht gespeichert werden.");}
      if(v.ok!==true||!v.record)throw Error("Profilbild nicht eindeutig bestätigt. Bitte Stand prüfen.");
      const next=parsePersonnel(JSON.stringify([v.record]))[0];
      if(next.memberId!==target.memberId||next.workflowId!==target.workflowId||next.profile.image!==image)throw Error("Profilbild nicht eindeutig bestätigt. Bitte Stand prüfen.");
      setData(old=>old.map(r=>r.memberId===next.memberId?next:r));setOriginal(old=>old.map(r=>r.memberId===next.memberId?next:r));setNotice(remove?"Profilbild entfernt.":"Profilbild gespeichert.");setCaps(null);setCapDraft(null);setPreview("");setShowImage(false);setReload(v=>v+1);onSaved?.();
    }catch(e){if(sent)setUncertain(true);setError(e instanceof Error?e.message:"Profilbild konnte nicht gespeichert werden.");}
    finally{avatarLock.current=false;setSaving(false);if(avatarInput.current)avatarInput.current.value="";}
  }
  async function savePersonnel(){
    if(!p||!base||!dirty||!writeEnabled||saving||uncertain||!mailValid||(capDirty&&(!capEditable||!capValid||profileDirty)))return;
    setSaving(true);setError("");setNotice("");let knownRejection=false;
    try{const res=await fetch("/api/workforce/personnel",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(capDirty&&caps?.policyEditable&&capDraft?{action:"publishCapabilities",memberId:p.memberId,expectedVersion:base.version,expectedWorkflowVersion:caps.workflowVersion,expected:caps.policy,changes:capDraft}:{action:"publish",memberId:p.memberId,expectedVersion:base.version,expected:editablePersonnel(base),changes:editablePersonnel(p)})});const v=await res.json();if(!res.ok){knownRejection=res.status===400||res.status===413;if(!knownRejection)setUncertain(true);throw Error(v.error||"Speichern nicht bestätigt.");}if(v.ok!==true||!v.record||v.record.memberId!==p.memberId){setUncertain(true);throw Error("Speichern nicht eindeutig bestätigt.");}const next=parsePersonnel(JSON.stringify([v.record]))[0];setData(old=>old.map(r=>r.memberId===next.memberId?next:r));setOriginal(old=>old.map(r=>r.memberId===next.memberId?next:r));setNotice("Version "+next.version+" in n8n gespeichert.");setCapDraft(null);setCaps(null);setConfirmSave(false);setReload(v=>v+1);onSaved?.();}
    catch(e){if(!knownRejection)setUncertain(true);setError(e instanceof Error?e.message:"Speichern fehlgeschlagen. Bitte aktuellen Stand prüfen.");setConfirmSave(false);}
    finally{setSaving(false);}
  }
  async function loadPrompt(){if(!admin||!p?.workflowId||detailBusy)return;const member=p.memberId;setDetailBusy(true);setDetailError("");setPreview("");try{const res=await fetch("/api/workforce/personnel?view=prompt&memberId="+member,{cache:"no-store"});const v=await res.json();if(!res.ok||v.memberId!==member||typeof v.content!=="string")throw Error(v.error||"Operativer Prompt nicht verfügbar.");setMasterVersion(v.masterVersion);setPreview(v.content);}catch(e){setDetailError(e instanceof Error?e.message:"Vorschau nicht verfügbar.");}finally{setDetailBusy(false);}}
  function textField(key:"responsibility"|"behavior",label:string){return p&&<label>{label}<textarea rows={12} value={p[key]} readOnly={!writeEnabled||saving||uncertain} onChange={e=>update(r=>({...r,[key]:e.target.value}))}/></label>;}
  const groups=[{name:"Handlungsorientiert",roles:["Macher","Umsetzer","Perfektionist"] as const},{name:"Kommunikationsorientiert",roles:["Koordinator","Teamarbeiter","Wegbereiter"] as const},{name:"Wissensorientiert",roles:["Erfinder","Beobachter","Spezialist"] as const}];
  return <section className="personnel stack">
    {confirmationDialog}
    {embedded?<div className="personnel-drawer-bar"><span className="eyebrow" id={embedded.titleId}>AI-XFORCE · PERSONALAKTE{p?" · "+p.profile.name:""}</span><span className="personnel-test-label">{writeEnabled?(dirty?"Ungespeichert":"Verwaltung"):"Nur lesen"}</span>{(error||uncertain)&&<button className="secondary" disabled={loading||saving} onClick={reloadPersonnel}>Stand prüfen</button>}{p&&embedded.chatHref&&p.workflowId&&embedded.chatHref(p.workflowId)?(dirty?<span className="personnel-chat disabled" title="Erst speichern oder verwerfen">Chat starten</span>:<Link className="personnel-chat" href={embedded.chatHref(p.workflowId)!}>Chat starten</Link>):null}<button type="button" className="secondary personnel-close" aria-label="Personalakte schließen" onClick={embedded.onClose}>×</button></div>:<div className="personnel-crumbs"><nav aria-label="Brotkrumen"><span>Teams</span><span aria-hidden="true">/</span><span>Personalakten</span>{p&&<><span aria-hidden="true">/</span><select aria-label="Personalakte wählen" value={p.memberId} disabled={saving||detailBusy||confirmSave||loading} onChange={e=>selectMember(Number(e.target.value))}>{data.map(r=><option key={r.memberId} value={r.memberId}>{r.profile.name}{r.profile.employeeType==="Human"?" (Mensch)":""}</option>)}</select></>}</nav><div className="personnel-heading-actions"><span className="personnel-test-label">{writeEnabled?(dirty?"Ungespeichert":"Verwaltung"):"Nur lesen"}</span>{(error||uncertain)&&<button className="secondary" disabled={loading||saving} onClick={reloadPersonnel}>Stand prüfen</button>}</div></div>}
    {error&&<p className="error" role="alert">{error}</p>}{notice&&<p className="success" role="status">{notice}</p>}
    {createDraft&&<div className="personnel-dialog-backdrop" role="presentation"><article className="panel stack personnel-dialog" role="dialog" aria-modal="true" aria-labelledby="create-agent-title"><h2 id="create-agent-title">Neues Teammitglied einstellen</h2><p className="muted">Der neue Mitarbeiter nutzt die gemeinsame Agent Runtime. Im Prototyp nur im globalen Admin-Chat verfügbar; keine persönliche E-Mail-Identität oder Teamzuordnung. DNA, Belbin-Profil und optionale Fähigkeiten können anschließend in der Personalakte konfiguriert werden.</p>
    <form className="stack" onSubmit={e=>{e.preventDefault();void createAgent();}}>
      <label>Name<input autoFocus required maxLength={100} disabled={saving||createUncertain} value={createDraft.name} onChange={e=>setCreateDraft(d=>d?{...d,name:e.target.value}:d)}/></label>
      <label>Jobtitel<input required maxLength={120} disabled={saving||createUncertain} value={createDraft.jobTitle} onChange={e=>setCreateDraft(d=>d?{...d,jobTitle:e.target.value}:d)}/></label>
      <label>Kurzbeschreibung<textarea rows={2} maxLength={1000} disabled={saving||createUncertain} value={createDraft.summary} onChange={e=>setCreateDraft(d=>d?{...d,summary:e.target.value}:d)}/></label>
      <label>Verantwortung und Auftrag<textarea required rows={3} maxLength={20000} disabled={saving||createUncertain} value={createDraft.responsibility} onChange={e=>setCreateDraft(d=>d?{...d,responsibility:e.target.value}:d)}/></label>
      <label>Verhaltensregeln und Tonalität<textarea required rows={3} maxLength={20000} disabled={saving||createUncertain} value={createDraft.behavior} onChange={e=>setCreateDraft(d=>d?{...d,behavior:e.target.value}:d)}/></label>
      {createError&&<p role="alert" className="error">{createError}</p>}
      <div className="personnel-actions"><button type="button" className="secondary" disabled={saving} onClick={()=>{setCreateDraft(null);if(createUncertain)setReload(v=>v+1);}}>{createUncertain?"Schließen und Stand prüfen":"Abbrechen"}</button><button type="submit" disabled={saving||createUncertain}>{saving?"Wird eingestellt …":"Neues Teammitglied einstellen"}</button></div>
    </form></article></div>}
    {loading&&<div className="panel" role="status">Personalakten werden aus der AI-Workforce geladen …</div>}
    {!loading&&!error&&!data.length&&<div className="panel">Keine Personalakten in der AI-Workforce vorhanden.</div>}
    {!loading&&p&&base&&<div className="personnel-layout single">
      
      <div className="stack personnel-detail">
        <div className="personnel-hero"><div className="personnel-picture"><Avatar p={p} large/></div><div className="personnel-hero-text"><div className="eyebrow">AGENT DNA · {p.profile.employeeType==="AI"?"KI-MITARBEITER":"MITARBEITER"}</div><h1>{p.profile.name} {p.profile.symbol}</h1><h2>{p.profile.jobTitle}</h2>{p.profile.summary&&<p>{p.profile.summary}</p>}<div className="personnel-hero-chips">{p.profile.employeeType==="AI"&&<span>{runtimeLabel}</span>}<span>Version {p.version}</span>{dirty&&<span className="draft">Entwurf</span>}</div></div><div className="personnel-version"><svg viewBox="0 0 180 150" className="personnel-network" aria-hidden="true"><g fill="none" stroke="#d99b7b" strokeOpacity=".45"><circle cx="94" cy="72" r="65"/><circle cx="94" cy="72" r="49"/><path d="M20 40L64 20L137 18L164 59L131 100L85 130L22 115L49 82L20 40M64 20L94 72L137 18M49 82L94 72L164 59M22 115L94 72L85 130M131 100L94 72"/></g>{[[20,40],[64,20],[137,18],[164,59],[131,100],[85,130],[22,115],[49,82],[94,72]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r={i===8?5:2.8} fill="#f5a270"/>)}</svg></div>{(p.profile.mission||writeEnabled)&&<div className="dna-mission"><div className="eyebrow"><span>◎ MEINE MISSION</span>{writeEnabled&&<EditLink onClick={()=>goEdit("Profil","profile-fields")}/>}</div><p>{p.profile.mission||"Noch keine Mission formuliert."}</p></div>}</div>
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
              {admin&&<label>Bezugsperson<input readOnly={!canEdit("contactPerson")} maxLength={120} value={p.profile.contactPerson} onChange={e=>field("contactPerson",e.target.value)}/></label>}
            </div>
            <label>Kurzbeschreibung <small className="muted">erscheint im Kopfbereich unter dem Jobtitel</small><textarea rows={2} maxLength={1000} readOnly={!canEdit("summary")} value={p.profile.summary} onChange={e=>field("summary",e.target.value)}/></label>
            <label>Mission <small className="muted">erscheint im Kopfbereich und im Prompt</small><textarea rows={3} maxLength={1000} readOnly={!canEdit("mission")} value={p.profile.mission} onChange={e=>field("mission",e.target.value)}/></label>
          </article>
          {admin&&<IdentityEditor p={p} disabled={locked} onColor={v=>field("color",v)} onSymbol={v=>field("symbol",v)} avatar={<div className="identity-avatar"><Avatar p={p} large/>{writeEnabled&&<><input ref={avatarInput} type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={!avatarEditable} onChange={e=>void changeAvatar(e.target.files?.[0])}/><button type="button" className="secondary" disabled={!avatarEditable} onClick={()=>avatarInput.current?.click()}>{saving?"Speichert …":p.profile.image?"Bild ändern":"Bild hochladen"}</button>{p.profile.image&&<button type="button" className="link-button" disabled={!avatarEditable} onClick={()=>void changeAvatar(undefined,true)}>Entfernen</button>}{dirty&&<small className="muted">Erst andere Änderungen speichern oder verwerfen.</small>}</>}</div>}/>}
          <article className="panel dna-card" id="profile-contact"><CardHead icon="✉" title="Kontaktdaten" sub="Erreichbarkeit ohne Bindung an einen Kanal"/>
            <label>E-Mail-Adresse<input type="email" maxLength={254} readOnly={!(admin&&p.mailConfiguration?.addressEditable)||locked} className={admin&&p.mailConfiguration?.addressEditable?"":"readonly"} value={p.profile.email} onChange={e=>field("email",e.target.value.trim().toLowerCase())}/></label>
            {admin&&p.mailConfiguration&&<small className="muted">{p.mailConfiguration.addressEditable?"Die Adresse ist optional. Zugangsdaten und Empfangsfreigaben bleiben in n8n.":"Mit dem bestehenden Postfach verbunden; wird in n8n verwaltet."}</small>}
            {admin&&p.mailConfiguration&&<label>E-Mail-Signatur <small className="muted">optional · Klartext, maximal 2.000 Zeichen</small><textarea rows={4} maxLength={2000} value={p.mailConfiguration.signature} readOnly={locked} onChange={e=>update(r=>r.mailConfiguration?{...r,mailConfiguration:{...r.mailConfiguration,signature:e.target.value}}:r)} placeholder="Viele Grüße …"/></label>}
            {!mailValid&&<p className="error">Bitte gültige E-Mail-Adresse oder leeres Feld und eine gültige Signatur angeben.</p>}
            {admin&&<div className="profile-divider stack"><label><span className="profile-label-row">Telefonnummer<small className="profile-optional">Optional</small></span><input type="tel" inputMode="tel" maxLength={16} placeholder="+49…" readOnly={!canEdit("phone")} value={p.profile.phone} onChange={e=>field("phone",e.target.value.replace(/[\s()/-]/g,""))}/></label><small className="muted">Internationales Format (+49…). Allgemeine Kontaktinformation, unabhängig von Telefonie, WhatsApp oder SMS.</small></div>}
          </article>
          <article className="panel dna-card" id="profile-role"><CardHead icon="↗" title="Rolle und Verantwortung" sub="Auftrag, Zuständigkeiten und Ergebnisstandard"/>{textField("responsibility","Verantwortung")}</article>
          <div className="profile-grid">
            <article className="panel dna-card" id="profile-runtime"><CardHead icon="▤" title="KI-Modell und Arbeitsumgebung" sub="Modell, Sprache und Laufzeit"/>
              {admin&&p.modelConfiguration&&<><label>Sprachmodell<select disabled={locked} value={p.modelConfiguration.selectedModelId??""} onChange={e=>update(r=>r.modelConfiguration?{...r,modelConfiguration:{...r.modelConfiguration,selectedModelId:e.target.value||null}}:r)}><option value="">Systemstandard · {providerLabel(providerForModel(p.modelConfiguration.defaultModelId))} · {p.modelConfiguration.defaultModelId}</option>{p.modelConfiguration.selectedModelId&&!p.modelConfiguration.allowedModelIds.includes(p.modelConfiguration.selectedModelId)&&<option disabled value={p.modelConfiguration.selectedModelId}>{p.modelConfiguration.selectedModelId} (nicht mehr freigegeben)</option>}{p.modelConfiguration.allowedModelIds.map(id=><option key={id} value={id}>{providerLabel(providerForModel(id))} · {id}</option>)}</select></label>{descriptionForModel(p.modelDescriptions,p.modelConfiguration.selectedModelId??p.modelConfiguration.defaultModelId)&&<small className="muted">{descriptionForModel(p.modelDescriptions,p.modelConfiguration.selectedModelId??p.modelConfiguration.defaultModelId)}</small>}</>}
              {showCustomModel&&<><label>Sprachmodell<input readOnly className="readonly" value={!currentCustomModel?"Wird gelesen …":currentCustomModel.model?.status==="static"?(currentCustomModel.model.provider??"")+" · "+(currentCustomModel.model.modelId??"–"):currentCustomModel.model?.status==="dynamic"?"Dynamisch im Workflow":currentCustomModel.model?.status==="ambiguous"?"Mehrere Modelle":"Nicht eindeutig verfügbar"}/></label><small className="muted">Wird im individuellen n8n-Workflow verwaltet.</small></>}
              <div className="personnel-fields">
                <label>Sprache<select disabled={!canEdit("language")} value={p.profile.language} onChange={e=>field("language",e.target.value)}>{languages.map(l=><option key={l} value={l}>{l}</option>)}</select></label>
                <label>Zeitzone<select disabled={!canEdit("timezone")} value={p.profile.timezone} onChange={e=>field("timezone",e.target.value)}>{timezones.map(z=><option key={z} value={z}>{z}</option>)}</select></label>
              </div>
              {p.profile.employeeType==="AI"&&<div className="profile-label-row"><strong>Laufzeitumgebung</strong><span className="profile-runtime"><small className="profile-optional">{runtimeLabel}</small>{workflowUrl&&<a href={workflowUrl} target="_blank" rel="noopener noreferrer">Workflow in n8n öffnen ↗</a>}</span></div>}
            </article>
            <article className="panel dna-card" id="profile-teams"><CardHead icon="♧" title="Teamzugehörigkeit" sub="Mitgliedschaften werden zentral in Teams verwaltet"/>
              <div className="personnel-chips">{(p.teamIds??[]).length?(p.teamIds??[]).map(t=><small key={t}>{teamNames[t]??t}</small>):<span className="muted">Keine Teamzuordnung.</span>}</div>
              {admin&&<small className="muted">Teams verwaltest du im Bereich Teams.</small>}
            </article>
          </div>
        </div>}
        {tab==="DNA"&&<DnaTab p={p} disabled={!writeEnabled||saving||uncertain||capDirty} onDna={dna=>update(r=>({...r,dna}))} onBehavior={text=>update(r=>({...r,behavior:text}))} belbin={<div className="stack"><p className="muted">Planungsreferenz für Teamaufträge · unabhängige Ausprägungen von 0 bis 5, keine feste Gesamtsumme.</p><Radar p={p}/><div className="personnel-role-groups">{groups.map(g=><div key={g.name}><h3>{g.name}</h3>{g.roles.map(r=><div key={r} className="personnel-range"><div className="personnel-range-heading"><label htmlFor={"personnel-role-"+r}>{r}</label><span className="personnel-role-help"><button type="button" className="personnel-role-help-button" aria-label={"Erklärung: "+r} aria-describedby={"personnel-help-"+r} onClick={e=>e.currentTarget.focus()} onKeyDown={e=>{if(e.key==="Escape")e.currentTarget.blur();}}>?</button><span className="personnel-role-tooltip" role="tooltip" id={"personnel-help-"+r}>{roleDescriptions[r]}</span></span><strong>{p.belbin[r]}</strong></div><input id={"personnel-role-"+r} aria-describedby={"personnel-help-"+r} type="range" min={0} max={5} step={1} disabled={!writeEnabled||saving||uncertain} value={p.belbin[r]} onChange={e=>update(a=>({...a,belbin:{...a.belbin,[r]:Number(e.target.value)}}))}/></div>)}</div>)}</div></div>}/>}
        {tab==="Fähigkeiten"&&<div className="stack">
          <div className="personnel-section-heading"><div><h2>Was {p.profile.name} nutzen darf</h2><p className="muted">{admin?"Werkzeuge, Skills und Zugriff auf Spezialisten. Änderungen gelten ab dem nächsten Auftrag.":"Fachliche Fähigkeiten dieses KI-Mitarbeiters · nur lesen."}</p></div></div>
          {detailBusy&&<p role="status">Aktive Konfiguration und Katalog werden gelesen …</p>}{detailError&&<p className="error">{detailError}</p>}{!p.workflowId&&<p>Kein ausführbarer Agent.</p>}
          {caps?.policyEditable&&capDraft&&<>
            {profileDirty&&<p className="muted">Speichere oder verwirf zuerst deine Profiländerungen.</p>}
            {caps.personnelVersion!==base.version&&<p className="error">Die Personalakte wurde zwischenzeitlich geändert. <button className="secondary" onClick={reloadPersonnel}>Stand prüfen</button></p>}
            <div className="capability-tiles" role="group" aria-label="Fähigkeitskategorien">{capabilityOrder.map(k=><button type="button" className={capCategory===k?"active":""} aria-pressed={capCategory===k} key={k} onClick={()=>{setCapCategory(k);setCapQuery("");setCapFilter("all");}}><span><strong>{capabilityLabels[k]}</strong><small>{capDraft.groups[k].filter(t=>caps.catalog[k].includes(t)).length} von {caps.catalog[k].length} freigegeben</small></span><b>{capDraft.groups[k].filter(t=>caps.catalog[k].includes(t)).length}</b></button>)}</div>
            <article className="panel dna-card"><CardHead icon="⌘" title={capabilityLabels[capCategory]} sub={"Katalog · "+capDraft.groups[capCategory].length+" freigegeben"}/>
              <input aria-label="Suchen" placeholder={capabilityLabels[capCategory]+" suchen …"} value={capQuery} onChange={e=>setCapQuery(e.target.value)}/>
              <div className="capability-filter" role="radiogroup" aria-label="Filter">{([["all","Alle"],["on","Freigegeben"],["off","Nicht freigegeben"]] as const).map(([v,l])=><button type="button" role="radio" key={v} aria-checked={capFilter===v} className={capFilter===v?"on":""} onClick={()=>setCapFilter(v)}>{l}</button>)}</div>
              {capCategory==="Tools"&&caps.integratedTools.length>0&&capFilter!=="off"&&<><small className="capability-group-label">GESCHÜTZTE SYSTEMFUNKTIONEN</small>{caps.integratedTools.filter(t=>t.name.toLowerCase().includes(capQuery.trim().toLowerCase())).map(t=><div key={t.id} className="capability-tool-row fixed"><span><strong>{t.name}</strong><small>Fest im Agenten verbunden · nicht entziehbar</small></span><span className="capability-fix"><small>Fix</small><input type="checkbox" className="capability-toggle" checked disabled aria-label={t.name+", fest verbunden"}/></span></div>)}<small className="capability-group-label">KATALOG</small></>}
              <div className="capability-tool-list">{[...new Set([...caps.catalog[capCategory],...capDraft.groups[capCategory]])].sort((a,b)=>capabilityLabel(a,capCategory).localeCompare(capabilityLabel(b,capCategory),"de")).filter(t=>capabilityMatchesQuery(t,capCategory,capQuery,caps.stakeholderLabels)).filter(t=>capFilter==="all"||(capFilter==="on")===capDraft.groups[capCategory].includes(t)).map(t=>{
                const available=caps.catalog[capCategory].includes(t),active=capDraft.groups[capCategory].includes(t);
                const inputId="capability-"+capCategory+"-"+t;
                return <div key={t} className={"capability-tool-row"+(active?" enabled":"")+(!available?" unavailable":"")}><span><label htmlFor={inputId}><strong>{capabilityLabel(t,capCategory)}</strong></label><small>{!available?"Nicht mehr im Katalog · bitte entfernen, bevor du speicherst":caps.descriptions?.[capCategory]?.[t]||"Keine Beschreibung verfügbar."}</small></span><input id={inputId} type="checkbox" role="switch" className="capability-toggle" aria-label={capabilityLabel(t,capCategory)} checked={active} disabled={!capEditable||(!available&&!active)} onChange={()=>toggleCapability(capCategory,t)}/></div>;
              })}</div>
              {!capValid&&<p className="error">Entferne nicht mehr verfügbare Freigaben, bevor du veröffentlichst.</p>}
              <small className="muted">Neue Fähigkeiten sind standardmäßig nicht freigegeben. Eine leere Kategorie gewährt keinen Zugriff.</small>
            </article>
          </>}
          {caps&&!caps.policyEditable&&<article className="panel dna-card">{caps&&!caps.policyEditable&&<><p className="muted">{admin?(caps.catalogError||"Die verbundene Installation bestätigt keine bearbeitbare dynamische Freigabekonfiguration. Die Fähigkeiten werden nur angezeigt."):"Freigegebene Fähigkeiten · nur lesen"}</p>{admin&&<p className="muted">Workflow-Version {caps.workflowVersion}</p>}{caps.capabilities.map(c=><div className="personnel-capability" key={c.id}><h3>{capabilityLabels[c.name as CapabilityGroup]||c.name}</h3><p className="muted">{c.mode==="all"?"Alle verfügbaren Fähigkeiten":c.mode==="except"?(admin?"Alle außer den folgenden":"Ausnahmen konfiguriert"):"Explizite Auswahl"}</p>{(c.mode==="except"?c.excluded:c.selected).map(n=><div className="personnel-check capability-read-row" key={n}><input type="checkbox" aria-label={capabilityLabel(n,c.name)} checked={c.mode!=="except"} disabled/><span className="capability-name">{capabilityLabel(n,c.name)}<CapabilityHelp name={capabilityLabel(n,c.name)} description={caps.descriptions?.[c.name as CapabilityGroup]?.[n]}/></span></div>)}{c.mode==="selected"&&!c.selected.length&&<p className="muted">Keine expliziten Einträge.</p>}</div>)}</>}
          {caps.integratedTools.length>0&&<><h3>Geschützte Systemfunktionen</h3><div className="capability-integrated">{caps.integratedTools.map(t=><span key={t.id}>{t.name}</span>)}</div></>}</article>}
        </div>}
        {tab==="Erinnerungen"&&p.workflowId&&<MemoryPanel agentId={p.workflowId} agentName={p.profile.name} admin={admin}/>}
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
            <button type="button" className="personnel-dismiss personnel-dismiss-link" aria-label="Teammitglied entlassen" disabled={!dismissibleIds.includes(base.memberId)||dirty||saving||uncertain||loading||detailBusy||confirmSave||!!createDraft||!!dismissTarget} onClick={beginDismiss}><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="7" r="4"/><path d="M2 21v-2a7 7 0 0 1 14 0v2M17 11h5"/></svg>Entlassen</button>
            {(!dismissibleIds.includes(base.memberId)||dirty||uncertain)&&<span className="personnel-action-help"><button type="button" className="personnel-action-info" aria-label="Hinweis zur Entlassung" aria-describedby="personnel-dismiss-help" aria-expanded={dismissHelpMember===base.memberId} onClick={()=>setDismissHelpMember(open=>open===base.memberId?null:base.memberId)}>ⓘ</button><span id="personnel-dismiss-help" className="personnel-action-tooltip" role="tooltip" data-open={dismissHelpMember===base.memberId}>{uncertain?"Der letzte Vorgang ist nicht eindeutig bestätigt. Bitte Stand prüfen.":!dismissibleIds.includes(base.memberId)?"Für diesen Mitarbeiter ist eine Entlassung derzeit nicht freigegeben. Individuelle Workflows oder operative Abhängigkeiten müssen zuerst berücksichtigt werden.":"Bitte zuerst Änderungen speichern oder verwerfen."}</span></span>}
          </div>}
          {writeEnabled&&<div className="personnel-save-actions">
            <span className={"personnel-save-status "+(uncertain?"uncertain":dirty?"dirty":"clean")} role="status" title={uncertain?"Bitte Stand prüfen.":dirty?"Veröffentlichung wird beim nächsten Agentenaufruf wirksam.":"Die strukturierte Agent DNA wird in n8n verwaltet."}><span aria-hidden="true">{uncertain?"!":saving?"…":dirty?"●":"✓"}</span>{uncertain?"Stand prüfen":saving?"Speichert …":dirty?"Ungespeichert":"Alles gespeichert"}</span>
            <button type="button" className="secondary" disabled={!dirty||saving||uncertain} onClick={()=>{setData(original);setCapDraft(caps?.policyEditable?caps.policy:null);setPreview("");setConfirmSave(false);setNotice("Änderungen verworfen.");}}>Verwerfen</button>
            <button type="button" className="personnel-save-primary" disabled={!dirty||saving||uncertain||!mailValid||(capDirty&&(!capEditable||!capValid))} onClick={()=>setConfirmSave(true)}>{saving?"Speichert …":"Speichern"}</button>
          </div>}
        </div>}
        {dismissTarget&&<div className="personnel-dialog-backdrop" role="presentation"><article className="panel stack personnel-dialog" role="dialog" aria-modal="true" aria-labelledby="personnel-dismiss-title"><h2 id="personnel-dismiss-title">Teammitglied entlassen?</h2><p>Möchtest du <strong>{dismissTarget.profile.name}</strong> wirklich entlassen?</p><p>Die Personalakte wird archiviert und das Teammitglied aus dem aktiven Verzeichnis entfernt. Chats, Erinnerungen, Arbeitsergebnisse und die gemeinsame Runtime bleiben erhalten. Bereits gestartete Anfragen können noch abgeschlossen werden.</p><p className="muted">Offene oder geplante Aufgaben müssen zuerst neu zugeordnet oder beendet werden.</p><div className="personnel-actions"><button type="button" autoFocus className="secondary" disabled={saving} onClick={()=>setDismissTarget(null)}>Abbrechen</button><button type="button" className="personnel-dismiss confirm" disabled={saving} onClick={()=>void dismissAgent()}>{saving?"Wird entlassen …":"Teammitglied entlassen"}</button></div></article></div>}
        {confirmSave&&<div className="personnel-dialog-backdrop" role="presentation"><article className="panel stack personnel-dialog" role="dialog" aria-modal="true" aria-labelledby="personnel-save-title"><div className="dna-card-head"><span className="dna-card-icon" aria-hidden="true">✓</span><div><h3 id="personnel-save-title">{capDirty?"Fähigkeiten veröffentlichen":"Änderungen veröffentlichen"}</h3><small>{p.profile.name} · Version {base.version} → neue Version</small></div></div>{!capDirty&&<ChangeList changes={personnelChanges(editablePersonnel(base),editablePersonnel(p))}/>}{capDirty&&<div className="capability-diff">{capChanges.map(c=><div key={c.group+":"+c.name}><span className={c.kind==="add"?"capability-add":"capability-remove"}>{c.kind==="add"?"+":"−"}</span><span>{capabilityLabel(c.name,c.group)} <small>· {capabilityLabels[c.group]}</small></span></div>)}</div>}<p className="muted">Ab dem nächsten Auftrag wirksam. Laufende Aufträge bleiben auf ihrer bisherigen Version. Bei unklarem Ergebnis zuerst den aktuellen Stand abrufen.</p><div className="personnel-actions"><button className="secondary" disabled={saving} onClick={()=>setConfirmSave(false)}>Abbrechen</button><button className="personnel-save-primary" disabled={saving} onClick={()=>void savePersonnel()}>{saving?"Wird gespeichert …":"Veröffentlichen"}</button></div></article></div>}
      </div>
    </div>}
  </section>;
}
