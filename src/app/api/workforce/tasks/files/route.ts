import {NextRequest,NextResponse} from "next/server";
import {getAuth} from "@/lib/auth";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {readWorkforceConfig,type WorkforceConfig} from "@/lib/workforce-config";
import {ChatUploadError,acquireChatUpload,isMultipartChat,readChatRequest} from "@/lib/chat-attachment-input";
import {isChatImage} from "@/lib/chat-attachment-policy";
import {readTaskFile,removeTaskFiles,storeTaskFile} from "@/lib/smart-file-gateway";
import {TASK_FILES_MAX,validTaskId,type Task} from "@/lib/task-contract";
import {TaskGatewayError} from "@/lib/task-gateway";
import {taskCaller,taskRequest,type TaskCaller} from "@/lib/task-server";
export const dynamic="force-dynamic";
export const runtime="nodejs";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const fail=(e:unknown)=>e instanceof ChatUploadError||e instanceof TaskGatewayError?reply({error:e.message},e.status):reply({error:"Datei-Anfrage nicht bestätigt. Bitte Aufgabe erneut öffnen."},502);
/** Dateien an Aufgaben für Menschen. Wer die Aufgabe sieht, sieht ihre Dateien; ergänzen dürfen nur Beteiligte (prüft die Tasks API). */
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
  if(task.assigneeType!=="human"||!(task.canWork||task.reviewing))return reply({error:"Dateien ergänzen nur Beteiligte einer Aufgabe."},403);
  if((task.work?.fileCount??0)+attachments.length>TASK_FILES_MAX)return reply({error:"Höchstens "+TASK_FILES_MAX+" Dateien je Aufgabe."},409);
  for(const attachment of attachments){
   const file=await storeTaskFile(config,id,attachment);
   try{task=await taskRequest(config,caller,{action:"work",id,revision:task.revision,op:"attach",file});}
   catch(e){await removeTaskFiles(config,id,file.id).catch(()=>{});throw e;}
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
  await removeTaskFiles(config,id,file).catch(()=>{});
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
