import type { PortalTeam } from "./team-access-policy";
import type { NetworkSnapshot } from "./network-polling-policy";

export const TEAMS_PER_PAGE=6;
export const AGENTS_PER_PAGE=10;

// The server supplies only authorized teams and agents. Intersect again for presentation.
export function galaxyTeams<T extends {id:string}>(agents:readonly T[],teams:readonly PortalTeam[]) {
  const available=new Map(agents.map(a=>[a.id,a]));
  return teams.map(team=>({id:team.id,name:team.name,mission:team.mission,agents:[...new Set(team.agentIds)].flatMap(id=>{
    const a=available.get(id);return a?[a]:[];
  })}));
}
export function galaxySelection<T extends {id:string}>(teams:readonly T[],selectedId:string|null) {
  return teams.length===1?teams[0]:teams.find(t=>t.id===selectedId);
}
export function pageOf<T>(items:readonly T[],page:number,size:number) {
  const pageCount=Math.max(1,Math.ceil(items.length/size));
  const index=Math.max(0,Math.min(pageCount-1,Number.isFinite(page)?Math.trunc(page):0));
  return {index,pageCount,items:items.slice(index*size,(index+1)*size)};
}
export function galaxyPosition(index:number,count:number) {
  const angle=-Math.PI/2+index*2*Math.PI/count;
  return {x:175+119*Math.cos(angle),y:146+106*Math.sin(angle)};
}
/** Membership is not execution context. Unscoped n8n presence must never light up a named team. */
export function teamActivitySnapshot(snapshot:NetworkSnapshot,teamId:string|undefined):NetworkSnapshot {
  if(!teamId)return snapshot;
  const pending=snapshot.teamEntries?.filter(e=>e.teamId===teamId)??[];
  const claimed=snapshot.scope==="workforce"?snapshot.activeTeamSteps?.filter(e=>e.teamId===teamId)??[]:[];
  if(claimed.length){
    const running=claimed.map(e=>({agentId:e.agentId,status:"running" as const}));
    return {scope:"workforce",entries:[...pending,...running]};
  }
  if(!snapshot.teamEntries)return {scope:"unavailable",entries:[]};
  return {scope:"personal",entries:pending};
}
export function galaxyCounts(agents:readonly {id:string}[],snapshot:NetworkSnapshot) {
  const ids=new Set(agents.map(a=>a.id));
  const status=new Map(snapshot.entries.filter(e=>ids.has(e.agentId)).map(e=>[e.agentId,e.status]));
  const values=[...status.values()];
  const working=snapshot.scope==="workforce"?values.filter(s=>s==="running").length:0;
  const waiting=snapshot.scope==="workforce"?values.filter(s=>s==="waiting").length:0;
  const pending=snapshot.scope!=="unavailable"?values.filter(s=>s==="pending").length:0;
  return {working,waiting,pending,idle:snapshot.scope==="workforce"?ids.size-working-waiting:null};
}

/** Show confirmed global presence at the core independently of scoped team steps. */
export function galaxyCoreActivity(agents:readonly {id:string}[],snapshot:NetworkSnapshot) {
  const ids=new Set(agents.map(a=>a.id));
  const counts=galaxyCounts(agents,snapshot);
  if(counts.working)return {state:"running",label:"Bestätigte Workforce-Aktivität",detail:counts.working+" "+(counts.working===1?"arbeitet":"arbeiten")};
  if(counts.waiting)return {state:"waiting",label:"Wartende Workforce-Ausführung",detail:counts.waiting+" "+(counts.waiting===1?"wartet":"warten")};
  if(snapshot.scope!=="unavailable"&&snapshot.teamEntries?.some(e=>e.teamId==="global"&&ids.has(e.agentId)))return {state:"pending",label:"Eigene globale Chat-Anfrage offen",detail:"Anfrage offen"};
  return {state:"",label:"",detail:""};
}

/** Expand the constellation's points into the agent orbit during the camera flight. */
export function orbitSpread(elapsedSeconds:number,morph:boolean) {
  if(!morph)return 1;
  const progress=Math.max(0,Math.min(1,elapsedSeconds/.85));
  return .24+.76*(1-(1-progress)**3);
}

/** Symbolic X constellation resolves into the visible, authorized live node positions. */
export function ignitionPoints(count:number,multi:boolean) {
  const n=Math.max(0,Math.min(multi?TEAMS_PER_PAGE:AGENTS_PER_PAGE,Math.trunc(count)));
  const cy=multi?146:140;
  return Array.from({length:18},(_,i)=>{
    const offset=(i%9-4)*9;
    const x=175+offset,y=cy+(i<9?offset:-offset);
    const angle=-Math.PI/2+i*2*Math.PI/Math.max(1,n);
    const target=i<n?(multi?galaxyPosition(i,n):{x:175+104*Math.cos(angle),y:140+104*Math.sin(angle)}):{x:175,y:cy};
    return {x,y,dx:target.x-x,dy:target.y-y,visible:i<n};
  });
}

/** Compact native tooltips, with no dialog, markup or invented mission. */
export function teamTooltip(name:string,mission:string|undefined,status?:string,action?:string) {
  const text=mission?.replace(/\s+/g," ").trim();
  const preview=text&&text.length>240?text.slice(0,239).trimEnd()+"…":text;
  return [name,preview,status,action].filter(Boolean).join(" · ");
}
export function agentChatHref(agentId:string,teamId?:string) {
  return "/dashboard/chat?agent="+encodeURIComponent(agentId)+(teamId?"&team="+encodeURIComponent(teamId):"");
}

/** One compact overview line; personal/unavailable data never imply a workforce-wide zero. */
export function galaxySummary(teams:readonly {id:string}[],agents:readonly {id:string}[],people?:readonly {id:string;teamIds:readonly string[]}[]) {
  const teamCount=teams.length;
  const agentCount=new Set(agents.map(a=>a.id)).size;
  const ids=new Set(teams.map(t=>t.id));
  const humans=people?new Set(people.filter(p=>p.teamIds.some(id=>ids.has(id))).map(p=>p.id)).size:undefined;
  return {teams:teamCount+" "+(teamCount===1?"Team":"Teams"),agents:agentCount+" KI-Mitarbeiter",humans:humansLabel(humans)};
}
const humansLabel=(count?:number)=>count===undefined?"":count+" "+(count===1?"Mensch":"Menschen");
/** Zeile unter einem einzelnen Team bzw. dem Agentennetz: gleich für alle Rollen, ohne Aktivitätsangaben. */
export function teamMemberSummary(agents:readonly {id:string}[],people?:readonly {id:string}[]) {
  return [new Set(agents.map(a=>a.id)).size+" KI-Mitarbeiter",humansLabel(people&&new Set(people.map(p=>p.id)).size)].filter(Boolean).join(" · ");
}
