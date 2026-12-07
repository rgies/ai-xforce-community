import test from 'node:test';
import assert from 'node:assert/strict';
import {createMaintenanceClient} from '../ops/n8n/core-workflow-maintenance.mjs';
import {stageCoreUpdates} from '../ops/n8n/core-workflow-stage.mjs';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
test('maintenance adapter refuses active targets and stale versions without PUT',async()=>{
 let calls=[];const client=createMaintenanceClient({baseUrl:'https://example.test',apiKey:'test',maintenanceConfirmed:true,fetchImpl:async(url,opts)=>{calls.push(opts.method);return {ok:true,json:async()=>({id:'w1',active:true,versionId:'v1'})}}});
 await assert.rejects(client.updateExisting('w1',{},'v0'),/Version changed/);
 await assert.rejects(client.updateExisting('w1',{},'v1'),/Active workflow/);
 assert.deepEqual(calls,['GET','GET']);
});
test('backup exists before write and identity is preserved',async()=>{
 const root=await mkdtemp(join(tmpdir(),'core-test-'));const backupDir=join(root,'backup');
 try{
 const current={id:'w1',name:'Existing name',active:false,versionId:'v1',nodes:[],connections:{},settings:{}};
 const workflow={name:'Tasks API',active:false,nodes:[{name:'A'}],connections:{},settings:{}};
 const client={workflow:async()=>current,updateExisting:async(id,payload,version)=>{assert.equal(id,'w1');assert.equal(version,'v1');assert.equal(payload.name,current.name);assert.equal(JSON.parse(await readFile(join(backupDir,'workflows.json'),'utf8'))[0].workflow.versionId,'v1');return {...current,versionId:'v2'}}};
 const result=await stageCoreUpdates({client,backupDir,plan:[{operation:'update-existing',id:'w1',name:'Tasks API',expectedVersionId:'v1',wasActive:false,workflow}],approvedHashes:{w1:createHash('sha256').update(JSON.stringify(workflow)).digest('hex')}});
 assert.deepEqual(result,[{id:'w1',versionId:'v2'}]);
 }finally{await rm(root,{recursive:true,force:true})}
});
