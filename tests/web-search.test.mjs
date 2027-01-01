import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (file) => JSON.parse(readFileSync(new URL("../" + file, import.meta.url), "utf8"));
const wf = read("n8n/workflows/web-search.json");
const reg = read("n8n/workflows/agent-tools.json");
const config = Object.fromEntries(wf.nodes.find(n=>n.name==="Configuration").parameters.assignments.assignments.map(x=>[x.name,x.value]));
const run = (name, json) => new Function("$input","$",wf.nodes.find(n=>n.name===name).parameters.jsCode)({first:()=>({json})},()=>({first:()=>({json:config})}))[0].json;
test("Web_Search uses existing OpenAI credential and only workflows of the same owner (Autonomy Gate, plugins) can call it",()=>{
 const http=wf.nodes.find(n=>n.name==="OpenAI Responses API");
 assert.equal(http.credentials.openAiApi.id,"{{CREDENTIAL:OpenAI}}");
 assert.equal(http.parameters.url,"https://api.openai.com/v1/responses");
 assert.equal(wf.settings.callerPolicy,"workflowsFromSameOwner");
 assert.equal(wf.settings.callerIds,undefined);
 const mapping=reg.nodes.find(n=>n.name==="Web_Search").parameters.workflowInputs.value;
 assert.equal(mapping.tool,"Web_Search");
 assert.equal(mapping.target,"{{WORKFLOW:Web Search}}");
 assert.equal(mapping.effect,"read");
 assert.equal(reg.connections.Web_Search.ai_tool[0][0].node,"Agent Tools");
});
test("request has bounded search, date guidance, domain filtering and no stored response",()=>{
 const {request}=run("Prepare Request",{...config,query:"Current OpenAI release notes",time_range:"week",include_domains:"openai.com, developers.openai.com"});
 assert.equal(request.model,config.researchModel);
 assert.equal(request.store,false);
 assert.equal(request.tool_choice,"required");
 assert.equal(request.max_tool_calls,config.maxToolCalls);
 assert.equal(request.max_output_tokens,config.maxOutputTokens);
 assert.deepEqual(request.tools[0].filters.allowed_domains,["openai.com","developers.openai.com"]);
 assert.match(request.input,/7 Tage/);
 for(const args of [{query:""},{query:"a",include_domains:"https://example.com"},{query:"a",include_domains:"example.com",exclude_domains:"other.com"},{query:"a",max_results:99},{query:"a",time_range:"decade"}])
   assert.throws(()=>run("Prepare Request",{...config,...args}));
});
test("source attribution is deduplicated and incomplete search does not masquerade as success",()=>{
 const result={id:"resp_fixture",status:"completed",model:"gpt-6-luna",service_tier:"default",tool_usage:{web_search:{num_requests:1}},output:[{type:"web_search_call",status:"completed",action:{sources:[{url:"https://example.com/a"},{url:"https://example.com/a"}]}},{type:"message",content:[{type:"output_text",text:"Fact",annotations:[{type:"url_citation",url:"https://example.com/a",title:"Source"}]}]}]};
 const f=run("Format Search Results",result);
 assert.equal(f.status,"ok");
 assert.equal(f.sources.length,0);
 assert.equal(f.consulted_source_count,1);
 assert.equal(f.citations.length,1);
 assert.equal(f.search_calls,1);
 assert.equal(f.billing_receipt.response_id,"resp_fixture");
 assert.equal(run("Format Search Results",{...result,tool_usage:null}).search_calls,null);
 assert.equal(run("Format Search Results",{...result,status:"incomplete"}).status,"partial");
 assert.equal(run("Format Search Results",{status:"completed",output:[]}).status,"unverified");
});
