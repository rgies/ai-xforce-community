import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,statSync,writeFileSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {build} from "esbuild";
const out=await build({entryPoints:["src/lib/activity-cost-cache.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {createPersistentCostCache,costTtl,COST_CACHE_VERSION}=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
test("derived cost cache persists across restarts, isolates installation and expires unknowns",()=>{
 const dir=mkdtempSync(join(tmpdir(),"activity-cost-"));
 try{
  let now=100;const key="a".repeat(64)+":123",other="b".repeat(64)+":123",missing="a".repeat(64)+":124";
  const c={executionId:"123",costEur:.015,quality:"exact",costPolicyVersion:2,serviceTiers:["fast"],serviceTierQuality:"provider",coverageComplete:true,models:["m"],tokens:100,workflowVersionId:null,sourceChannel:null};
  const first=createPersistentCostCache(dir,()=>now);first.set(key,c,1000);first.set(missing,null,30);
  assert.equal(first.flush(),true);assert.equal(statSync(join(dir,"activity-cost-cache.json")).mode&0o777,0o600);
  const second=createPersistentCostCache(dir,()=>now);
  assert.deepEqual(second.get(key).value,c);assert.equal(second.get(other),undefined);
  second.set(key,{...c,costEur:null,coverageComplete:false});assert.equal(second.get(key).value.costEur,.015);
  now=140;assert.equal(second.get(missing),undefined);assert.equal(second.get(key).value.costEur,.015);
  now=1200;assert.equal(second.get(key),undefined);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("cost TTL follows measurement quality and legacy estimates are capped on reload",()=>{
 const dir=mkdtempSync(join(tmpdir(),"activity-cost-ttl-"));
 try{
 const c={executionId:"123",costEur:.04,costUsd:.05,quality:"exact",costPolicyVersion:2,serviceTiers:["fast"],serviceTierQuality:"provider",coverageComplete:true,models:["m"],tokens:100,workflowVersionId:null,sourceChannel:null};
 const est={...c,quality:"provider_exact_tokens_cache_estimated",coverageComplete:false};
 assert.equal(costTtl(c),45*86400000);assert.equal(costTtl(est),15*60000);assert.equal(costTtl(null),5*60000);
 let now=100;const k="a".repeat(64)+":123";const cache=createPersistentCostCache(dir,()=>now);cache.set(k,est,45*86400000);cache.flush();
 const restored=createPersistentCostCache(dir,()=>now);assert.equal(restored.get(k).expires,now+15*60000);restored.set(k,c);restored.set(k,est);assert.equal(restored.get(k).value.quality,"exact");
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("v1 persisted exact costs are invalidated without backfill; v2 costs survive restart",()=>{
 const dir=mkdtempSync(join(tmpdir(),"activity-cost-version-"));
 try{
 const key="a".repeat(64)+":123",file=join(dir,"activity-cost-cache.json");
 const stale={executionId:"123",costEur:.10,costUsd:.11,quality:"exact",coverageComplete:true,models:["m"],tokens:100,workflowVersionId:null,sourceChannel:null};
 writeFileSync(file,JSON.stringify({version:1,entries:[[key,{value:stale,expires:10000000}]]}));
 const cache=createPersistentCostCache(dir,()=>100);
 assert.equal(cache.get(key),undefined);
 const fresh={...stale,costUsd:.22,costEur:.20,costPolicyVersion:2,serviceTiers:["fast"],serviceTierQuality:"provider"};
 cache.set(key,fresh);assert.equal(cache.flush(),true);
 assert.equal(JSON.parse(readFileSync(file,"utf8")).version,COST_CACHE_VERSION);
 assert.deepEqual(createPersistentCostCache(dir,()=>100).get(key).value,fresh);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
