import {BOARD_COLUMNS,taskMoves,type TaskMove} from "@/lib/task-board";
import {canStartTask,type Task} from "@/lib/task-contract";
import {waitsOnMe} from "@/lib/task-access-policy";
import type {TaskSprint} from "@/lib/sprint-policy";
/** Focus Card: was eine Aufgabenkarte in Board und Kartenansicht zeigt. Reine Ableitung aus Stand und Rechten; ausführen und prüfen tun weiter Portal und n8n. */
export type CardIcon="start"|"run"|"finish"|"submit"|"resolve"|"live";
/** `launch` startet den KI-Lauf, `details` öffnet die Aufgabe, `sprint` den Team-Sprint; alles andere sind die Schritte aus `taskMoves`. */
export type CardStep={does:TaskMove["op"]|"launch"|"details"|"sprint";/** Sagt genau, was der Klick bewirkt. */hint:string};
export type CardFocus={
 /** `count` läuft während der Rücknahmefrist, `full` beim Speichern, `run` solange wirklich KI arbeitet. */ring:"count"|"full"|"run"|null;
 /** Ersetzt die Zeile unter dem Namen, solange etwas läuft. */state:string;
 /** `ask`: genau dieser Mensch entscheidet; `bad`: es geht nicht weiter. */tone:"ask"|"bad"|null;
 note:{icon:"alert"|"back"|"clock"|"talk";text:string;tone:"bad"|"warn"|null}|null;
 action:(CardStep&{icon:CardIcon})|null;cta:(CardStep&{label:string})|null;
};
type Context={name:string;sprint?:TaskSprint|null;/** Es gibt eine Sprintseite zum Lauf. */sprintPage?:boolean;/** Laufende Übergabe über das Profilbild. */handover?:{phase:"wait"|"send";to:{type:string}}|null};
const COLUMN:Record<string,string>={...Object.fromEntries(BOARD_COLUMNS),backlog:"Backlog"};
const team=(name:string)=>/^(ki-)?team\b/i.test(name)?name:"Team "+name;
export function launchHint(t:Pick<Task,"assigneeType">,name:string):string{return t.assigneeType==="workflow"?"Workflow jetzt starten":t.assigneeType==="team"?"Auftrag an "+team(name)+" starten":"KI-Auftrag an "+name+" starten";}
/** Wohin die Karte wandert, statt eines Tätigkeitsworts. */
export function moveHint(t:Pick<Task,"triggerType"|"schedule"|"assigneeType"|"work">,m:Pick<TaskMove,"op"|"to"|"label">):string{
 const open=(t.work?.total??0)-(t.work?.done??0),to=COLUMN[m.to];
 switch(m.op){
  case "start":case "promote":return "Zu "+to+" verschieben";
  case "finish":return (t.triggerType==="recurring"?"Termin erledigen, die Serie läuft weiter":"Nach "+to+" verschieben")+(open>0?" ("+(open===1?"1 Punkt":open+" Punkte")+" noch offen)":"");
  case "submit":return "Ergebnis eintragen und nach "+to+" verschieben";
  // KI-Mitarbeiter und Teams bekommen beim Lösen eine Antwort mit in den nächsten Start.
  case "resolve":{const does=t.assigneeType==="agent"||t.assigneeType==="team"?"Antwort geben, Blockade lösen":"Blockade lösen";return t.assigneeType!=="human"&&t.schedule?does+", der Zeitplan "+(t.schedule.paused?"bleibt pausiert":"läuft weiter"):does+" und zu "+to+" verschieben";}
  default:return m.label;
 }
}
const ICON:Partial<Record<TaskMove["op"],CardIcon>>={start:"start",promote:"start",finish:"finish",submit:"submit",resolve:"resolve"};
const sentence=(s:string)=>/[.!?…]$/.test(s.trim())?s.trim():s.trim()+".";
export function cardFocus(t:Task,{name,sprint,sprintPage=false,handover}:Context):CardFocus{
 const none:CardFocus={ring:null,state:"",tone:null,note:null,action:null,cta:null};
 if(handover)return {...none,...(handover.phase==="wait"?{ring:"count" as const,state:"Startet gleich"}:handover.to.type==="human"?{state:"Wird zugewiesen …"}:{ring:"full" as const,state:"Wird übergeben …"})};
 const s=t.status==="running"?sprint??null:null,stopped=s?.status==="stopped",human=t.assigneeType==="human",w=t.work,owner=t.ownerName||"Auftraggeber";
 if(waitsOnMe(t,!!s?.pending)){
  const cta=t.status==="review"?{does:human?"accept" as const:"details" as const,label:"Ergebnis prüfen",hint:"Ergebnis öffnen, noch keine Abnahme"}
   :t.status==="approval"?{does:"details" as const,label:"Plan prüfen",hint:"Plan öffnen, noch keine Freigabe"}
   :{does:sprintPage?"sprint" as const:"details" as const,label:s?.plan?"Plan prüfen":"Sprint öffnen",hint:s?.plan?"Plan im Team-Sprint öffnen, noch keine Freigabe":"Team-Sprint öffnen, noch keine Entscheidung"};
  return {...none,tone:"ask",cta};
 }
 const wait=(text:string)=>({icon:"clock" as const,text,tone:null}),bad=(text:string)=>({icon:"alert" as const,text,tone:"bad" as const});
 const live={icon:"live" as const,...(sprintPage?{does:"sprint" as const,hint:"Team-Sprint öffnen"}:{does:"details" as const,hint:"Laufstatus von "+name+" öffnen"})};
 switch(t.status){
  case "running":
   if(stopped)return {...none,tone:"bad",note:bad("Sprint gestoppt"),action:live};
   if(s?.pending)return {...none,note:wait((s.plan?"Planfreigabe: ":"Entscheidung: ")+owner),action:live};
   return {...none,ring:"run",state:t.assigneeType==="workflow"?"läuft gerade":s?.planning?"Plan wird erstellt":s?"Sprint läuft":"arbeitet gerade",action:live};
  case "reviewing":return {...none,ring:"run",state:"KI prüft Ergebnis",action:{...live,does:"details",hint:"Laufstatus öffnen"}};
  case "agentReview":return {...none,note:wait("KI-Abnahme ausstehend")};
  case "approval":return {...none,note:wait("Planfreigabe: "+owner)};
  case "review":return {...none,note:wait("Abnahme: "+(human||t.completionMode==="human"?w?.reviewerName||owner:owner))};
  case "uncertain":return {...none,tone:"bad",note:bad("Status unklar. Bitte Lauf prüfen."),action:{...live,does:"details",hint:"Laufstatus von "+name+" öffnen"}};
 }
 const block=t.status==="blocked"?w?.block:null,answer=t.status==="open"&&!human,returned=answer||t.status==="inProgress"||t.status==="waiting"?w?.returned:null;
 const note=block?bad(sentence(block.reason)+(block.mine?" Wartet auf dich.":block.resolver?" Wartet auf "+sentence(block.resolver):"")):t.status==="blocked"?bad("Blockiert")
  :returned&&answer?{icon:"talk" as const,text:"Antwort für den nächsten Start: "+returned.reason,tone:null}
  :returned?{icon:"back" as const,text:"Zurückgegeben"+(returned.by?" von "+returned.by:"")+": "+returned.reason,tone:"warn" as const}:t.status==="waiting"?bad("Wartet"):null;
 const move=human||t.status==="blocked"?taskMoves(t)[0]:undefined,icon=move&&ICON[move.op];
 // Was nach Zeitplan startet, braucht keinen Startknopf; „Jetzt starten“ steht im Menü.
 const launch=!human&&t.canManage&&canStartTask(t)&&!(t.status==="open"&&t.schedule);
 return {...none,tone:t.status==="blocked"||t.status==="waiting"&&!returned?"bad":null,note,action:move&&icon?{icon,does:move.op,hint:moveHint(t,move)}:launch?{icon:"run",does:"launch",hint:launchHint(t,name)}:null};
}
/** Direktlink zu einer Aufgabe; die Aufgabenseite öffnet sie damit im Fenster. */
export const taskLink=(id:number,origin:string)=>origin+"/dashboard/tasks?task="+id;
export type TextLink={href:string;label:string;/** Aufgabe in diesem Portal; sie öffnet im selben Fenster. */task?:number};
/** Webadressen aus einem Text, jede einmal und ohne angehängte Satzzeichen. Die Beschriftung zeigt immer das echte Ziel. */
export function textLinks(text:string,origin:string):TextLink[]{
 const found=new Map<string,TextLink>();
 for(const [raw] of text.matchAll(/https?:\/\/[^\s<>"„“”«»]+/gi)){
  let address=raw.replace(/[.,;:!?'’*_]+$/,"");
  while(/[)\]]$/.test(address)&&address.split(/[([]/).length<address.split(/[)\]]/).length)address=address.slice(0,-1).replace(/[.,;:!?'’*_]+$/,"");
  let url:URL;try{url=new URL(address);}catch{continue;}
  const id=url.origin===origin&&url.pathname==="/dashboard/tasks"?/^[1-9]\d{0,14}$/.exec(url.searchParams.get("task")??"")?.[0]:undefined;
  if(!found.has(url.href))found.set(url.href,id?{href:url.href,label:"Aufgabe "+id,task:Number(id)}:{href:url.href,label:(url.host+url.pathname+url.search).replace(/^www\./,"").replace(/\/$/,"")});
 }
 return [...found.values()];
}
