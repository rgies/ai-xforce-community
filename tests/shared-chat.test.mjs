import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {transformSync} from "esbuild";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const load=p=>import("data:text/javascript;base64,"+Buffer.from(transformSync(read(p),{loader:"ts",format:"esm"}).code).toString("base64"));
const direct=await load("src/lib/direct-policy.ts"),shared=await load("src/lib/shared-chat-policy.ts");

test("People in chat: admins reach everyone, others only shared teams; reply to an admin who started",()=>{
 const me={id:"u1",admin:false,teamIds:["t1"]};
 assert.equal(direct.canSendDirect(me,{id:"u2",admin:false,teamIds:["t1","t2"]},false),true);
 assert.equal(direct.canSendDirect(me,{id:"u3",admin:false,teamIds:["t2"]},true),false);
 assert.equal(direct.canSendDirect(me,{id:"a1",admin:true,teamIds:[]},false),false);
 assert.equal(direct.canSendDirect(me,{id:"a1",admin:true,teamIds:[]},true),true);
 assert.equal(direct.canSendDirect({id:"a1",admin:true,teamIds:[]},{id:"u3",admin:false,teamIds:[]},false),true);
 assert.equal(direct.canSendDirect(me,{id:"u1",admin:false,teamIds:["t1"]},false),false);
});

test("Recipients and @mentions for people",()=>{
 assert.equal(shared.personRecipient("u2"),"person:u2");assert.equal(shared.recipientPersonId("person:u2"),"u2");assert.equal(shared.recipientPersonId("pia"),null);
 const people=[{id:"1",name:"Lena"},{id:"2",name:"Lena Müller"},{id:"3",name:"Ben"}];
 assert.equal(shared.leadingPersonMention("@Lena Müller hallo",people).id,"2");assert.equal(shared.leadingPersonMention("@Lena hallo",people).id,"1");
 assert.equal(shared.leadingPersonMention("@Bend",people),null);assert.equal(shared.leadingPersonMention("hallo @Ben",people),null);
});

test("Agents in a shared conversation get what people wrote since their last answer, bounded",()=>{
 const msg=shared.sharedConversationMessage("Robert","@Pia fass zusammen",[{name:"Lena",text:"Einstieg kürzen?"},{name:"Robert",text:"Ja,\n gern"}]);
 assert.match(msg,/^\[Gemeinsames Gespräch/);assert.match(msg,/Lena: Einstieg kürzen\?\nRobert: Ja, gern\n\nNachricht von Robert:\n@Pia fass zusammen$/);
 const long=shared.sharedConversationMessage("A","x",Array.from({length:30},(_,i)=>({name:"B",text:"y".repeat(400)+i})));
 assert.ok(long.length<shared.SHARED_CONTEXT_MAX_CHARS+300);assert.match(long,/y29$/m);
 const route=read("src/app/api/workforce/chat/route.ts");
 assert.match(route,/\.update\(\(access\?\.ownerId \?\? userId\) \+ "\\0" \+ conversationId\)/);assert.match(route,/message: agentMessage/);
});

test("Inbox entries name the sender and count, never text or title; one id per unread run",()=>{
 const [m,...rest]=direct.sharedInboxMessages([{conversationId:"c1",fromName:"Lena",unread:2,firstUnreadAt:"2026-12-13T08:59:00Z",lastAt:"2026-12-13T09:00:00Z"},{conversationId:"c2",fromName:"Ben",unread:0,firstUnreadAt:"2026-12-13T08:59:00Z",lastAt:"2026-12-13T09:00:00Z"}]);
 assert.equal(rest.length,0);assert.equal(m.kind,"direct");assert.equal(m.title,"Neue Nachricht von Lena");assert.equal(m.context,"2 ungelesene Nachrichten");
 assert.equal(m.href,"/dashboard/chat?conversation=c1");assert.equal(m.id,"chat:c1:"+Date.parse("2026-12-13T08:59:00Z"));
 assert.match(read("src/lib/inbox-server.ts"),/unreadSharedConversations\(user\.id\)\.then\(sharedInboxMessages\)/);
});

test("Shared conversations: members stored in the portal, people messages without agent call, DMs migrated",()=>{
 const store=read("src/lib/chat-store.ts"),route=read("src/app/api/chat/conversations/[id]/messages/route.ts"),item=read("src/app/api/chat/conversations/[id]/route.ts"),ui=read("src/components/chat-panel.tsx");
 assert.match(store,/ai_portal\.conversation_members/);assert.match(store,/to_regclass\('ai_portal\.direct_threads'\)/);assert.match(store,/ON CONFLICT \(id\) DO NOTHING;\n.*\n.*\n          ALTER TABLE ai_portal\.direct_messages RENAME TO direct_messages_migrated;\n          ALTER TABLE ai_portal\.direct_threads RENAME TO direct_threads_migrated;\n        END IF;/);
 assert.match(store,/input\.agentId\?"pending":"completed"/);
 assert.match(route,/guardWorkforceRequest\(request, \{ write: true \}\)/);assert.match(route,/canSendDirect\(viewer, people\.get\(u\) \?\? null, false\)/);assert.doesNotMatch(route,/createWorkforceGateway|sendMessage/);
 assert.match(read("src/app/api/chat/people/route.ts"),/image: p\.image/);
 assert.match(item,/leaveConversation\(userId, id\)/);assert.match(item,/markConversationRead\(userId, id\)/);
 assert.match(ui,/shared && !live && Date\.now\(\) - lastChange < 30 \* 60_000/);assert.match(ui,/"Verlassen" : "Löschen"/);
});

test("Chat always shows the AI and storage notice above the composer",()=>{
 const ui=read("src/components/chat-panel.tsx");
 assert.match(ui,/<div className="chat-dock">\n.*\n      <p className="chat-notice">\{activeConversation\?\.private \? "[^"]*nur für dich, ohne Company Brain\." : "KI kann Fehler machen\. Inhalte können gespeichert werden\."\}<\/p>\n      <div className="chat-composer"/);
});
