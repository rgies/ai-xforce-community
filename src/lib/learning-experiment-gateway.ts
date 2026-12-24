import type { WorkforceConfig } from "@/lib/workforce-config";
import { parseExperimentDetail,parseExperimentSummary,parseExperimentReceipt,type ExperimentRequest } from "@/lib/learning-experiments";
export async function callLearningExperiment(config:WorkforceConfig,request:ExperimentRequest){
 const url=new URL(config.directoryUrl);
 if(!url.pathname.endsWith("/directory"))throw Error("Ungültige Verzeichnis-URL.");
 url.pathname=url.pathname.slice(0,-"/directory".length)+"/knowledge-experiments";url.search="";url.hash="";
 const response=await fetch(url,{method:"POST",headers:{"X-Internal-Token":config.headerToken,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(request),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(25000)});
 if(!response.ok)throw Error(response.status===404?"Die Experiment-Schnittstelle ist noch nicht angebunden.":"Experiment nicht bestätigt. Bitte Messplan und Status der Aufgabe prüfen.");
 const raw:unknown=await response.json();
 if(request.action==="summary"){const result=parseExperimentSummary(raw);if(!result)throw Error("Ungültige Kennzahlen.");return result;}
 if(request.action==="evaluate"){const result=parseExperimentReceipt(raw,request.payload.experiment_id);if(!result)throw Error("Evaluation nicht bestätigt.");return result;}
 const detail=parseExperimentDetail(raw);
 if(!detail)throw Error("Ungültige Experimentdaten.");
 if(request.action==="plan"&&!detail.found)throw Error("Messplan nicht bestätigt.");
 if(detail.found){
  const p=request.payload;
  if("experiment_id" in p?detail.experiment_id!==p.experiment_id:detail.experiment.transfer_id!==p.transfer_id||detail.experiment.proposal_index!==p.proposal_index)throw Error("Experimentbezug stimmt nicht überein.");
 }
 return detail;
}
