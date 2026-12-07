import {createHash} from 'node:crypto';
// Pure core workflow rendering. No network calls or production mutations.
const token = /\{\{(TABLE|WORKFLOW|CREDENTIAL|CONFIG):([^{}]+)\}\}/g;
export function renderCoreWorkflow(template, bindings) {
  if (template.active !== false) throw new Error('Core template must be inactive');
  function visit(value) {
    if (typeof value === 'string') {
      return value.replace(token, (_, kind, name) => {
        const group = bindings[kind];
        const resolved = group && Object.hasOwn(group, name) ? group[name] : undefined;
        if (typeof resolved !== 'string' || !resolved.trim() || /[\r\n"'\\`{}]/.test(resolved)) throw new Error('Missing or unsafe binding: '+kind+':'+name);
        if (kind !== 'CONFIG' && !/^[A-Za-z0-9_-]+$/.test(resolved)) throw new Error('Invalid ID: '+kind+':'+name);
        if (kind === 'CONFIG' && name === 'Task Agent Access Caller IDs' && !/^[A-Za-z0-9_-]+(,[A-Za-z0-9_-]+)*$/.test(resolved)) throw new Error('Invalid caller allowlist');
        if (kind === 'CONFIG' && name === 'Internal Webhook Base URL' && !/^https?:\/\/[A-Za-z0-9.-]+(?::[0-9]+)?\/webhook\/ai-xforce$/.test(resolved)) throw new Error('Invalid internal URL');
        return resolved;
      });
    }
    if (Array.isArray(value)) return value.map(visit);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,visit(v)]));
    return value;
  }
  const rendered = visit(template);
  if (/\{\{(?:TABLE|WORKFLOW|CREDENTIAL|CONFIG):/.test(JSON.stringify(rendered))) throw new Error('Unresolved core binding');
  const names = new Set(rendered.nodes.map(n=>n.name));
  if (names.size !== rendered.nodes.length) throw new Error('Duplicate node name');
  for (const [source, outputs] of Object.entries(rendered.connections)) {
    if (!names.has(source)) throw new Error('Unknown source: '+source);
    for (const lanes of Object.values(outputs)) for (const lane of lanes) for (const edge of lane ?? []) if (!names.has(edge.node)) throw new Error('Unknown target: '+edge.node);
  }
  return rendered;
}
export function bindNodeIds(workflow,currentNodes=[]){
  const existing=new Map();
  for(const node of currentNodes){
    if(existing.has(node.name)||typeof node.id!=='string'||!node.id)throw Error('Invalid existing node identity');
    existing.set(node.name,node);
  }
  const ids=new Set();
  const nodes=workflow.nodes.map(node=>{
    const old=existing.get(node.name);
    if(old&&old.type!==node.type)throw Error('Node type changed; explicit migration required: '+node.name);
    const hex=createHash('sha256').update(JSON.stringify([workflow.name,node.name,node.type])).digest('hex');
    const id=old?.id??(hex.slice(0,8)+'-'+hex.slice(8,12)+'-5'+hex.slice(13,16)+'-8'+hex.slice(17,20)+'-'+hex.slice(20,32));
    if(ids.has(id))throw Error('Duplicate node ID');
    ids.add(id);
    return {...node,id};
  });
  return {...workflow,nodes};
}
export function planCoreUpdate(templates, bindings, inventory, {allowCreate=false}={}) {
  const seen = new Set();
  return templates.map(template=>{
    const rendered=renderCoreWorkflow(template,bindings);
    const id=Object.hasOwn(bindings.WORKFLOW ?? {},template.name)?bindings.WORKFLOW[template.name]:undefined;
    if (!id) {
      if (!allowCreate || inventory.some(w=>w.name===template.name)) throw new Error('Explicit existing workflow binding required: '+template.name);
      return {operation:'create-inactive',name:template.name,workflow:bindNodeIds(rendered)};
    }
    if (seen.has(id)) throw new Error('Duplicate target ID: '+id);
    seen.add(id);
    const matches=inventory.filter(w=>w.id===id);
    if(matches.length!==1) throw new Error('Target missing or ambiguous: '+template.name);
    const current=matches[0];
    if(!current.versionId || (current.active && current.activeVersionId!==current.versionId)) throw new Error('Unverified version or unpublished changes: '+template.name);
    return {operation:'update-existing',id,name:template.name,expectedVersionId:current.versionId,wasActive:current.active===true,workflow:bindNodeIds(rendered,current.nodes??[])};
  });
}
