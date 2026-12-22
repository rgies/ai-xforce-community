"use client";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {ChatMarkdown} from "./chat-markdown";
import {useConfirmAction} from "./confirm-dialog";
import {normalizeStakeholderRequest,parseStakeholderCatalog,type Stakeholder,type StakeholderCatalog,type StakeholderDraft,type StakeholderRequest} from "@/lib/stakeholder-contract";
import {descriptionForModel,providerForModel,providerLabel,type ModelSettings} from "@/lib/model-settings";
import {shouldAutoSync} from "@/lib/config-auto-sync";
import "./stakeholder-panel.css";
const empty=():StakeholderDraft=>({name:"",description:"",systemPrompt:""});
type Editor={id:string|null;version:string;draft:StakeholderDraft};
type Test={stakeholder:Stakeholder;version:string;prompt:string;response:string};
/** Sprachmodell einer Persona; ohne lesbares Modell (Ausdruck im Workflow) bleibt es bis zu einer Auswahl unverändert. */
function ModelField({models,value,disabled,webSearchHint,onChange}:{models:ModelSettings;value:string;disabled:boolean;webSearchHint:boolean;onChange:(id:string)=>void}){
 const label=(id:string)=>providerLabel(providerForModel(id))+" · "+id,hint=descriptionForModel(models.modelDescriptions,value);
 return <label>Sprachmodell<select disabled={disabled} value={value} onChange={e=>onChange(e.target.value)}>
  {!value&&<option value="" disabled>Im Workflow festgelegt</option>}
  {value&&!models.allowedModelIds.includes(value)&&<option value={value}>{label(value)} (nicht freigegeben)</option>}
  {models.allowedModelIds.map(id=><option key={id} value={id}>{label(id)}{id===models.defaultModelId?" (Standard)":""}</option>)}
 </select>{hint&&<small className="muted">{hint}</small>}{webSearchHint&&value&&providerForModel(value)!=="openai"&&<small className="muted">Ohne Websuche: Die integrierte Websuche der Experten gibt es nur mit OpenAI-Modellen.</small>}</label>;
}
export function StakeholderPanel({initial,onEditState,kind="stakeholders"}:{initial:StakeholderCatalog;onEditState:(dirty:boolean,busy:boolean)=>void;kind?:"stakeholders"|"experts"|"skills"}){
 const skill=kind==="skills",expert=kind==="experts",singular=skill?"Skill":expert?"Experte":"Stakeholder",plural=skill?"Skills":expert?"Experten":"Stakeholder",maxPrompt=skill?100000:40000;
 const [catalog,setCatalog]=useState(initial),[editor,setEditor]=useState<Editor|null>(null),[test,setTest]=useState<Test|null>(null),[brief,setBrief]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[recovery,setRecovery]=useState(false),[denied,setDenied]=useState(false);
 const lock=useRef(false),lastAttempt=useRef(0),editorRef=useRef<HTMLFormElement>(null),testRef=useRef<HTMLElement>(null);
 const {confirmAction,confirmationDialog,confirmationOpen}=useConfirmAction();
 const original=editor?.id?catalog.stakeholders.find(s=>s.id===editor.id):undefined;
 const dirty=!!editor&&(!original||editor.draft.description!==original.description||editor.draft.systemPrompt!==original.systemPrompt||editor.draft.name!==original.name||(editor.draft.modelId??null)!==original.modelId);
 // Eine Testfrage ist kein Entwurf: Schließen oder Wechseln fragt nur bei Editor-Änderungen nach.
 useEffect(()=>{onEditState(dirty||!!brief,busy||confirmationOpen);return()=>onEditState(false,false);},[dirty,brief,busy,confirmationOpen,onEditState]);
 useEffect(()=>{if(!dirty&&!brief)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);},[dirty,brief]);
 useEffect(()=>{if(editor)editorRef.current?.scrollIntoView({block:"start",behavior:"auto"});},[editor?.id,!!editor]);
 useEffect(()=>{if(test)testRef.current?.scrollIntoView({block:"start",behavior:"auto"});},[test?.stakeholder.id]);
 const blocked=busy||recovery||denied||confirmationOpen;
 async function call(input?:StakeholderRequest){
  const res=await fetch("/api/workforce/"+kind,{method:input?"POST":"GET",cache:"no-store",...(input?{headers:{"Content-Type":"application/json"},body:JSON.stringify(input)}:{})});
  const data=await res.json();
  if(!res.ok){if(res.status===401||res.status===403){setDenied(true);setEditor(null);setTest(null);setBrief("");}throw Error(data.error||"Persona-Schnittstelle nicht verfügbar.");}
  return data;
 }
 async function refresh(){
  if(lock.current||denied)return;
  lock.current=true;setBusy(true);setError("");lastAttempt.current=Date.now();
  try{setCatalog(parseStakeholderCatalog(await call(),maxPrompt));setRecovery(false);}
  catch(e){setError(e instanceof Error?e.message:"Synchronisation fehlgeschlagen.");setRecovery(true);}
  finally{lock.current=false;setBusy(false);}
 }
 useEffect(()=>{void refresh();},[]);
 useEffect(()=>{function sync(){if(shouldAutoSync({now:Date.now(),lastAttempt:lastAttempt.current,visible:document.visibilityState==="visible",blocked:lock.current||!!editor||!!test||confirmationOpen||recovery||denied}))void refresh();}window.addEventListener("focus",sync);document.addEventListener("visibilitychange",sync);return()=>{window.removeEventListener("focus",sync);document.removeEventListener("visibilitychange",sync);};},[editor,test,confirmationOpen,recovery,denied]);
 function clear(){setEditor(null);setTest(null);setBrief("");}
 function switchEditor(next:()=>void){if(lock.current||confirmationOpen)return;if(dirty||brief)confirmAction({title:"Entwurf verwerfen?",description:"Deine ungespeicherten Eingaben gehen verloren.",confirmLabel:"Verwerfen",danger:true,onConfirm:()=>{clear();next();}});else{clear();next();}}
 function edit(s?:Stakeholder){switchEditor(()=>{setNotice("");setError("");setEditor({id:s?.id??null,version:catalog.workflowVersion,draft:s?{name:s.name,description:s.description,systemPrompt:s.systemPrompt,...(s.modelId?{modelId:s.modelId}:{})}:{...empty(),...newModel()}});});}
 const newModel=()=>catalog.models?{modelId:catalog.models.defaultModelId}:{};
 // Einträge aus Plugins sind nur lesbar; eine eigene Kopie ist ein normaler Eintrag (zählt beim Limit).
 function copy(s:Stakeholder){switchEditor(()=>{setNotice("");setError("");setEditor({id:null,version:catalog.workflowVersion,draft:{name:(s.name.replace(/_/g," ")+" Kopie").slice(0,60),description:s.description,systemPrompt:s.systemPrompt,...newModel()}});});}
 const editable=!!editor&&(editor.id?catalog.capabilities.update&&!original?.plugin:catalog.capabilities.create);
 async function execute(input:StakeholderRequest){
  if(lock.current||denied||recovery)return;
  lock.current=true;setBusy(true);setError("");setNotice("");
  const mutation=input.action==="create"||input.action==="update"||input.action==="delete";
  try{
   const data=await call(input);
   if(input.action==="generate"){const draft=normalizeStakeholderRequest({action:"create",expectedVersion:catalog.workflowVersion,draft:data.draft},maxPrompt);if(draft.action!=="create")throw Error("Entwurf ungültig.");setEditor(e=>e&&e.id===null?{...e,draft:{...draft.draft,...(e.draft.modelId?{modelId:e.draft.modelId}:{})}}:e);setNotice((skill?"Skill":"Persona")+"-Entwurf erstellt. Bitte prüfen und anschließend speichern.");}
   else if(input.action==="test"){if(data.id!==input.id||typeof data.response!=="string")throw Error("Test nicht bestätigt.");setTest(t=>t&&t.stakeholder.id===input.id?{...t,response:data.response}:t);}
   else{setCatalog(parseStakeholderCatalog(data.catalog,maxPrompt));clear();setNotice(input.action==="delete"?singular+" entfernt.":singular+" erfolgreich veröffentlicht.");}
  }catch(e){setError(e instanceof Error?e.message:"Anfrage nicht bestätigt.");if(mutation)setRecovery(true);}
  finally{lock.current=false;setBusy(false);}
 }
 function save(e:FormEvent){e.preventDefault();if(!editor||blocked||!dirty)return;let input:StakeholderRequest;try{input=normalizeStakeholderRequest(editor.id?{action:"update",id:editor.id,expectedVersion:editor.version,draft:{description:editor.draft.description,systemPrompt:editor.draft.systemPrompt,...(catalog.models&&editor.draft.modelId&&editor.draft.modelId!==original?.modelId?{modelId:editor.draft.modelId}:{})}}:{action:"create",expectedVersion:editor.version,draft:editor.draft},maxPrompt);}catch{setError("Bitte Name, Tool-Beschreibung und "+(skill?"Skill-Text":"Persona-Prompt")+" prüfen.");return;}
  confirmAction({title:singular+(editor.id?" aktualisieren?":" anlegen?"),description:<>Der MCP-Workflow wird mit {skill?"dem Skill":"dem Profil"} von <strong>{editor.draft.name}</strong> veröffentlicht. Neue {plural} erhalten keine automatischen Agentenfreigaben.</>,confirmLabel:"Veröffentlichen",onConfirm:()=>void execute(input)});
 }
 function remove(s:Stakeholder){switchEditor(()=>confirmAction({title:singular+" entfernen?",description:<>{skill?"Der MCP-Skill":"Die MCP-Persona"} <strong>{s.name}</strong> wird entfernt. Die API blockiert die Änderung, solange Agentenfreigaben darauf verweisen.</>,confirmLabel:singular+" entfernen",danger:true,onConfirm:()=>void execute({action:"delete",id:s.id,expectedVersion:catalog.workflowVersion})}));}
 function startTest(s:Stakeholder){switchEditor(()=>{setError("");setNotice("");setTest({stakeholder:s,version:catalog.workflowVersion,prompt:"",response:""});});}
 function generate(){if(!editor||editor.id||brief.trim().length<10||blocked)return;const run=()=>void execute({action:"generate",brief:brief.trim()});if(editor.draft.name||editor.draft.description||editor.draft.systemPrompt)confirmAction({title:(skill?"Skill":"Persona")+" neu generieren?",description:"Der bisherige Entwurf wird durch den neuen KI-generierten Entwurf ersetzt.",confirmLabel:"Generieren",onConfirm:run});else run();}
 if(denied)return <p role="alert" className="error">Deine Verwaltungsberechtigung ist nicht mehr verfügbar.</p>;
 return <section className="stack sh-workspace" aria-label={plural}>
  <div className="ts-toolbar"><div><h2>{plural}</h2><small className="muted">{skill?"Wiederverwendbare Arbeitsanweisungen und Methoden für deine KI-Mitarbeiter.":expert?"Fachliche Beratung und Spezialwissen für deine KI-Mitarbeiter.":"Simulierte Kunden- und Entscheiderperspektiven für deine KI-Mitarbeiter."}</small></div>{catalog.capabilities.create&&<button type="button" className="xf-primary" disabled={blocked} onClick={()=>edit()}>＋ Neuer {singular}</button>}</div>
  {error&&<p role="alert" className="error">{error}</p>}{notice&&<p role="status" className="success ts-toast">✓ {notice}</p>}
  {busy&&<p role="status" className="muted">Anfrage wird verarbeitet …</p>}
  {recovery&&<button type="button" className="secondary" disabled={busy} onClick={()=>switchEditor(()=>void refresh())}>Stand prüfen und synchronisieren</button>}
  {!catalog.writeEnabled&&<p className="muted">Der MCP-Workflow ist momentan nur lesbar. Bitte den aktiven Stand in n8n prüfen.</p>}
  <div className="tw-grid">{catalog.stakeholders.map(s=><article className="mc-card tw-card" key={s.id}>
   <div className="sh-heading"><span className="ts-team-icon" aria-hidden="true">{s.name.split(/\s+/).slice(0,2).map(p=>p[0]).join("").toUpperCase()}</span><div><h3 title={s.name}>{s.name}</h3><small className="muted" title={s.toolName}>{s.enabled?(skill?"Aktiver Skill":"Aktive Persona"):"Deaktiviert"}{s.modelId&&<> · {s.modelId}</>} · {s.toolName}{s.plugin&&<span className="sh-plugin" title="Kommt aus einem Plugin und ist nur lesbar">aus Plugin {s.plugin}</span>}</small></div></div>
   <details className="tw-mission-details"><summary><span className="tw-mission-preview">{s.description||"Keine Beschreibung"}</span><span className="tw-mission-toggle"><span className="tw-more">Beschreibung anzeigen ↓</span><span className="tw-less">Einklappen ↑</span></span></summary></details>
   <div className="ts-card-foot"><button type="button" className="secondary" disabled={blocked} onClick={()=>edit(s)}>{catalog.capabilities.update&&!s.plugin?"Bearbeiten":"Ansehen"} ↗</button>{catalog.capabilities.test&&s.enabled&&<button type="button" className="secondary" disabled={blocked} onClick={()=>startTest(s)}>Testen</button>}{s.plugin&&catalog.capabilities.create&&<button type="button" className="secondary" disabled={blocked} onClick={()=>copy(s)}>Als eigenen {singular} kopieren</button>}{catalog.capabilities.delete&&!s.plugin&&<button type="button" className="ts-delete" disabled={blocked} onClick={()=>remove(s)}>Entfernen</button>}</div>
  </article>)}</div>
  {!catalog.stakeholders.length&&<p className="muted">Noch keine {plural} vorhanden.</p>}
  {editor&&<form className="ts-editor panel stack" ref={editorRef} onSubmit={save}>
   <div className="ts-toolbar"><div><div className="eyebrow">{skill?"SKILL DESIGN":expert?"EXPERTEN DESIGN":"STAKEHOLDER DESIGN"}</div><h2>{editor.id?editor.draft.name:"Neuen "+(skill?"Skill":expert?"Experten":"Stakeholder")+" anlegen"}</h2></div><small className="muted">{dirty?"Ungespeicherter Entwurf":original?.plugin?"Aus Plugin "+original.plugin+" · nur lesbar":"Aktives Profil"}</small></div>
   {!editor.id&&catalog.capabilities.generate&&<div className="sh-brief stack"><label>{skill?"Welche Aufgabe soll der Skill unterstützen und welche Regeln soll er enthalten?":expert?"Welches Fachgebiet und welche Aufgaben soll dein Experte abdecken?":"Welche Perspektive soll dein Stakeholder vertreten?"}<textarea rows={4} maxLength={8000} disabled={blocked} value={brief} onChange={e=>setBrief(e.target.value)} placeholder={skill?"Beispiel: Einen Projektstatus strukturiert analysieren, Risiken priorisieren und nächste Schritte empfehlen.":expert?"Beispiel: Experte für IT-Sicherheit, der Risiken bewertet und konkrete Schutzmaßnahmen empfiehlt.":"Beispiel: Skeptischer CFO eines mittelständischen Produktionsunternehmens, der einen belastbaren ROI erwartet."}/></label><div><button type="button" className="xf-primary" disabled={blocked||brief.trim().length<10} onClick={generate}>✦ {skill?"Skill":"Persona"} generieren</button> <small className="muted">KI-Aufruf · erstellt nur einen Entwurf</small></div></div>}
   <label>Name<input required maxLength={60} readOnly={!!editor.id} disabled={blocked} value={editor.draft.name} onChange={e=>setEditor({...editor,draft:{...editor.draft,name:e.target.value}})}/>{editor.id&&<small className="muted">Der Name bleibt stabil, um MCP-Freigaben zu erhalten.</small>}</label>
   {catalog.models&&<ModelField models={catalog.models} value={editor.draft.modelId??""} disabled={blocked||!editable} webSearchHint={expert} onChange={modelId=>setEditor({...editor,draft:{...editor.draft,modelId}})}/>}
   <label>MCP-Tool-Beschreibung<textarea required rows={4} maxLength={4000} disabled={blocked||!editable} value={editor.draft.description} onChange={e=>setEditor({...editor,draft:{...editor.draft,description:e.target.value}})}/></label>
   <label>{skill?"Skill-Text (Markdown)":"Persona-Prompt"}<textarea required rows={16} maxLength={maxPrompt} disabled={blocked||!editable} value={editor.draft.systemPrompt} onChange={e=>setEditor({...editor,draft:{...editor.draft,systemPrompt:e.target.value}})}/></label>
   <div className="ts-savebar"><small className="muted">Erst nach Veröffentlichung operativ wirksam.</small><div className="ts-actions"><button type="button" className="secondary" disabled={busy} onClick={()=>switchEditor(()=>{})}>Schließen</button>{editable&&<button type="submit" className="xf-primary" disabled={blocked||!dirty||!editor.draft.name.trim()||!editor.draft.description.trim()||!editor.draft.systemPrompt.trim()}>{singular} {editor.id?"speichern":"anlegen"}</button>}</div></div>
  </form>}
  {test&&<section ref={testRef} className="ts-editor panel stack" aria-label={singular+" testen"}><div className="ts-toolbar"><h2>{test.stakeholder.name} testen</h2><button className="secondary" type="button" disabled={busy} onClick={()=>switchEditor(()=>{})}>Schließen</button></div><p className="muted">{skill?"Der veröffentlichte Skill wird direkt über MCP abgerufen; dabei wird kein Sprachmodell aufgerufen.":expert?"KI-generierte Fachberatung der veröffentlichten Persona, keine garantierte professionelle Auskunft.":"Simulierte Perspektive der veröffentlichten Persona – keine echte Marktforschung."} {!skill&&"Der Test löst einen kostenpflichtigen KI-Aufruf aus."}</p>{!skill&&<label>Frage<textarea rows={5} maxLength={16000} disabled={blocked} value={test.prompt} onChange={e=>setTest({...test,prompt:e.target.value})}/></label>}<div><button type="button" className="xf-primary" disabled={blocked||(!skill&&!test.prompt.trim())} onClick={()=>void execute({action:"test",id:test.stakeholder.id,expectedVersion:test.version,prompt:skill?"Skill abrufen":test.prompt.trim()})}>{skill?"Skill abrufen":expert?"Experten befragen":"Perspektive einholen"}</button></div>{test.response&&<div className="sh-response" role="status"><h3>{skill?"Veröffentlichter Skill":expert?"Expertenantwort":"Simulierte Antwort"}</h3>{skill?<pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{test.response}</pre>:<ChatMarkdown text={test.response}/>}</div>}</section>}
  {confirmationDialog}
 </section>;
}
