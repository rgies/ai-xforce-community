import {NextRequest,NextResponse} from "next/server";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {readWorkforceConfig} from "@/lib/workforce-config";
import {parseExperimentRequest} from "@/lib/learning-experiments";
import {callLearningExperiment} from "@/lib/learning-experiment-gateway";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const json=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(request:NextRequest){
 const blocked=await guardWorkforceRequest(request,{admin:true});if(blocked)return blocked;
 const q=request.nextUrl.searchParams,action=q.get("action");
 if(action!=="summary"&&action!=="get")return json({error:"Ungültige Leseaktion."},400);
 const parsed=parseExperimentRequest({action,payload:{experiment_id:q.get("experiment_id"),transfer_id:q.get("transfer_id"),proposal_index:Number(q.get("proposal_index"))}});
 if(!parsed)return json({error:"Ungültige Referenz."},400);
 try{const c=readWorkforceConfig();if(!c)return json({error:"AI-Workforce nicht verbunden."},409);return json(await callLearningExperiment(c,parsed));}
 catch{return json({error:"Experiment-Schnittstelle derzeit nicht verfügbar."},502);}
}
export async function POST(request:NextRequest){
 const blocked=await guardWorkforceRequest(request,{admin:true,write:true});if(blocked)return blocked;
 try{
  if(Number(request.headers.get("content-length")||0)>10000)return json({error:"Anfrage zu groß."},413);
  const raw=await request.text();if(raw.length>10000)return json({error:"Anfrage zu groß."},413);
  const parsed=parseExperimentRequest(JSON.parse(raw));
  if(!parsed||!["plan","evaluate"].includes(parsed.action))return json({error:"Freigegebener, vollständiger Messplan bzw. Messbeleg erforderlich."},400);
  const c=readWorkforceConfig();if(!c)return json({error:"AI-Workforce nicht verbunden."},409);
  return json(await callLearningExperiment(c,parsed));
 }catch(e){if(e instanceof SyntaxError)return json({error:"Ungültige Anfrage."},400);return json({error:"Experimentaktion nicht bestätigt. Bitte Status und Aufgabenbezug prüfen; nicht blind erneut senden."},502);}
}
