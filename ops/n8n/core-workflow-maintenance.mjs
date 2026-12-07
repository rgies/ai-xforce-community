import {createReadOnlyN8nClient} from './core-workflow-preview.mjs';
// The public API has no verified compare-and-swap contract.
// Only use during an operator-enforced exclusive maintenance window.
export function createMaintenanceClient({baseUrl,apiKey,maintenanceConfirmed=false,fetchImpl=fetch}){
 if(maintenanceConfirmed!==true)throw Error('Exclusive maintenance window required');
 const read=createReadOnlyN8nClient({baseUrl,apiKey,fetchImpl});
 const root=new URL(baseUrl).href.replace(/\/$/,'')+'/api/v1/';
 return {...read,async updateExisting(id,payload,expectedVersionId){
  const before=await read.workflow(id);
  if(before.versionId!==expectedVersionId)throw Error('Version changed before update');
  if(before.active)throw Error('Active workflow update blocked until publication semantics are verified');
  const response=await fetchImpl(root+'workflows/'+encodeURIComponent(id),{method:'PUT',headers:{'X-N8N-API-KEY':apiKey,'Content-Type':'application/json'},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw Error('Update not confirmed: '+response.status);
  const after=await read.workflow(id);
  if(after.active||after.versionId===expectedVersionId||!after.versionId)throw Error('Unexpected update state; inspect manually');
  return after;
 }};
}
