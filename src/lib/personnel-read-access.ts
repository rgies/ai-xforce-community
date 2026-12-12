import type {Personnel} from "@/lib/personnel-preview";
import type {PortalTeam} from "@/lib/team-access-policy";
import {visibleCapabilityDescriptions,type LiveCapabilities} from "@/lib/personnel-management";

/** Human accounts belong to the portal profile, not to the agent personnel registry. */
export function agentPersonnel(rows:Personnel[]):Personnel[]{
 return rows.filter(p=>p.profile.employeeType==="AI"&&!!p.workflowId);
}

/** Match only the canonical routing identity and current effective team grants. */
export function scopedPersonnel(rows:Personnel[],grants:readonly string[],teams:PortalTeam[]):Personnel[]{
 const allowed=new Set(grants),counts=new Map<string,number>();
 for(const p of rows)if(p.workflowId)counts.set(p.workflowId,(counts.get(p.workflowId)??0)+1);
 return rows.filter(p=>p.profile.employeeType==="AI"&&!!p.workflowId&&allowed.has(p.workflowId)&&counts.get(p.workflowId)===1).map(p=>({
  ...p,
  mailConfiguration:undefined,
  modelConfiguration:undefined,
  modelDescriptions:undefined,
  contactPersonId:undefined,
  teamIds:teams.filter(t=>t.agentIds.includes(p.workflowId!)).map(t=>t.id),
  profile:{...p.profile,phone:"",contactPerson:""},
  promptSuffix:"",promptKey:null,masterVersion:"",sourceVersion:"",workflowVersion:null,
  capabilities:[],integratedTools:[],
 }));
}
/** Do not forward the global management catalog, policy mutation metadata or workflow internals. */
export function scopedCapabilities(live:LiveCapabilities):LiveCapabilities{
 const categories=live.capabilities.map((c,i)=>({
  id:"category-"+i,name:c.name,mode:c.mode,
  selected:live.policyEditable?c.selected.filter(n=>Object.hasOwn(live.catalog,c.name)&&live.catalog[c.name as keyof typeof live.catalog].includes(n)):c.selected,
  excluded:[] as string[],
 }));
 const descriptions=visibleCapabilityDescriptions(live.descriptions,Object.fromEntries(categories.map(c=>[c.name,c.selected])));
 return {...(Object.keys(descriptions).length?{descriptions}:{}),version:1,memberId:live.memberId,workflowVersion:"",editable:false,policyEditable:false,capabilities:categories,integratedTools:live.integratedTools.map((t,i)=>({id:"tool-"+i,name:t.name}))};
}
