import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const policy = new URL("../src/lib/approval-policy.ts", import.meta.url).href;
const run = code => {
  const r = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", code], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
};

test("chat approvals: only own approvals from exactly this conversation, open ones as card, oldest first", () => run(`
  import {parseApproval as one,chatApprovals,CHAT_CONTINUE_MS} from ${JSON.stringify(policy)};
  import assert from "node:assert/strict";
  const S="a".repeat(40),O="b".repeat(40),now=Date.parse("2026-12-17T12:00:00Z");
  const origin=s=>({session:s,agentId:"C28aflaCC3e6Y8Ex",teamId:"global"});
  const base={tool:"LinkedIn_Post",effect:"external",args:{text:"Hallo"},agentName:"Marc",requestedByMe:true,canDecide:true,forMe:true,result:{secret:1}};
  const list=[
    one({...base,id:3,status:"pending",createdAt:"2026-12-17T11:30:00Z",origin:origin(S)}),
    one({...base,id:2,status:"executing",createdAt:"2026-12-17T11:00:00Z",origin:origin(S)}),
    one({...base,id:4,status:"pending",createdAt:"2026-12-17T11:10:00Z",origin:origin(O)}),
    one({...base,id:5,status:"pending",createdAt:"2026-12-17T11:10:00Z",requestedByMe:false,origin:origin(S)}),
    one({...base,id:6,status:"executed",createdAt:"2026-12-17T10:00:00Z",origin:origin(S),decidedAt:"2026-12-17T11:55:00Z",followup:{status:"running"}}),
    one({...base,id:7,status:"rejected",createdAt:"2026-12-17T10:00:00Z",origin:origin(S),decidedAt:"2026-12-17T11:00:00Z",followup:{status:"running"}}),
    one({...base,id:8,status:"executed",agentName:"Pia",createdAt:"2026-12-17T10:00:00Z",origin:origin(S),decidedAt:"2026-12-17T11:58:00Z",followup:{status:"done",reply:"ok"}}),
  ];
  const r=chatApprovals(list,S,now);
  assert.deepEqual(r.approvals.map(a=>a.id),[2,3]);
  // Herkunft, Fortsetzung und Ergebnis bleiben auf dem Server.
  for(const a of r.approvals){assert.equal(a.origin,null);assert.equal(a.followup,null);assert.equal(a.result,null);}
  // Weiterarbeiten nur kurz nach der Entscheidung und nur, solange die Fortsetzung läuft.
  assert.deepEqual(r.continuing,["Marc"]);
  assert.ok(CHAT_CONTINUE_MS>=10*60_000);
  assert.deepEqual(chatApprovals(list,"c".repeat(40),now),{approvals:[],continuing:[]});
  assert.deepEqual(chatApprovals([],S,now),{approvals:[],continuing:[]});
`));

test("chat approvals: browser checks the answer strictly and keeps only open or running ones", () => run(`
  import {parseChatApprovals as p} from ${JSON.stringify(policy)};
  import assert from "node:assert/strict";
  const a={id:3,status:"pending",tool:"LinkedIn_Post",effect:"external",args:{},agentName:"Marc",requestedByMe:true,canDecide:true,forMe:true};
  const r=p({version:1,approvals:[a,{...a,id:4,status:"executed"},{bogus:1}],continuing:["Marc",5,""],names:{x:"Rudi",y:7},delivered:2});
  assert.deepEqual(r.approvals.map(x=>x.id),[3]);
  assert.equal(r.approvals[0].canDecide,true);
  assert.deepEqual(r.continuing,["Marc"]);
  assert.deepEqual(r.names,{x:"Rudi"});
  assert.equal(r.delivered,2);
  assert.equal(p({version:1,approvals:[],delivered:-1}).delivered,0);
  for(const bad of [null,{},{version:2,approvals:[]},{version:1,approvals:{}}])assert.throws(()=>p(bad));
`));

test("chat approvals server: conversation access checked, session like the chat, decisions through the same POST", () => {
  const route = read("src/app/api/workforce/approvals/route.ts"), server = read("src/lib/inbox-server.ts");
  assert.match(route, /if \(!validChatUuid\(conversationId\)\) return reply/);
  assert.match(route, /conversationAccess\(ctx\.user\.id, conversationId\)/);
  assert.match(route, /if \(!access\) return reply\(\{ error: "Gespräch nicht gefunden\." \}, 404\)/);
  // Ohne Approvals API keine Fehlermeldung im Chat.
  assert.match(route, /error\.unavailable\) return reply\(\{ version: 1, approvals: \[\]/);
  // Gleiche Sitzung wie der Chat (Besitzer + Gespräch); Ergebnisse werden wie in der Nachrichtenzentrale zugestellt.
  assert.match(server, /update\(ownerId \+ "\\0" \+ conversationId\)\.digest\("hex"\)\.slice\(0, 40\)/);
  assert.match(read("src/app/api/workforce/chat/route.ts"), /update\(\(access\?\.ownerId \?\? userId\) \+ "\\0" \+ conversationId\)/);
  assert.match(server, /deliverApprovalOutcomes\(user, ctx\.config, list\)\.catch\(\(\) => 0\)/);
  // Nur ein schreibender Endpunkt für Entscheidungen: derselbe wie auf der Freigabeseite.
  assert.equal(route.match(/export async function POST/g)?.length, 1);
});

test("chat approvals interface: card in the thread, one call per click, never retried, inbox stays", () => {
  const ui = read("src/components/chat-approvals.tsx"), css = read("src/components/chat-approvals.css"), chat = read("src/components/chat-panel.tsx");
  assert.match(chat, /<ChatApprovals conversationId=\{activeConversationId\}/);
  assert.equal(ui.match(/fetch\("\/api\/workforce\/approvals", \{ method: "POST"/g)?.length, 1);
  assert.match(ui, /if \(busy !== null\) return;/);
  assert.match(ui, /decision === "reject" \? note : ""/);
  assert.doesNotMatch(ui, /window\.(confirm|alert|prompt)|"revise"/);
  // Nach der Entscheidung Sprechblase neu zählen; Hinweise der Nachrichtenzentrale laden die Karte nach.
  assert.match(ui, /window\.dispatchEvent\(new Event\(INBOX_EVENT\)\)/);
  assert.match(ui, /window\.addEventListener\(INBOX_EVENT, onInbox\)/);
  assert.match(ui, /polls\.current >= POLL_MAX/);
  // Die Nachrichtenzentrale bleibt der Standardweg und wird verlinkt.
  assert.match(ui, /href=\{"\/dashboard\/inbox\/approvals\/" \+ a\.id\}/);
  assert.match(read("src/components/inbox.tsx"), /confirmAction\(\{ title: "Anfrage freigeben\?"/);
  assert.match(css, /overscroll-behavior:contain/);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(/);
});

test("chat approvals: a new open approval scrolls the thread so the card is visible", () => {
  const card = read("src/components/chat-approvals.tsx"), panel = read("src/components/chat-panel.tsx");
  assert.match(card, /a\.status === "pending" && !seen\.current\.has\(a\.id\)/);
  assert.match(card, /layout\.current\(fresh\)/);
  assert.match(panel, /function followThread\(force = false\) \{\s*if \(force\) stickToBottom\.current = true;/);
  assert.match(panel, /requestAnimationFrame\(run\)/);
});

// 2026-12-23: Ein Abruf ohne Änderung zeichnet nicht neu; hing das Nachsehen an `data`, endete es und „arbeitet weiter“ blieb stehen.
test("chat approvals: polling continues while nothing changes, for as long as the server can report work", () => {
  const ui = read("src/components/chat-approvals.tsx"), effect = ui.slice(ui.indexOf("const working ="), ui.indexOf("// Eine neue offene Freigabe"));
  assert.match(effect, /setInterval\(/);
  assert.match(effect, /clearInterval\(timer\)/);
  assert.match(effect, /\}, \[working, conversationId, load\]\);/);
  assert.match(ui, /POLL_MAX = CHAT_CONTINUE_MS \/ POLL_MS \+ 1/);
});

test("task proposal: own wording, link to the created task, no other tool can pose as proposal", () => run(`
  import {parseApproval as one,approvalReason,approvalOutcomeText,createdTaskId,displayFields,isTaskProposal,proposalCard} from ${JSON.stringify(policy)};
  import assert from "node:assert/strict";
  const display=${JSON.stringify(JSON.parse(JSON.parse(read("n8n/workflows/agent-tools.json")).nodes.find(n => n.name === "Task_Create").parameters.workflowInputs.value.display))};
  const payload=JSON.stringify({task:{title:"Webinar",description:"Plane es",assigneeType:"team",assigneeId:"default"}});
  const base={id:9,status:"pending",tool:"Task_Create",effect:"internal",args:{tool:"Task_Create",mode:"propose",reason:"Konzept, Text und Seite.",payload},agentName:"Marc",level:5,requestedByMe:true,canDecide:true,forMe:true,display};
  const a=one(base);
  assert.equal(isTaskProposal(a),true);
  assert.match(approvalReason(a),/^Vorschlag von Marc\\./);
  assert.deepEqual(displayFields(a,{default:"Marketing"},x=>x).map(f=>[f.label,f.value]),[["Titel","Webinar"],["Begründung","Konzept, Text und Seite."],["Anweisung","Plane es"],["Art","Teamauftrag"],["Zuständig","Marketing"]]);
  const done=one({...base,status:"executed",result:[{ok:true,task:{id:42}}]});
  assert.equal(createdTaskId(done),42);
  assert.equal(approvalOutcomeText(done),"**Aufgabe angelegt:** Webinar · [Aufgabe öffnen](/dashboard/tasks?task=42) · [Freigabe Nr. 9](/dashboard/inbox/approvals/9)");
  assert.equal(approvalOutcomeText(one({...base,status:"executed",result:[{ok:false,error:"Aufgabenparameter ungültig."}]})),"**Aufgabe nicht angelegt:** Webinar · Fehler: Aufgabenparameter ungültig. · [Freigabe Nr. 9](/dashboard/inbox/approvals/9)");
  assert.equal(approvalOutcomeText(one({...base,status:"rejected"})),"**Vorschlag abgelehnt:** Webinar · [Freigabe Nr. 9](/dashboard/inbox/approvals/9)");
  assert.match(approvalOutcomeText(one({...base,status:"rejected",note:"lieber als Team"})),/ · Grund: lieber als Team · /);
  assert.match(approvalOutcomeText(one({...base,status:"expired"})),/^\\*\\*Vorschlag abgelaufen:/);
  // Kompakte Karte: nichts Freizugebendes geht verloren.
  const c=proposalCard(a,{default:"Marketing"},x=>x);
  assert.deepEqual(c,{title:"Webinar",reason:"Konzept, Text und Seite.",who:"Marketing · Teamauftrag",when:"Du startest sie selbst",details:[{label:"Anweisung",value:"Plane es",long:false}]});
  const timed=t=>proposalCard(one({...base,args:{...base.args,payload:JSON.stringify({task:{title:"W",assigneeType:"agent",assigneeId:"x1",...t}})}}),{x1:"Tessa"},x=>"D").when;
  assert.equal(timed({triggerType:"recurring",schedule:{firstAt:"2026-12-28T08:00:00Z",frequency:"weekly"}}),"Wöchentlich, erstmals D");
  assert.equal(timed({triggerType:"once",schedule:{firstAt:"2026-12-28T08:00:00Z",frequency:"once"}}),"Einmalig, D");
  assert.equal(proposalCard(one({...base,args:{...base.args,mode:"write"}}),{},x=>x),null);
  for(const result of [null,[{ok:false,task:{id:42}}],[{ok:true,task:{id:"42"}}],{truncated:true}])assert.equal(createdTaskId(one({...base,status:"executed",result})),null);
  assert.equal(isTaskProposal(one({...base,args:{mode:"write",payload}})),false);
  assert.equal(isTaskProposal(one({...base,tool:"LinkedIn_Post"})),false);
  assert.equal(isTaskProposal(one({...base,effect:"external"})),false);
`));
