import {headers} from "next/headers";
import {notFound,redirect} from "next/navigation";
import {getAuth} from "@/lib/auth";
import {sprintsAvailable} from "@/lib/sprint-server";
import {ORDER_ID} from "@/lib/sprint-policy";
import {SprintDetail} from "@/components/sprint-detail";
export const dynamic="force-dynamic";
export default async function SprintDetailPage({params}:{params:Promise<{orderId:string}>}){
 const {orderId}=await params;
 const session=await getAuth().api.getSession({headers:await headers()});
 if(!session)redirect("/login");
 if(!ORDER_ID.test(orderId)||!(await sprintsAvailable(session.user)))notFound();
 return <SprintDetail key={orderId} orderId={orderId}/>;
}
