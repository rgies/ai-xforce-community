import {NextRequest,NextResponse} from "next/server";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {readWorkforceConfig} from "@/lib/workforce-config";
import {readCreditEntry,readCreditEstimate,saveCreditBalance} from "@/lib/openai-credit";
import {parseCreditRequest} from "@/lib/openai-credit-policy";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});

/** Eingetragenes OpenAI-Guthaben und Schätzung (nur Administratoren, wie die Schlüsselpflege). */
export async function GET(request:NextRequest){
  const blocked=await guardWorkforceRequest(request,{system:true});if(blocked)return blocked;
  try{
    const config=readWorkforceConfig(),entry=await readCreditEntry();
    return reply({entry:entry&&{balanceUsd:entry.balanceUsd,enteredAt:entry.enteredAt},estimate:entry&&config?await readCreditEstimate(config,entry):null});
  }catch{return reply({error:"Guthaben nicht verfügbar."},502);}
}

export async function PUT(request:NextRequest){
  const blocked=await guardWorkforceRequest(request,{system:true,write:true});if(blocked)return blocked;
  try{
    const raw=await request.text();if(raw.length>200)return reply({error:"Anfrage zu groß."},413);
    let change:ReturnType<typeof parseCreditRequest>=null;
    try{change=parseCreditRequest(JSON.parse(raw));}catch{change=null;}
    if(!change)return reply({error:"Ungültiger Betrag."},400);
    const config=readWorkforceConfig();if(!config)return reply({error:"AI-Workforce nicht verbunden."},503);
    const entry=await saveCreditBalance(config,change.balanceUsd);
    return reply({entry:entry&&{balanceUsd:entry.balanceUsd,enteredAt:entry.enteredAt},estimate:entry?await readCreditEstimate(config,entry):null});
  }catch{return reply({error:"Speichern nicht bestätigt. Bitte Stand prüfen."},502);}
}
