import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {transformSync} from "esbuild";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const policy=await import("data:text/javascript;base64,"+Buffer.from(transformSync(read("src/lib/direct-policy.ts"),{loader:"ts",format:"esm"}).code).toString("base64"));
const id="00000000-0000-4000-8000-000000000001";

test("Direct messages: admins reach everyone, others only shared teams; replies to an admin who started",()=>{
 const me={id:"u1",admin:false,teamIds:["t1"]};
 assert.equal(policy.canSendDirect(me,{id:"u2",admin:false,teamIds:["t1","t2"]},false),true);
 assert.equal(policy.canSendDirect(me,{id:"u3",admin:false,teamIds:["t2"]},true),false);
 assert.equal(policy.canSendDirect(me,{id:"a1",admin:true,teamIds:[]},false),false);
 assert.equal(policy.canSendDirect(me,{id:"a1",admin:true,teamIds:[]},true),true);
 assert.equal(policy.canSendDirect({id:"a1",admin:true,teamIds:[]},{id:"u3",admin:false,teamIds:[]},false),true);
 assert.equal(policy.canSendDirect(me,{id:"u1",admin:false,teamIds:["t1"]},false),false);
 assert.equal(policy.canSendDirect(me,null,true),false);
});

test("Direct message requests are strict; text 1–4000 characters without control characters",()=>{
 assert.deepEqual(policy.parseDirectRequest({action:"send",to:"u2",id,content:"  Hallo\r\nWelt  "}),{action:"send",to:"u2",id,content:"Hallo\nWelt"});
 for(const bad of [{action:"send",to:"u2",id,content:""},{action:"send",to:"u2",id,content:"x".repeat(4001)},{action:"send",to:"u2",id:"1",content:"a"},{action:"send",to:"u2",id,content:"a\u0007"},{action:"send",to:"u2",id,content:"a",extra:1},{action:"read",to:""},{action:"delete",to:"u2"}])
  assert.equal(policy.parseDirectRequest(bad),null);
 assert.deepEqual(policy.parseDirectRequest({action:"hide",to:"u2"}),{action:"hide",to:"u2"});
 const p=policy.threadPair("zed","amy");assert.equal(p.userA,"amy");assert.equal(p.side("zed"),"b");
});

test("Inbox entries name the sender and count, never the text; one id per unread run",()=>{
 const rows=[{otherId:"u2",otherName:"Lena",unread:2,lastAt:"2026-12-13T09:00:00Z",firstUnreadAt:"2026-12-13T08:59:00Z"},{otherId:"u3",otherName:"Ben",unread:0,lastAt:"2026-12-13T09:00:00Z",firstUnreadAt:null}];
 const [m,...rest]=policy.directInboxMessages(rows);
 assert.equal(rest.length,0);assert.equal(m.kind,"direct");assert.equal(m.title,"Lena hat dir geschrieben");assert.equal(m.context,"2 ungelesene Nachrichten");
 assert.equal(m.href,"/dashboard/chat?dm=u2");assert.equal(m.id,"direct:u2:"+Date.parse("2026-12-13T08:59:00Z"));
 const mail=read("src/lib/notification-policy.ts");assert.match(mail,/m\.kind === "task" \|\| m\.kind === "direct" \? m\.context : ""/);
});

test("Direct message storage is portal-only, idempotent and separated from agent chats",()=>{
 const store=read("src/lib/direct-store.ts"),route=read("src/app/api/direct/route.ts"),ui=read("src/components/direct-messages.tsx"),inbox=read("src/lib/inbox-server.ts");
 assert.match(store,/ai_portal\.direct_threads/);assert.match(store,/ai_portal\.direct_messages/);assert.match(store,/ON CONFLICT \(id\) DO NOTHING/);assert.match(store,/m\.thread_id !== threadId \|\| m\.sender_id !== senderId/);
 assert.doesNotMatch(store+route,/fetch\(/);
 assert.match(route,/guardWorkforceRequest\(request, \{ write: true \}\)/);assert.match(route,/Gespräch nicht verfügbar\." \}, 404/);assert.match(route,/const publicPerson = \(p: DirectPerson\) =>/);
 assert.match(ui,/crypto\.randomUUID\(\)/);assert.match(ui,/document\.visibilityState!=="visible"/);assert.match(ui,/POLL_IDLE_LIMIT/);assert.match(ui,/lesen sie nicht/);
 assert.match(inbox,/listDirectThreads\(user\.id\)\.then\(directInboxMessages\)/);
 assert.match(read("src/components/direct-messages.css"),/\.dm-messages\{[^}]*overscroll-behavior:contain/);
});
