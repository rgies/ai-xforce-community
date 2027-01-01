"use client";
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from "react";
import Link from "next/link";
import {useActivity,activityRange,type Period} from "./activity-provider";
import {AgentAvatar} from "./dashboard-live-network";
import {UserAvatar} from "@/components/user-avatar";
import {IntelligenceEngine} from "./intelligence-engine";
import type {DashboardAgent} from "@/lib/dashboard-portraits";
import {executionCostPrefix,executionCostQuality,durationMs,inRange,isTerminal,mergeExecutionRows,reconcileLiveHistory,activityKind,activityStamp,workMetrics,type ExecutionRow,type ExecutionCost,type ExecutionTrace} from "@/lib/activity-policy";
import {providerCostPeriod,providerCostTrend,formatUsd,providerCostMoney,providerCostBreakdown,dashboardCostMetric} from "@/lib/provider-cost-policy";
import {creditAmount,creditHint,creditPercent,creditReach,creditText,creditWarns,firstLimit,monthBudget,type ProviderCostsView} from "@/lib/openai-credit-policy";
import "./activity-monitor.css";
import {workflowEditorUrl,executionEditorUrl} from "@/lib/n8n-links";

const formatTime=new Intl.DateTimeFormat("de-DE",{hour:"2-digit",minute:"2-digit"});
const formatDate=new Intl.DateTimeFormat("de-DE",{dateStyle:"medium"});
const fullTime=new Intl.DateTimeFormat("de-DE",{dateStyle:"medium",timeStyle:"medium"});
const executionMoney=(c:{costUsd:number|null;quality?:string|null;coverageComplete?:boolean}|undefined)=>c?.costUsd!=null?executionCostPrefix(c)+formatUsd(c.costUsd,4):"—";
const tierLabel=(tier:string)=>tier==="fast"?"Fast":tier==="standard"?"Standard":"Unbekannt";
const executionTier=(c:ExecutionCost|undefined)=>!c?"—":c.serviceTierQuality==="not_applicable"?"Nicht anwendbar":c.serviceTiers?.length?c.serviceTiers.map(tierLabel).join(" / ")+(c.serviceTierQuality==="inferred_bucket"?" (aus Usage-Bucket geschätzt)":c.serviceTierQuality==="provider"?"":" (nicht bestätigt)"):"Nicht bestätigt";
const providerMoney=providerCostMoney;
const fmtNum=(n:number)=>n.toLocaleString("de-DE");
const stamp=(v:string|null)=>v?fullTime.format(new Date(v)):"—";
const statusNames:Record<ExecutionRow["status"],string>={success:"Erfolgreich",error:"Fehlgeschlagen",canceled:"Abgebrochen",crashed:"Abgestürzt",new:"Neu",running:"In Arbeit",unknown:"Unbekannt",waiting:"Wartet"};
const statusSymbols:Record<ExecutionRow["status"],string>={success:"✓",error:"!",canceled:"×",crashed:"!",new:"·",running:"◌",unknown:"?",waiting:"◷"};
const duration=(ms:number|null)=>{
  if(ms===null)return "—";
  if(ms<1000)return (ms/1000).toFixed(2).replace(".",",")+" s";
  const sec=Math.floor(ms/1000),m=Math.floor(sec/60),h=Math.floor(m/60);
  return (h?h+":":"")+String(m%60).padStart(2,"0")+":"+String(sec%60).padStart(2,"0");
};
function useClock(active:boolean){
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    if(!active)return;
    let timer:ReturnType<typeof setInterval>|undefined;
    const sync=()=>{if(timer!==undefined)clearInterval(timer);if(!document.hidden){setNow(Date.now());timer=setInterval(()=>setNow(Date.now()),1000);}};
    sync();document.addEventListener("visibilitychange",sync);
    return ()=>{if(timer!==undefined)clearInterval(timer);document.removeEventListener("visibilitychange",sync);};
  },[active]);
  return now;
}
function useDirectory(agents:DashboardAgent[]){
  const {catalog}=useActivity();
  return useMemo(()=>({agents:new Map(agents.map(a=>[a.id,a])),names:new Map(catalog.map(w=>[w.id,w.name])),agentIds:new Set(agents.map(a=>a.id)),systemIds:new Set(catalog.filter(w=>w.system===true).map(w=>w.id)),automationIds:new Set(catalog.filter(w=>w.automation===true).map(w=>w.id)),specialAgents:new Map(catalog.filter(w=>w.agentId&&agents.some(a=>a.id===w.agentId)).map(w=>[w.id,w.agentId!]))}),[agents,catalog]);
}
type Directory=ReturnType<typeof useDirectory>;
function kindFor(row:ExecutionRow,d:Directory){return d.specialAgents.has(row.workflowId)?"agent":activityKind(row,d.agentIds,d.systemIds,d.automationIds);}
function projectLive(row:ExecutionRow,d:Directory):ExecutionRow{const agentId=d.agentIds.has(row.workflowId)?row.workflowId:d.specialAgents.get(row.workflowId);return {...row,kind:kindFor(row,d),...(agentId?{agentId,agentName:d.agents.get(agentId)?.name}:{})};}
function labelFor(row:ExecutionRow,d:Directory){
  const agent=d.agents.get(row.agentId??d.specialAgents.get(row.workflowId)??row.workflowId),name=d.names.get(row.workflowId)||row.workflowId;
  return {agent,name:agent?.name||row.agentName||name.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u,""),workflow:name,icon:name.match(/^\p{Extended_Pictographic}\uFE0F?/u)?.[0]??"⚙"};
}
function RowIdentity({row,directory}:{row:ExecutionRow;directory:Directory}){
  const item=labelFor(row,directory);
  return <div className="am-identity">
    {item.agent?<AgentAvatar agent={item.agent} color="var(--color-avatar-bg)"/>:<span className="am-workflow-icon" aria-hidden="true">{item.icon}</span>}
    <div><strong>{item.name}</strong><small className="portal-avatar-name">{row.sourceChannel==="PortalChat"&&row.userId&&row.userName&&<UserAvatar userId={row.userId} name={row.userName} image={row.userImage} size={20}/>}<span>{row.sourceChannel==="PortalChat"&&row.userName?`PortalChat mit ${row.userName}`:row.sourceChannel??(kindFor(row,directory)==="agent"?(item.workflow===row.workflowId?"KI-Arbeit":item.workflow.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u,"")):kindFor(row,directory)==="system"?"System":"Automatisierung")}</span></small></div>
  </div>;
}
function Status({row}:{row:ExecutionRow}){
  return <span className={"am-status "+row.status} title={statusNames[row.status]}><span aria-hidden="true">{statusSymbols[row.status]}</span><span className="am-status-text">{statusNames[row.status]}</span></span>;
}
function metadata(row:ExecutionRow,now:number){
  return "Execution #"+row.executionId+"\nWorkflow-ID: "+row.workflowId+"\nBeginn: "+stamp(row.startedAt)+"\nEnde: "+stamp(row.stoppedAt)+"\nDauer: "+duration(durationMs(row,now))+"\nStatus: "+statusNames[row.status]+"\nAuslöser: "+(row.mode||"—");
}
function ActivityRow({row,directory,now,detail,onSelect,cost}:{row:ExecutionRow;directory:Directory;now:number;detail?:boolean;onSelect:()=>void;cost?:ExecutionCost}){
  return <button type="button" className={"am-row "+(detail?"am-row-detail ":"")+(row.status==="running"?"is-running":"")} onClick={onSelect} title={metadata(row,now)} aria-label={labelFor(row,directory).name+" · "+statusNames[row.status]+" · Execution "+row.executionId}>
    <RowIdentity row={row} directory={directory}/>
    <div className="am-time"><time dateTime={activityStamp(row)??undefined}>{activityStamp(row)?formatTime.format(new Date(activityStamp(row)!)):"—"}</time><small>{activityStamp(row)?formatDate.format(new Date(activityStamp(row)!)):""}{!row.startedAt&&row.loggedAt?" · Log":""}</small></div>
    <div className="am-duration" title={metadata(row,now)}>{duration(durationMs(row,now))}</div>
    {detail&&<span className="am-cost" title={executionCostQuality(cost)}>{executionMoney(cost)}</span>}
    <Status row={row}/><span className="am-chevron" aria-hidden="true">›</span>
  </button>;
}
function DetailPanel({row,directory,cost,now,onClose,allowCost,n8nMainUrl}:{row:ExecutionRow;directory:Directory;cost?:ExecutionCost;now:number;onClose:()=>void;allowCost:boolean;n8nMainUrl?:string}){
  const workflowUrl=workflowEditorUrl(n8nMainUrl,row.workflowId),executionUrl=executionEditorUrl(n8nMainUrl,row.workflowId,row.executionId);
  const {requestCost,costBusy,costError,snapshot}=useActivity();
  const close=useRef<HTMLButtonElement>(null),[copied,setCopied]=useState(false);
  const [trace,setTrace]=useState<ExecutionTrace|null>(null),[traceBusy,setTraceBusy]=useState(false),[traceError,setTraceError]=useState("");
  const traceRequest=useRef<AbortController|null>(null);
  useEffect(()=>()=>traceRequest.current?.abort(),[]);
  const loadTrace=async()=>{
    if(traceRequest.current||document.hidden)return;
    const c=new AbortController();traceRequest.current=c;setTraceBusy(true);setTraceError("");
    const timeout=setTimeout(()=>c.abort(),90_000);
    try{const res=await fetch("/api/workforce/network-activity?"+new URLSearchParams({view:"trace",executionId:row.executionId}),{cache:"no-store",signal:c.signal});
      if(!res.ok)throw Error(res.status===429?"Eine andere Analyse läuft bereits.":"Detailtrace nicht verfügbar.");
      const data=await res.json() as ExecutionTrace&{revision?:string};
      if(data.executionId!==row.executionId||data.revision!==snapshot.revision)throw Error("Detailtrace nicht verfügbar.");
      if(!c.signal.aborted)setTrace(data);
    }catch(e){if(!c.signal.aborted)setTraceError(e instanceof Error?e.message:"Detailtrace nicht verfügbar.");}
    finally{clearTimeout(timeout);if(traceRequest.current===c){traceRequest.current=null;if(!c.signal.aborted)setTraceBusy(false);}}
  };
  useEffect(()=>{close.current?.focus();const handle=(e:KeyboardEvent)=>{if(e.key==="Escape")onClose();};document.addEventListener("keydown",handle);return ()=>document.removeEventListener("keydown",handle);},[onClose]);
  return <aside className="am-drawer" role="region" aria-label="Execution-Details">
    <div className="am-drawer-top"><div className="mc-eyebrow">EXECUTION DETAILS</div><button ref={close} type="button" className="am-close" aria-label="Details schließen" onClick={onClose}>×</button></div>
    <RowIdentity row={row} directory={directory}/><Status row={row}/>
    <dl><dt>Execution ID</dt><dd className="am-id">#{row.executionId} <button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(row.executionId);setCopied(true);}catch{setCopied(false);}}}>{copied?"Kopiert":"Kopieren"}</button></dd>
      <dt>Workflow ID</dt><dd>{row.workflowId}{workflowUrl&&<><br/><a href={workflowUrl} target="_blank" rel="noopener noreferrer">Workflow in n8n öffnen ↗</a></>}{executionUrl&&<><br/><a href={executionUrl} target="_blank" rel="noopener noreferrer">Execution in n8n öffnen ↗</a></>}</dd><dt>Beginn</dt><dd>{stamp(row.startedAt)}</dd><dt>Ende</dt><dd>{stamp(row.stoppedAt)}</dd><dt>Dauer</dt><dd>{duration(durationMs(row,now))}</dd>
      <dt>Auslöser</dt><dd>{row.mode||"—"}</dd>{row.sourceChannel==="PortalChat"&&<><dt>Benutzer</dt><dd><span className="portal-avatar-name">{row.userId&&row.userName&&<UserAvatar userId={row.userId} name={row.userName} image={row.userImage} size={24}/>} {row.userName??"Nicht zugeordnet"}</span></dd></>}{row.loggedAt&&<><dt>Dokumentiert</dt><dd>{stamp(row.loggedAt)}</dd></>}{row.waitTill&&<><dt>Wartet bis</dt><dd>{stamp(row.waitTill)}</dd></>}
      {allowCost&&<><dt>Kosten</dt><dd>{executionMoney(cost)}</dd><dt>Messqualität</dt><dd>{executionCostQuality(cost)}</dd><dt>Service-Tier</dt><dd>{executionTier(cost)}</dd><dt>Modelle</dt><dd>{cost?.models.join(", ")||"—"}</dd><dt>Tokens</dt><dd>{cost?.tokens!=null?fmtNum(cost.tokens):"—"}</dd><dt>Workflow-Version</dt><dd>{cost?.workflowVersionId||"—"}</dd><dt>Kanal</dt><dd>{row.sourceChannel||cost?.sourceChannel||"—"}</dd></>}
    </dl>
    {allowCost&&isTerminal(row)&&(!cost||cost.costUsd==null||!cost.coverageComplete)&&<button type="button" className="am-action" disabled={traceBusy||costBusy!==null} onClick={()=>void requestCost(row.executionId)}>{costBusy===row.executionId?"Kosten werden ermittelt …":cost?"Kosten & Metriken aktualisieren":"Kosten & Metriken laden"}</button>}
    {allowCost&&isTerminal(row)&&(!trace||trace.taskCosts?.complete!==true)&&<button type="button" className="am-action" disabled={traceBusy||costBusy!==null} onClick={()=>void loadTrace()}>{traceBusy?"Detailtrace wird geladen …":trace?"Aufgabenkosten & Detailtrace aktualisieren":"Aufgabenkosten & Detailtrace laden"}</button>}
    {traceError&&<p className="mc-muted" role="status">{traceError}</p>}
    {trace&&<div className="am-trace">{trace.taskCosts&&<TaskCostDetail cost={trace.taskCosts}/>}<h3>Execution-Trace</h3><p className="mc-muted">{trace.llmCallCount??"—"} LLM-Calls · {trace.embeddingCallCount??"—"} Embeddings · {trace.nodeRunCount??"—"} Node-Runs</p>{trace.cache?<div className="am-call"><strong>Prompt Cache · {trace.cache.inputTokens>0?new Intl.NumberFormat("de-DE",{style:"percent",maximumFractionDigits:1}).format(trace.cache.cachedTokens/trace.cache.inputTokens):"—"} Cache Hit Rate</strong><small>{trace.cache.quality==="exact_aggregate"?"Exakte Provider-Summe für diese Execution":"Exakte gespeicherte Provider-Usage"}</small><span>{fmtNum(trace.cache.cachedTokens)} gelesen · {fmtNum(trace.cache.write30mTokens)} geschrieben (30 Min.) · {fmtNum(trace.cache.write12hTokens)} geschrieben (12 Std.) · {fmtNum(trace.cache.uncachedTokens)} ungecacht</span></div>:<p className="mc-muted">Cache-Read/Write-Messwerte nicht eindeutig verfügbar.</p>}{trace.errorNodes.length>0&&<p className="am-trace-error">Fehlerknoten: {trace.errorNodes.join(", ")}</p>}{trace.calls.map((c,i)=><div className="am-call" key={i}><strong>{i+1}. {c.model||c.nodeName||"Modell"}</strong><small>{c.nodeName||"—"} · {c.quality==="exact"?"Provider-Tokens":"Messwert ggf. geschätzt"} · {c.serviceTier?tierLabel(c.serviceTier)+(c.serviceTierQuality==="provider"?"":" (geschätzt)"):"Tarif unbestätigt"}</small><span>{c.inputTokens??"—"} → {c.outputTokens??"—"} Tokens · {executionMoney(c)} · {duration(c.durationMs)}</span></div>)}{trace.truncated&&<p className="mc-muted">Auf die ersten 50 Calls begrenzt.</p>}</div>}
    {allowCost&&costError&&<p className="mc-muted" role="status">{costError}</p>}
    {!allowCost&&<Link className="mc-small-link" href="/dashboard/activity">Zur vollständigen Aktivitätsübersicht ↗</Link>}
  </aside>;
}
export function DashboardCostMetric(){
  const {providerCosts,providerError,setChartMode}=useActivity();
  const metric=dashboardCostMetric(providerCosts,providerError,new Date().toISOString().slice(0,10));
  return <Link href="/dashboard/activity" className="mc-card mc-metric" title={metric.title} onClick={()=>setChartMode("cost")}>
    <span className="mc-muted">LLM-Kosten heute · UTC</span><strong className="mc-number">{metric.value}</strong><span className="mc-muted">{metric.detail}</span>
  </Link>;
}
export function ActivityBlock({agents}:{agents:DashboardAgent[]}){
  const {snapshot,work,workError}=useActivity(),directory=useDirectory(agents);
  const range=activityRange(7),currentWork=work&&work.since===range.since&&work.until===range.until?work:null;
  const rows=reconcileLiveHistory(currentWork?.rows??[],(snapshot.activeExecutions??[]).map(r=>projectLive(r,directory)),snapshot.scope==="workforce"&&snapshot.activeExecutions!==undefined&&!snapshot.activeTruncated).filter(r=>kindFor(r,directory)==="agent"&&(inRange(r,range.since,range.until)||!activityStamp(r)&&["new","running","waiting"].includes(r.status))).slice(0,6);
  const now=useClock(rows.some(r=>r.status==="running"||r.status==="waiting"));
  const [selected,setSelected]=useState<string|null>(null);
  const row=rows.find(r=>r.executionId===selected);
  const close=useMemo(()=>()=>setSelected(null),[]);
  return <section className="mc-card am-block">
    <div className="mc-card-head"><div><h2>Aktivität</h2><p className="mc-muted">Letzte KI-Aktivitäten · 7 Tage</p></div><Link className="mc-small-link" href="/dashboard/activity">Alle Aktivitäten ansehen ↗</Link></div>
    {snapshot.scope==="workforce"&&snapshot.activeExecutions!==undefined?<><div className="am-live-label"><i/> Live · {currentWork?"Historie "+formatTime.format(new Date(currentWork.asOf))+" Uhr"+(!currentWork.agentComplete?" · teilweise":""):"Historie "+(workError?"nicht verfügbar":"wird geladen")}</div>
      {rows.length?<div className="am-list">{rows.map(r=><ActivityRow key={r.executionId} row={r} directory={directory} now={now} onSelect={()=>setSelected(r.executionId)}/>)}</div>:<p className="mc-muted">{currentWork?(currentWork.agentComplete?"Keine KI-Aktivitäten im Zeitraum.":"Keine KI-Aktivitäten im erfassten Ausschnitt."):workError?"Historie nicht verfügbar.":"Aktivitäten werden geladen …"}</p>}
    </>:<p className="mc-muted">Systemaktivität nicht verfügbar. Die erweiterte Activity API muss eingerichtet und erreichbar sein.</p>}
    {row&&snapshot.scope==="workforce"&&<DetailPanel key={(snapshot.revision??"")+":"+row.executionId} row={row} directory={directory} now={now} onClose={close} allowCost={false}/>}
  </section>;
}
function TaskCostDetail({cost}:{cost:NonNullable<ExecutionTrace["taskCosts"]>}){
 const money=(v:number|null)=>v==null?"—":formatUsd(v,5);
 const quality=cost.quality==="measured"?"Gemessene Usage · aktuelle Tarife":cost.quality==="estimated"?"Mit Schätzwerten":cost.quality==="partial"?"Teilbetrag · Kostenabdeckung unvollständig":"Nicht vollständig ermittelbar";
 return <section className="am-task-cost"><h3>Aufgabenkosten</h3><div className="am-task-total"><small>{cost.complete?"Gesamte Modellkosten im verknüpften Umfang":"Erfasste Modellkosten · Teilbetrag"}</small><strong>{cost.totalUsd===null?"—":(cost.estimatedExecutions?"≈ ":cost.complete?"":"≥ ")+money(cost.totalUsd)}</strong><small>{quality}</small></div><div className="am-task-parts"><span>Eigene Execution <strong>{money(cost.directUsd)}</strong></span><span>Verknüpfte Subworkflows <strong>{money(cost.childUsd)}</strong></span></div><p className="mc-muted">{cost.pricedExecutions} / {cost.executions} Executions bepreist{cost.estimatedExecutions?" · "+cost.estimatedExecutions+" geschätzt":""}{cost.unknownExecutions?" · "+cost.unknownExecutions+" nicht vollständig bepreist":""}{cost.unlinkedToolRuns?" · "+cost.unlinkedToolRuns+" nicht zuordenbare Tool-Läufe":""}{cost.missingLinks?" · "+cost.missingLinks+" fehlende Verknüpfungen":""}{cost.overlapCount?" · "+cost.overlapCount+" überlappende Usage-Zuordnungen ausgeschlossen":""}{cost.limitReached?" · Analysegrenze erreicht":""}.</p><p className="mc-muted am-footnote">Native n8n-Ausführungskette, keine doppelte Addition der Aufgabensummen. Separat berechnete Provider-Tools und nicht verknüpfbare externe Aufrufe sind nicht enthalten.</p></section>;
}
function Metric({label,value,detail,breakdown,onClick}:{label:string;value:string;detail:string;breakdown?:string;onClick:()=>void}){
  return <button type="button" className="am-metric" onClick={onClick}><small>{label}</small><strong>{value}</strong><span>{detail}</span>{breakdown&&<span className="am-cost-breakdown">{breakdown}</span>}</button>;
}
const CREDIT_SETUP="/dashboard/workforce#ki-anbieter";
const percent=(v:number)=>Math.max(0,v).toLocaleString("de-DE",{maximumFractionDigits:1})+" %";
/** Verbrauchter Anteil der Grenze, die zuerst erreicht wird; dieselbe Grenze zeigt der Balken darunter. */
function limitShare(costs:ProviderCostsView|null){
  const first=costs&&firstLimit(costs,costs.credit),budget=costs&&monthBudget(costs);
  return first==="credit"&&costs?.credit?.state==="ok"?creditPercent(costs.credit):first==="budget"&&budget?budget.percent:null;
}
function LimitShare({costs}:{costs:ProviderCostsView|null}){
  const share=limitShare(costs),first=costs&&firstLimit(costs,costs.credit);
  return <div><small>{first==="credit"?"Guthaben verbraucht":"Monatsbudget verbraucht"}</small><strong>{share===null?"—":percent(share)}</strong></div>;
}
function CostLimits({costs,canEditCredit}:{costs:ProviderCostsView;canEditCredit:boolean}){
  const {credit}=costs,first=firstLimit(costs,credit),budget=monthBudget(costs),share=limitShare(costs);
  const both=!!budget&&credit?.state==="ok";
  const budgetRow=costs.budgetUsd>0&&<div key="budget" className={"am-budget-label"+(first==="budget"?" is-first":"")+(budget&&budget.remainingUsd<=0?" is-low":"")}><small>{both&&first==="budget"?"Zuerst erreicht: ":""}Monatsbudget · {formatUsd(costs.budgetUsd)}</small><strong>{!budget?"—":budget.remainingUsd<=0?"Ausgeschöpft":(budget.estimated?"≈ ":"")+formatUsd(budget.remainingUsd)+" übrig"}</strong></div>;
  const creditRow=credit?<div key="credit" className={"am-budget-label"+(first==="credit"?" is-first":"")+(creditWarns(credit)?" is-low":"")} title={creditHint(credit)||undefined}><small>{both&&first==="credit"?"Zuerst erreicht: ":""}OpenAI-Guthaben · Eingabe vom {new Date(credit.enteredAt).toLocaleDateString("de-DE")}</small><strong>{creditText(credit)}</strong></div>
    :credit===null&&<div key="credit" className="am-budget-label"><small>OpenAI-Guthaben · noch nicht eingetragen</small>{canEditCredit&&<strong><Link href={CREDIT_SETUP}>Jetzt eintragen →</Link></strong>}</div>;
  return <div className="am-limits">
    {share!==null&&<div className="am-budget-track" role="img" aria-label={(first==="credit"?"Guthaben":"Monatsbudget")+" zu "+percent(share)+" verbraucht"}><div style={{width:Math.max(0,Math.min(100,share))+"%"}}/></div>}
    {first==="credit"?[creditRow,budgetRow]:[budgetRow,creditRow]}
  </div>;
}
/** Guthaben als erste, breite Kennzahl im Kopf. Ohne Eintrag führt sie Administratoren direkt zur Eingabe. */
function CreditMetric({costs,error,canEditCredit,onClick}:{costs:ProviderCostsView|null;error:boolean;canEditCredit:boolean;onClick:()=>void}){
  const credit=costs?.credit,label="OpenAI-Guthaben (geschätzt)";
  if(credit===null&&canEditCredit)return <Link href={CREDIT_SETUP} className="am-metric am-metric-credit"><small>{label}</small><strong>Nicht eingetragen</strong><span>Jetzt eintragen →</span></Link>;
  const reach=credit?creditReach(credit):"",daily=credit?.state==="ok"&&credit.dailyUsd!==null?"Verbrauch zuletzt "+formatUsd(credit.dailyUsd)+" pro Tag":"";
  const detail=credit?[reach.charAt(0).toUpperCase()+reach.slice(1),daily,creditHint(credit)].filter(Boolean).join(" · ")
    :credit===null?"Ein Administrator kann den Stand im System Setup eintragen.":!costs&&!error?"Wird geladen":"Nicht verfügbar";
  return <button type="button" className={"am-metric am-metric-credit"+(credit&&creditWarns(credit)?" is-low":"")} onClick={onClick}><small>{label}</small><strong>{credit?creditAmount(credit):credit===null?"Nicht eingetragen":"—"}</strong><span>{detail}</span></button>;
}
function CostChart({agents,rows,complete,period,canEditCredit}:{agents:DashboardAgent[];rows:ExecutionRow[];complete:boolean;period:Period;canEditCredit:boolean}){
  const {trend,trendMode,setTrendMode,trendError,providerCosts,providerError,chartMode:mode,setChartMode:setMode}=useActivity();
  const provider=providerCostTrend(providerCosts,trendMode),month=providerCostPeriod(providerCosts,"month");
  const diagnostics=providerCosts?.days.at(-1)?.provisionalDiagnostics;
  const isCost=mode==="cost";
  const [tip,setTip]=useState<{i:number;x:number;top:number}|null>(null);
  const barsWrap=useRef<HTMLDivElement>(null),tipBox=useRef<HTMLDivElement>(null);
  useEffect(()=>setTip(null),[isCost,trendMode]);
  useLayoutEffect(()=>{
    const w=barsWrap.current,t=tipBox.current;if(!tip||!w||!t)return;
    const left=Math.max(0,Math.min(tip.x-t.offsetWidth/2,w.clientWidth-t.offsetWidth));
    t.style.left=left+"px";t.style.top=tip.top-t.offsetHeight-10+"px";t.style.setProperty("--am-tip-arrow",tip.x-left+"px");
  },[tip]);
  const showTip=(i:number,slot:HTMLElement)=>{
    const w=barsWrap.current,bar=slot.querySelector(".am-bar");if(!w||!bar)return;
    const o=w.getBoundingClientRect(),s=slot.getBoundingClientRect(),b=bar.getBoundingClientRect();
    setTip({i,x:s.left+s.width/2-o.left,top:Math.min(b.top,s.top+s.height-30)-o.top});
  };
  const counts=agents.map(a=>({agent:a,count:rows.filter(r=>r.kind==="agent"&&r.agentId===a.id).length})).sort((a,b)=>b.count-a.count);
  const unidentified=rows.filter(r=>r.kind==="agent"&&!r.agentId).length,peak=Math.max(1,...counts.map(a=>a.count),unidentified);
  if(!isCost)return <section className="mc-card am-chart" id="activity-trend">
    <div className="mc-card-head"><div><h2>Aktivität der KI-Mitarbeiter</h2><p className="mc-muted">{period===1?"Heute":"Letzte "+period+" Kalendertage"} · {complete?"Erfasste KI-Arbeit":"Datenabdeckung eingeschränkt"}</p></div><div className="am-segment"><button type="button" aria-pressed={true} onClick={()=>setMode("activity")}>Aktivität</button><button type="button" aria-pressed={false} onClick={()=>setMode("cost")}>Kosten</button></div></div>
    <div className="am-agent-bars">{counts.map(a=><div className="am-agent-bar-row" key={a.agent.id}><AgentAvatar agent={a.agent} color="var(--color-avatar-bg)"/><span>{a.agent.name}</span><div className="am-agent-bar-track"><div style={{width:100*a.count/peak+"%"}}/></div><strong>{complete?"":"≥ "}{fmtNum(a.count)}</strong></div>)}{unidentified>0&&<div className="am-agent-bar-row"><span/><span>Nicht zugeordnet</span><div className="am-agent-bar-track"><div style={{width:100*unidentified/peak+"%"}}/></div><strong>{fmtNum(unidentified)}</strong></div>}</div>
    <p className="mc-muted am-footnote">Gezählt werden eindeutige fachliche Executions, nicht Tool-Aufrufe oder einzelne Log-Einträge. Fehlende Zuordnungen bleiben sichtbar.</p>
  </section>;
  const buckets=isCost?(provider?.buckets??[]).map(b=>({key:b.key,value:b.amountUsd,complete:b.knownDays+b.provisionalDays===b.totalDays&&!b.provisionalPartial,detail:providerCostBreakdown(b),money:providerCostMoney(b),provisionalShare:b.amountUsd!==null&&b.amountUsd>0&&b.provisionalUsd!==null&&(b.billedUsd??0)>=0?Math.min(100,b.provisionalUsd/b.amountUsd*100):0})):(trend?.mode===trendMode?trend.buckets:[]).map(b=>({key:b.key,value:b.count,complete:b.complete,detail:b.loadedDays+"/"+b.totalDays+" Tage gelesen",money:b.count===null?"—":fmtNum(b.count)+" Executions",provisionalShare:0}));
  const max=Math.max(0.000001,...buckets.map(b=>Math.abs(b.value??0))),signed=buckets.some(b=>(b.value??0)<0);
  const total=isCost?providerMoney(provider):!trend||trend.count===null?"—":(trend.complete?"":"≥ ")+fmtNum(trend.count);
  const average=!isCost&&trend?.complete&&trend.totalDays>0?(trend.count??0)/trend.totalDays:null;
  const label=(key:string)=>trendMode==="days"?key.slice(8,10)+"."+key.slice(5,7)+".":new Intl.DateTimeFormat("de-DE",{month:"short",year:"2-digit",timeZone:"UTC"}).format(new Date(key+"-01T00:00:00Z"));
  const tipDate=(key:string)=>new Intl.DateTimeFormat("de-DE",trendMode==="days"?{weekday:"short",day:"2-digit",month:"2-digit",year:"numeric",timeZone:"UTC"}:{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(key+(trendMode==="days"?"T00:00:00Z":"-01T00:00:00Z")));
  const tipBucket=tip?buckets[tip.i]:undefined,periodTotal=isCost?provider?.amountUsd??null:trend?.count??null;
  const tipState=!tipBucket?"":tipBucket.value===null?"Keine Daten":tipBucket.provisionalShare>0?"Vorläufig":!tipBucket.complete?"Unvollständig":isCost?"Gemeldet":"Vollständig";
  const tipShare=tipBucket&&tipBucket.value!==null&&tipBucket.value>0&&periodTotal&&periodTotal>0?Math.round(tipBucket.value/periodTotal*1000)/10:null;
  const scope=providerCosts?.scope==="projects"?"Konfigurierte OpenAI-Projekte":"OpenAI-Organisation";
  return <section className="mc-card am-chart" id="activity-trend">
    <div className="mc-card-head"><div><h2>{isCost?"Kostenentwicklung":"Aktivitätsentwicklung"}</h2><p className="mc-muted">{trendMode==="days"?"Letzte 30 Tage":"Letzte 12 Kalendermonate"} · {isCost?"OpenAI Costs API · UTC":"lokale Zeitzone"}</p></div><div className="am-chart-controls">
      <div className="am-segment"><button type="button" aria-pressed={!isCost} onClick={()=>setMode("activity")}>Aktivität</button><button type="button" aria-pressed={isCost} onClick={()=>setMode("cost")}>Kosten</button></div>
      <div className="am-segment"><button type="button" aria-pressed={trendMode==="days"} onClick={()=>{if(trendMode!=="days")setTrendMode("days");}}>Tage</button><button type="button" aria-pressed={trendMode==="months"} onClick={()=>{if(trendMode!=="months")setTrendMode("months");}}>Monate</button></div>
    </div></div>
    <strong className="am-chart-total">{total}</strong>{isCost&&provider&&<p className="am-provider-breakdown">{providerCostBreakdown(provider)}</p>}
    <p className="mc-muted">{isCost?(provider&&providerCosts?scope+" · "+provider.knownDays+" von "+provider.totalDays+" Tagen gemeldet"+(provider.knownDays+provider.provisionalDays<provider.totalDays?" · Teilbetrag":"")+" · Stand "+new Date(providerCosts.asOf).toLocaleString("de-DE",{timeZone:"UTC"})+" UTC":providerError?"Providerkosten nicht verfügbar.":"Providerkosten werden geladen …"):(trend?trend.loadedDays+" von "+trend.totalDays+" Tagen gelesen"+(!trend.complete?" · Historie teilweise verfügbar":""):"Historie wird schrittweise geladen …")}</p>
    {isCost&&diagnostics&&<p className="mc-muted am-footnote">Heutige Usage: {fmtNum(diagnostics.pricedRows)} / {fmtNum(diagnostics.pricedRows+diagnostics.unpricedRows)} Datensätze bepreist · {fmtNum(diagnostics.pricedRequests)} Aufrufe{!diagnostics.sourcesComplete?" · Usage-Buckets unvollständig":""}{diagnostics.unpricedRows?" · nicht bepreisbare Datensätze: "+fmtNum(diagnostics.unpricedRows):""}.</p>}
    {(isCost?providerError:trendError)&&<p className="mc-muted" role="status">Die Aktualisierung ist eingeschränkt; vorhandene Messwerte behalten ihren ausgewiesenen Datenstand.</p>}
    {buckets.length>0?<div className="am-bars-wrap" ref={barsWrap} onPointerLeave={e=>{if(e.pointerType==="mouse")setTip(null);}}><div className={"am-bars am-trend-bars"+(tipBucket?" has-tip":"")} role="img" aria-label={buckets.map(b=>b.key+": "+(isCost?formatUsd(b.value):b.value??"unbekannt")).join("; ")}>
      {buckets.map((b,i)=>{const value=b.value;return <div key={b.key} className={"am-bar-slot"+(tip?.i===i?" is-active":"")} onPointerEnter={e=>{if(e.pointerType==="mouse")showTip(i,e.currentTarget);}} onClick={e=>tip?.i===i?setTip(null):showTip(i,e.currentTarget)}>
        <div className={"am-bar-track"+(signed?" am-signed":"")}><div className={"am-bar "+(value===null?"unknown":!b.complete?"partial":"")+((value??0)<0?" am-negative":"")} style={{height:value===null?"3px":value===0?"0px":Math.max(1,Math.abs(value)/max*(signed?48:100))+"%",...(b.provisionalShare>0?{background:`linear-gradient(to bottom,#8598a9 0%,#8598a9 ${b.provisionalShare}%,#efb276 ${b.provisionalShare}%,#dc8540 100%)`}:{})}}/></div><small>{trendMode==="months"||i%5===0||i===buckets.length-1?label(b.key):"\u00a0"}</small>
      </div>;})}
    </div>{tipBucket&&<div ref={tipBox} className="am-bar-tip" aria-hidden="true"><small>{tipDate(tipBucket.key)}{isCost?" · UTC":""}</small><strong>{tipBucket.money}</strong>{tipBucket.detail&&<span>{tipBucket.detail}</span>}<span className="am-bar-tip-meta"><i className={"am-bar-tip-dot"+(tipBucket.provisionalShare>0||tipBucket.value===null?" is-muted":"")}/>{tipState}{tipShare!==null?" · "+tipShare.toLocaleString("de-DE")+" % des Zeitraums":""}</span></div>}</div>:<p className="mc-muted">Zeitraumstatistik wird geladen oder ist nicht verfügbar.</p>}{isCost&&provider?.provisionalDays? <p className="am-cost-legend"><span>● Gemeldet</span><span>● Vorläufig heute</span></p>:null}
    {isCost?<><div className="am-chart-stats"><div><small>Aktueller Monat (UTC)</small><strong>{providerMoney(month)}</strong>{month&&<small>{providerCostBreakdown(month)}</small>}</div><LimitShare costs={providerCosts}/></div>
    {providerCosts&&<CostLimits costs={providerCosts} canEditCredit={canEditCredit}/>}
    <p className="mc-muted am-footnote">API-Kosten in USD, UTC-Abrechnungszeiträume. Bei fehlendem aktuellem Tageswert: vorläufige, ggf. unvollständige Modellkosten aus OpenAI Usage (Text und Embeddings), ohne Doppelzählung. Aktueller Tag und Monat sind noch nicht abgeschlossen; Providerdaten können zeitverzögert eintreffen. Nicht gelieferte Tage bleiben unbekannt. Andere Provider, ChatGPT-Abos und Steuern sind nicht Teil dieser Kostenanzeige. Einzel- und Aufgabenkosten in den Details sind davon getrennte Diagnoseschätzungen; sie werden nicht zur Providerabrechnung addiert.</p></>:<><div className="am-chart-stats"><div><small>Durchschnitt pro Tag</small><strong>{average===null?"—":Math.round(average).toLocaleString("de-DE")}</strong></div><div><small>Historienabdeckung</small><strong>{!trend?"—":Math.round(trend.loadedDays/trend.totalDays*100)+" %"}</strong></div></div><p className="mc-muted am-footnote">Historie umfasst nur gespeicherte n8n-Ausführungen. Fehlende oder gekürzte Metadaten bleiben gekennzeichnet.</p></>}
  </section>;
}
export function ActivityMonitor({agents,n8nMainUrl,canEditCredit=false}:{agents:DashboardAgent[];n8nMainUrl?:string;canEditCredit?:boolean}){
  const activity=useActivity(),{snapshot,recent,work,workError,providerCosts,providerError,setChartMode,period,setPeriod,costs,costBusy,costError,historyError,setSystemView}=activity;
  const directory=useDirectory(agents);
  const [kind,setKind]=useState<"agent"|"workflow"|"error"|"system">("agent"),[status,setStatus]=useState("all"),[search,setSearch]=useState(""),[sort,setSort]=useState("date"),[selected,setSelected]=useState<string|null>(null);
  useEffect(()=>{setSystemView(kind==="system");return ()=>setSystemView(false);},[kind,setSystemView]);
  const [limit,setLimit]=useState(50),[loading,setLoading]=useState(false),[loadError,setLoadError]=useState(false);
  const [older,setOlder]=useState<{revision?:string;rows:ExecutionRow[];cursor:string|null}|null>(null);
  const loadFlight=useRef(false);
  const range=activityRange(period),currentWork=work&&work.since===range.since&&work.until===range.until?work:null;
  const liveReady=snapshot.scope==="workforce"&&snapshot.activeExecutions!==undefined;
  const live=(snapshot.activeExecutions??[]).map(r=>projectLive(r,directory));
  const recentRows=(recent?.rows??[]).map(r=>projectLive(r,directory));
  const previous=older?.revision===snapshot.revision?older:null;
  const workRows=reconcileLiveHistory(currentWork?.rows??[],live,liveReady&&!snapshot.activeTruncated).filter(r=>inRange(r,range.since,range.until)||!activityStamp(r)&&["new","running","waiting"].includes(r.status));
  const metrics=workMetrics(workRows),agentComplete=currentWork?.agentComplete===true;
  const systemRows=reconcileLiveHistory(mergeExecutionRows(previous?.rows??[],recentRows,currentWork?.rows??[]),live,liveReady&&!snapshot.activeTruncated).filter(r=>inRange(r,range.since,range.until)||!activityStamp(r)&&["new","running","waiting"].includes(r.status));
  const source=kind==="system"?systemRows:workRows;
  const now=useClock(live.some(r=>(kind==="system"||r.kind==="agent"||kind==="workflow"&&r.kind==="workflow")&&["new","running","waiting"].includes(r.status)));
  const getCost=(r:ExecutionRow)=>costs[r.executionId]??r.cost;
  const rows=source.filter(r=>{
    const d=labelFor(r,directory);
    return (kind==="error"?["error","crashed"].includes(r.status):kindFor(r,directory)===kind)&&(status==="all"||(status==="active"?["running","waiting","new"].includes(r.status):status==="error"?["error","crashed"].includes(r.status):r.status===status))&&
      (d.name+" "+d.workflow+" "+(r.sourceChannel??"")+" "+(r.userName??"")+" "+r.executionId+" "+r.workflowId).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());
  }).sort((a,b)=>sort==="cost"?(getCost(b)?.costUsd??-1)-(getCost(a)?.costUsd??-1):sort==="duration"?(durationMs(b,now)??-1)-(durationMs(a,now)??-1):sort==="oldest"?(activityStamp(a)??"").localeCompare(activityStamp(b)??""):0);
  const selectedRow=mergeExecutionRows(systemRows,workRows).find(r=>r.executionId===selected);
  const close=useMemo(()=>()=>setSelected(null),[]);
  const nextCursor=previous?previous.cursor:recent?.nextCursor??null;
  const lastHistory=(previous?.rows.length?previous.rows:recent?.rows??[]).at(-1);
  const canLoad=kind==="system"&&!!nextCursor&&(!lastHistory?.startedAt||Date.parse(lastHistory.startedAt)>=Date.parse(range.since));
  const loadMore=async()=>{
    if(!canLoad||!nextCursor||loadFlight.current||document.hidden)return;
    loadFlight.current=true;setLoading(true);setLoadError(false);
    const page=await activity.loadOlder(nextCursor);
    if(page)setOlder(v=>({revision:snapshot.revision,rows:mergeExecutionRows(v?.revision===snapshot.revision?v?.rows??[]:[],page.rows.map(r=>projectLive(r,directory))),cursor:page.nextCursor===nextCursor?null:page.nextCursor}));
    else setLoadError(true);
    loadFlight.current=false;setLoading(false);setLimit(v=>v+50);
  };
  const filter=(next:"agent"|"workflow"|"error"|"system",nextStatus="all")=>{setKind(next);setStatus(nextStatus);setLimit(50);document.getElementById("system-activities")?.scrollIntoView({block:"start",behavior:"smooth"});};
  const showCosts=()=>{setChartMode("cost");document.getElementById("activity-trend")?.scrollIntoView({block:"start",behavior:"smooth"});};
  const resetFilter=()=>{setStatus("all");setKind("agent");setSearch("");setSort("date");setLimit(50);};
  const periodCost=providerCostPeriod(providerCosts,period);
  const active=live.filter(r=>r.kind==="agent"&&["running","waiting","new"].includes(r.status)).length;
  const prefix=agentComplete?"":"≥ ",ready=!!currentWork||workRows.length>0;
  const complete=kind==="agent"?agentComplete:kind==="workflow"?currentWork?.automationComplete===true:kind==="error"?currentWork?.errorsComplete===true:false;
  const sourceReady=kind==="system"?!!recent:!!currentWork;
  return <div className="mc am-page">
    <section className="mc-hero am-hero">
      <div><div className="mc-eyebrow"><span className={"mc-dot "+(liveReady?"ready":"")}/> AI-XFORCE · ACTIVITY CENTER</div>
        <h1>Intelligenz<br/>in Aktion.</h1><p>KI-Arbeit, Ergebnisse und Systemgesundheit deiner Workforce.</p>
        <div className="am-period" aria-label="Zeitraum">{([1,7,30] as Period[]).map(p=><button type="button" key={p} aria-pressed={period===p} onClick={()=>{if(p!==period){setPeriod(p);setLimit(50);}}}>{p===1?"Heute":p+" Tage"}</button>)}</div>
        <div className="am-hero-metrics">
          <CreditMetric costs={providerCosts} error={providerError} canEditCredit={canEditCredit} onClick={showCosts}/>
          <Metric label="KI-Mitarbeiter im Einsatz" value={ready?prefix+fmtNum(metrics.activeAgents)+" / "+fmtNum(agents.length):"—"} detail="Im gewählten Zeitraum" onClick={()=>filter("agent")}/>
          <Metric label="KI-Aktivitäten" value={ready?prefix+fmtNum(metrics.count):"—"} detail="Eindeutige fachliche Executions" onClick={()=>filter("agent")}/>
          <Metric label="OpenAI-Kosten" value={providerMoney(periodCost)} detail={periodCost?((period===1?"Heute":period+" Tage")+" · UTC"+(periodCost.amountUsd===null?" · Abrechnung ausstehend":"")+(providerError?" · Aktualisierung eingeschränkt":"")):providerError?"Provider nicht verfügbar":"Wird geladen"} breakdown={periodCost?providerCostBreakdown(periodCost):undefined} onClick={showCosts}/>
          <Metric label="KI-Arbeit live" value={liveReady?(snapshot.activeTruncated?"≥ ":"")+fmtNum(active):"—"} detail="Laufend & wartend" onClick={()=>filter("agent","active")}/>
          <Metric label="Agenten-Erfolgsquote" value={agentComplete&&metrics.completed?(metrics.success/metrics.completed*100).toLocaleString("de-DE",{maximumFractionDigits:1})+" %":"—"} detail={metrics.unknown?metrics.unknown+" ohne bekannten Status":"Bekannte abgeschlossene KI-Executions"} onClick={()=>filter("agent","success")}/>
          <Metric label="Fehler" value={currentWork?(currentWork.errorsComplete?"":"≥ ")+fmtNum(metrics.errors):"—"} detail="Fehler & Abstürze aller Kategorien" onClick={()=>filter("error")}/>
        </div>
      </div><IntelligenceEngine now={now} identity={row=><RowIdentity row={row} directory={directory}/>}/>
    </section>
    {!liveReady&&<section className="mc-card"><h2>Activity API nicht verfügbar</h2><p className="mc-muted">Live-Daten sind nicht bestätigt. Persönliche Anfragen bleiben separat verfügbar.</p></section>}
    {workError&&<p className="mc-muted" role="status">Die fachliche Historie konnte nicht aktualisiert werden. Vorhandene Daten behalten ihren ausgewiesenen Stand.</p>}
    <CostChart agents={agents} rows={workRows} complete={agentComplete} period={period} canEditCredit={canEditCredit}/>
    <section className="mc-card am-monitor" id="system-activities">
      <div className="mc-card-head"><div><h2>{kind==="agent"?"KI-Arbeit":kind==="workflow"?"Automatisierungen":kind==="error"?"Fehler":"System"}</h2><p className="mc-muted">{kind==="agent"?"Agenten und zugeordnete Spezialworkflows · ohne technische Hintergrundabfragen":kind==="workflow"?"Positiv klassifizierte fachliche Prozesse":kind==="error"?"Fehler und Abstürze aller Kategorien":"Technische und noch nicht fachlich klassifizierte Executions"}</p></div><span className="am-live-label">{liveReady?<><i/> Live</>:"Nicht verfügbar"}</span></div>
      <div className="am-filters"><div className="am-segment">{([["agent","KI-Arbeit"],["workflow","Automatisierungen"],["error","Fehler"],["system","System"]] as const).map(([v,n])=><button type="button" key={v} aria-pressed={kind===v} onClick={()=>{setKind(v);setStatus("all");setLimit(50);}}>{n}</button>)}</div>
        <input aria-label="Aktivitäten suchen" placeholder="Agent, Benutzer, Tätigkeit, Workflow oder Execution-ID …" value={search} onChange={e=>{setSearch(e.target.value);setLimit(50);}}/>
        <select aria-label="Status" value={status} onChange={e=>{setStatus(e.target.value);setLimit(50);}}><option value="all">Alle Status</option><option value="active">Laufend / wartend</option>{Object.entries(statusNames).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select>
        <select aria-label="Sortierung" value={sort} onChange={e=>{setSort(e.target.value);setLimit(50);}}><option value="date">Neueste zuerst</option><option value="oldest">Älteste zuerst</option><option value="cost">Höchste Kosten (geladen)</option><option value="duration">Längste Dauer (geladen)</option></select>
      </div>
      <div className="am-table-head"><span>Aktivität</span><span>Datum / Zeit</span><span>Dauer</span><span>Kosten</span><span>Status</span><span/></div>
      {rows.length?<div className="am-list">{rows.slice(0,limit).map(r=><ActivityRow key={r.executionId} row={r} directory={directory} now={now} detail cost={getCost(r)} onSelect={()=>setSelected(r.executionId)}/>)}</div>:<p className="mc-muted">{sourceReady?(complete?"Keine passenden Aktivitäten im Zeitraum.":"Keine passenden Aktivitäten im erfassten Ausschnitt."):workError?"Historie nicht verfügbar.":"Historie wird geladen …"}</p>}
      <div className="am-list-footer"><span className="mc-muted">{Math.min(limit,rows.length)} von {rows.length} {complete?"Aktivitäten im Zeitraum":"erfassten Aktivitäten"}{currentWork&&kind!=="system"?" · Stand "+formatTime.format(new Date(currentWork.asOf))+" Uhr":""}</span>
        {rows.length>limit&&<button type="button" className="am-action" onClick={()=>setLimit(v=>v+50)}>Weitere anzeigen</button>}
        {canLoad&&<button type="button" className="am-action" onClick={()=>void loadMore()} disabled={loading}>{loading?"Wird geladen …":"Weitere System-Executions laden"}</button>}
        {(kind!=="agent"||status!=="all"||search||sort!=="date")&&<button type="button" className="am-action" onClick={resetFilter}>Filter zurücksetzen</button>}
      </div>
      {sourceReady&&!complete&&<p className="mc-muted" role="status">{kind==="system"?"Systemhistorie wird seitenweise geladen.":"Datenabdeckung eingeschränkt; die Anzahl ist eine Untergrenze."}{kind==="agent"&&!!currentWork?.unlinked?" "+currentWork.unlinked+" ältere Log-Einträge ohne eindeutige Execution-ID.":""}</p>}
      {kind==="system"&&(loadError||historyError)&&<p className="mc-muted" role="status">Systemhistorie konnte nicht vollständig geladen werden.</p>}
      {costError&&<p className="mc-muted" role="status">{costError}</p>}
      <p className="mc-muted am-footnote">KI-Arbeit verbindet vorhandene Agent-Logs mit gespeicherten n8n-Executions. Fehlt die Execution, bleiben Status, Dauer und Kosten unbekannt. Einzelkosten in USD sind bedarfsorientierte Diagnoseschätzungen, keine Provider-Abrechnung.</p>
    </section>
    {selectedRow&&liveReady&&<DetailPanel key={(snapshot.revision??"")+":"+selectedRow.executionId} row={selectedRow} directory={directory} cost={getCost(selectedRow)} now={now} allowCost n8nMainUrl={n8nMainUrl} onClose={close}/>}
    <footer className="mc-footer"><span>AI-XForce · Human meets AI</span><span>Live-Daten · Administrator</span></footer>
  </div>;
}
