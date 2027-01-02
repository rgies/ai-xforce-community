import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {buildSync,transformSync} from "esbuild";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const live=await import("data:text/javascript;base64,"+Buffer.from(transformSync(read("src/lib/live-policy.ts"),{loader:"ts",format:"esm"}).code).toString("base64"));
const C="0b5f8c1e-2f4a-4c8e-9a51-1d2e3f4a5b6c";

test("NOTIFY payload: only a conversation id and valid user ids pass",()=>{
 assert.deepEqual(live.parseLiveNotice(JSON.stringify({c:C,u:["admin1","u2","u2"]})),{conversationId:C,users:["admin1","u2"]});
 for(const bad of [undefined,"",'{"c":"x","u":["a"]}',JSON.stringify({c:C,u:[]}),JSON.stringify({c:C,u:"a"}),JSON.stringify({c:C,u:["a b"]}),"{",JSON.stringify({c:C,u:["a"],pad:"x".repeat(9000)})])
  assert.equal(live.parseLiveNotice(bad),null,String(bad).slice(0,40));
});

test("SSE frames carry ids only, never content",()=>{
 assert.equal(live.sseFrame({kind:"chat",conversationId:C}),'event: chat\ndata: {"conversationId":"'+C+'"}\n\n');
 assert.equal(live.sseFrame({kind:"inbox"}),"event: inbox\ndata: {}\n\n");
});

test("Stream: signed-in only, bounded lifetime, pings, falls back when the database is down",()=>{
 const route=read("src/app/api/live/route.ts");
 assert.match(route,/if \(!session\) return NextResponse\.json\(\{ error: "Anmeldung erforderlich\." \}, \{ status: 401/);
 assert.match(route,/subscribeLive\(session\.user,/);assert.match(route,/setTimeout\(\(\) => stop\(\), LIVE_MAX_MS\)/);
 assert.match(route,/"Content-Type": "text\/event-stream; charset=utf-8"/);assert.match(route,/"X-Accel-Buffering": "no"/);
 assert.match(route,/event: ready/);assert.equal(live.LIVE_MAX_MS,600000);
});

test("Triggers notify participants of changed conversations; reading and pinning never notify",()=>{
 const store=read("src/lib/chat-store.ts");
 assert.match(store,/CREATE TRIGGER messages_live AFTER INSERT OR UPDATE OF status, content ON ai_portal\.messages/);
 assert.match(store,/CREATE TRIGGER members_live AFTER INSERT OR DELETE ON ai_portal\.conversation_members/);
 assert.match(store,/CREATE TRIGGER conversations_live AFTER DELETE ON ai_portal\.conversations/);
 assert.match(store,/PERFORM pg_notify\('\$\{LIVE_CHANNEL\}', json_build_object\('c', cid, 'u', users\)::text\)/);
 assert.doesNotMatch(store,/AFTER [A-Z ]*UPDATE ON ai_portal\.(conversation_members|conversations)/);
});

test("Workforce sources: checked per signed-in person (not per tab) once a minute, change only",()=>{
 const server=read("src/lib/live-server.ts");
 assert.match(server,/export const INBOX_CHECK_MS = 60_000;/);
 assert.match(server,/if \(entry\.fingerprint !== null && entry\.fingerprint !== next\) emit\(entry\.user\.id, \{ kind: "inbox" \}\)/);
 assert.match(server,/Symbol\.for\("ai-xforce\.live-server"\)/);
 const client=read("src/lib/live-client.ts"),chat=read("src/components/chat-panel.tsx");
 assert.match(client,/new EventSource\("\/api\/live"\)/);
 assert.match(chat,/if \(id && id === activeRef\.current\) retryHistoryRef\.current\?\.\(\);/);
});

test("Browser reopens the stream after the server answered with an error (502 while the portal restarts)",async()=>{
 const code=buildSync({entryPoints:[new URL("../src/lib/live-client.ts",import.meta.url).pathname],bundle:true,write:false,format:"esm"}).outputFiles[0].text;
 const streams=[],timers=[],sent=[];
 class FakeSource extends EventTarget{static CLOSED=2;readyState=1;constructor(url){super();assert.equal(url,"/api/live");streams.push(this);}fail(state){this.readyState=state;this.onerror();}ready(){this.readyState=1;this.dispatchEvent(new Event("ready"));}}
 globalThis.EventSource=FakeSource;
 globalThis.window={dispatchEvent:e=>sent.push(e.type),setTimeout:(run,ms)=>timers.push({run,ms})};
 try{
  const client=await import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));
  client.startLive();client.startLive();assert.equal(streams.length,1);
  streams[0].ready();assert.equal(client.isLiveConnected(),true);
  streams[0].fail(0);assert.equal(client.isLiveConnected(),false);assert.equal(timers.length,0,"browser reconnects itself");
  streams[0].fail(2);assert.deepEqual(timers.map(t=>t.ms),[10000]);
  timers[0].run();assert.equal(streams.length,2);client.startLive();assert.equal(streams.length,2);
  for(let i=1;i<7;i++){streams[i].fail(2);timers[i].run();}
  assert.deepEqual(timers.map(t=>t.ms),[10000,20000,40000,80000,160000,300000,300000]);
  sent.length=0;streams[7].ready();assert.equal(client.isLiveConnected(),true);assert.ok(sent.includes("aix:live-status")&&sent.length===2,"catches up once");
  streams[7].fail(2);assert.equal(timers[7].ms,10000,"delay starts over after success");
 }finally{delete globalThis.EventSource;delete globalThis.window;}
});
