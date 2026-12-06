import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";

const out=await build({entryPoints:["src/lib/network-polling-policy.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {createSingleFlightCache,createNetworkActivityReader,nextPollDelay,ACTIVE_POLL_MS,IDLE_POLL_MS,DIRECTORY_CACHE_MS}=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
const running={agentId:"agent-a",status:"running"}, waiting={agentId:"agent-a",status:"waiting"};
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject};};

test("Adaptive polling uses 5 seconds for active, waiting and pending; 10 seconds for idle or unavailable",()=>{
  assert.equal(ACTIVE_POLL_MS,5000);
  assert.equal(IDLE_POLL_MS,10000);
  assert.equal(DIRECTORY_CACHE_MS,60000);
  for(const entry of [running,waiting])assert.equal(nextPollDelay({scope:"workforce",entries:[entry]}),5000);
  assert.equal(nextPollDelay({scope:"personal",entries:[{agentId:"agent-a",status:"pending"}]}),5000);
  assert.equal(nextPollDelay({scope:"workforce",entries:[],teamEntries:[{agentId:"agent-a",teamId:"default",status:"pending"}]}),5000);
  for(const scope of ["workforce","personal","unavailable"])assert.equal(nextPollDelay({scope,entries:[]}),10000);
  assert.equal(nextPollDelay({scope:"unavailable",entries:[running]}),10000);
});

test("Concurrent admin requests share one load per cache, with separate idle/activity and directory expiry",async()=>{
  let now=0,directoryCalls=0,activityCalls=0,entries=[];
  const read=createNetworkActivityReader(()=>now);
  const dir=async()=>{directoryCalls++;return new Set(["agent-a"]);};
  const activity=async()=>{activityCalls++;return entries;};
  const poll=()=>read("installation",dir,activity);
  assert.deepEqual(await Promise.all(Array.from({length:10},poll)),Array(10).fill([]));
  assert.deepEqual([directoryCalls,activityCalls],[1,1]);
  now=9999;await poll();assert.deepEqual([directoryCalls,activityCalls],[1,1]);
  now=10000;entries=[waiting,running,{agentId:"agent-hidden",status:"running"}];
  assert.deepEqual(await Promise.all([poll(),poll()]),[[running],[running]]);
  assert.deepEqual([directoryCalls,activityCalls],[1,2]);
  now=14999;assert.deepEqual(await poll(),[running]);
  now=15000;entries=[];assert.deepEqual(await poll(),[]);
  assert.deepEqual([directoryCalls,activityCalls],[1,3]);
  now=60000;await poll();assert.deepEqual([directoryCalls,activityCalls],[2,4]);
});

test("Failure never returns expired successful data; retries share short backoff",async()=>{
  let now=0,calls=0,fail=false;
  const read=createNetworkActivityReader(()=>now);
  const dir=async()=>new Set(["agent-a"]);
  const activity=async()=>{calls++;if(fail)throw Error("offline");return [running];};
  const poll=()=>read("a",dir,activity);
  assert.deepEqual(await poll(),[running]);
  now=5000;fail=true;
  const errors=await Promise.allSettled([poll(),poll(),poll()]);
  assert.ok(errors.every(x=>x.status==="rejected"));assert.equal(calls,2);
  now=14999;await assert.rejects(poll(),/offline/);assert.equal(calls,2);
  now=15000;fail=false;assert.deepEqual(await poll(),[running]);assert.equal(calls,3);
});

test("Directory failure fails closed; revoked IDs are removed on refresh even when activity cache is warm",async()=>{
  let now=0,allowed=new Set(["agent-a"]),fail=false;
  const read=createNetworkActivityReader(()=>now);
  const poll=()=>read("a",async()=>{if(fail)throw Error("directory down");return allowed;},async()=>[running]);
  assert.deepEqual(await poll(),[running]);
  now=59000;assert.deepEqual(await poll(),[running]);
  now=60000;allowed=new Set();assert.deepEqual(await poll(),[]);
  now=120000;fail=true;await assert.rejects(poll(),/directory down/);
});

test("Configuration key changes isolate cached values and outstanding requests",async()=>{
  let now=0;
  const old=deferred();
  const cache=createSingleFlightCache(()=>60000,()=>now);
  const oldRequest=cache("old-key",()=>old.promise);
  const fresh=cache("new-key",async()=>"new");
  assert.equal(await fresh,"new");
  old.resolve("old");
  assert.equal(await oldRequest,"old");
  assert.equal(await cache("new-key",async()=>{throw Error("must not reload");}),"new");
  assert.equal(await cache("third-key",async()=>"third"),"third");
});

test("Only authenticated admins share the cache; personal fallback still reads the user's own rows",()=>{
  const route=readFileSync("src/app/api/workforce/network-activity/route.ts","utf8");
  assert.ok(route.indexOf("if (!session)")<route.indexOf("if (isAdministrator(session.user.role))"));
  assert.ok(route.indexOf("if (isAdministrator(session.user.role))")<route.indexOf("const livePromise = readSharedActivity("));
  assert.match(route,/installationKey\(config\)/);
  assert.match(route,/config.directoryUrl, config.headerToken, config.updatedAt/);
  assert.match(route,/c.user_id=\$1/);
  assert.match(route,/\[userId\]/);
  assert.match(route,/readOwnPending\(session.user.id,session.user.role,config.directoryUrl\)/);
  assert.match(route,/canUseAgent\(grants,r.agentId\)/);
  assert.match(route,/d.complete !== true/);
  assert.match(route,/"Cache-Control":"no-store"/);
});

test("Hidden tabs cancel polling timers; visible tabs resume immediately without overlapping requests",()=>{
  const ui=readFileSync("src/components/activity-provider.tsx","utf8");
  assert.match(ui,/if\(stopped\|\|inFlight\|\|document.hidden\)return/);
  assert.match(ui,/if\(!document.hidden\)timer=setTimeout\(poll,nextPollDelay\(value\)\)/);
  assert.match(ui,/const visibilityChanged=\(\)=>\{\s*clearTimer\(\);\s*if\(!document.hidden\)void poll\(\)/);
  assert.match(ui,/removeEventListener\("visibilitychange",visibilityChanged\)/);
  assert.match(ui,/controller\?\.abort\(\);clearTimer\(\)/);
});
