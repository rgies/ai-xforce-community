import {randomUUID} from "node:crypto";
import {NextRequest,NextResponse} from "next/server";
import {getAuth} from "@/lib/auth";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {readWorkforceConfig,type WorkforceConfig} from "@/lib/workforce-config";
import {ChatUploadError,acquireChatUpload,isMultipartChat,readChatRequest} from "@/lib/chat-attachment-input";
import {isChatImage,MAX_CHAT_TEXT_CHARS,type ChatAttachmentInput} from "@/lib/chat-attachment-policy";
import {extractOfficeChatText,isOfficeChatMime} from "@/lib/chat-office-extract";
import {readTaskFile,removeTaskFiles,storeTaskFile} from "@/lib/smart-file-gateway";
import {AGENT_FILES_BYTES,canAttachFiles,taskFilesMax,validTaskId,type Task} from "@/lib/task-contract";
import {TaskGatewayError} from "@/lib/task-gateway";
import {taskCaller,taskRequest,type TaskCaller} from "@/lib/task-server";
export const dynamic="force-dynamic";
export const runtime="nodejs";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const fail=(e:unknown)=>e instanceof ChatUploadError||e instanceof TaskGatewayError?reply({error:e.message},e.status):reply({error:"Datei-Anfrage nicht bestätigt. Bitte Aufgabe erneut öffnen."},502);
/** Word und Excel liest ein KI-Mitarbeiter als Text; der Auszug liegt neben dem Original. Für Menschen darf er fehlen, für die KI muss er lesbar sein. */
async function officeText(file:ChatAttachmentInput,required:boolean):Promise<ChatAttachmentInput|null>{
 if(!isOfficeChatMime(file.mimeType))return null;
 try{const data=Buffer.from(await extractOfficeChatText(file.data,file.mimeType),"utf8");return data.length?{id:randomUUID(),name:file.name.slice(0,190)+".txt",mimeType:"text/plain",size:data.length,data}:null;}
 catch{if(required)throw new ChatUploadError("„"+file.name+"“ ist ungültig, zu groß oder enthält keinen lesbaren Text. Bitte ggf. als PDF hochladen.");return null;}
}
/** Dateien an Aufgaben für Menschen und KI-Mitarbeiter. Wer die Aufgabe sieht, sieht ihre Dateien; ergänzen dürfen nur Beteiligte (prüft die Tasks API). */
async function open(request:NextRequest):Promise<{config:WorkforceConfig;caller:TaskCaller}|NextResponse>{
 const session=await getAuth().api.getSession({headers:request.headers});if(!session)return reply({error:"Anmeldung erforderlich."},401);
 const config=readWorkforceConfig();if(!config)return reply({error:"AI-Workforce nicht verbunden."},503);
 const caller=await taskCaller(session.user,config);if(!caller.scoped)return reply({error:"Dateien an Aufgaben werden von dieser Workforce noch nicht unterstützt."},409);
 return {config,caller};
}
export async function POST(request:NextRequest){
 const blocked=await guardWorkforceRequest(request,{write:true});if(blocked)return blocked;
 let release=()=>{};
 try{
  if(!isMultipartChat(request))return reply({error:"Ungültiger Datei-Upload."},400);
  const ctx=await open(request);if(ctx instanceof NextResponse)return ctx;const {config,caller}=ctx;
  release=acquireChatUpload();
  const {payload,attachments}=await readChatRequest(request,16_000,true),id=(payload as {id?:unknown})?.id;
  if(!validTaskId(id))return reply({error:"Ungültige Aufgabe."},400);
  let task:Task=await taskRequest(config,caller,{action:"detail",id});
  const agent=task.assigneeType==="agent",max=taskFilesMax(task);
  if(!canAttachFiles(task))return reply({error:agent?"Dateien ergänzen nur Beteiligte und nicht, während der KI-Mitarbeiter arbeitet.":"Dateien ergänzen nur Beteiligte einer Aufgabe."},403);
  if((task.work?.fileCount??0)+attachments.length>max)return reply({error:"Höchstens "+max+" Dateien je Aufgabe"+(agent?" an einen KI-Mitarbeiter":"")+"."},409);
  if(agent){
   if([...task.work?.files??[],...attachments].reduce((n,f)=>n+f.size,0)>AGENT_FILES_BYTES)return reply({error:"Ein KI-Mitarbeiter liest je Aufgabe höchstens 50 MB."},409);
   if(attachments.some(f=>(f.text?.length??0)>MAX_CHAT_TEXT_CHARS))return reply({error:"Ein KI-Mitarbeiter liest höchstens 40.000 Zeichen Text. Bitte den relevanten Ausschnitt hochladen."},413);
  }
  // Erst alles prüfen, dann ablegen: Scheitert ein Auszug, ist noch nichts gespeichert.
  const texts=await Promise.all(attachments.map(a=>officeText(a,agent)));
  for(const [i,attachment] of attachments.entries()){
   const file=await storeTaskFile(config,id,attachment),extract=texts[i],drop=(asset?:string)=>asset?removeTaskFiles(config,id,asset).catch(()=>{}):undefined;let textId:string|undefined;
   try{
    if(extract)textId=(await storeTaskFile(config,id,extract)).id;
    task=await taskRequest(config,caller,{action:"work",id,revision:task.revision,op:"attach",file:{...file,...(textId?{textId}:{})}});
   }catch(e){await drop(file.id);await drop(textId);throw e;}
   // Eine ältere Tasks API merkt sich den Auszug nicht; dann soll er auch nicht liegen bleiben.
   if(textId&&task.work?.files.find(f=>f.id===file.id)?.textId!==textId)await drop(textId);
  }
  return reply({version:1,task});
 }catch(e){return fail(e);}finally{release();}
}
export async function DELETE(request:NextRequest){
 const blocked=await guardWorkforceRequest(request,{write:true});if(blocked)return blocked;
 try{
  const ctx=await open(request);if(ctx instanceof NextResponse)return ctx;const {config,caller}=ctx;
  const id=Number(request.nextUrl.searchParams.get("task")),file=request.nextUrl.searchParams.get("file")??"";
  if(!validTaskId(id)||!file)return reply({error:"Ungültige Datei."},400);
  const before=await taskRequest(config,caller,{action:"detail",id}),task=await taskRequest(config,caller,{action:"work",id,revision:before.revision,op:"detach",item:file});
  // Erst aus der Aufgabe, dann aus der Ablage; bleibt sie dort liegen, ist sie ohne Eintrag nicht mehr erreichbar.
  const textId=before.work?.files.find(f=>f.id===file)?.textId;
  for(const asset of [file,...(textId?[textId]:[])])await removeTaskFiles(config,id,asset).catch(()=>{});
  return reply({version:1,task});
 }catch(e){return fail(e);}
}
export async function GET(request:NextRequest){
 try{
  const ctx=await open(request);if(ctx instanceof NextResponse)return ctx;const {config,caller}=ctx;
  const id=Number(request.nextUrl.searchParams.get("task")),fileId=request.nextUrl.searchParams.get("file")??"";
  if(!validTaskId(id))return reply({error:"Ungültige Datei."},400);
  const task=await taskRequest(config,caller,{action:"detail",id}),file=task.work?.files.find(f=>f.id===fileId);
  if(!file)return reply({error:"Datei nicht gefunden."},404);
  const data=await readTaskFile(config,id,file),encoded=encodeURIComponent(file.name).replace(/['()*]/g,c=>"%"+c.charCodeAt(0).toString(16).toUpperCase());
  const preview=request.nextUrl.searchParams.get("preview")==="1"&&isChatImage(file.mimeType);
  return new NextResponse(new Uint8Array(data),{headers:{"Content-Type":preview?file.mimeType:"application/octet-stream","Content-Length":String(data.length),"Content-Disposition":(preview?"inline":"attachment")+"; filename*=UTF-8''"+encoded,"Content-Security-Policy":"default-src 'none'; sandbox","X-Content-Type-Options":"nosniff","Cache-Control":"private, no-store"}});
 }catch(e){return fail(e);}
}
