import {getAuth} from "@/lib/auth";
import {headers} from "next/headers";
import {notFound,redirect} from "next/navigation";
import {isAdministrator} from "@/lib/agent-access-policy";
import {dashboardDirectory} from "@/lib/dashboard-data";
import {TaskWorkspace} from "@/components/task-workspace";
import {readWorkforceConfig} from "@/lib/workforce-config";
import {callLearningExperiment} from "@/lib/learning-experiment-gateway";
import {uuid,type ExperimentTaskDraft} from "@/lib/learning-experiments";
import {sprintsAvailable} from "@/lib/sprint-server";
import {SprintTeaser} from "@/components/sprint-teaser";
export const dynamic="force-dynamic";
export default async function TasksPage({searchParams}:{searchParams:Promise<{experiment?:string|string[];task?:string|string[]}>}){
 const session=await getAuth().api.getSession({headers:await headers()});
 if(!session)redirect("/login");
 const directory=isAdministrator(session.user.role)?null:await dashboardDirectory(session.user.id,session.user.role);
 // Ohne Zugriff auf Aufgaben fehlt taskAccessVersion ebenfalls (dashboard-data.ts).
 if(directory&&directory.taskAccessVersion!==1)notFound();
 const params=await searchParams,experiment=params.experiment;
 if(experiment!==undefined){
  if(!isAdministrator(session.user.role)||!uuid(experiment))notFound();
  let draft:ExperimentTaskDraft|undefined;
  try{const config=readWorkforceConfig();if(config){const result=await callLearningExperiment(config,{action:"get",payload:{experiment_id:experiment}});if("found" in result&&result.found&&!result.already_evaluated)draft=result.task_draft;}}catch{/* Fail closed: never create an unrelated draft. */}
  if(!draft)return <div className="panel"><h1>Lernexperiment nicht verfügbar</h1><p>Messplan fehlt, wurde bereits ausgewertet oder die Schnittstelle ist nicht erreichbar.</p><a href="/dashboard/knowledge?view=improvement">Zurück zu den Verbesserungspotenzialen</a></div>;
  return <TaskWorkspace key={experiment} initialExperimentDraft={draft}/>;
 }
 // Sprint Control Center nur, wenn die Workforce Team-Sprints anbietet (Order-API).
 // Direktlink aus der Nachrichtenzentrale: öffnet den Auftrag; Rechte prüft wie immer die Detailabfrage.
 const task=typeof params.task==="string"&&/^[1-9]\d{0,14}$/.test(params.task)?Number(params.task):undefined;
 return <TaskWorkspace initialTaskId={task} peopleOnly={directory?.taskLevel==="personal"} sprintTeaser={await sprintsAvailable(session.user)?<SprintTeaser/>:undefined}/>;
}
