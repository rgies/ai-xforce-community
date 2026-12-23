import {directoryScope,listTeamPeople} from "@/lib/agent-access";
import {avatarSrc} from "@/lib/avatar-policy";
import {canSendDirect} from "@/lib/direct-policy";
import {portalPersonId} from "@/lib/sprint-server";
import type {TaskPerson} from "@/lib/task-contract";
/**
 * Wem eine Aufgabe gegeben werden darf: sich selbst und jedem, den man auch im Chat erreicht (eine Regel, canSendDirect). Nur stabile Kennung, Name und Profilbild verlassen den Server.
 */
export async function taskPeople(viewer:{id:string;admin:boolean},directoryUrl:string):Promise<TaskPerson[]>{
 const rows=await listTeamPeople(directoryScope(directoryUrl),true),me={...viewer,teamIds:rows.find(r=>r.id===viewer.id)?.teamIds??[]};
 return rows.filter(r=>r.id===viewer.id||canSendDirect(me,{...r,admin:r.role==="admin"},false))
  .map(r=>({id:portalPersonId(r.id),name:r.name.replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,120)||"Benutzer",image:avatarSrc(r.id,r.image),self:r.id===viewer.id}))
  .sort((a,b)=>Number(b.self)-Number(a.self)||a.name.localeCompare(b.name,"de"));
}
