import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const out=await build({entryPoints:[new URL("../src/lib/push-policy.ts",import.meta.url).pathname],bundle:true,format:"esm",write:false,platform:"neutral",alias:{"@":new URL("../src",import.meta.url).pathname}});
const push=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
const keys={p256dh:"B"+"A".repeat(86),auth:"A".repeat(22)};

test("Device registration: https push services and well-formed keys only",()=>{
 assert.deepEqual(push.validSubscription({endpoint:"https://fcm.googleapis.com/fcm/send/x",keys}),{endpoint:"https://fcm.googleapis.com/fcm/send/x",...keys});
 for(const bad of [null,{},{endpoint:"http://push.example/x",keys},{endpoint:"https://u:p@push.example/x",keys},{endpoint:"https://push.example/"+"x".repeat(1000),keys},
  {endpoint:"https://push.example/x",keys:{p256dh:"short",auth:keys.auth}},{endpoint:"https://push.example/x",keys:{p256dh:keys.p256dh,auth:"a b"}}])
  assert.equal(push.validSubscription(bad),null,JSON.stringify(bad)?.slice(0,60));
});

test("Content like the e-mail: kind, title, link; approvals without subtitle; bundled when several",()=>{
 const chat={id:"chat:c1:1",kind:"direct",label:"Chat",title:"Neue Nachricht von Lena",context:"2 ungelesene Nachrichten",href:"/dashboard/chat?conversation=c1"};
 const approval={id:"approval:7",kind:"approval",label:"Freigabe",title:"Pia möchte eine E-Mail senden",context:"an kunde@example.test: Angebot",href:"/dashboard/inbox?approval=7"};
 assert.deepEqual(push.pushPayload([chat]),{title:"Chat",body:"Neue Nachricht von Lena · 2 ungelesene Nachrichten",url:"/dashboard/chat?conversation=c1",tag:"chat:c1:1"});
 const a=push.pushPayload([approval]);assert.equal(a.body,"Pia möchte eine E-Mail senden");assert.doesNotMatch(JSON.stringify(a),/kunde@example/);
 assert.deepEqual(push.pushPayload([chat,approval]),{title:"AI-XForce",body:"2 neue Nachrichten warten auf dich.",url:"/dashboard/inbox",tag:"inbox"});
 assert.equal(push.pushPayload([{...chat,href:"https://evil.example/x"}]).url,"/dashboard/inbox");
 assert.equal(push.pushPayload([{...chat,href:"//evil.example"}]).url,"/dashboard/inbox");
 assert.equal(push.pushPayload([]),null);
 // Chat: jede neue Nachricht ein neuer Merkschlüssel, gleiches tag ersetzt die Mitteilung auf dem Gerät.
 assert.equal(push.pushKey(chat),"chat:c1:1#2 ungelesene Nachrichten");assert.equal(push.pushKey(approval),"approval:7");
 assert.ok(push.isGone(410)&&push.isGone(404)&&!push.isGone(500));
});

test("Server: claim before send, forget only with a complete list, own devices only, key per installation",()=>{
 const s=read("src/lib/push-server.ts"),route=read("src/app/api/profile/push/route.ts");
 assert.match(s,/INSERT INTO ai_portal\.push_sent \(user_id, message_id\)\n    SELECT \$1, unnest\(\$2::TEXT\[\]\) ON CONFLICT DO NOTHING RETURNING message_id/);
 assert.match(s,/if \(!partial\) await portalDataPool\(\)\.query\("DELETE FROM ai_portal\.push_sent/);
 assert.match(s,/"push-vapid\.json"/);assert.match(s,/mode: 0o600, flag: "wx"/);assert.match(s,/linkSync\(tmp, path\)/);
 assert.match(s,/if \(isGone\(status\)\) await portalDataPool\(\)\.query\("DELETE FROM ai_portal\.push_subscriptions WHERE endpoint=\$1"/);
 assert.match(route,/guardWorkforceRequest\(request, \{ write: true \}\)/);assert.match(route,/sendPushToUser\(session\.user\.id, TEST_PUSH\)/);
 assert.match(route,/< 60_000\) return reply\(\{ error: "Bitte eine Minute bis zur nächsten Testnachricht warten\." \}, 429\)/);
 assert.match(route,/markInboxSeen\(session\.user\)/);
 assert.match(read("src/lib/notification-worker.ts"),/runPushCycle\(\)\.catch/);
 assert.match(read("src/app/api/chat/conversations/[id]/messages/route.ts"),/pushInboxSoon\(\[\.\.\.present, \.\.\.fresh\]\.filter\(u => u !== userId\)\)/);
 assert.match(read("src/components/signout-button.tsx"),/await disablePush\(\)\.catch\(\(\) => \{\}\);\n    await authClient\.signOut\(\)/);
});

test("Service worker: only same-origin paths open, no caching of the portal",()=>{
 const sw=read("public/push-sw.js");
 assert.match(sw,/const samePath = url => typeof url === "string" && \/\^\\\/\(\?!\\\/\)\/\.test\(url\) \? url : "\/dashboard\/inbox";/);
 assert.doesNotMatch(sw,/caches\.|addEventListener\("fetch"/);
 assert.match(read("next.config.ts"),/source: "\/push-sw\.js"/);
});
