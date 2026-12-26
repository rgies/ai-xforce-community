import {draftOf,type Task,type TaskAgent,type TaskDraft,type TaskPerson,type TaskTeam} from "@/lib/task-contract";
/** Schnellzuweisung über das Profilbild. Reine Regeln; Rechte und Zuordnung prüfen Portalserver und n8n erneut. */
export type HandoverTarget={type:"human"|"agent"|"team"|"workflow";id:string;name:string};
export type HandoverOption=HandoverTarget&{image?:string|null;detail:string;current:boolean;disabled?:string};
/** So lange lässt sich die Übergabe zurücknehmen. Bis dahin ist nichts gespeichert und nichts gestartet. */
export const HANDOVER_MS=5000;
/** Nur ruhende Aufgaben wechseln den Zuständigen; blockierte erst nach dem Lösen, Workflows und Backlog über „Bearbeiten“. */
export const canHandOver=(t:Pick<Task,"canManage"|"assigneeType"|"status">)=>t.canManage&&(t.assigneeType==="human"?["open","inProgress"]:t.assigneeType==="workflow"?[]:["open","waiting"]).includes(t.status);
export function handoverOptions(t:Pick<Task,"assigneeType"|"assigneeId">,people:readonly TaskPerson[],agents:readonly TaskAgent[],teams:readonly TaskTeam[]):{label:string;options:HandoverOption[]}[]{
 const live=new Set(agents.map(a=>a.id)),here=(type:string,id:string)=>t.assigneeType===type&&t.assigneeId===id;
 const groups=[
  {label:"KI-Mitarbeiter",options:agents.map(a=>({type:"agent" as const,id:a.id,name:a.name,image:a.image,detail:a.jobTitle||"KI-Mitarbeiter",current:here("agent",a.id)}))},
  {label:"KI-Teams",options:teams.map(x=>{const n=x.agentIds.filter(id=>live.has(id)).length;return {type:"team" as const,id:x.id,name:x.name,image:null,detail:n===1?"1 KI-Mitarbeiter":n+" KI-Mitarbeiter",current:here("team",x.id),...(n<2?{disabled:"Ein Team-Sprint braucht mindestens zwei KI-Mitarbeiter."}:{})};})},
  {label:"Menschen",options:people.map(p=>({type:"human" as const,id:p.id,name:p.name,image:p.image,detail:p.self?"Ich":"Mensch",current:here("human",p.id)}))},
 ];
 return groups.filter(g=>g.options.length>0);
}
export function filterOptions(groups:readonly {label:string;options:HandoverOption[]}[],search:string){
 const q=search.trim().toLocaleLowerCase("de");
 return q?groups.map(g=>({...g,options:g.options.filter(o=>(o.name+" "+o.detail).toLocaleLowerCase("de").includes(q))})).filter(g=>g.options.length>0):groups;
}
/** Vollständiger Entwurf aus der Detailabfrage für den neuen Zuständigen. An die KI übergebene Arbeit kommt zur Abnahme zurück, damit jemand Ergebnis und Checkliste prüft. */
export function handoverDraft(t:Task,to:Pick<HandoverTarget,"type"|"id">,teams:readonly TaskTeam[],now=Date.now()):TaskDraft{
 const {backlog:_,...d}=draftOf(t),human=to.type==="human",team=to.type==="team"?teams.find(x=>x.id===to.id):undefined;
 const reviewer=d.completionMode==="human"&&!(human&&d.reviewerId===to.id)||d.completionMode==="agent"&&!human&&d.reviewerId!==to.id&&!team?.agentIds.includes(d.reviewerId);
 // Ein Workflow kennt keine Person als Prüfer; dann nimmt der Auftraggeber ab.
 const completionMode=reviewer&&!(to.type==="workflow"&&d.completionMode==="human")?d.completionMode:human?"auto":t.assigneeType==="human"||d.completionMode!=="auto"?"review":d.completionMode;
 // Ein verstrichener einmaliger Termin ist für die KI kein Start mehr; dauerhaft manuell gibt es nur für die KI.
 const manual=human?d.triggerType==="manualRepeat":d.triggerType==="once"&&!(Date.parse(d.schedule?.firstAt??"")>now);
 const teamContextId=human?d.teamContextId:to.type==="agent"&&teams.find(x=>x.id===d.teamContextId)?.agentIds.includes(to.id)?d.teamContextId:"";
 return {...d,assigneeType:to.type,assigneeId:to.id,teamContextId,completionMode,reviewerId:completionMode===d.completionMode&&reviewer?d.reviewerId:"",...(manual?{triggerType:"manual" as const,schedule:null}:{}),...(human||to.type==="workflow"?{autonomy:null}:{})};
}
/** Neue Aufgabe: Vorgaben des neuen Zuständigen, ohne bisherigen Stand. Ohne automatischen Abschluss nimmt der Auftraggeber KI-Ergebnisse ab. Ein KI-Mitarbeiter in genau einem Team bekommt dessen Kontext. */
export function assignNew(d:TaskDraft,to:Pick<HandoverTarget,"type"|"id">,teams:readonly TaskTeam[],automation:boolean):TaskDraft{
 const human=to.type==="human",mine=to.type==="agent"?teams.filter(t=>t.agentIds.includes(to.id)):[],keep=d.completionMode==="human"&&to.type!=="workflow"&&d.reviewerId!==to.id||d.completionMode==="agent"&&!human&&d.reviewerId!==to.id&&!(to.type==="team"&&teams.find(t=>t.id===to.id)?.agentIds.includes(d.reviewerId));
 return {...d,assigneeType:to.type,assigneeId:to.id,teamContextId:human&&d.assigneeType==="human"?d.teamContextId:mine.length===1?mine[0].id:"",completionMode:keep?d.completionMode:human?"auto":!automation||d.completionMode==="human"||d.completionMode==="agent"?"review":d.completionMode,reviewerId:keep?d.reviewerId:"",autonomy:human||to.type==="workflow"?null:d.autonomy,backlog:human?d.backlog:undefined,...(human&&d.triggerType==="manualRepeat"?{triggerType:"manual" as const}:{})};
}
/** Sofort starten nur ohne Zeitplan; geplante Aufgaben laufen zu ihrem Termin. */
export const startsNow=(d:Pick<TaskDraft,"assigneeType"|"triggerType">)=>d.assigneeType!=="human"&&(d.triggerType==="manual"||d.triggerType==="manualRepeat");
/** Karte während der Frist: Sie steht schon beim neuen Zuständigen; die Revision bleibt die alte. */
export const handoverPreview=(t:Task,to:HandoverTarget,now=Date.now()):Task=>{const once=t.triggerType==="once"&&!(Date.parse(t.schedule?.firstAt??"")>now),runs=startsNow({assigneeType:to.type,triggerType:once?"manual":t.triggerType});return {...t,assigneeType:to.type,assigneeId:to.id,status:runs?"running":"open",runId:"",assigned:false,canWork:false,work:t.work&&{...t.work,assigneeName:to.name,returned:null,due:true}};};
/** Karte auf Board und Liste: Bis zum Start bleibt sie liegen, wo sie ist; erst mit dem Start wandert sie zu „In Arbeit“. */
export const handoverCard=(t:Task,to:HandoverTarget,phase:"wait"|"send"):Task=>{const next=handoverPreview(t,to);return phase==="wait"&&next.status==="running"?{...next,status:t.status,triggerType:next.triggerType==="once"?"manual":next.triggerType}:next;};
