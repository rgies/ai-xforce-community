import type { ExecutionRow, HistoryPage, WorkflowLabel } from "./activity-policy";
import { validExecutionTeamId } from "./team-contract";

/** Shared timing policy for the browser and the server-side presence cache. */
export const ACTIVE_POLL_MS = 5_000;
export const IDLE_POLL_MS = 10_000;
export const DIRECTORY_CACHE_MS = 60_000;

export type ActivityEntry = {agentId: string; status: "running" | "waiting"};
export type ScopedPendingEntry = {agentId:string; teamId:string; status:"pending"};
/** An explicitly claimed step of a live Team Runner; not a guessed child execution. */
export type ActiveTeamStep = {agentId:string;teamId:string;workerId:string};
export function parseActiveTeamSteps(value:unknown,active:readonly ExecutionRow[]|undefined):ActiveTeamStep[]|undefined {
  if(!Array.isArray(value)||value.length>200||!active)return undefined;
  const workers=new Set(active.filter(r=>r.status==="running"&&!r.stoppedAt).map(r=>r.executionId));
  const rows:ActiveTeamStep[]=[];
  for(const row of value){
    if(!row||!validExecutionTeamId(row.teamId)||typeof row.agentId!=="string"||!/^[A-Za-z0-9_-]{3,80}$/.test(row.agentId)||typeof row.workerId!=="string"||!workers.has(row.workerId))continue;
    rows.push({teamId:row.teamId,agentId:row.agentId,workerId:row.workerId});
  }
  return rows;
}
export type NetworkSnapshot = {
  scope: "workforce" | "personal" | "unavailable";
  entries: {agentId: string; status: ActivityEntry["status"] | "pending"}[];
  /** Owner-scoped, accepted portal chat requests; not confirmed n8n executions. */
  teamEntries?: ScopedPendingEntry[];
  activeTeamSteps?: ActiveTeamStep[];
  activeExecutions?: ExecutionRow[]; activeCount?:number; activeTruncated?:boolean;
  recent?:HistoryPage|null; catalog?:WorkflowLabel[]|null; revision?:string;
};

export function nextPollDelay(snapshot: NetworkSnapshot): number {
  return snapshot.scope !== "unavailable" && (snapshot.entries.some(e =>
    e.status === "running" || e.status === "waiting" || e.status === "pending") || (snapshot.teamEntries?.length??0)>0 || (snapshot.activeCount??0)>0)
    ? ACTIVE_POLL_MS : IDLE_POLL_MS;
}

/** One installation per portal process. Share concurrent loads and bound retries.
 * Cache failures briefly, but never return stale success after a failed refresh.
 * Replacing the key isolates credential/URL changes, including in-flight loads.
 */
export function createSingleFlightCache<T>(
  ttl: (value: T) => number,
  clock: () => number = Date.now,
  failureTtl = IDLE_POLL_MS,
) {
  type Slot = {key: string; expiresAt: number; promise: Promise<T>};
  let slot: Slot | undefined;
  return (key: string, load: () => Promise<T>): Promise<T> => {
    if (slot?.key === key && clock() < slot.expiresAt) return slot.promise;
    const entry: Slot = {
      key,
      expiresAt: Infinity,
      promise: Promise.resolve().then(load),
    };
    entry.promise = entry.promise.then(value => {
      entry.expiresAt = clock() + ttl(value);
      return value;
    }, error => {
      entry.expiresAt = clock() + failureTtl;
      throw error;
    });
    slot = entry;
    return entry.promise;
  };
}

/** Admin-only installation-wide data; never pass user grants or personal chats here. */
export type LiveActivityData={entries:ActivityEntry[];activeTeamSteps?:ActiveTeamStep[];activeExecutions?:ExecutionRow[];activeCount?:number;activeTruncated?:boolean};
export function createNetworkSnapshotReader(clock: () => number = Date.now) {
  const directoryCache = createSingleFlightCache<ReadonlySet<string>>(() => DIRECTORY_CACHE_MS, clock);
  const activityCache = createSingleFlightCache<LiveActivityData>(
    data => nextPollDelay({scope: "workforce", ...data}), clock,
  );
  return async (key:string,loadDirectoryIds:()=>Promise<ReadonlySet<string>>,loadActivity:()=>Promise<LiveActivityData>):Promise<LiveActivityData> => {
    const [allowed, activity] = await Promise.all([directoryCache(key,loadDirectoryIds),activityCache(key,loadActivity)]);
    const entries = new Map<string, ActivityEntry>();
    for (const e of activity.entries) {
      if (allowed.has(e.agentId) && (e.status === "running" || !entries.has(e.agentId))) {
        entries.set(e.agentId, {agentId: e.agentId, status: e.status});
      }
    }
    return {...activity,entries:[...entries.values()],activeTeamSteps:activity.activeTeamSteps?.filter(e=>allowed.has(e.agentId))};
  };
}
// Keep the compact entry reader contract for existing integrations and regression tests.
export function createNetworkActivityReader(clock:()=>number=Date.now){
  const read=createNetworkSnapshotReader(clock);
  return async (key:string,dir:()=>Promise<ReadonlySet<string>>,activity:()=>Promise<ActivityEntry[]>)=>
    (await read(key,dir,async()=>({entries:await activity()}))).entries;
}
