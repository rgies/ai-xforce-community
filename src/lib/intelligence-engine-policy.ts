import {isTerminal,mergeExecutionRows,type ExecutionRow,type HistoryPage} from "./activity-policy";
import type {NetworkSnapshot} from "./network-polling-policy";

export type EngineMode="running"|"waiting"|"idle"|"unavailable"|"uncertain";
export function engineView(snapshot:NetworkSnapshot,recent:HistoryPage|null){
  if(snapshot.scope!=="workforce"||snapshot.activeExecutions===undefined)
    return {mode:"unavailable" as EngineMode,current:null,latest:null,count:0,partial:false};
  const history=recent?.rows??[];
  const completed=history.filter(isTerminal);
  const latest=[...completed].sort((a,b)=>(b.stoppedAt??"").localeCompare(a.stoppedAt??"")||b.executionId.length-a.executionId.length||b.executionId.localeCompare(a.executionId))[0]??null;
  const terminalIds=new Set(completed.map(r=>r.executionId));
  // Never infer live work from stale history. A confirmed terminal result wins a racing snapshot.
  const active=mergeExecutionRows(snapshot.activeExecutions).filter(r=>!terminalIds.has(r.executionId));
  const running=active.filter(r=>r.status==="running");
  const waiting=active.filter(r=>r.status==="waiting"||r.status==="new");
  const current:ExecutionRow|null=running[0]??waiting[0]??null;
  const count=running.length+waiting.length;
  const partial=!!snapshot.activeTruncated||(snapshot.activeCount??count)>count;
  const mode:EngineMode=running.length?"running":waiting.length?"waiting":partial||active.length>0||snapshot.activeExecutions.length>0?"uncertain":"idle";
  return {mode,current,latest,count,partial};
}
export function completionFlash(previous:string|null,latest:ExecutionRow|null){
  if(!previous||!latest||previous===latest.executionId)return null;
  if(latest.status==="success")return "success";
  if(latest.status==="error"||latest.status==="crashed")return "error";
  return null;
}
