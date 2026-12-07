import {writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
// Adapter contract: updateExisting must preserve ID, enforce expected version,
// and return the new version. Activation is deliberately outside this module.
export async function stageCoreUpdates({plan,client,backupDir,approvedHashes}){
 if(!Array.isArray(plan)||!plan.length||!backupDir)throw Error('Missing plan or backup directory');
 const snapshots=[];
 const seen=new Set();
 for(const p of plan){
  if(p.operation!=='update-existing'||! /^[A-Za-z0-9_-]+$/.test(p.id)||seen.has(p.id))throw Error('Only unique existing targets supported');
  seen.add(p.id);
  if(!Object.hasOwn(approvedHashes??{},p.id)||approvedHashes[p.id]!==hash(p.workflow))throw Error('Plan not approved: '+p.name);
  const current=await client.workflow(p.id);
  if(current.id!==p.id||current.versionId!==p.expectedVersionId||current.active!==p.wasActive||(current.active&&current.activeVersionId!==current.versionId))throw Error('Workflow changed: '+p.name);
  snapshots.push({id:p.id,workflow:current});
 }
 await mkdir(backupDir,{mode:0o700});
 await writeFile(join(backupDir,'workflows.json'),JSON.stringify(snapshots,null,2),{mode:0o600,flag:'wx',flush:true});
 const staged=[];
 try{
  for(const p of plan){
   const current=await client.workflow(p.id);
   if(current.versionId!==p.expectedVersionId||current.active!==p.wasActive)throw Error('Concurrent change: '+p.name);
   const payload={name:current.name,nodes:p.workflow.nodes,connections:p.workflow.connections,settings:{...current.settings,...p.workflow.settings}};
   const updated=await client.updateExisting(p.id,payload,p.expectedVersionId);
   if(updated.id!==p.id||!updated.versionId)throw Error('Unconfirmed update: '+p.name);
   staged.push({id:p.id,versionId:updated.versionId});
   await writeFile(join(backupDir,'staged-'+p.id+'.json'),JSON.stringify(staged.at(-1)),{mode:0o600,flag:'wx',flush:true});
  }
 }catch(error){throw new Error('Staging stopped; inspect live versions and backup before rollback. '+error.message,{cause:error});}
 return staged;
}
export async function rollbackCoreDraft({client,snapshot,expectedVersionId}){
 const w=snapshot.workflow;
 const current=await client.workflow(snapshot.id);
 if(current.id!==snapshot.id||current.versionId!==expectedVersionId||current.activeVersionId!==w.activeVersionId)throw Error('Rollback blocked: version or publication changed');
 return client.updateExisting(snapshot.id,{name:w.name,nodes:w.nodes,connections:w.connections,settings:w.settings},expectedVersionId);
}
