#!/usr/bin/env node
// Offline renderer. Never contacts a server or modifies an existing installation.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
export function render(bundle, manifest, bindings) {
  const fail=m=>{throw new Error(m)};
  const id=(v,k)=>{if(typeof v!=='string'||!/^[A-Za-z0-9_-]{3,128}$/.test(v))fail('Missing or invalid '+k);return v};
  const cred=k=>{const c=bindings.credentials?.[k];id(c?.id,'credential '+k);if(typeof c?.name!=='string'||!c.name.trim())fail('Missing credential name '+k);return c;};
  for(const k of manifest.requiredCredentials)cred(k);
  const u=new URL(bindings.n8nInternalUrl);
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.search||u.hash||u.pathname!=='/')fail('Invalid internal URL');
  const base=u.origin;
  const mail=Boolean(bindings.approvalRecipient);
  if(mail){if(!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(bindings.approvalRecipient)||bindings.approvalRecipient.length>254)fail('Invalid approval recipient');cred('smtp');}
  const gemini=Boolean(bindings.credentials?.googlePalmApi);if(gemini)cred('googlePalmApi');
  const selected=manifest.workflows.filter(k=>k!=='email-send'||mail);
  const ids=selected.map(k=>id(bindings.workflows?.[k],'workflow '+k));if(new Set(ids).size!==ids.length)fail('Duplicate workflow ids');
  const result={};
  for(const k of selected){
    const w=structuredClone(bundle[k]);if(!w||w.active!==false)fail('Invalid inactive template '+k);
    const remove=name=>{w.nodes=w.nodes.filter(n=>n.name!==name);delete w.connections[name];for(const m of Object.values(w.connections))for(const groups of Object.values(m))for(const arr of groups)for(let i=arr.length-1;i>=0;i--)if(arr[i].node===name)arr.splice(i,1);};
    if(k==='agent-tools'){
      for(const n of manifest.disabledTools)remove(n);
      w.nodes.push({name:'Capability Status',type:'@n8n/n8n-nodes-langchain.toolCode',typeVersion:1.3,position:[0,300],parameters:{description:'Technischer Status; keine fachlichen Werkzeuge freigegeben.',jsCode:"return 'Keine fachlichen Werkzeuge freigegeben.';"}});
      w.connections['Capability Status']={ai_tool:[[{node:'Agent Tools',type:'ai_tool',index:0}]]};
    }
    if(gemini&&['portal-api','personnel-write'].includes(k))for(const n of w.nodes)if(n.parameters?.jsCode)n.parameters.jsCode=n.parameters.jsCode.replace("const supportedProviders=['openai']; // COMMUNITY_PROVIDER_BINDING","const supportedProviders=['openai','google'];");
    if(k==='agent-master-runtime'){
      if(!gemini){const identity=w.nodes.find(n=>n.name==='Resolve Agent Identity');identity.parameters.jsCode=identity.parameters.jsCode.replace("const modelProvider=modelId.startsWith('gemini-')?'google':'openai';","if(modelId.startsWith('gemini-'))throw Error('Gemini nicht konfiguriert.');const modelProvider='openai';");remove('Google Gemini Chat Model');remove('Model Selector');w.connections['OpenAI Chat Model']={ai_languageModel:[[{node:'AI Agent',type:'ai_languageModel',index:0}]]};}
      if(!mail){remove('Send email');const n=w.nodes.find(n=>n.name==='Prepare Agent');n.parameters.jsCode=n.parameters.jsCode.replace(/const mailIdentityConfigured=[^;]*;/,'const mailIdentityConfigured=false;');}
    }
    if(k==='email-send')w.nodes.find(n=>n.name==='Configuration').parameters.assignments.assignments.find(a=>a.name==='approvalRecipient').value=bindings.approvalRecipient;
    const subst=v=>{if(typeof v==='string')return v.replace(/\{\{(WORKFLOW|TABLE|CREDENTIAL|CREDENTIAL_NAME|MCP_URL):([^}]+)\}\}|\{\{N8N_INTERNAL_URL\}\}/g,(m,t,key)=>{if(!t)return base;if(t==='WORKFLOW'){if(!selected.includes(key))fail('Missing workflow dependency '+key);return id(bindings.workflows[key],key);}if(t==='TABLE')return id(bindings.tables?.[key],key);if(t==='CREDENTIAL')return cred(key).id;if(t==='CREDENTIAL_NAME')return cred(key).name;if(t==='MCP_URL'){if(!manifest.mcpPaths[key])fail('Unknown MCP path '+key);return base+'/mcp/'+manifest.mcpPaths[key];}fail('Unknown binding');});if(Array.isArray(v))return v.map(subst);if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([a,x])=>[a,subst(x)]));return v;};
    const rendered=subst(w);const nodeNames=new Set(rendered.nodes.map(n=>n.name));if(nodeNames.size!==rendered.nodes.length)fail('Duplicate nodes '+k);
    for(const [name,m] of Object.entries(rendered.connections)){if(!nodeNames.has(name)||Object.values(m).flat(2).some(l=>!nodeNames.has(l.node)))fail('Invalid graph '+k);}
    for(const n of rendered.nodes)if(n.parameters?.jsCode)new Function(n.parameters.jsCode);
    if(/\{\{(?:WORKFLOW|TABLE|CREDENTIAL|CREDENTIAL_NAME|MCP_URL):|\{\{N8N_INTERNAL_URL\}\}/.test(JSON.stringify(rendered)))fail('Unresolved binding '+k);
    result[k]={...rendered,id:bindings.workflows[k],active:false};
  }
  return result;
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [,,mode,bindingPath,output]=process.argv;
  if(!['--dry-run','--render'].includes(mode)||!bindingPath||(mode==='--render'&&!output))throw Error('Usage: node ops/render-n8n.mjs --dry-run bindings.json | --render bindings.json NEW_DIRECTORY');
  const manifest=read(path.join(ROOT,'n8n/manifest.json')),bundle=Object.fromEntries(manifest.workflows.map(k=>[k,read(path.join(ROOT,'n8n/workflows',k+'.json'))]));
  const rendered=render(bundle,manifest,read(bindingPath));
  if(mode==='--render'){fs.mkdirSync(output,{mode:0o700});for(const [k,w] of Object.entries(rendered))fs.writeFileSync(path.join(output,k+'.json'),JSON.stringify(w,null,2)+'\n',{mode:0o600,flag:'wx'});}
  console.log('Validated '+Object.keys(rendered).length+' inactive workflow templates; no server changes.');
}
