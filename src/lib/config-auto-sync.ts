/** Configuration views: refresh on return, never poll or overwrite an open editor. */
export const CONFIG_SYNC_MIN_INTERVAL_MS=30_000;
export function shouldAutoSync({now,lastAttempt,visible,blocked}:{now:number;lastAttempt:number;visible:boolean;blocked:boolean}){
  return visible&&!blocked&&now-lastAttempt>=CONFIG_SYNC_MIN_INTERVAL_MS;
}
