import {headers} from "next/headers";
import {notFound,redirect} from "next/navigation";
import {getAuth} from "@/lib/auth";
import {sprintsAvailable} from "@/lib/sprint-server";
import {SprintList} from "@/components/sprint-list";
export const dynamic="force-dynamic";
// Team-Sprints erscheinen nur, wenn die Workforce die Order-API anbietet; Rechte prüft die Fassade.
export default async function SprintsPage({searchParams}:{searchParams:Promise<{filter?:string|string[]}>}){
 const session=await getAuth().api.getSession({headers:await headers()});
 if(!session)redirect("/login");
 if(!(await sprintsAvailable(session.user)))notFound();
 const filter=(await searchParams).filter;
 return <SprintList initialFilter={typeof filter==="string"?filter:undefined}/>;
}
