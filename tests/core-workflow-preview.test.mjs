import test from 'node:test';
import assert from 'node:assert/strict';
import {createReadOnlyN8nClient,previewCoreUpdate} from '../ops/n8n/core-workflow-preview.mjs';
test('inventory pagination and preview use GET only',async()=>{
 const calls=[];const row={id:'w1',name:'Tasks API',active:true,versionId:'v1',activeVersionId:'v1'};
 const client=createReadOnlyN8nClient({baseUrl:'https://example.test',apiKey:'test-key',fetchImpl:async(url,opts)=>{
 calls.push({url,method:opts.method,redirect:opts.redirect});return {ok:true,json:async()=>url.endsWith('/w1')?row:url.includes('cursor=')?{data:[row]}:{data:[],nextCursor:'page2'}};
 }});
 const result=await previewCoreUpdate({client,templates:[{name:'Tasks API',active:false,nodes:[{name:'A'}],connections:{}}],bindings:{WORKFLOW:{'Tasks API':'w1'}}});
 assert.equal(result[0].id,'w1');assert.equal(result[0].expectedVersionId,'v1');assert.match(result[0].templateHash,/^[a-f0-9]{64}$/);assert.equal(calls.length,3);assert.ok(calls.every(c=>c.method==='GET'&&c.redirect==='error'));
});
test('rejects repeated cursor and failed HTTP response',async()=>{
 const make=fetchImpl=>createReadOnlyN8nClient({baseUrl:'https://example.test',apiKey:'test',fetchImpl});
 await assert.rejects(make(async()=>({ok:true,json:async()=>({data:[],nextCursor:'same'})})).inventory(),/pagination/);
 await assert.rejects(make(async()=>({ok:false,status:403})).inventory(),/403/);
});
