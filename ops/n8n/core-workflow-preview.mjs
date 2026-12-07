import {planCoreUpdate} from './core-workflow-plan.mjs';
import {createHash} from 'node:crypto';
export function createReadOnlyN8nClient({baseUrl,apiKey,fetchImpl=fetch}) {
  const base=new URL(baseUrl);
  if(!['http:','https:'].includes(base.protocol)||base.username||base.password||base.search||base.hash) throw Error('Invalid n8n API URL');
  if(typeof apiKey!=='string'||!apiKey.trim()) throw Error('Missing n8n API key');
  const root=base.href.replace(/\/$/,'')+'/api/v1/';
  async function get(path) {
    const response=await fetchImpl(root+path,{method:'GET',headers:{'X-N8N-API-KEY':apiKey,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(20000)});
    if(!response.ok) throw Error('n8n GET failed: '+response.status);
    return response.json();
  }
  return {async inventory(){
    const rows=[],seen=new Set();let cursor;
    for(let page=0;page<100;page++){
      const data=await get('workflows?limit=100'+(cursor?'&cursor='+encodeURIComponent(cursor):''));
      if(!Array.isArray(data.data)) throw Error('Invalid workflow inventory');
      rows.push(...data.data);
      cursor=data.nextCursor;
      if(!cursor)return rows;
      if(typeof cursor!=='string'||seen.has(cursor))throw Error('Invalid pagination');
      seen.add(cursor);
    }
    throw Error('Incomplete workflow inventory');
  },async workflow(id){
    if(!/^[A-Za-z0-9_-]+$/.test(id))throw Error('Invalid workflow ID');
    const w=await get('workflows/'+id);
    if(w.id!==id)throw Error('Workflow identity mismatch');
    return w;
  }};
}
export async function previewCoreUpdate({client,templates,bindings,allowCreate=false}){
  const inventory=await client.inventory();
  const ids=new Set(Object.values(bindings.WORKFLOW??{}));
  const details=await Promise.all(inventory.filter(w=>ids.has(w.id)).map(w=>client.workflow(w.id)));
  const byId=new Map(details.map(w=>[w.id,w]));
  const plan=planCoreUpdate(templates,bindings,inventory.map(w=>byId.get(w.id)??w),{allowCreate});
  return plan.map(p=>({operation:p.operation,name:p.name,id:p.id,expectedVersionId:p.expectedVersionId,wasActive:p.wasActive,nodeCount:p.workflow.nodes.length,templateHash:createHash('sha256').update(JSON.stringify(p.workflow)).digest('hex')}));
}
