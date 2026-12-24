import { createHash } from "node:crypto";
import type { WorkforceConfig } from "@/lib/workforce-config";
import type { ChatAttachmentInput } from "@/lib/chat-attachment-policy";

type FileScope = { ownerId:string; teamId:string; agentId:string; sessionId:string };
export type SmartFileReference = { assetId:string; sha256:string; expiresAt:string };
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const maxBytes=20*1024*1024;
export function smartFileScope(userId:string,conversationId:string,teamId:string,agentId:string):FileScope{
  // Team chat archives use a distinct hashed session namespace; not a member or execution-plan scope.
  const teamArchive=agentId==="virtual:team";
  return {ownerId:"portal:"+createHash("sha256").update(userId).digest("hex").slice(0,40),
    sessionId:createHash("sha256").update(teamArchive?"team-archive\0"+userId+"\0"+conversationId:userId+"\0"+conversationId).digest("hex").slice(0,40),teamId,agentId:teamArchive?"virtual-team-archive":agentId};
}
const extendedMimes=["text/plain","text/markdown","text/csv","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"];
export function canUseSmartFile(file:Pick<ChatAttachmentInput,"mimeType">,extendedFormats=false){
  return ["application/pdf","image/png","image/jpeg"].includes(file.mimeType)||(extendedFormats&&extendedMimes.includes(file.mimeType));
}
function endpoint(config:WorkforceConfig){
  const url=new URL(config.directoryUrl);
  if(!url.pathname.endsWith("/directory"))throw new Error("Datei-Fassade fehlt.");
  url.pathname=url.pathname.slice(0,-"/directory".length)+"/files-v1";
  return url;
}
async function request(config:WorkforceConfig,body:FormData|string,signal:AbortSignal){
  const response=await fetch(endpoint(config),{method:"POST",headers:{"X-Internal-Token":config.headerToken,
    ...(typeof body==="string"?{"Content-Type":"application/json"}:{})},body,signal,redirect:"error",cache:"no-store"});
  if(!response.ok){await response.body?.cancel();throw new Error("Smart File nicht verfügbar.");}
  return response;
}
export async function readSmartOriginal(config:WorkforceConfig,scope:FileScope,ref:Pick<SmartFileReference,"assetId"|"sha256">,size:number,signal=AbortSignal.timeout(12000)):Promise<Buffer>{
  if(!uuid.test(ref.assetId)||!/^[a-f0-9]{64}$/.test(ref.sha256)||!Number.isSafeInteger(size)||size<1||size>maxBytes)throw new Error("Ungültige Datei-Referenz.");
  const response=await request(config,JSON.stringify({version:1,operation:"resolve",...scope,assetId:ref.assetId}),signal);
  if(response.headers.get("content-type")?.split(";")[0]!=="application/octet-stream"||!response.body){
    await response.body?.cancel();throw new Error("Ungültige Originaldatei.");
  }
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let total=0;
  try{
    while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;
      if(total>size){await reader.cancel();throw new Error("Originaldatei zu groß.");}chunks.push(value);}
  }finally{reader.releaseLock();}
  const data=Buffer.concat(chunks,total);
  if(total!==size||createHash("sha256").update(data).digest("hex")!==ref.sha256)throw new Error("Originaldatei stimmt nicht überein.");
  return data;
}
/** Only verified native files may replace their portal-owned copy. Never retry an agent. */
export async function verifySmartOriginal(config:WorkforceConfig,scope:FileScope,file:ChatAttachmentInput,signal:AbortSignal,extendedFormats=false):Promise<SmartFileReference>{
  if(!canUseSmartFile(file,extendedFormats)||!uuid.test(file.id)||file.size!==file.data.length||file.size<1||file.size>maxBytes)throw new Error("Dateityp nicht unterstützt.");
  const form=new FormData();
  form.set("payload",JSON.stringify({version:1,operation:"register",...scope,requestId:file.id}));
  form.set("data",new Blob([new Uint8Array(file.data)],{type:file.mimeType}),file.name);
  const response=await request(config,form,signal);
  const result=await response.json();
  if(result?.version!==1||result.status!=="ready"||typeof result.assetId!=="string"||!uuid.test(result.assetId)||result.fileName!==file.name||result.mimeType!==file.mimeType||result.sizeBytes!==file.size||typeof result.expiresAt!=="string"||!Number.isFinite(Date.parse(result.expiresAt))||Date.parse(result.expiresAt)<=Date.now())throw new Error("Datei-Registrierung nicht bestätigt.");
  const ref={assetId:result.assetId,sha256:createHash("sha256").update(file.data).digest("hex"),expiresAt:result.expiresAt};
  const verified=await readSmartOriginal(config,scope,ref,file.size,signal);
  if(!verified.equals(file.data))throw new Error("Datei-Übertragung nicht bestätigt.");
  return ref;
}

/** Dateien an Aufgaben: dauerhafter Bereich je Aufgabe. Wer sie sehen darf, prüft vorher die Aufgabe selbst. */
export async function storeTaskFile(config:WorkforceConfig,taskId:number,file:ChatAttachmentInput,signal=AbortSignal.timeout(30000)):Promise<{id:string;name:string;mimeType:string;size:number}>{
  if(!canUseSmartFile(file,true)||!uuid.test(file.id)||file.size!==file.data.length||file.size<1||file.size>maxBytes)throw new Error("Dateityp nicht unterstützt.");
  const form=new FormData();
  form.set("payload",JSON.stringify({version:1,operation:"register",taskId,requestId:file.id}));
  form.set("data",new Blob([new Uint8Array(file.data)],{type:file.mimeType}),file.name);
  const result=await (await request(config,form,signal)).json();
  if(result?.version!==1||result.status!=="ready"||typeof result.assetId!=="string"||!uuid.test(result.assetId)||result.fileName!==file.name||result.mimeType!==file.mimeType||result.sizeBytes!==file.size)throw new Error("Datei-Registrierung nicht bestätigt.");
  return {id:result.assetId,name:file.name,mimeType:file.mimeType,size:file.size};
}
export async function readTaskFile(config:WorkforceConfig,taskId:number,file:{id:string;size:number},signal=AbortSignal.timeout(30000)):Promise<Buffer>{
  if(!uuid.test(file.id))throw new Error("Ungültige Datei-Referenz.");
  const response=await request(config,JSON.stringify({version:1,operation:"resolve",taskId,assetId:file.id}),signal);
  if(response.headers.get("content-type")?.split(";")[0]!=="application/octet-stream"||response.headers.get("x-smart-file-id")!==file.id||Number(response.headers.get("x-smart-file-size"))!==file.size){await response.body?.cancel();throw new Error("Ungültige Originaldatei.");}
  const data=Buffer.from(await response.arrayBuffer());
  if(data.length!==file.size)throw new Error("Originaldatei stimmt nicht überein.");
  return data;
}
/** Ohne Datei-Kennung: alle Dateien einer endgültig gelöschten Aufgabe. */
export async function removeTaskFiles(config:WorkforceConfig,taskId:number,assetId?:string):Promise<void>{
  const result=await (await request(config,JSON.stringify({version:1,operation:"remove",taskId,...(assetId?{assetId}:{})}),AbortSignal.timeout(12000))).json();
  if(result?.version!==1||result.status!=="removed")throw new Error("Datei nicht entfernt.");
}

// Reply references are untrusted candidates, not an authorization or file metadata.
export function smartImageCandidates(reply:string):string[]{
  return [...new Set(Array.from(reply.matchAll(/\basset:([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})(?![a-z0-9_-])/gi),m=>m[1].toLowerCase()))].slice(0,3);
}
// Agent results the portal may attach: name extension and leading bytes must match the declared type.
const resultTypes={"image/png":{ext:/\.png$/i,sig:"89504e470d0a1a0a"},"image/jpeg":{ext:/\.jpe?g$/i,sig:"ffd8ff"},
  "application/pdf":{ext:/\.pdf$/i,sig:"255044462d"},
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":{ext:/\.docx$/i,sig:"504b0304"},
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":{ext:/\.xlsx$/i,sig:"504b0304"}} as const;
type SmartResultMime=keyof typeof resultTypes;
export type SmartImageResult = SmartFileReference & {name:string;mimeType:SmartResultMime;size:number};
export async function verifySmartImageResult(config:WorkforceConfig,scope:FileScope,assetId:string,signal:AbortSignal,maxTotalBytes=maxBytes):Promise<SmartImageResult>{
  if(!uuid.test(assetId))throw new Error("Ungültige Ergebnisreferenz.");
  const response=await request(config,JSON.stringify({version:1,operation:"resolve",...scope,assetId}),signal);
  let name:string;
  try{name=decodeURIComponent(response.headers.get("x-smart-file-name")??"");}catch{await response.body?.cancel();throw new Error("Ungültiger Dateiname.");}
  const mimeType=response.headers.get("x-smart-file-mime"),size=Number(response.headers.get("x-smart-file-size")),expiresAt=response.headers.get("x-smart-file-expires")??"";
  if(response.headers.get("content-type")?.split(";")[0]!=="application/octet-stream"||!response.body||
     response.headers.get("x-smart-file-id")!==assetId||!name||name.length>200||/[\\/\u0000-\u001f\u007f]/.test(name)||
     !mimeType||!Object.hasOwn(resultTypes,mimeType)||!resultTypes[mimeType as SmartResultMime].ext.test(name)||
     !Number.isSafeInteger(size)||size<1||size>Math.min(maxBytes,maxTotalBytes)||
     !Number.isFinite(Date.parse(expiresAt))||Date.parse(expiresAt)<=Date.now()){
    await response.body?.cancel();throw new Error("Keine bestätigte Ergebnisreferenz.");
  }
  const reader=response.body.getReader(),hash=createHash("sha256");let total=0,signature=Buffer.alloc(0);
  try{
    while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;
      if(total>size){await reader.cancel();throw new Error("Originaldatei zu groß.");}
      hash.update(value);if(signature.length<8)signature=Buffer.concat([signature,Buffer.from(value.subarray(0,8-signature.length))]);
    }
  }finally{reader.releaseLock();}
  if(total!==size||!signature.toString("hex").startsWith(resultTypes[mimeType as SmartResultMime].sig))throw new Error("Originaldatei stimmt nicht überein.");
  return {assetId,name,mimeType:mimeType as SmartResultMime,size,sha256:hash.digest("hex"),expiresAt};
}
