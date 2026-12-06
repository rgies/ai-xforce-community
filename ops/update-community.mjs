import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {render} from './render-n8n.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const fail=m=>{throw Error(m)};
const privateFile=p=>{const s=fs.lstatSync(p);if(!s.isFile()||s.mode&0o077)fail('Private regular file required: '+p);return p};
const stable=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const payload=w=>({name:w.name,nodes:w.nodes,connections:w.connections,settings:w.settings||{}});
// n8n 2.49.9 omits the default separate binary mode in its REST readback.
// Explicit non-default values remain part of the drift check.
const normalizeSettings=settings=>{const s={...settings};if(s.binaryMode==='separate')delete s.binaryMode;return s;};
const semantic=w=>({name:w.name,nodes:w.nodes.map(({id,webhookId,...n})=>n).sort((a,b)=>a.name.localeCompare(b.name)),connections:w.connections,settings:normalizeSettings(w.settings||{})});
const equivalent=(a,b)=>stable(semantic(a))===stable(semantic(b));
// Print structure only: never emit parameter values, credentials or secrets.
export function differencePaths(a,b){
 const out=[];
 function walk(x,y,p){
  if(stable(x)===stable(y)||out.length>=40)return;
  if(x&&y&&typeof x==='object'&&typeof y==='object'&&Array.isArray(x)===Array.isArray(y)){
   for(const k of new Set([...Object.keys(x),...Object.keys(y)])){
    if(out.length>=40)break;
    if(!Object.hasOwn(x,k)||!Object.hasOwn(y,k))out.push(p+'.'+k+' (missing '+(!Object.hasOwn(x,k)?'live':'baseline')+')');
    else walk(x[k],y[k],p+'.'+k);
   }
  }else out.push(p+' (value differs)');
 }
 const left=semantic(a),right=semantic(b);
 const index=w=>Object.fromEntries(w.nodes.map(n=>[n.name,n]));
 walk({...left,nodes:index(left)},{...right,nodes:index(right)},'workflow');
 return out;
}
const same=(a,b)=>stable(payload(a))===stable(payload(b));
export async function update({api,baseline,target,backup,apply=false}){
 const names=Object.keys(target);
 if(stable(names.sort())!==stable(Object.keys(baseline).sort()))fail('Resource additions/removals are not supported by this updater');
 const plan=[];
 for(const name of names){
   const old=baseline[name],next=target[name];
   if(old.id!==next.id)fail('Binding mismatch: '+name);
   if(equivalent(old,next))continue;
   const live=await api('GET','/workflows/'+old.id);
   if(live.id!==old.id||live.active!==true)fail('Live workflow identity or publication differs: '+name);
   if(!equivalent(live,old))fail('Live workflow differs from installation baseline: '+name+'\n'+differencePaths(live,old).join('\n'));
   if(live.activeVersionId&&live.versionId&&live.activeVersionId!==live.versionId)fail('Unpublished changes: '+name);
   // Preserve server-assigned node and webhook identities for existing nodes.
   const byName=new Map(live.nodes.map(n=>[n.name,n]));
   next.nodes=next.nodes.map(n=>{const prior=byName.get(n.name);return prior?{...n,...(prior.id?{id:prior.id}:{}),...(prior.webhookId?{webhookId:prior.webhookId}:{})}:n;});
   plan.push({name,id:old.id,live,next});
 }
 if(!apply)return plan.map(p=>p.name);
 await backup(plan);
 const touched=[];
 try{
   for(const p of plan){
     const live=await api('GET','/workflows/'+p.id);
     if(live.id!==p.id||live.active!==true||!same(live,p.live)||live.versionId!==p.live.versionId)fail('Workflow changed after preflight: '+p.name);
     touched.push(p);
     await api('POST','/workflows/'+p.id+'/deactivate');
     await api('PUT','/workflows/'+p.id,payload(p.next));
     await api('POST','/workflows/'+p.id+'/activate');
     const verified=await api('GET','/workflows/'+p.id);
     if(verified.id!==p.id||!verified.active||!equivalent(verified,p.next))fail('Update not confirmed: '+p.name);
   }
 }catch(e){
   const failures=[];
   for(const p of touched.reverse())try{
     const live=await api('GET','/workflows/'+p.id);
     if(live.id!==p.id)fail('Identity changed');
     if(live.active)await api('POST','/workflows/'+p.id+'/deactivate');
     await api('PUT','/workflows/'+p.id,payload(p.live));
     await api('POST','/workflows/'+p.id+'/activate');
     const restored=await api('GET','/workflows/'+p.id);
     if(!restored.active||!equivalent(restored,p.live))fail('Restore not confirmed');
   }catch{failures.push(p.name);}
   fail(e.message+'; rollback '+(failures.length?'unconfirmed: '+failures.join(', '):'confirmed'));
 }
 return plan.map(p=>p.name);
}
async function main(){
 const [project,config,mode]=process.argv.slice(2);
 if(!/^xforce-[a-z0-9][a-z0-9-]{0,40}$/.test(project||'')||!/^[-a-zA-Z0-9_]+\.json$/.test(config||'')||!['--check','--apply'].includes(mode))fail('Invalid arguments');
 const port=process.env.XFORCE_HOST_VERIFIED_PORT,key=process.env.N8N_API_KEY;
 if(!/^\d{4,5}$/.test(port||'')||!key)fail('Verified host port and provisioning key required');
 const marker=fs.readFileSync(privateFile('community-'+project+'.env'),'utf8');
 if(!marker.split(/\r?\n/).includes('XFORCE_PROJECT='+project)||!marker.split(/\r?\n/).includes('N8N_HOST_PORT='+port))fail('Installation marker mismatch');
 const receipt=fs.readFileSync(privateFile('community-'+project+'.provision.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
 if(receipt.at(-1)?.kind!=='complete'||receipt.at(-1)?.name!==project)fail('Incomplete provisioning receipt');
 const ids=kind=>{const entries=receipt.filter(r=>r.kind===kind);if(new Set(entries.map(r=>r.name)).size!==entries.length||new Set(entries.map(r=>r.id)).size!==entries.length||entries.some(r=>! /^[A-Za-z0-9_-]{3,128}$/.test(r.id)))fail('Invalid receipt');return Object.fromEntries(entries.map(r=>[r.name,r.id]));};
 const bindings={...read(privateFile(config)),n8nInternalUrl:'http://n8n:5678',workflows:ids('verified'),tables:ids('table')};
 const loadBundle=dir=>{const manifest=read(path.join(dir,'n8n/manifest.json'));return [Object.fromEntries(manifest.workflows.map(k=>[k,read(path.join(dir,'n8n/workflows',k+'.json'))])),manifest,bindings];};
 const oldRender=(await import(pathToFileURL(path.resolve('ops/render-n8n.mjs')).href)).render;
 const stateFile='community-'+project+'.workflow-baseline.json';
 const baseline=fs.existsSync(stateFile)?read(privateFile(stateFile)):oldRender(...loadBundle(process.cwd())),target=render(...loadBundle(root));
 const api=async(method,endpoint,body)=>{const r=await fetch('http://127.0.0.1:'+port+'/api/v1'+endpoint,{method,redirect:'error',headers:{'X-N8N-API-KEY':key,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000)});if(!r.ok)fail(method+' '+endpoint+' HTTP '+r.status);return r.json();};
 const backup=async plan=>{const dir=fs.mkdtempSync(path.join(process.cwd(),'workflow-backup-'));fs.chmodSync(dir,0o700);for(const p of plan)fs.writeFileSync(path.join(dir,p.id+'.json'),JSON.stringify(p.live,null,2),{mode:0o600,flag:'wx'});console.log('Workflow backup saved:',path.basename(dir));};
 const changed=await update({api,baseline,target,backup,apply:mode==='--apply'});
 if(mode==='--apply'){const temp=stateFile+'.new';fs.writeFileSync(temp,JSON.stringify(target,null,2)+'\n',{mode:0o600,flag:'wx'});fs.renameSync(temp,stateFile);}
 console.log(mode==='--check'?'Update preview:':'Updated:',changed);
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error('Update stopped:',e.message);process.exitCode=1});
