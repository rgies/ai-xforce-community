import {parseBrainDialogResponse,type BrainDialogRequest} from "@/lib/brain-dialog";
export async function sendBrainDialogRequest(body:BrainDialogRequest){
 const response=await fetch("/api/workforce/knowledge/dialog",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
 const raw:unknown=await response.json();
 if(!response.ok)throw Error(raw&&typeof raw==="object"&&"error" in raw&&typeof raw.error==="string"?raw.error:"Brain-Aktion nicht bestätigt.");
 const data=parseBrainDialogResponse(raw,body);
 if(!data)throw Error("Ungültige Brain-Antwort.");
 return data;
}
