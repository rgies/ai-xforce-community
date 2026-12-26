import type {Task,TaskWorkOp} from "@/lib/task-contract";
/** Board = Sicht auf den Auftragsstand, nie ein eigener Status. Reine Regeln, serverseitig prüft n8n jede Aktion erneut. */
export const BOARD_COLUMNS=[["todo","To-do"],["doing","In Arbeit"],["blocked","Blockiert"],["review","Freigabe / Abnahme"],["done","Erledigt"]] as const;
export type BoardColumn=typeof BOARD_COLUMNS[number][0];
type SprintState={pending:boolean;status:string}|null|undefined;
/** Serien und Daueraufträge der KI ruhen zwischen den Läufen und wären dauerhafte To-dos. */
export const isRestingSeries=(t:Pick<Task,"status"|"triggerType"|"assigneeType">)=>t.assigneeType!=="human"&&t.status==="open"&&t.triggerType!=="manual";
export function boardColumn(t:Task,sprint?:SprintState):BoardColumn|null{
 switch(t.status){
  case "backlog":case "cancelled":return null;
  case "done":return "done";
  // Aufgaben mit Termin erscheinen erst, wenn sie dran sind.
  case "open":return t.assigneeType==="human"&&!t.work?.due?null:"todo";
  case "inProgress":return "doing";
  case "blocked":case "waiting":case "uncertain":return "blocked";
  case "running":return sprint?.pending?"review":sprint?.status==="stopped"?"blocked":"doing";
  case "approval":case "review":case "agentReview":case "reviewing":return "review";
 }
}
/** `run` startet einen KI-Lauf, `open` öffnet das Ergebnis zur Abnahme; alles andere sind Aktionen der Tasks API. `menuOnly`: nicht per Ziehen. */
export type TaskMove={op:TaskWorkOp|"run"|"open";to:BoardColumn|"backlog";label:string;menuOnly?:true};
type Movable=Pick<Task,"assigneeType"|"status"|"canWork"|"schedule"|"work">&Partial<Pick<Task,"canManage"|"canReview"|"assigned"|"completionMode"|"triggerType"|"reviewing">>;
/** Offene KI-Aufträge lassen sich starten oder blockieren, vorgelegte Ergebnisse abnehmen oder zurückgeben. Alles Weitere bewegt nur ihr Lauf. */
function agentMoves(t:Movable):TaskMove[]{
 const resolve:TaskMove={op:"resolve",to:"todo",label:"Blockade lösen"},extras=t.work!==null&&t.work!==undefined;
 if(t.status==="blocked")return t.canManage||t.work?.block?.mine?[resolve]:[];
 if(t.status==="review"&&t.canReview)return [{op:"open",to:"done",label:"Ergebnis prüfen",...(t.triggerType==="recurring"||t.triggerType==="manualRepeat"?{menuOnly:true as const}:{})},...(extras?[{op:"reject",to:"blocked",label:"Zurückgeben …",menuOnly:true} as TaskMove]:[])];
 if(!t.canManage||t.status!=="open"&&t.status!=="waiting")return [];
 // Zeitgesteuerte Aufträge startet der Knopf, nicht das Ziehen: Sonst wäre unklar, was mit dem nächsten Termin geschieht.
 const run:TaskMove={op:"run",to:"doing",label:"Jetzt starten",...(t.schedule||t.status==="waiting"?{menuOnly:true as const}:{})};
 return [run,...(t.status==="open"&&extras?[{op:"block",to:"blocked",label:"Blockieren …"} as TaskMove]:[])];
}
/** Erlaubte Schritte in der Reihenfolge des Menüs; n8n prüft jeden erneut. */
export function taskMoves(t:Movable):TaskMove[]{
 if(t.assigneeType!=="human")return agentMoves(t);
 if(t.status==="blocked"&&t.work?.block?.mine&&!t.canWork)return [{op:"resolve",to:t.work.block.from==="inProgress"?"doing":"todo",label:"Blockade lösen"}];
 if(t.status==="review")return [...(t.canReview?[{op:"accept",to:"done",label:"Abnehmen …"},{op:"reject",to:"doing",label:"Zurückgeben …"}] as TaskMove[]:[]),...(t.canWork&&t.assigned?[{op:"return",to:"doing",label:"Einreichung zurückziehen"} as TaskMove]:[])];
 if(!t.canWork)return [];
 const block:TaskMove={op:"block",to:"blocked",label:"Blockieren …"},finish:TaskMove=t.completionMode==="human"?{op:"submit",to:"review",label:"Zur Abnahme …"}:{op:"finish",to:"done",label:"Erledigen"};
 switch(t.status){
  case "open":return [{op:"start",to:"doing",label:"Beginnen"},finish,block,...(t.schedule?[]:[{op:"shelve",to:"backlog",label:"Ins Backlog legen"} as TaskMove])];
  case "inProgress":return [finish,{op:"return",to:"todo",label:"Zurück ins To-do"},block];
  case "blocked":return [{op:"resolve",to:t.work?.block?.from==="inProgress"?"doing":"todo",label:"Blockade lösen"}];
  case "done":return [{op:"reopen",to:"todo",label:"Wieder öffnen"}];
  case "backlog":return [{op:"promote",to:"todo",label:"Ins To-do übernehmen"}];
  default:return [];
 }
}
const AFTER_HUMAN:Partial<Record<TaskMove["op"],Task["status"]>>={start:"inProgress",return:"open",block:"blocked",resolve:"open",finish:"done",submit:"review",accept:"done",reject:"inProgress",shelve:"backlog",promote:"open",reopen:"open"};
const AFTER_AGENT:Partial<Record<TaskMove["op"],Task["status"]>>={run:"running",block:"blocked",resolve:"open",reject:"waiting"};
/** Erwarteter Stand nach einem Schritt, damit die Karte sofort umzieht. Die Revision bleibt: Gültig ist die Vorschau nur, bis n8n antwortet. `null`: Der Schritt bewegt nichts. */
export function movedTask(t:Task,op:TaskMove["op"],extra:Record<string,unknown>={},now=new Date().toISOString()):Task|null{
 const human=t.assigneeType==="human",w=t.work,back=op==="resolve"&&w?.block?.from==="inProgress"||op==="return"&&t.status==="review",status=human&&back?"inProgress":(human?AFTER_HUMAN:AFTER_AGENT)[op];if(!status)return null;
 const text=(v:unknown)=>typeof v==="string"?v:"";
 return {...t,status,completedAt:status==="done"?now:null,work:w&&{...w,due:w.due||status==="open",
  block:op==="block"?{reason:text(extra.reason),resolver:text(extra.resolver),at:now,by:"",from:t.status==="inProgress"?"inProgress":"open",mine:false}:null,
  returned:op==="reject"||op==="resolve"&&text(extra.text)&&(t.assigneeType==="agent"||t.assigneeType==="team")?{reason:text(op==="reject"?extra.reason:extra.text),by:"",at:now}:["finish","submit","accept","run"].includes(op)?null:w.returned}};
}
/** Zeitraum der Spalte „Erledigt“. Reine Ansicht: Erledigtes liegt ohnehin im Archiv. Mehr als 7 Tage liefert die Tasks API für das Board nicht (`recent`). */
export const DONE_WINDOWS=[[1,"heute"],[3,"letzte 3 Tage"],[7,"letzte 7 Tage"]] as const;
export type DoneWindow=typeof DONE_WINDOWS[number][0];
export const doneWindow=(v:unknown):DoneWindow=>DONE_WINDOWS.find(([days])=>days===v)?.[0]??7;
/** „Heute“ beginnt um Mitternacht, die anderen Zeiträume zählen ab jetzt zurück. */
export const inDoneWindow=(t:Pick<Task,"status"|"completedAt"|"updatedAt">,days:DoneWindow,now=new Date())=>t.status==="done"&&Date.parse(t.completedAt??t.updatedAt)>=(days===1?new Date(now.getFullYear(),now.getMonth(),now.getDate()).getTime():now.getTime()-days*864e5);
/** So viele erledigte Karten stehen offen, der Rest auf Wunsch. */
export const DONE_VISIBLE=10;
/** Steht der Auftrag gerade auf dem Board? */
export const onBoard=(t:Task,series:boolean)=>boardColumn(t)!==null&&(series||!isRestingSeries(t));
export const moveTo=(t:Task,to:BoardColumn)=>taskMoves(t).find(m=>m.to===to&&!m.menuOnly)??null;
export const canDrag=(t:Task)=>taskMoves(t).some(m=>!m.menuOnly);
export function boardTasks(tasks:readonly Task[],sprints:Readonly<Record<number,SprintState>>,series:boolean):Record<BoardColumn,Task[]>{
 const out:Record<BoardColumn,Task[]>={todo:[],doing:[],blocked:[],review:[],done:[]};
 for(const t of tasks){const c=isRestingSeries(t)&&!series?null:boardColumn(t,sprints[t.id]);if(c)out[c].push(t);}
 const rank=(a:Task,b:Task)=>Number(b.priority==="high")-Number(a.priority==="high")||(slot(a)).localeCompare(slot(b))||b.id-a.id;
 for(const [c] of BOARD_COLUMNS)out[c].sort(c==="done"?(a,b)=>(b.completedAt??b.updatedAt).localeCompare(a.completedAt??a.updatedAt)||b.id-a.id:rank);
 return out;
}
const slot=(t:Task)=>t.dueAt??(t.assigneeType==="human"?t.nextRunAt:null)??"9999";
/** Fälligkeit in Worten; überfällig und heute sind dringend, erledigte Aufgaben nie. */
export function dueLabel(t:Pick<Task,"dueAt"|"status">,now=new Date()):{text:string;urgent:boolean}|null{
 if(!t.dueAt)return null;const day=(d:Date)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime(),due=new Date(t.dueAt),diff=Math.round((day(due)-day(now))/864e5),open=t.status!=="done"&&t.status!=="cancelled";
 const date=due.toLocaleDateString("de-DE",{day:"2-digit",month:"short",...(due.getFullYear()===now.getFullYear()?{}:{year:"numeric" as const})});
 return open&&diff<0?{text:"Überfällig · "+date,urgent:true}:open&&diff===0?{text:"Heute",urgent:true}:open&&diff===1?{text:"Morgen",urgent:false}:{text:date,urgent:false};
}
/** Aufgaben für Menschen beschreiben ihren Stand in Alltagsworten statt mit Laufzuständen. */
export const humanStatusLabel=(t:Pick<Task,"status"|"schedule"|"work">)=>t.status==="open"?(t.schedule?.paused?"Pausiert":t.work?.due?"To-do":"Geplant"):t.status==="inProgress"?"In Arbeit":t.status==="blocked"?"Blockiert":t.status==="review"?"Zur Abnahme":t.status==="backlog"?"Backlog":t.status==="done"?"Erledigt":"Archiviert";
