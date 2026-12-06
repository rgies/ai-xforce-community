import { NextRequest, NextResponse } from "next/server";
import { chatError, chatUser, validChatUuid } from "@/lib/chat-auth";
import { readChatAttachment } from "@/lib/chat-store";
import { isChatImage } from "@/lib/chat-attachment-policy";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { smartFileScope, readSmartOriginal } from "@/lib/smart-file-gateway";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(request:NextRequest,context:{params:Promise<{id:string}>}){
  const userId=await chatUser(request);
  if(userId instanceof NextResponse)return userId;
  const {id}=await context.params;
  if(!validChatUuid(id))return NextResponse.json({error:"Datei nicht gefunden."},{status:404});
  try{
    const file=await readChatAttachment(userId,id);
    if(!file)return NextResponse.json({error:"Datei nicht gefunden."},{status:404});
    let data=file.data;
    if(data===null){
      const config=readWorkforceConfig();
      if(!config||!file.smartAssetId||!file.smartSha256)return NextResponse.json({error:"Datei momentan nicht verfügbar."},{status:503});
      try{
        data=await readSmartOriginal(config,smartFileScope(userId,file.conversationId,file.teamId,file.agentId),{assetId:file.smartAssetId,sha256:file.smartSha256},file.size);
      }catch{return NextResponse.json({error:"Temporäre Datei nicht verfügbar oder Aufbewahrungsfrist abgelaufen."},{status:503,headers:{"Cache-Control":"no-store"}});}
    }
    const encoded=encodeURIComponent(file.name).replace(/['()*]/g,c=>"%"+c.charCodeAt(0).toString(16).toUpperCase());
    const preview=request.nextUrl.searchParams.get("preview")==="1"&&isChatImage(file.mimeType);
    return new NextResponse(new Uint8Array(data),{headers:{
      "Content-Type":preview?file.mimeType:"application/octet-stream","Content-Length":String(file.size),
      "Content-Disposition":(preview?"inline":"attachment")+"; filename*=UTF-8''"+encoded,
      "Content-Security-Policy":"default-src 'none'; sandbox",
      "X-Content-Type-Options":"nosniff","Cache-Control":"private, no-store",
    }});
  }catch{return chatError();}
}
