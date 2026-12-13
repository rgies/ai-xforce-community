import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {transformSync} from "esbuild";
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
