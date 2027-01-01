"use client";
import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from "react";
import {usePathname} from "next/navigation";
import {nextPollDelay,type NetworkSnapshot} from "@/lib/network-polling-policy";
import type {HistoryPage,WorkflowLabel,ActivitySummary,ExecutionCost,WorkActivity} from "@/lib/activity-policy";
import type {TrendMode,TrendSnapshot} from "@/lib/activity-trend-policy";
import {providerCostRefreshMs} from "@/lib/provider-cost-policy";
import type {ProviderCostsView} from "@/lib/openai-credit-policy";

const endpoint="/api/workforce/network-activity";
const unavailable:NetworkSnapshot={scope:"unavailable",entries:[]};
export type Period=1|7|30;
export function activityRange(period:Period){
  const now=new Date(),start=new Date(now),end=new Date(now);
  start.setHours(0,0,0,0);start.setDate(start.getDate()-(period-1));
  end.setHours(0,0,0,0);end.setDate(end.getDate()+1);
  return {since:start.toISOString(),until:end.toISOString(),timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC"};
}
type ActivityContext={
  snapshot:NetworkSnapshot;recent:HistoryPage|null;catalog:WorkflowLabel[];summary:ActivitySummary|null;work:WorkActivity|null;workError:boolean;setSystemView:(v:boolean)=>void;
  providerCosts:ProviderCostsView|null;providerError:boolean;chartMode:"cost"|"activity";setChartMode:(mode:"cost"|"activity")=>void;
  trend:TrendSnapshot|null;trendMode:TrendMode;setTrendMode:(mode:TrendMode)=>void;trendError:boolean;
  period:Period;setPeriod:(p:Period)=>void;costs:Record<string,ExecutionCost>;costBusy:string|null;costError:string;
  requestCost:(id:string,automatic?:boolean)=>Promise<boolean>;loadOlder:(cursor:string)=>Promise<HistoryPage|null>;
  refreshing:boolean;historyError:boolean;summaryError:boolean;
};
const Context=createContext<ActivityContext|null>(null);
export function useActivity(){const value=useContext(Context);if(!value)throw Error("ActivityProvider missing");return value;}
async function getJSON<T>(query:Record<string,string>,signal:AbortSignal):Promise<T>{
  const res=await fetch(endpoint+"?"+new URLSearchParams(query),{cache:"no-store",signal});
  if(!res.ok)throw Error(res.status===429?"Eine Kostenberechnung läuft bereits.":"Daten momentan nicht verfügbar.");
  return res.json() as Promise<T>;
}
export function ActivityProvider({admin,children}:{admin:boolean;children:ReactNode}){
  const path=usePathname(),detail=path==="/dashboard/activity",enabled=path==="/dashboard"||detail;
  const [snapshot,setSnapshot]=useState<NetworkSnapshot>(unavailable),[recent,setRecent]=useState<HistoryPage|null>(null);
  const [catalog,setCatalog]=useState<WorkflowLabel[]>([]),[summary,setSummary]=useState<ActivitySummary|null>(null),[systemView,setSystemView]=useState(false);
  const [work,setWork]=useState<WorkActivity|null>(null),[workError,setWorkError]=useState(false);
  const [providerCosts,setProviderCosts]=useState<ProviderCostsView|null>(null),[providerError,setProviderError]=useState(false),[chartMode,setChartMode]=useState<"cost"|"activity">("activity");
  const [trend,setTrend]=useState<TrendSnapshot|null>(null),[trendMode,setTrendModeState]=useState<TrendMode>("days"),[trendError,setTrendError]=useState(false);
  const [period,setPeriodState]=useState<Period>(7),[costs,setCosts]=useState<Record<string,ExecutionCost>>({});
  const [costBusy,setCostBusy]=useState<string|null>(null),[costError,setCostError]=useState("");
  const [refreshing,setRefreshing]=useState(false),[historyError,setHistoryError]=useState(false),[summaryError,setSummaryError]=useState(false);
  const revision=useRef<string|null>(null),costFlight=useRef<AbortController|null>(null),olderFlight=useRef<AbortController|null>(null);
  const lastCost=useRef(0),lastRecent=useRef(0),providerDue=useRef(0);
  const current=useRef({admin,detail,enabled});current.current={admin,detail,enabled};
  const clearPrivate=useCallback(()=>{
    setRecent(null);setCatalog([]);setSummary(null);setWork(null);setWorkError(false);setTrend(null);setTrendError(false);setProviderCosts(null);setProviderError(false);providerDue.current=0;setCosts({});setHistoryError(false);setSummaryError(false);setCostError("");
    lastRecent.current=0;lastCost.current=0;costFlight.current?.abort();olderFlight.current?.abort();
  },[]);
  const setPeriod=useCallback((p:Period)=>{setSummary(null);setWork(null);setWorkError(false);setSummaryError(false);setPeriodState(p);},[]);
  const setTrendMode=useCallback((mode:TrendMode)=>{setTrend(null);setTrendError(false);setTrendModeState(mode);},[]);
  const requestCost=useCallback(async(id:string,automatic=false)=>{
    if(!current.current.admin||!current.current.detail||document.hidden||costFlight.current||!/^\d{1,30}$/.test(id))return false;
    const c=new AbortController(),rev=revision.current;costFlight.current=c;setCostBusy(id);setCostError("");
    lastCost.current=Date.now();
    const timeout=setTimeout(()=>c.abort(),90_000);
    try{
      const data=await getJSON<ExecutionCost&{revision?:string}>({view:"cost",executionId:id,automatic:automatic?"1":"0"},c.signal);
      if(!current.current.admin||!current.current.detail||revision.current!==rev||data.revision!==rev||data.executionId!==id)return false;
      setCosts(v=>{const entries=Object.entries(v);if(entries.length>=4096&&!v[id])entries.shift();return {...Object.fromEntries(entries),[id]:data};});return true;
    }catch(e){if(!automatic&&!c.signal.aborted&&current.current.detail)setCostError(e instanceof Error?e.message:"Kosten nicht verfügbar.");return false;}
    finally{clearTimeout(timeout);if(costFlight.current===c){costFlight.current=null;setCostBusy(null);}}
  },[]);
  const loadOlder=useCallback(async(cursor:string)=>{
    if(!current.current.admin||!current.current.detail||document.hidden||olderFlight.current)return null;
    const c=new AbortController(),rev=revision.current;olderFlight.current=c;
    const timeout=setTimeout(()=>c.abort(),20_000);
    try{
      const data=await getJSON<HistoryPage&{revision?:string}>({view:"history",cursor},c.signal);
      return current.current.admin&&current.current.detail&&revision.current===rev&&data.revision===rev&&Array.isArray(data.rows)?data:null;
    }catch{return null;}
    finally{clearTimeout(timeout);if(olderFlight.current===c)olderFlight.current=null;}
  },[]);
  useEffect(()=>{
    if(!admin||!detail){costFlight.current?.abort();olderFlight.current?.abort();}
    if(!admin){revision.current=null;clearPrivate();}
  },[admin,detail,clearPrivate]);
  // One scheduler for the dashboard and monitor. Independent slower requests never block the live network.
  useEffect(()=>{
    if(!enabled)return;
    let stopped=false,inFlight=false,recentBusy=false,summaryBusy=false,summaryDue=0,trendBusy=false,trendDue=0,providerBusy=false;
    let timer:ReturnType<typeof setTimeout>|undefined,controller:AbortController|undefined;
    let recentController:AbortController|undefined,summaryController:AbortController|undefined,trendController:AbortController|undefined,providerController:AbortController|undefined;
    const clearTimer=()=>{if(timer!==undefined){clearTimeout(timer);timer=undefined;}};
    const readRecent=async()=>{
      if(stopped||!detail||!systemView||document.hidden||recentBusy||Date.now()-lastRecent.current<30_000)return;
      recentBusy=true;lastRecent.current=Date.now();const c=new AbortController();recentController=c;
      const rev=revision.current,timeout=setTimeout(()=>c.abort(),20_000);
      try{
        const data=await getJSON<{recent:HistoryPage|null;catalog:WorkflowLabel[]|null;revision:string}>({view:"recent"},c.signal);
        if(!stopped&&revision.current===rev&&data.revision===rev){setRecent(data.recent);setCatalog(data.catalog??[]);setHistoryError(data.recent===null);}
      }catch{if(!stopped&&revision.current===rev){setRecent(null);setHistoryError(true);}}
      finally{clearTimeout(timeout);recentBusy=false;}
    };
    const readSummary=async()=>{
      if(stopped||document.hidden||summaryBusy||Date.now()<summaryDue)return;
      summaryBusy=true;summaryDue=Date.now()+60_000;const c=new AbortController();summaryController=c;
      if(!detail)summaryDue+=60_000;
      const rev=revision.current,timeout=setTimeout(()=>c.abort(),120_000),range=activityRange(detail?period:7);
      try{
        const data=await getJSON<WorkActivity&{revision:string}>({view:"workActivity",...range},c.signal);
        if(!stopped&&revision.current===rev&&data.revision===rev&&Array.isArray(data.rows)&&data.since===range.since&&data.until===range.until){
          setWork(data);setCatalog(Array.isArray(data.catalog)?data.catalog:[]);setWorkError(false);
        }else if(!stopped&&revision.current===rev){setWorkError(true);}
      }catch{if(!stopped&&revision.current===rev){setWorkError(true);}}
      finally{clearTimeout(timeout);summaryBusy=false;}
    };
    const readTrend=async()=>{
      if(stopped||!detail||chartMode!=="activity"||document.hidden||trendBusy||Date.now()<trendDue)return;
      trendBusy=true;trendDue=Date.now()+60_000;const c=new AbortController();trendController=c;
      const rev=revision.current,timeout=setTimeout(()=>c.abort(),120_000);
      try{
        const data=await getJSON<TrendSnapshot&{revision:string}>({view:"trend",mode:trendMode,timeZone:activityRange(1).timeZone},c.signal);
        if(!stopped&&revision.current===rev&&data.revision===rev&&data.mode===trendMode){setTrend(data);setTrendError(data.refreshError);}
      }catch{if(!stopped&&revision.current===rev)setTrendError(true);}
      finally{clearTimeout(timeout);trendBusy=false;}
    };
    const readProvider=async()=>{
      if(stopped||!admin||document.hidden||providerBusy||Date.now()<providerDue.current)return;
      providerBusy=true;const c=new AbortController();providerController=c;
      const rev=revision.current,timeout=setTimeout(()=>c.abort(),90_000);
      try{
        const data=await getJSON<ProviderCostsView&{revision:string}>({view:"providerCosts"},c.signal);
        if(!stopped&&revision.current===rev&&data.revision===rev&&data.source==="openai"){setProviderCosts(data);setProviderError(false);providerDue.current=Date.now()+providerCostRefreshMs(data);}
      }catch{if(!stopped&&revision.current===rev){setProviderError(true);providerDue.current=Date.now()+60_000;}}
      finally{clearTimeout(timeout);providerBusy=false;}
    };
    const poll=async()=>{
      if(stopped||inFlight||document.hidden)return;
      clearTimer();inFlight=true;setRefreshing(true);controller=new AbortController();
      const request=controller,timeout=setTimeout(()=>request.abort(),8000);
      let value:NetworkSnapshot=unavailable;
      try{
        const response=await getJSON<NetworkSnapshot>({},request.signal);
        if(!["workforce","personal","unavailable"].includes(response.scope)||!Array.isArray(response.entries))throw Error("Invalid status");
        value=response;
      }catch{ /* Unavailable is distinct from confirmed inactivity. */ }
      finally{
        clearTimeout(timeout);inFlight=false;
        if(!stopped){
          const rev=admin&&value.scope==="workforce"&&value.activeExecutions!==undefined?value.revision??null:null;
          if(revision.current!==rev){revision.current=rev;clearPrivate();summaryDue=0;trendDue=0;}
          setSnapshot(value);setRefreshing(false);
          if(rev&&!document.hidden){void readRecent();void readSummary();void readProvider();}
          if(!document.hidden)timer=setTimeout(poll,nextPollDelay(value));
        }
      }
    };
    const visibilityChanged=()=>{
      clearTimer();
      if(!document.hidden)void poll();
    };
    document.addEventListener("visibilitychange",visibilityChanged);void poll();
    return ()=>{stopped=true;controller?.abort();clearTimer();if(recentBusy)lastRecent.current=0;recentController?.abort();summaryController?.abort();trendController?.abort();providerController?.abort();document.removeEventListener("visibilitychange",visibilityChanged);};
  },[enabled,detail,admin,period,systemView,requestCost,clearPrivate]);
  return <Context.Provider value={{snapshot,recent,catalog,summary,work,workError,setSystemView,providerCosts,providerError,chartMode,setChartMode,trend,trendMode,setTrendMode,trendError,period,setPeriod,costs,costBusy,costError,requestCost,loadOlder,refreshing,historyError,summaryError}}>{children}</Context.Provider>;
}
