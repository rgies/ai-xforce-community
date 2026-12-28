export const TASK_STATUSES=["open","running","approval","review","agentReview","reviewing","waiting","uncertain","done","cancelled","backlog","inProgress","blocked"] as const;
export type TaskStatus=typeof TASK_STATUSES[number];
export type TaskTrigger="manual"|"manualRepeat"|"once"|"recurring";
/** `human` = Abnahme durch eine benannte andere Person (`reviewerId` ist dann eine Personen-Kennung). */
export type TaskCompletion="review"|"auto"|"agent"|"human";
/** `reviewerId` der internen KI-Prüfung bei `completionMode: "agent"`: ein Modellaufruf ohne KI-Mitarbeiter. */
export const SYSTEM_REVIEWER="system";
export type TaskSchedule={firstAt:string;frequency:"once"|"daily"|"weekly"|"monthly"|"monthlyWeekday";timeZone:string;paused:boolean;interval?:number;weekdays?:number[]};
export type TaskRating=""|"good"|"ok"|"bad";
export type TaskReview={rating:TaskRating;note:string};
export const TASK_RATING_LABEL:Record<Exclude<TaskRating,"">,string>={good:"Gut",ok:"Brauchbar",bad:"Unbrauchbar"};
export type TaskRunReceipt={runId:string;startedAt:string|null;finishedAt:string;executionId:string;resultPreview:string;reviewNote:string;rating:TaskRating;ratingNote:string;reviewedBy:string;/** Nachträglich bewertet von. */ratedBy:string};
export type TaskAssigneeType="human"|"agent"|"team"|"workflow";
export type TaskCheckItem={id?:string;text:string;done:boolean};
export type TaskActivity={id:string;at:string;by:string;kind:"event"|"comment";text:string};
export type TaskFile={id:string;name:string;mimeType:string;size:number;at:string|null;by:string;/** Textauszug aus Word und Excel, den ein KI-Mitarbeiter statt der Datei liest. */textId?:string};
export const TASK_FILES_MAX=20;
/** So viele liest ein KI-Mitarbeiter je Start, wie im Chat. */
export const AGENT_FILES_MAX=10,AGENT_FILES_BYTES=50*1024*1024;
/** Wer Dateien ergänzen darf; bei KI-Aufgaben nie während eines Laufs. Die Tasks API prüft dasselbe. */
export const canAttachFiles=(t:Pick<Task,"assigneeType"|"status"|"canWork"|"canManage"|"reviewing"|"work">)=>{const asked=t.reviewing||t.work?.block?.mine===true;return t.assigneeType==="human"?t.status!=="cancelled"&&(t.canWork||asked):t.assigneeType==="agent"&&["open","waiting","blocked","review"].includes(t.status)&&(t.canManage||asked);};
const isOffice=(mime:string)=>mime.startsWith("application/vnd.openxmlformats");
/** Was beim Start nicht mitgeht: über der Grenze (die neuesten zählen) oder Word und Excel ohne Textauszug. Gleiche Regel wie in *Prepare Launch*. */
export function unreadFiles(files:readonly TaskFile[]):TaskFile[]{
 let n=0,size=0;return [...files].reverse().filter(f=>{if(isOffice(f.mimeType)&&!f.textId||n>=AGENT_FILES_MAX||size+f.size>AGENT_FILES_BYTES)return true;n++;size+=f.size;return false;}).reverse();
}
export const taskFilesMax=(t:Pick<Task,"assigneeType">)=>t.assigneeType==="agent"?AGENT_FILES_MAX:TASK_FILES_MAX;
/** Zustand außerhalb jedes KI-Laufs. `checklist`, `activity` und `files` liefert nur die Detailabfrage; bei KI-Aufträgen zählen Checkliste (Akzeptanzkriterien), Blockade, Prüfer, Rückgabe, Verlauf und mitgebrachte Dateien. */
export type TaskWork={assigneeName:string;assignedBy:string;due:boolean;missed:number;notice:{kind:TaskNoticeKind;at:string}|null;block:{reason:string;resolver:string;at:string|null;by:string;from:"open"|"inProgress";mine:boolean}|null;reviewerName:string;submittedAt:string|null;returned:{reason:string;by:string;at:string|null}|null;done:number;total:number;comments:number;fileCount:number;files:TaskFile[];checklist:Required<TaskCheckItem>[];activity:TaskActivity[]};
export type TaskNoticeKind="assigned"|"returned"|"resolved"|"slot"|"due";
export type TaskView="active"|"archive"|"recent";
export const TASK_WORK_OPS=["start","return","block","resolve","finish","shelve","promote","reopen","check","comment","seen","submit","accept","reject"] as const;
export type TaskWorkOp=typeof TASK_WORK_OPS[number];
export type TaskPerson={id:string;name:string;image:string|null;self:boolean};
export const TASK_CHECKLIST_MAX=60;
/** Gegenprüfung des Plans bei Teamaufgaben: `auto` überlässt es der Auftragsleitung. */
export type TaskPlanCheck="auto"|"on"|"off";
export const TASK_PLAN_CHECKS:readonly {id:TaskPlanCheck;label:string;sub:string}[]=[{id:"auto",label:"Automatisch",sub:"Die Auftragsleitung entscheidet je Plan und begründet es dir"},{id:"on",label:"An",sub:"Jeder neue Plan wird geprüft, bevor du ihn siehst"},{id:"off",label:"Aus",sub:"Der Plan kommt direkt zur Freigabe, etwa bei einfachen Aufgaben"}];
export type TaskDraft={title:string;description:string;expectedOutcome:string;tags:string[];assigneeType:TaskAssigneeType;assigneeId:string;teamContextId:string;priority:"normal"|"high";dueAt:string|null;triggerType:TaskTrigger;schedule:TaskSchedule|null;completionMode:TaskCompletion;reviewerId:string;autonomy:number|null;/** Nur bei Teamaufgaben. */planCheck?:TaskPlanCheck;checklist?:TaskCheckItem[];backlog?:boolean};
export type Task=TaskDraft&{id:number;revision:number;status:TaskStatus;nextRunAt:string|null;reviewNote:string;runHistory:TaskRunReceipt[];result:string;executionId:string;runId:string;createdAt:string;updatedAt:string;lastRunAt:string|null;completedAt:string|null;ownerName:string;mine:boolean;canManage:boolean;canDelete:boolean;assigned:boolean;canWork:boolean;/** Ich bin der benannte Prüfer. */reviewing:boolean;/** Ich darf das vorliegende Ergebnis abnehmen oder zurückgeben. */canReview:boolean;work:TaskWork|null};
export type TaskList={tasks:Task[];nextCursor:number|null;automationAvailable:boolean;manualRepeatAvailable:boolean;extendedScheduleAvailable:boolean;permanentDeleteAvailable:boolean;workflowTasksAvailable:boolean;reviewRatingAvailable:boolean;/** Abgeschlossene Läufe lassen sich nachträglich bewerten. */runRatingAvailable:boolean;taskAccessVersion?:1;/** Interne KI-Prüfung wählbar; KI-Mitarbeiter prüfen mit eigenem Modell. */systemReviewAvailable:boolean;workspaceAvailable:boolean;/** Kalender, benannte Prüfer und Löser, Dateien, blockierte KI-Aufträge. */workspaceExtras:boolean;/** Checkliste für jede Zuständigkeit; der Wechsel zwischen Mensch und KI behält Checkliste, Verlauf und Dateien. */checklistAvailable:boolean;/** KI-Mitarbeiter lesen Dateien der Aufgabe; eine blockierte KI-Aufgabe kann ein Mensch direkt übernehmen. */agentFilesAvailable:boolean;/** Gegenprüfung des Plans je Teamaufgabe einstellbar. */planCheckAvailable:boolean};
export const CALENDAR_KINDS=["next","once","forecast","due","paused","run"] as const;
export type CalendarKind=typeof CALENDAR_KINDS[number];
export type CalendarEvent={id:number;kind:CalendarKind;at:string};
export type TaskCalendar={events:CalendarEvent[];tasks:Task[];nextCursor:number|null};
export type TaskWorkflow={id:string;name:string};
export type TaskAgent={id:string;name:string;image?:string;jobTitle?:string};
export type TaskTeam={id:string;name:string;agentIds:string[];mission?:string};
export const taskStatusLabel:Record<TaskStatus,string>={open:"Offen",running:"In Arbeit",approval:"Planfreigabe",review:"Zur Abnahme",agentReview:"KI-Abnahme ausstehend",reviewing:"KI prüft Ergebnis",waiting:"Wartet",uncertain:"Status unklar",done:"Erledigt",cancelled:"Archiviert",backlog:"Backlog",inProgress:"In Arbeit",blocked:"Blockiert"};
export const isHumanTask=(t:Pick<TaskDraft,"assigneeType">)=>t.assigneeType==="human";
const HUMAN_OPEN:readonly TaskStatus[]=["backlog","open","inProgress","blocked"];
export const isActiveTask=(t:Pick<Task,"status">)=>t.status!=="done"&&t.status!=="cancelled";
export const canDeleteTask=(t:Pick<Task,"status">)=>!isActiveTask(t);
/** Start eines KI-Laufs; Aufgaben für Menschen beginnen über `work`. */
export const canStartTask=(t:Pick<Task,"status">&Partial<Pick<Task,"assigneeType">>)=>t.assigneeType!=="human"&&(t.status==="open"||t.status==="waiting");
export const canEditTask=(t:Pick<Task,"status">&Partial<Pick<Task,"assigneeType">>)=>t.assigneeType==="human"?HUMAN_OPEN.includes(t.status):canStartTask(t);
/** Wartet auf den Auftraggeber: Abnahme oder Planfreigabe (Nachrichtenzentrale). */
export const waitsOnOwner=(s:TaskStatus)=>s==="review"||s==="approval";
/** Ist seit dem letzten Stand ein schon bekannter Auftrag in einen Wartezustand für den Auftraggeber gewechselt? */
export function enteredOwnerWait(before:readonly Pick<Task,"id"|"status">[],after:readonly Pick<Task,"id"|"status">[]):boolean{const old=new Map(before.map(t=>[t.id,t.status]));return after.some(t=>{const s=old.get(t.id);return s!==undefined&&!waitsOnOwner(s)&&waitsOnOwner(t.status);});}
export const canCloseTask=(t:Pick<Task,"status">&Partial<Pick<Task,"assigneeType">>)=>t.assigneeType==="human"?HUMAN_OPEN.includes(t.status):["open","waiting","review"].includes(t.status);
/** Nachträglich bewerten: Auftraggeber und Administratoren, nie während eines Laufs (n8n lehnt es dann ab). */
export const canRateRuns=(t:Pick<Task,"assigneeType"|"status"|"canManage">)=>t.assigneeType!=="human"&&t.canManage&&["open","waiting","blocked","review","done","cancelled"].includes(t.status);
export const canArchiveTask=(t:Pick<Task,"status">&Partial<Pick<Task,"assigneeType">>)=>canCloseTask(t)||t.status==="blocked"||t.assigneeType==="human"&&t.status==="review";
export const validTaskId=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0&&v<=2147483647;
const teamId=(v:unknown):v is string=>typeof v==="string"&&/^(default|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.test(v);
const agentId=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_-]{3,80}$/.test(v);
export const personId=(v:unknown):v is string=>typeof v==="string"&&/^portal:[a-f0-9]{40}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const record=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=="object"||Array.isArray(v))throw Error("Ungültiges Aufgabenformat.");return v as Record<string,unknown>;};
const clean=(v:unknown,max:number,required=false):string=>{if(typeof v!=="string"||v.length>max||(required&&!v.trim())||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v))throw Error("Ungültiges Aufgabenfeld.");return v.trim();};
const date=(v:unknown):string|null=>{if(v===null||v===undefined||v==="")return null;if(typeof v!=="string"||v.length>80||!Number.isFinite(Date.parse(v)))throw Error("Ungültiger Termin.");return new Date(v).toISOString();};
export function normalizeTaskTags(v:unknown):string[]{if(!Array.isArray(v)||v.length>12)throw Error("Maximal 12 Tags pro Aufgabe.");return [...new Map(v.map(x=>{const s=clean(x,40,true);return [s.toLocaleLowerCase("de"),s];})).values()];}
function parseSchedule(value:unknown,trigger:TaskTrigger):TaskSchedule|null{
 if(trigger==="manual"||trigger==="manualRepeat")return null;
 const s=record(value);const firstAt=date(s.firstAt);
 if(!firstAt||typeof s.timeZone!=="string"||!s.timeZone||s.timeZone.length>80||typeof s.paused!=="boolean"||(trigger==="once"?s.frequency!=="once":!["daily","weekly","monthly","monthlyWeekday"].includes(String(s.frequency))))throw Error("Ungültige Zeitsteuerung.");
 try{new Intl.DateTimeFormat("de-DE",{timeZone:s.timeZone}).format(new Date(firstAt));}catch{throw Error("Ungültige Zeitzone.");}
 const result:TaskSchedule={firstAt,frequency:s.frequency as TaskSchedule["frequency"],timeZone:s.timeZone,paused:s.paused};
 if(s.interval!==undefined){if(s.frequency==="once"||typeof s.interval!=="number"||!Number.isInteger(s.interval)||s.interval<1||s.interval>365)throw Error("Ungültiges Wiederholungsintervall.");if(s.interval!==1)result.interval=s.interval;}
 if(s.weekdays!==undefined){const days=s.weekdays;if(s.frequency!=="weekly"||!Array.isArray(days)||!days.length||days.length>7||days.some(d=>typeof d!=="number"||!Number.isInteger(d)||d<0||d>6)||new Set(days).size!==days.length||!days.includes(scheduleWeekday(firstAt,s.timeZone)))throw Error("Ungültige Wochentage.");result.weekdays=[...days].sort((a,b)=>a-b);}
 return result;
}
export function localScheduleInput(value:string|null,timeZone:string):string{
 if(!value)return "";try{const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(value)).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day+"T"+p.hour+":"+p.minute;}catch{return "";}
}
export function scheduleWeekday(value:string,timeZone:string):number{
 const local=localScheduleInput(value,timeZone);return local?new Date(local.slice(0,10)+"T12:00:00Z").getUTCDay():-1;
}
export function localScheduleToIso(value:string,timeZone:string):string{
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return "";
 try{const target=Date.parse(value+":00Z");if(!Number.isFinite(target))return "";
 const offsets=[...new Set([-86400000,0,86400000].map(d=>Date.parse(localScheduleInput(new Date(target+d).toISOString(),timeZone)+":00Z")-(target+d)))];
 const candidates=offsets.map(o=>target-o).filter(n=>Number.isFinite(n)&&localScheduleInput(new Date(n).toISOString(),timeZone)===value);
 return candidates.length?new Date(Math.min(...candidates)).toISOString():"";}catch{return "";}
}
export function parseTaskDraft(value:unknown,compact=false):TaskDraft{
 const t=record(value),type=t.assigneeType,id=t.assigneeId,ctx=t.teamContextId??"";
 if((type!=="human"&&type!=="agent"&&type!=="team"&&type!=="workflow")||(type==="human"?!personId(id):type==="team"?!teamId(id):!agentId(id))||typeof ctx!=="string"||(type!=="agent"&&type!=="human"&&ctx!=="")||(ctx!==""&&!teamId(ctx)))throw Error("Ungültige Aufgaben-Zuordnung.");
 if(t.priority!=="normal"&&t.priority!=="high")throw Error("Ungültige Priorität.");
 const human=type==="human",triggerType=t.triggerType??"manual",completionMode=human&&t.completionMode!=="human"?"auto":t.completionMode??"review";
 if(!["manual","manualRepeat","once","recurring"].includes(String(triggerType))||!["review","auto","agent","human"].includes(String(completionMode))||(completionMode==="human"&&type==="workflow"))throw Error("Ungültige Ausführung oder Freigabe.");
 if(human&&triggerType==="manualRepeat")throw Error("Dauerhaft manuell gibt es nur für KI-Aufträge.");
 if(!human&&t.backlog!==undefined)throw Error("Backlog gibt es nur für Aufgaben an Menschen.");
 const reviewerId=completionMode==="agent"||completionMode==="human"?t.reviewerId:"";
 if(completionMode==="human"&&(!personId(reviewerId)||reviewerId===id))throw Error("Prüfer und zuständige Person müssen verschiedene Personen sein.");
 const expectedOutcome=clean(t.expectedOutcome??"",2000);
 if(completionMode==="agent"&&(!agentId(reviewerId)||(!expectedOutcome&&!compact)||(type!=="team"&&reviewerId===id)))throw Error("Unabhängiger Prüfer und erwartetes Ergebnis erforderlich.");
 const schedule=parseSchedule(t.schedule,triggerType as TaskTrigger);
 const autonomy=human?null:t.autonomy??null;if(autonomy!==null&&!(typeof autonomy==="number"&&Number.isInteger(autonomy)&&autonomy>=1&&autonomy<=5))throw Error("Ungültige Autonomiestufe.");
 if(type==="team"&&t.planCheck!==undefined&&!TASK_PLAN_CHECKS.some(x=>x.id===t.planCheck))throw Error("Ungültige Gegenprüfung.");
 return {triggerType:triggerType as TaskTrigger,completionMode:completionMode as TaskCompletion,reviewerId:reviewerId as string,schedule,title:clean(t.title,150,true),description:clean(t.description??"",4000),expectedOutcome,tags:normalizeTaskTags(t.tags),assigneeType:type,assigneeId:id as string,teamContextId:ctx,priority:t.priority,dueAt:date(t.dueAt),autonomy:autonomy as number|null,...(type==="team"&&t.planCheck!==undefined?{planCheck:t.planCheck as TaskPlanCheck}:{}),...(t.checklist!==undefined?{checklist:parseChecklist(t.checklist)}:{}),...(human&&t.backlog===true?{backlog:true}:{})};
}
/** Ein KI-Mitarbeiter bekommt Titel, Anweisung, erwartetes Ergebnis und Checkliste in einer Nachricht; n8n lehnt längere Aufgaben ab statt zu kürzen. */
export const AGENT_TASK_MAX=6300;
export const agentTaskTooLong=(t:Pick<TaskDraft,"assigneeType"|"title"|"description"|"expectedOutcome"|"checklist">)=>t.assigneeType==="agent"&&!!t.checklist?.length&&t.title.length+t.description.length+t.expectedOutcome.length+t.checklist.reduce((n,x)=>n+x.text.length+3,0)>AGENT_TASK_MAX;
export const AGENT_TASK_TOO_LONG="Titel, Anweisung, erwartetes Ergebnis und Checkliste sind für einen KI-Mitarbeiter zusammen zu lang (höchstens "+AGENT_TASK_MAX+" Zeichen).";
/** Gespeicherte Aufgabe als Entwurf zum Bearbeiten; die Checkliste kennt nur die Detailabfrage. */
export const draftOf=(t:Task):TaskDraft=>({title:t.title,description:t.description,expectedOutcome:t.expectedOutcome,tags:[...t.tags],assigneeType:t.assigneeType,assigneeId:t.assigneeId,teamContextId:t.teamContextId,priority:t.priority,dueAt:t.dueAt,triggerType:t.triggerType,schedule:t.schedule,completionMode:t.completionMode,reviewerId:t.reviewerId,autonomy:t.autonomy,...(t.planCheck?{planCheck:t.planCheck}:{}),...(t.work?{checklist:t.work.checklist.map(x=>({...x}))}:{})});
function parseChecklist(v:unknown):TaskCheckItem[]{if(!Array.isArray(v)||v.length>TASK_CHECKLIST_MAX)throw Error("Höchstens "+TASK_CHECKLIST_MAX+" Checklistenpunkte.");return v.map(x=>{const o=record(x),id=o.id;if(id!==undefined&&!(typeof id==="string"&&/^[a-z0-9]{4,12}$/.test(id)))throw Error("Ungültiger Checklistenpunkt.");return {...(id?{id:id as string}:{}),text:clean(o.text,500,true),done:o.done===true};});}
/** Aktion an einer Aufgabe für Menschen: nur die Felder, die zur Aktion gehören. */
export function parseTaskWork(value:unknown):Record<string,unknown>&{op:TaskWorkOp}{
 const b=record(value),op=b.op as TaskWorkOp;if(!TASK_WORK_OPS.includes(op))throw Error("Ungültige Aufgabenaktion.");
 if(op==="block"){if(b.resolverId!==undefined&&!personId(b.resolverId))throw Error("Ungültige Person.");return {op,reason:clean(b.reason,500,true),...(b.resolverId?{resolverId:b.resolverId}:{resolver:clean(b.resolver??"",120)})};}
 if(op==="reject")return {op,reason:clean(b.reason,1000,true)};
 if(op==="submit")return {op,text:clean(b.text,4000,true),...(b.all===true?{all:true}:{})};
 if(op==="accept")return {op,text:clean(b.text??"",1000)};
 if(op==="comment")return {op,text:clean(b.text,2000,true)};
 if(op==="resolve")return {op,text:clean(b.text??"",500)};
 if(op==="finish")return {op,...(b.all===true?{all:true}:{})};
 if(op==="check"){if(typeof b.item!=="string"||!/^[a-z0-9]{4,12}$/.test(b.item)||typeof b.done!=="boolean")throw Error("Ungültiger Checklistenpunkt.");return {op,item:b.item,done:b.done};}
 return {op};
}
const count=(v:unknown,max:number)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0?Math.min(v,max):0;
const plain=(v:unknown,max:number)=>typeof v==="string"?v.slice(0,max):"";
const NOTICES:readonly TaskNoticeKind[]=["assigned","returned","resolved","slot","due"];
function parseWork(value:unknown):TaskWork{
 const w=record(value),r=w.returned&&typeof w.returned==="object"?record(w.returned):null,b=w.block&&typeof w.block==="object"?record(w.block):null,n=w.notice&&typeof w.notice==="object"?record(w.notice):null,kind=n?.kind,at=n?date(n.at):null;
 return {assigneeName:plain(w.assigneeName,120),assignedBy:plain(w.assignedBy,120),due:w.due===true,missed:count(w.missed,99),notice:at&&NOTICES.includes(kind as TaskNoticeKind)?{kind:kind as TaskNoticeKind,at}:null,block:b?{reason:plain(b.reason,500),resolver:plain(b.resolver,120),at:date(b.at),by:plain(b.by,120),from:b.from==="inProgress"?"inProgress":"open",mine:b.mine===true}:null,reviewerName:plain(w.reviewerName,120),submittedAt:date(w.submittedAt),returned:r?{reason:plain(r.reason,1000),by:plain(r.by,120),at:date(r.at)}:null,done:count(w.done,TASK_CHECKLIST_MAX),total:count(w.total,TASK_CHECKLIST_MAX),comments:count(w.comments,100),fileCount:count(w.fileCount,TASK_FILES_MAX),
  files:Array.isArray(w.files)?w.files.flatMap(x=>{const o=record(x);return uuid(o.id)&&typeof o.name==="string"?[{id:o.id,name:plain(o.name,200),mimeType:plain(o.mimeType,120),size:count(o.size,20971520),at:date(o.at),by:plain(o.by,120),...(uuid(o.textId)?{textId:o.textId}:{})}]:[];}):[],
  checklist:Array.isArray(w.checklist)?w.checklist.map(x=>{const o=record(x);return {id:plain(o.id,12),text:plain(o.text,500),done:o.done===true};}):[],
  activity:Array.isArray(w.activity)?w.activity.map(x=>{const o=record(x);return {id:plain(o.id,12),at:date(o.at)??"",by:plain(o.by,120),kind:o.kind==="comment"?"comment" as const:"event" as const,text:plain(o.text,2000)};}):[]};
}
export function parseTaskRow(value:unknown,compact=false,requireAccess=false):Task{
 const t=record(value);
 if(!validTaskId(t.id)||!validTaskId(t.revision)||!TASK_STATUSES.includes(t.status as TaskStatus))throw Error("Ungültiger Aufgabenzustand.");
 if(typeof t.tags!=="string")throw Error("Ungültiges Tag-Format.");
 const draft=parseTaskDraft({...t,tags:JSON.parse(t.tags),schedule:typeof t.scheduleRule==="string"&&t.scheduleRule?JSON.parse(t.scheduleRule):null},compact);
 const createdAt=date(t.createdAt),updatedAt=date(t.updatedAt),lastRunAt=date(t.lastRunAt),completedAt=date(t.completedAt);
 if(!createdAt||!updatedAt||(t.runId!==""&&!uuid(t.runId))||typeof t.executionId!=="string"||t.executionId.length>100||typeof t.result!=="string"||t.result.length>60000)throw Error("Ungültige Aufgabenmetadaten.");
 const runHistory:TaskRunReceipt[]=[];
 if(typeof t.runHistory==="string"&&t.runHistory){if(t.runHistory.length>100000)throw Error("Laufhistorie zu groß.");const raw=JSON.parse(t.runHistory);if(!Array.isArray(raw)||raw.length>20)throw Error("Ungültige Laufhistorie.");for(const v of raw){const h=record(v),finishedAt=date(h.finishedAt);if(!uuid(h.runId)||!finishedAt)throw Error("Ungültiger Laufbeleg.");runHistory.push({runId:h.runId,startedAt:date(h.startedAt),finishedAt,executionId:clean(h.executionId??"",100),resultPreview:typeof h.resultPreview==="string"?h.resultPreview.slice(0,600):"",reviewNote:typeof h.reviewNote==="string"?h.reviewNote.slice(0,600):"",rating:h.rating==="good"||h.rating==="ok"||h.rating==="bad"?h.rating:"",ratingNote:typeof h.ratingNote==="string"?h.ratingNote.slice(0,300):"",reviewedBy:typeof h.reviewedBy==="string"?h.reviewedBy.slice(0,120):"",ratedBy:typeof h.ratedBy==="string"?h.ratedBy.slice(0,120):""});}}
 const reviewNote=typeof t.reviewNote==="string"?t.reviewNote.slice(0,2000):"";
 if(requireAccess&&(typeof t.mine!=="boolean"||typeof t.canManage!=="boolean"||typeof t.canDelete!=="boolean"||typeof t.ownerName!=="string"||t.ownerName.length>120))throw Error("Ungültige Aufgabenberechtigungen.");
 const ownerName=typeof t.ownerName==="string"?clean(t.ownerName,120):"";
 const mine=requireAccess?t.mine===true:true,canManage=requireAccess?t.canManage===true:true,canDelete=requireAccess?t.canDelete===true:!isActiveTask({status:t.status as TaskStatus});
 if(canDelete&&(!canManage||isActiveTask({status:t.status as TaskStatus})))throw Error("Ungültige Aufgaben-Löschberechtigung.");
 const human=draft.assigneeType==="human";
 // Backlog und In Arbeit gibt es nur bei Menschen, Laufzustände nur bei KI-Aufträgen; Blockade und Abnahme bei beiden.
 if(human?!["review","done","cancelled",...HUMAN_OPEN].includes(t.status as TaskStatus):["backlog","inProgress"].includes(t.status as string))throw Error("Aufgabenzustand passt nicht zur Zuständigkeit.");
 if(human&&(!requireAccess||typeof t.assigned!=="boolean"||typeof t.canWork!=="boolean"))throw Error("Ungültige Aufgabenberechtigungen.");
 return {...draft,id:t.id,revision:t.revision,status:t.status as TaskStatus,nextRunAt:date(t.nextRunAt),reviewNote,runHistory,result:t.result,executionId:t.executionId,runId:t.runId as string,createdAt,updatedAt,lastRunAt,completedAt,ownerName,mine,canManage,canDelete,assigned:human&&t.assigned===true,canWork:human&&t.canWork===true,reviewing:t.reviewing===true,canReview:typeof t.canReview==="boolean"?t.canReview:!human&&canManage&&t.status==="review",work:human||t.work?parseWork(t.work):null};
}
/** Bewertung bei der Abnahme: Stufe optional, ein Satz bis 300 Zeichen; leer = keine Bewertung. */
export function parseTaskReview(value:unknown):TaskReview|null{const v=record(value);if(Object.keys(v).some(k=>k!=="rating"&&k!=="note"))throw Error("Ungültige Bewertung.");const rating=v.rating??"";if(rating!==""&&rating!=="good"&&rating!=="ok"&&rating!=="bad")throw Error("Ungültige Bewertung.");const note=clean(v.note??"",300).trim().replace(/\s+/g," ");return rating||note?{rating,note}:null;}
export function parseTaskDeletion(value:unknown,id:number):number{
 const o=record(value);if(o.version!==1||!validTaskId(id)||o.deletedId!==id)throw Error("Löschung nicht bestätigt.");return id;
}
export function parseTaskList(value:unknown,requireAccess=false):TaskList{
 const o=record(value);if(o.version!==1||!Array.isArray(o.tasks)||o.tasks.length>200||!(o.nextCursor===null||validTaskId(o.nextCursor)))throw Error("Ungültige Aufgabenliste.");
 if(requireAccess&&o.taskAccessVersion!==1)throw Error("Aufgabenberechtigungen nicht bestätigt.");
 const scoped=o.taskAccessVersion===1;
 const workspace=scoped&&o.taskWorkspaceVersion===2;
 // Nach einem Rollback der Workforce liefert die ältere API Aufgaben für Menschen ohne Arbeitsstand: auslassen statt die Übersicht zu verlieren.
 const tasks=(workspace?o.tasks:o.tasks.filter(v=>record(v).assigneeType!=="human")).map(v=>parseTaskRow(v,true,scoped));if(new Set(tasks.map(t=>t.id)).size!==tasks.length)throw Error("Doppelte Aufgaben-ID.");
 return {tasks,nextCursor:o.nextCursor,automationAvailable:o.automationAvailable===true,manualRepeatAvailable:o.automationAvailable===true&&o.manualRepeatAvailable===true,extendedScheduleAvailable:o.automationAvailable===true&&o.extendedScheduleAvailable===true,permanentDeleteAvailable:o.permanentDeleteAvailable===true,workflowTasksAvailable:scoped&&o.workflowTasksAvailable===true,reviewRatingAvailable:o.automationAvailable===true&&o.reviewRatingAvailable===true,runRatingAvailable:workspace&&o.automationAvailable===true&&o.runRatingAvailable===true,...(scoped?{taskAccessVersion:1 as const}:{}),systemReviewAvailable:scoped&&o.automationAvailable===true&&o.systemReviewAvailable===true,workspaceAvailable:workspace,workspaceExtras:workspace&&o.taskWorkspaceMinor===1,checklistAvailable:workspace&&o.taskWorkspaceMinor===1&&o.taskChecklistAvailable===true,planCheckAvailable:workspace&&o.taskWorkspaceMinor===1&&o.taskPlanCheckAvailable===true,agentFilesAvailable:workspace&&o.taskWorkspaceMinor===1&&o.taskAgentFilesAvailable===true};
}
/** Kalenderzeitraum: höchstens 93 Tage (plus eine Stunde für die Zeitumstellung). */
export function parseCalendarRange(value:unknown):{from:string;to:string;history:boolean}{
 const o=record(value),from=date(o.from),to=date(o.to);if(!from||!to||to<=from||Date.parse(to)-Date.parse(from)>93*864e5+36e5)throw Error("Ungültiger Zeitraum.");return {from,to,history:o.history===true};
}
export function parseTaskCalendar(value:unknown):TaskCalendar{
 const o=record(value);if(o.version!==1||o.taskAccessVersion!==1||o.taskWorkspaceVersion!==2||!Array.isArray(o.tasks)||o.tasks.length>200||!Array.isArray(o.events)||o.events.length>25000||!(o.nextCursor===null||validTaskId(o.nextCursor)))throw Error("Kalender nicht bestätigt.");
 const tasks=o.tasks.map(v=>parseTaskRow(v,true,true)),known=new Set(tasks.map(t=>t.id));
 const events=o.events.map(v=>{const e=record(v),at=date(e.at);if(!at||!known.has(e.id as number)||!CALENDAR_KINDS.includes(e.kind as CalendarKind))throw Error("Ungültiger Kalendereintrag.");return {id:e.id as number,kind:e.kind as CalendarKind,at};});
 return {tasks,events,nextCursor:o.nextCursor};
}
export function parseTaskWorkflowDirectory(value:unknown):TaskWorkflow[]{
 const o=record(value);if(o.version!==1||o.workflowTasksAvailable!==true||!Array.isArray(o.workflows)||o.workflows.length>1000)throw Error("Workflow-Verzeichnis nicht bestätigt.");
 const rows=o.workflows.map(v=>{const w=record(v);if(!agentId(w.id))throw Error("Ungültige Workflow-ID.");return {id:w.id,name:clean(w.name,200,true)};});
 if(new Set(rows.map(w=>w.id)).size!==rows.length)throw Error("Doppelte Workflow-ID.");return rows;
}
export function assignmentAvailable(t:Pick<TaskDraft,"assigneeType"|"assigneeId"|"teamContextId">&Partial<Pick<TaskDraft,"completionMode"|"reviewerId">>,agents:readonly TaskAgent[],teams:readonly TaskTeam[],workflows:readonly TaskWorkflow[]=[],people:readonly Pick<TaskPerson,"id">[]=[]):boolean{
 if(t.assigneeType==="human")return people.some(p=>p.id===t.assigneeId)&&(!t.teamContextId||teams.some(x=>x.id===t.teamContextId));
 const ids=new Set(agents.map(a=>a.id));
 if(t.completionMode==="agent"&&t.reviewerId!==SYSTEM_REVIEWER&&(!t.reviewerId||!ids.has(t.reviewerId)||(t.assigneeType!=="team"?t.reviewerId===t.assigneeId:teams.find(a=>a.id===t.assigneeId)?.agentIds.includes(t.reviewerId))))return false;
 if(t.assigneeType==="workflow")return !t.teamContextId&&workflows.some(w=>w.id===t.assigneeId);
 if(t.assigneeType==="team"){const team=teams.find(a=>a.id===t.assigneeId);return !!team&&team.agentIds.filter(id=>ids.has(id)).length>=2&&!t.teamContextId;}
 return ids.has(t.assigneeId)&&(!t.teamContextId||teams.some(team=>team.id===t.teamContextId&&team.agentIds.includes(t.assigneeId)));
}
export function visibleTasks(tasks:readonly Task[],active:boolean,search:string,tags:readonly string[],sort:string,assigneeName:(t:Task)=>string):Task[]{
 const q=search.trim().toLocaleLowerCase("de"),selected=tags.map(x=>x.toLocaleLowerCase("de"));
 return tasks.filter(t=>isActiveTask(t)===active&&(!selected.length||t.tags.some(x=>selected.includes(x.toLocaleLowerCase("de"))))&&(!q||[t.title,t.description,t.expectedOutcome,...t.tags,assigneeName(t)].join(" ").toLocaleLowerCase("de").includes(q))).sort((a,b)=>{
 if(!active)return (b.completedAt??b.updatedAt).localeCompare(a.completedAt??a.updatedAt)||b.id-a.id;
 if(sort==="name")return a.title.localeCompare(b.title,"de");
 if(sort==="recent")return b.updatedAt.localeCompare(a.updatedAt)||b.id-a.id;
 return (sort==="priority"?Number(b.priority==="high")-Number(a.priority==="high"):0)||(a.dueAt??"9999").localeCompare(b.dueAt??"9999")||b.id-a.id;
 });
}
