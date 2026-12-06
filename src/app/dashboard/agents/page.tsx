import {redirect} from "next/navigation";
export const dynamic="force-dynamic";
export default async function AgentsPage({searchParams}:{searchParams:Promise<{agent?:string}>}){
 const {agent}=await searchParams;
 redirect("/dashboard/teams?view=people"+(typeof agent==="string"?"&agent="+encodeURIComponent(agent):""));
}
