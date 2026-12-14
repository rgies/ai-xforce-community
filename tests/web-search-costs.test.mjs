import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const wf = slug => JSON.parse(readFileSync(new URL("../n8n/workflows/"+slug+".json",import.meta.url),"utf8"));
const code = (slug, name) => wf(slug).nodes.find(n=>n.name===name).parameters.jsCode;
const config=Object.fromEntries(wf("web-search").nodes.find(n=>n.name==="Configuration").parameters.assignments.assignments.map(x=>[x.name,x.value]));
const provider = {id:"resp_neutral_fixture",object:"response",status:"completed",model:"gpt-6-luna",service_tier:"default",tools:[{type:"web_search"}],tool_usage:{web_search:{num_requests:2}},usage:{input_tokens:1000,output_tokens:100,total_tokens:1100,input_tokens_details:{cached_tokens:100,cache_write_tokens:100,cache_write_tokens_details:{ttl_30m_tokens:100,ttl_12h_tokens:0}},output_tokens_details:{reasoning_tokens:20}},output:[{type:"web_search_call",status:"completed",action:{sources:[{url:"https://example.com/a?utm_source=openai"},{url:"https://example.com/a"},{url:"https://example.org/b"}]}},{type:"web_search_call",status:"completed"},{type:"web_search_call",status:"searching"},{type:"message",content:[{type:"output_text",text:"Beleg",annotations:[{type:"url_citation",url:"https://example.com/a"}]}]}]};
const format = raw => new Function("$input","$",code("web-search","Format Search Results"))({first:()=>({json:raw})},()=>({first:()=>({json:{...config,max_results:1}})}))[0].json;
const result=format(provider);
test("Web_Search uses Luna and limits regular research, preserves citations and returns billed requests",()=>{
 const req=new Function("$input",code("web-search","Prepare Request"))({first:()=>({json:{...config,query:"Öffentliche Recherche",max_results:1}})})[0].json.request;
 assert.equal(req.model,"gpt-6-luna");assert.equal(req.max_tool_calls,3);
 assert.equal(result.search_calls,2);assert.equal(result.search_actions,3);assert.equal(result.citations.length,1);assert.equal(result.sources.length,1);
 assert.equal(result.billing_receipt.response_id,provider.id);
 assert.equal(format({...provider,tool_usage:null}).search_calls,null);
});
const prices={modelPricing:{"gpt-6-luna":{short:{input:.1,cached:.01,cacheWrite:.125,output:.5},threshold:272000}},pricingMeta:{usdToEurRate:1,webSearchUsdPerRequest:.01}};
const makeMaster=(v,repeat=false)=>{const run={data:{ai_tool:[[{json:{response:[{type:"text",text:JSON.stringify([v])}]}}]]}};return {id:"1",workflowId:"master",status:"success",workflowData:{nodes:[{name:"Tools",type:"@n8n/n8n-nodes-langchain.mcpClientTool"}]},data:{resultData:{runData:{Tools:repeat?[run,run]:[run]}}}}};
const child={id:"2",workflowId:"web",status:"success",workflowData:{nodes:[{name:"OpenAI Responses API",type:"n8n-nodes-base.httpRequest",parameters:{url:"https://api.openai.com/v1/responses"}}]},data:{resultData:{runData:{"OpenAI Responses API":[{data:{main:[[{json:provider}]]}}]}}}};
function trace(exec){const d={"Resolve Model Prices":prices,"Validate Trace Request":{executionId:exec.id,previewChars:200,includePayloads:false,nodeName:""},"Read Execution Trace":exec,"Read Agent Log":{}};return new Function("$",code("execution-trace","Analyze Execution Trace"))(name=>({isExecuted:name in d,first:()=>({json:d[name]})}))[0].json.summary;}
function search(exec){const d={"Resolve Model Prices":prices,"Resolve Search Context":{includeMetrics:true,executionId:exec.id,teamWorkflowIds:[],minDurationMs:null,maxDurationMs:null},"Read Execution":exec};return new Function("$",code("execution-search","Normalize Executions"))(name=>({isExecuted:name in d,first:()=>({json:d[name]}),all:()=>[{json:d[name]}]}))[0].json.executions[0];}
for(const [name,fn] of [["trace",trace],["search",search]])test(name+" includes exact receipt and actual fee; handles duplicates and missing receipt",()=>{
 const exact=(800*.1+100*.01+100*.125+100*.5)/1e6+.02;
 for(const exec of [makeMaster(result),makeMaster(result,true),child]){const x=fn(exec);assert.equal(x.webSearch.requests,2);assert.equal(x.costCoverageComplete,true);assert.ok(Math.abs(x.reportedCostUsd-exact)<1e-6);assert.equal(x.tokenUsage.totalTokens,1100);}
 const {billing_receipt,...legacy}=result;const x=fn(makeMaster(legacy));assert.equal(x.reportedCostUsd,null);assert.equal(x.costCoverageComplete,false);
});
