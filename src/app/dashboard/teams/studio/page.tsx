import {getAuth} from "@/lib/auth";
import {headers} from "next/headers";
import {notFound,redirect} from "next/navigation";
import {isAdministrator} from "@/lib/agent-access-policy";
export const dynamic="force-dynamic";
export default async function TeamsPage(){
  const session=await getAuth().api.getSession({headers:await headers()});
  if(!session)redirect("/login");
  if(!isAdministrator(session.user.role))notFound();
  redirect("/dashboard/teams");
}
