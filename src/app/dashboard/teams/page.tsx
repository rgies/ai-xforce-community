import {getAuth} from "@/lib/auth";
import {headers} from "next/headers";
import {notFound,redirect} from "next/navigation";
import {isAdministrator} from "@/lib/agent-access-policy";
import {dashboardVisualDirectory} from "@/lib/dashboard-portraits";
import {TeamsWorkspace} from "@/components/teams-workspace";
import {readVisibleTeamPeople} from "@/lib/team-people-server";
export const dynamic="force-dynamic";
export default async function TeamsPage({searchParams}:{searchParams:Promise<{view?:string;agent?:string;person?:string}>}){
  const session=await getAuth().api.getSession({headers:await headers()});
  if(!session)redirect("/login");
  const admin=isAdministrator(session.user.role);
  const query=await searchParams;
  const initialView=query.view==="people"?"people":"teams";
  const initialAgent=typeof query.agent==="string"?query.agent:undefined;
  const initialPerson=typeof query.person==="string"&&query.person.length<=200?query.person:undefined;
  if(admin)return <TeamsWorkspace admin={true} agents={[]} teams={[]} status="loading" initialView={initialView} initialAgent={initialAgent} initialPerson={initialPerson}/>;
  const d=await dashboardVisualDirectory(session.user.id,session.user.role);
  if(!admin&&!d.teams?.length)notFound();
  const people=await readVisibleTeamPeople({id:session.user.id,admin:false},(d.teams??[]).map(t=>t.id));
  return <TeamsWorkspace admin={admin} agents={d.agents} teams={d.teams??[]} people={people??[]} status={d.status} initialView={initialView} initialAgent={initialAgent} initialPerson={initialPerson}/>;
}
