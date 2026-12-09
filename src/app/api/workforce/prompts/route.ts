import { NextRequest, NextResponse } from "next/server";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { getAuth } from "@/lib/auth";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { loadPrompt, editPrompt } from "@/lib/prompt-store";
import { PromptGatewayError } from "@/lib/prompt-gateway";
import { validContent, isPromptKey } from "@/lib/prompt-model";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const json=(data:object,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
function failure(e:unknown){return e instanceof PromptGatewayError?json({error:e.message},e.status):json({error:"Prompt-Management nicht verfügbar. Bitte neu laden."},502);}
export async function GET(request:NextRequest){
  const blocked=await guardWorkforceRequest(request,{admin:true,system:true}); if(blocked)return blocked;
  try{const config=readWorkforceConfig();if(!config)return json({error:"Bitte zuerst AI-Workforce verbinden."},409);
    const promptKey=request.nextUrl.searchParams.get("promptKey")??"master";
    if(!isPromptKey(promptKey))return json({error:"Unbekannter Prompt."},400);
    return json(await loadPrompt(config,promptKey));
  }catch(e){return failure(e);}
}
export async function POST(request:NextRequest){
  const blocked=await guardWorkforceRequest(request,{admin:true,system:true,write:true});if(blocked)return blocked;
  try{
    if(Number(request.headers.get("content-length")||0)>650000)return json({error:"Anfrage zu groß."},413);
    const raw=await request.text();if(raw.length>650000)return json({error:"Anfrage zu groß."},413);
    const b=JSON.parse(raw);
    const promptKey=b?.promptKey??"master";
    if(!isPromptKey(promptKey))return json({error:"Unbekannter Prompt."},400);
    if(!b||!["draft","publish"].includes(b.action)||typeof b.scope!=="string"||! /^[a-f0-9]{64}$/.test(b.scope)||typeof b.revision!=="string"||! /^[a-f0-9]{64}$/.test(b.revision)||!validContent(b.content)||typeof b.note!=="string"||b.note.length>1000||(b.action==="publish"&&!b.note.trim()))return json({error:"Ungültiger Prompt oder fehlende Änderungsbeschreibung."},400);
    const session=await getAuth().api.getSession({headers:request.headers});
    if(!session||!String(session.user.role??"user").split(",").includes("admin"))return json({error:"Administratorrechte erforderlich."},403);
    const config=readWorkforceConfig();if(!config)return json({error:"Bitte zuerst AI-Workforce verbinden."},409);
    return json(await editPrompt(config,{action:b.action,scope:b.scope,revision:b.revision,content:b.content,note:b.note.trim(),actor:session.user.email||session.user.id,promptKey}));
  }catch(e){if(e instanceof SyntaxError)return json({error:"Ungültige Anfrage."},400);return failure(e);}
}
