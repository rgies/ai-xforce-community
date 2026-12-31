import type {AgendaHandover,AgendaItem,AgendaTask,Tone} from "./plugins.ts";
import type {TaskSprint} from "./sprint-policy.ts";
import type {Task,TaskDraft} from "./task-contract.ts";

/** Stand einer abgegebenen Aufgabe; `null` = nicht lesbar (gelöscht oder ohne Recht). */
export type LinkedTask={task:Task;sprint:TaskSprint|null}|null;
/** `wait`: jemand arbeitet; `settle`: abgeschlossen, das Plugin übernimmt das Ergebnis; alles andere wartet auf den Betrachter. */
export type LinkedStep={step:"wait"|"settle"|"result"|"plan"|"open";text:string;tone?:Tone};

export const linkedName=(l:Pick<AgendaTask,"kind"|"assignee">)=>l.kind==="team"&&!/^team\b/i.test(l.assignee)?"Team "+l.assignee:l.assignee;
const when=(v:string)=>new Date(v).toLocaleString("de-DE",{day:"numeric",month:"long",hour:"2-digit",minute:"2-digit"});

/** Was der Betrachter jetzt sieht: feste Regeln über dem Stand aus der Tasks API. */
export function linkedStep(link:Pick<AgendaTask,"kind"|"assignee">,linked:LinkedTask):LinkedStep{
  const who=linkedName(link);if(!linked)return {step:"wait",text:"Aufgabe nicht verfügbar",tone:"warn"};
  const {task:t,sprint:s}=linked,mine=(step:"result"|"plan"|"open",text:string):LinkedStep=>({step,text,tone:"warn"}),wait=(text:string,tone?:Tone):LinkedStep=>({step:"wait",text,...(tone?{tone}:{})});
  switch(t.status){
    case "done":case "cancelled":return {step:"settle",text:"Wird übernommen"};
    case "review":return t.canReview?mine("result","Ergebnis von "+who+" ist da"):wait("Ergebnis von "+who+" wird geprüft");
    case "approval":return t.canManage?mine(s&&!s.plan?"open":"plan",who+" braucht deine Freigabe"):wait(who+" wartet auf eine Freigabe");
    case "blocked":return t.canManage||t.work?.block?.mine?mine("open",who+" kommt nicht weiter"):wait(who+" kommt nicht weiter","warn");
    case "uncertain":return t.canManage?mine("open","Stand bei "+who+" ist unklar"):wait("Stand bei "+who+" ist unklar","warn");
    case "running":
      if(s?.pending)return t.canManage?mine(s.plan?"plan":"open",who+(s.plan?" braucht deine Freigabe":" braucht eine Entscheidung")):wait(who+" wartet auf eine Entscheidung");
      return wait(s?.planning?who+" plant das Vorgehen":s?who+" arbeitet im Sprint":who+" arbeitet gerade");
    case "agentReview":case "reviewing":return wait("KI prüft das Ergebnis von "+who);
    case "inProgress":return wait(who+" arbeitet gerade");
    case "backlog":return wait("Liegt im Backlog");
  }
  if(t.nextRunAt)return wait(who+" startet am "+when(t.nextRunAt));
  if(t.assigneeType==="human")return wait(who+" ist dran");
  // Offen oder wartend ohne Termin läuft von allein nicht weiter.
  return t.canManage?mine("open",t.status==="waiting"&&!t.work?.returned?who+" kommt nicht weiter":"Aufgabe für "+who+" ist nicht gestartet"):wait("Noch nicht gestartet","warn");
}

/** Vorlage des Plugins als Entwurf für das Aufgabenfenster; die Notiz des Benutzers steht vorn. */
export function handoverDraft(h:AgendaHandover,note:string,tag:string):Partial<TaskDraft>{
  const n=note.trim();
  return {title:h.title,description:((n?n+"\n\n":"")+h.description).slice(0,4000),expectedOutcome:h.outcome??"",tags:tag?[tag.slice(0,40)]:[],dueAt:h.due?new Date(h.due+"T12:00:00").toISOString():null};
}

/** Was auf den Betrachter wartet, steht oben in der Liste; der Rest unter „Abgegeben“. */
export function splitAgenda(items:readonly AgendaItem[],states:Readonly<Record<number,LinkedTask>>){
  const back:{item:AgendaItem;state:LinkedStep}[]=[],away:{item:AgendaItem;state:LinkedStep|null}[]=[],own:AgendaItem[]=[];
  for(const item of items){
    if(!item.task){own.push(item);continue;}
    const known=Object.hasOwn(states,item.task.id),state=known?linkedStep(item.task,states[item.task.id]):null;
    if(state&&["result","plan","open"].includes(state.step))back.push({item,state});else away.push({item,state});
  }
  return {back,away,own};
}
