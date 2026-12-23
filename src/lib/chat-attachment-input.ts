import { randomUUID } from "node:crypto";
import { isOfficeChatMime, extractOfficeChatText } from "@/lib/chat-office-extract";
import { MAX_CHAT_TOTAL_BYTES, MAX_CHAT_TEXT_CHARS, chatFileError, chatFileType, type ChatAttachmentInput } from "@/lib/chat-attachment-policy";

export class ChatUploadError extends Error {
  readonly status:number;
  constructor(message:string,status=400){super(message);this.status=status;}
}
export function isMultipartChat(request:Request){
  return (request.headers.get("content-type")??"").toLowerCase().startsWith("multipart/form-data;");
}
let activeUploads=0;
export function acquireChatUpload(){
  if(activeUploads>=3)throw new ChatUploadError("Zu viele gleichzeitige Datei-Uploads. Bitte später erneut versuchen.",429);
  activeUploads++;
  let released=false;
  return ()=>{if(!released){released=true;activeUploads--;}};
}
export async function boundedBody(request:Request,limit:number):Promise<Uint8Array<ArrayBuffer>>{
  if(Number(request.headers.get("content-length")||0)>limit)throw new ChatUploadError("Anfrage zu groß.",413);
  const reader=request.body?.getReader();
  if(!reader)throw new ChatUploadError("Nachricht fehlt.");
  const chunks:Uint8Array[]=[];let size=0;
  try{
    while(true){
      const part=await reader.read();if(part.done)break;
      size+=part.value.byteLength;
      if(size>limit){void reader.cancel().catch(()=>{});throw new ChatUploadError("Anfrage zu groß.",413);}
      chunks.push(part.value);
    }
  }finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  return bytes;
}
/** `originalsOnly`: nur ablegen, kein Text für ein Modell; Textgrenze und Office-Auszug entfallen, die Struktur prüft die Ablage. */
export async function readChatRequest(request:Request,jsonLimit=16_000,originalsOnly=false):Promise<{payload:unknown;attachments:ChatAttachmentInput[]}>{
  if(!isMultipartChat(request))return {payload:JSON.parse(new TextDecoder().decode(await boundedBody(request,jsonLimit))),attachments:[]};
  const bytes=await boundedBody(request,MAX_CHAT_TOTAL_BYTES+128*1024);
  let form:FormData;
  try{form=await new Response(bytes,{headers:{"content-type":request.headers.get("content-type")!}}).formData();}
  catch{throw new ChatUploadError("Ungültiger Datei-Upload.");}
  const payloads=form.getAll("payload"),files=form.getAll("files");
  if(payloads.length!==1||typeof payloads[0]!=="string"||payloads[0].length>16000||
    !files.length||files.some(f=>typeof f==="string")||[...form.keys()].some(k=>k!=="payload"&&k!=="files"))throw new ChatUploadError("Ungültiger Datei-Upload.");
  const selected=files as File[];
  const invalid=chatFileError(selected);if(invalid)throw new ChatUploadError(invalid);
  let textChars=0;const attachments:ChatAttachmentInput[]=[];
  for(const file of selected){
    const data=Buffer.from(await file.arrayBuffer());const mimeType=chatFileType(file.name)!;let text:string|undefined;
    if(mimeType==="application/pdf"){
      if(data.subarray(0,5).toString("ascii")!=="%PDF-")throw new ChatUploadError("Ungültige PDF-Datei.");
    }else if(mimeType==="image/png"){
      if(!data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw new ChatUploadError("Ungültiges PNG-Bild.");
    }else if(mimeType==="image/jpeg"){
      if(!data.subarray(0,3).equals(Buffer.from([255,216,255])))throw new ChatUploadError("Ungültiges JPEG-Bild.");
    }else if(!(originalsOnly&&isOfficeChatMime(mimeType))){
      if(isOfficeChatMime(mimeType)){
        try{text=await extractOfficeChatText(data,mimeType);}catch{throw new ChatUploadError("Office-Datei ist ungültig, zu groß oder enthält keinen auslesbaren Inhalt. Bitte ggf. als PDF oder CSV exportieren.");}
      }else{
        try{text=new TextDecoder("utf-8",{fatal:true}).decode(data);}catch{throw new ChatUploadError("Textdateien müssen UTF-8-kodiert sein.");}
      }
      if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text))throw new ChatUploadError("Ungültige Textdatei.");
      textChars+=text.length;
      if(!originalsOnly&&textChars>MAX_CHAT_TEXT_CHARS)throw new ChatUploadError("Textanhänge dürfen zusammen höchstens 40.000 Zeichen enthalten. Bitte relevante Ausschnitte hochladen.",413);
    }
    attachments.push({id:randomUUID(),name:file.name,mimeType,size:data.length,data,...(text===undefined?{}:{text})});
  }
  return {payload:JSON.parse(payloads[0]),attachments};
}
