export const workspaceViews = ["innovation","learning","patterns","article","improvement","innovation_transfer"] as const;
export type WorkspaceView = typeof workspaceViews[number];
export const isWorkspaceView = (value: unknown): value is WorkspaceView =>
  typeof value === "string" && workspaceViews.some(view => view === value);
export const innovationStatusFilters=["active","done","all"] as const;
export type InnovationStatusFilter=typeof innovationStatusFilters[number];
export const isInnovationStatusFilter=(v:unknown):v is InnovationStatusFilter=>innovationStatusFilters.some(f=>f===v);
/** Filter "done" bedeutet abgeschlossen: umgesetzt oder verworfen (wie closedImplementationStates in brain-dialog.ts; Modul bleibt importfrei). */
export const closedInnovationStates=["done","rejected"];
export function matchesInnovationStatus(status:string,filter:InnovationStatusFilter){
  return filter==="all"|| (filter==="done"?closedInnovationStates.includes(status):["open","in_progress","on_hold","partially_implemented"].includes(status));
}
export type WorkspaceItem = { kind:string; id:string; title:string; body:string; status:string; created_at:string; details:Record<string,string|string[]> };
export type WorkspacePage = { version:1; view:WorkspaceView; total_count:number; offset:number; limit:number; status_filter?:InnovationStatusFilter; items:WorkspaceItem[] };
const fields = ["summary","topics","open_questions","observation","recommendation","source","category","validation_evidence","limitations","next_step","source_ids","review_id","audience","success_criterion","finding_indices"];
const obj = (v:unknown): v is Record<string,unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v:unknown, max:number): v is string => typeof v === "string" && v.length <= max;
export function parseWorkspacePage(value:unknown, view:WorkspaceView, offset:number,filter?:InnovationStatusFilter):WorkspacePage|null {
  if(!obj(value)||value.version!==1||value.view!==view||value.offset!==offset||value.limit!==10||
    typeof value.total_count!=="number"||!Number.isSafeInteger(value.total_count)||value.total_count<0||
    !Array.isArray(value.items)||value.items.length>10)return null;
  if(filter!==undefined&&(view!=="innovation"||value.status_filter!==filter))return null;
  const items:WorkspaceItem[]=[];
  const ids=new Set<string>();
  for(const item of value.items){
    const kind=view==="innovation_transfer"?"innovation":view;
    if(!obj(item)||item.kind!==kind||!str(item.id,100)||!item.id||ids.has(item.id)||!str(item.title,250)||!str(item.body,12000)||
      !str(item.status,80)||!str(item.created_at,100)||!Number.isFinite(Date.parse(item.created_at))||!obj(item.details))return null;
    if(filter!==undefined&&!matchesInnovationStatus(item.status,filter))return null;
    ids.add(item.id);
    const details:WorkspaceItem["details"]={};
    for(const key of fields){
      const v=item.details[key];
      if(v==null)continue;
      if(str(v,12000))details[key]=v;
      else if(Array.isArray(v)&&v.length<=100&&v.every(x=>str(x,2000)||(key==="finding_indices"&&Number.isInteger(x))))details[key]=v.map(String);
      else return null;
    }
    items.push({kind,id:item.id,title:item.title,body:item.body,status:item.status,created_at:item.created_at,details});
  }
  return {version:1,view,total_count:value.total_count,offset,limit:10,...(filter!==undefined?{status_filter:filter}:{}),items};
}
