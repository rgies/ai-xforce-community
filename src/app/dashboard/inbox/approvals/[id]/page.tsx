import {notFound} from "next/navigation";
import {ApprovalDetail} from "@/components/inbox";
import {APPROVAL_ID} from "@/lib/approval-policy";
export const dynamic="force-dynamic";
// Sichtbarkeit und Entscheidungsrecht prüft die Approvals API für den angemeldeten Benutzer.
export default async function ApprovalPage({params}:{params:Promise<{id:string}>}){
 const {id}=await params;
 if(!APPROVAL_ID.test(id))notFound();
 return <ApprovalDetail id={Number(id)}/>;
}
