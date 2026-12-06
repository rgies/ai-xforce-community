import assert from 'node:assert/strict';
import {provision} from './provision-community.mjs';
import fs from 'node:fs';
const read=p=>JSON.parse(fs.readFileSync(new URL('../n8n/'+p,import.meta.url)));
const manifest=read('manifest.json'),schema=read('schema/data-tables.json'),seeds=read('schema/bootstrap.json');
const bundle=Object.fromEntries(manifest.workflows.map(k=>[k,read('workflows/'+k+'.json')]));
const config={credentials:Object.fromEntries(manifest.requiredCredentials.map(k=>[k,{id:'cred-'+k,name:k}]))};
let posts=0;const db={};let count=0;
const api=async(method,url,body)=>{if(method==='GET'&&url.includes('?'))return {data:[]};if(method==='POST'){posts++;const id='id-'+(++count);db[id]={...body,id,active:false};return db[id]}const id=url.split('/').pop();if(method==='PUT')db[id]={...body,id,active:false};return db[id]};
const args={manifest,schema,seeds,bundle,config,api};
assert.equal((await provision(args)).workflows,20);assert.equal(posts,0);
await assert.rejects(provision({...args,api:async()=>({data:[{}]})}),/not demonstrably empty/);
const result=await provision({...args,apply:true});assert.equal(result.tables,8);assert.equal(result.workflows,20);assert.equal(posts,31);
console.log('Provisioning mock tests passed');

 // Execute the actual workflow Code nodes with synthetic n8n input.
const settings={id:1,defaultModelId:'gpt-6.2-sol',allowedModelIds:'["gpt-6.2-sol","gpt-6.2-luna"]',modelDescriptions:'{}'};
const expected={defaultModelId:settings.defaultModelId,allowedModelIds:JSON.parse(settings.allowedModelIds),modelDescriptions:{}};
const run=(workflow,node,rows,body,query={})=>{
 const code=bundle[workflow].nodes.find(n=>n.name===node).parameters.jsCode;
 return new Function('$','$input',code)(name=>({all:()=> (name.includes('Model')?[settings]:rows).map(json=>({json})),first:()=>({json:{body,query}})}),{all:()=>[{json:settings}]})[0].json;
};
const catalog=run('portal-api','Format Personnel',[],{}, {view:'model-settings-v2'});
assert.equal(catalog.status,200);
assert.deepEqual(catalog.body.supportedProviders,['openai']);
const plan=(rows,changes,prior=expected)=>run('personnel-write','Plan Model Catalog',rows,{action:'publishModelSettingsV2',expected:prior,changes});
assert.equal(plan([],{...expected,modelDescriptions:{'gpt-6.2-sol':'Standard'}}).write,true);
assert.equal(plan([{id:2,workflowId:'runtime-1',modelId:'gpt-6.2-luna'}],{...expected,allowedModelIds:['gpt-6.2-sol']}).write,false);
assert.equal(plan([],{...expected,allowedModelIds:['gpt-6.2-sol','gemini-test']}).write,false);
assert.equal(plan([],expected,{...expected,defaultModelId:'gpt-6.2-luna'}).status,409);
assert.equal(bundle['personnel-write'].connections['Lock Acquired'].main[0][0].node,'Read Personnel For Change');
assert.equal(bundle['personnel-write'].connections['Capture Result'].main[0][0].node,'Release Lock');
console.log('Model catalog contract checks passed');
