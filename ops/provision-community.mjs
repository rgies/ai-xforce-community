#!/usr/bin/env node
// First installation only. No deletion, remote destination or existing workflow update.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {render} from './render-n8n.mjs';
import {credentialPlan,checkCredentialSchemas,createCredentials} from './community-credentials.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const fail=m=>{throw Error(m)};
export async function provision({manifest,bundle,schema,seeds,config,api,record=()=>{},apply=false}){
  const selected=manifest.workflows.filter(k=>k!=='email-send'||config.approvalRecipient);
  const bindings={...config,n8nInternalUrl:'http://n8n:5678',workflows:{},tables:{}};
  for(const [i,k] of selected.entries())bindings.workflows[k]='preview-wf-'+i;
  for(const [i,t] of schema.tables.entries())bindings.tables[t.name]='preview-table-'+i;
  render(bundle,manifest,bindings);
  for(const endpoint of ['/workflows','/data-tables']){
    const list=await api('GET',endpoint+'?limit=100');
    if(!Array.isArray(list.data)||list.data.length||list.nextCursor)fail('Instance is not demonstrably empty: '+endpoint);
  }
  if(!apply)return {workflows:selected.length,tables:schema.tables.length};
  const getId=r=>{if(typeof r?.id!=='string'||!/^[A-Za-z0-9_-]{3,128}$/.test(r.id))fail('Invalid API resource id');return r.id};
  const ids=new Set();
  const unique=r=>{const id=getId(r);if(ids.has(id))fail('Duplicate resource id');ids.add(id);return id};
  for(const t of schema.tables){
    const id=unique(await api('POST','/data-tables',t));
    bindings.tables[t.name]=id;record('table',t.name,id);
    const rows=seeds.tables[t.name]||[];
    if(rows.length)await api('POST','/data-tables/'+id+'/rows',{data:rows,returnType:'all'});
  }
  for(const k of selected){
    const id=unique(await api('POST','/workflows',{name:bundle[k].name,nodes:[],connections:{},settings:{}}));
    bindings.workflows[k]=id;record('workflow',k,id);
  }
  const rendered=render(bundle,manifest,bindings);
  for(const [k,w] of Object.entries(rendered)){
    const id=bindings.workflows[k];
    await api('PUT','/workflows/'+id,{name:w.name,nodes:w.nodes,connections:w.connections,settings:w.settings||{}});
    const actual=await api('GET','/workflows/'+id);
    if(actual.id!==id||actual.active!==false||actual.nodes?.length!==w.nodes.length)fail('Workflow readback failed: '+k);
    record('verified',k,id);
  }
  return {workflows:selected.length,tables:schema.tables.length};
}
export async function publishWorkflows({api,workflows,record=()=>{}}){
  const pending=new Map(Object.entries(workflows));
  const errors=new Map();
  while(pending.size){
    let progress=false;
    for(const [name,id] of pending){
      const current=await api('GET','/workflows/'+id);
      if(current.id!==id)fail('Workflow identity mismatch: '+name);
      if(current.active!==true){
        try{
          await api('POST','/workflows/'+id+'/activate');
        }catch(e){
          if(![400,409].includes(e.status))throw e;
          errors.set(name,e.message);continue;
        }
      }
      const verified=await api('GET','/workflows/'+id);
      if(verified.id!==id||verified.active!==true)fail('Publication readback failed: '+name);
      record('published',name,id);
      pending.delete(name);errors.delete(name);progress=true;
    }
    if(!progress)fail('Publication blocked: '+[...pending.keys()].map(k=>k+': '+errors.get(k)).join('; '));
  }
  return Object.keys(workflows).length;
}
async function main(){
  const [project,configFile,mode]=process.argv.slice(2);
  if(!/^xforce-[a-z0-9][a-z0-9-]{0,40}$/.test(project||'')||!configFile||!['--check','--apply','--auto-check','--auto-apply'].includes(mode))fail('Usage: node ops/provision-community.mjs PROJECT bindings.json --check|--apply|--auto-check|--auto-apply');
  const envFile=path.join(root,'community-'+project+'.env');
  if(fs.statSync(envFile).mode&0o077)fail('Installation config must be private');
  const env=fs.readFileSync(envFile,'utf8');
  const value=k=>env.match(new RegExp('^'+k+'=([^\\r\\n]+)$','m'))?.[1];
  const port=value('N8N_HOST_PORT');
  if(value('XFORCE_PROJECT')!==project||!/^\d{4,5}$/.test(port||'')||Number(port)<1024||Number(port)>65535)fail('Invalid installation marker');
  if(process.env.XFORCE_HOST_VERIFIED_PORT){
    if(process.env.XFORCE_HOST_VERIFIED_PORT!==port)fail('Host-verified port mismatch');
  }else{
    const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8'}).trim();
    const containers=docker('ps','-q','--filter','label=com.docker.compose.project='+project,'--filter','label=com.docker.compose.service=n8n').split(/\s+/).filter(Boolean);
    if(containers.length!==1)fail('Dedicated running n8n container required');
    const c=JSON.parse(docker('inspect',containers[0]))[0];
    const p=c.NetworkSettings.Ports['5678/tcp'];
    if(p?.length!==1||p[0].HostIp!=='127.0.0.1'||p[0].HostPort!==port||!c.Config.Env.includes('DB_POSTGRESDB_USER=xforce_n8n')||!c.Config.Env.includes('DB_POSTGRESDB_DATABASE=n8n'))fail('Container isolation check failed');
  }
  const key=process.env.N8N_API_KEY;if(!key)fail('Set local N8N_API_KEY');
  const api=async(method,endpoint,body)=>{
    const r=await fetch('http://127.0.0.1:'+port+'/api/v1'+endpoint,{method,redirect:'error',headers:{'X-N8N-API-KEY':key,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
    if(!r.ok){const e=new Error(method+' '+endpoint+' HTTP '+r.status);e.status=r.status;throw e;}
    return r.json();
  };
  const manifest=read(path.join(root,'n8n/manifest.json'));
  const bundle=Object.fromEntries(manifest.workflows.map(k=>[k,read(path.join(root,'n8n/workflows',k+'.json'))]));
  const auto=mode.startsWith('--auto-');
  const apply=mode.endsWith('apply');
  const mail=process.env.XFORCE_APPROVAL_RECIPIENT;
  let plan;
  if(auto){
    if(fs.existsSync(path.join(root,'community-'+project+'.provision.jsonl'))||fs.existsSync(path.join(root,'community-'+project+'.portal-token')))fail('Previous provisioning attempt exists; inspect before retrying');
    if(fs.existsSync(configFile))fail('Bindings output already exists');
    plan=credentialPlan({dbPassword:value('N8N_DB_PASSWORD'),openAI:process.env.XFORCE_OPENAI_API_KEY,gemini:process.env.XFORCE_GEMINI_API_KEY,smtp:mail?{host:process.env.XFORCE_SMTP_HOST,user:process.env.XFORCE_SMTP_USER,password:process.env.XFORCE_SMTP_PASSWORD,port:Number(process.env.XFORCE_SMTP_PORT||587)}:undefined});
    await checkCredentialSchemas(api,plan.list);
  }
  const config=auto?{credentials:Object.fromEntries(plan.list.map(x=>[x.key,{id:'preview-'+x.key,name:x.name}])),...(mail?{approvalRecipient:mail}:{})}:read(configFile);
  const args={manifest,bundle,config,api,schema:read(path.join(root,'n8n/schema/data-tables.json')),seeds:read(path.join(root,'n8n/schema/bootstrap.json'))};
  console.log('Preflight passed:',await provision(args));
  if(!apply)return;
  const receipt=path.join(root,'community-'+project+'.provision.jsonl');
  const fd=fs.openSync(receipt,'wx',0o600);
  try{
    const record=(kind,name,id)=>{fs.writeSync(fd,JSON.stringify({kind,name,id})+'\n');fs.fsyncSync(fd)};
    record('started',project,'');
    if(auto){
      const secretFile=path.join(root,'community-'+project+'.portal-token');
      fs.writeFileSync(secretFile,plan.portalToken+'\n',{mode:0o600,flag:'wx'});
      config.credentials=await createCredentials(api,plan.list,record);
      fs.writeFileSync(configFile,JSON.stringify(config,null,2)+'\n',{mode:0o600,flag:'wx'});
    }
    const workflows={};
    const result=await provision({...args,apply:true,record:(kind,name,id)=>{record(kind,name,id);if(kind==='verified')workflows[name]=id;}});
    record('imported',project,'');
    const published=await publishWorkflows({api,workflows,record});
    record('complete',project,'');console.log('Resources provisioned and published:',{...result,published});
  }finally{fs.closeSync(fd)}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error('Provisioning stopped:',e.message);process.exitCode=1});
