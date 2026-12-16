import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const policy = new URL("../src/lib/approval-policy.ts", import.meta.url).href;
const gateway = new URL("../src/lib/approval-gateway.ts", import.meta.url).href;
const run = code => {
  const r = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", code], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
};
const ME = "portal:" + "a".repeat(40);

test("decision input: only id, decision and note; identity never comes from the browser", () => run(`
  import {parseApprovalDecision as p,approvalViewer,approvalRole,APPROVAL_ID} from ${JSON.stringify(policy)};
  import assert from "node:assert/strict";
  assert.deepEqual(p({id:7,decision:"approve"}),{id:7,decision:"approve",note:""});
  assert.deepEqual(p({id:7,decision:"reject",note:"  später  "}),{id:7,decision:"reject",note:"später"});
  for(const bad of [null,[],{},{id:"7",decision:"approve"},{id:0,decision:"approve"},{id:1.5,decision:"approve"},{id:7,decision:"revise",note:"x"},
    {id:7,decision:"execute"},{id:7,decision:"reject",note:5},{id:7,decision:"reject",note:"x".repeat(2001)},{id:7,decision:"reject",note:"a\\u0007"},
    {id:7,decision:"approve",actor:{personId:"${ME}",role:"admin"}},{id:7,decision:"approve",viewer:{}},{id:7,decision:"approve",personId:"${ME}"}])
    assert.equal(typeof p(bad),"string",JSON.stringify(bad));
  assert.equal(approvalRole("admin"),"admin");assert.equal(approvalRole("operator"),"operator");assert.equal(approvalRole("user,operator"),"operator");
  assert.equal(approvalRole("user"),"member");assert.equal(approvalRole(null),"member");assert.equal(approvalRole("administrator"),"member");
  assert.deepEqual(approvalViewer("${ME}","user"),{personId:"${ME}",role:"member"});
  assert.throws(()=>approvalViewer("portal:abc","admin"));assert.throws(()=>approvalViewer("rudi","admin"));
  for(const id of ["1","42","999999999999999"])assert.ok(APPROVAL_ID.test(id));
  for(const id of ["0","01","-1","1.5","1e3","","1 ","9999999999999999"])assert.ok(!APPROVAL_ID.test(id),id);
`));

test("projection: strict contract, decisions only on open approvals, nothing shortened", () => run(`
  import {parseApproval as one,parseApprovalList as list,parseApprovalDetail as detail,parseDecisionResult as result,argEntries,argPreview,approvalReason,approvalTitle} from ${JSON.stringify(policy)};
  import assert from "node:assert/strict";
  const raw={id:15,status:"pending",tool:"LinkedIn_Post",effect:"external",args:{title:"Hallo",content:"x".repeat(5000)},agentName:"Rudi",level:4,taskId:null,
    initiatorName:"Ada",requestedByMe:true,forMe:true,canDecide:true,decidedByName:null,note:null,result:null,createdAt:"2026-12-11T13:24:00.000Z",decidedAt:null,executedAt:null,expiresAt:"2026-12-18T13:24:00.000Z",secret:"x"};
  const a=one(raw);assert.equal(a.id,15);assert.equal(a.args.content.length,5000);assert.equal("secret" in a,false);assert.equal(a.forMe,true);assert.equal(a.canDecide,true);
  // Die Fassade darf bei abgeschlossenen Freigaben kein Entscheidungsrecht mehr durchreichen.
  for(const status of ["expired","approved","executing","executed","failed","rejected","changes_requested"]){const b=one({...raw,status});assert.equal(b.canDecide,false,status);assert.equal(b.forMe,false,status);}
  for(const bad of [{...raw,id:"15"},{...raw,id:0},{...raw,status:"open"},{...raw,effect:"write"},{...raw,tool:"Linked In"},{...raw,tool:""},{...raw,agentName:""},{...raw,agentName:"a\\u0000b"},null,[]])
    assert.equal(one(bad),null,JSON.stringify(bad)?.slice(0,80));
  assert.equal(one({...raw,level:9}).level,null);assert.equal(one({...raw,args:"x"}).args.constructor,Object);assert.equal(one({...raw,createdAt:"gestern"}).createdAt,null);
  assert.equal(list({version:1,approvals:[raw,{...raw,id:"x"},{...raw,id:16}],openForMe:2}).length,2);
  assert.throws(()=>list({approvals:[raw]}));assert.throws(()=>list({version:1,approvals:"x"}));
  assert.equal(detail({version:1,approval:raw},15).id,15);assert.throws(()=>detail({version:1,approval:raw},16));assert.throws(()=>detail({version:1,error:"x"},15));
  assert.deepEqual(result({version:1,id:15,status:"executed",result:{ok:true}},15),{id:15,status:"executed",result:{ok:true}});
  assert.throws(()=>result({version:1,id:16,status:"executed"},15));assert.throws(()=>result({version:1,id:15,status:"done"},15));
  const e=argEntries({content:"Zeile 1\\nZeile 2",title:"Hallo",n:3,list:["a","b"],empty:"",none:null,nothing:[]});
  assert.deepEqual(e.map(x=>x.key),["list","n","title","content"]);assert.equal(e[3].value,"Zeile 1\\nZeile 2");assert.equal(e[1].value,"3");assert.equal(e[0].value,"a, b");
  // Als JSON-Zeichenkette durchgereichte Parameter werden entpackt; leere Felder entfallen, Werte bleiben vollständig.
  const payload=JSON.stringify({task:{title:"Freigabetest",description:"x".repeat(300),tags:[],dueAt:null,schedule:null,assigneeType:"agent"}});
  const n=argEntries({tool:"Task_Create",mode:"write",payload});
  assert.deepEqual(n.map(x=>x.key),["mode","payload › task › assigneeType","payload › task › title","tool","payload › task › description"]);
  assert.equal(n[4].value.length,300);
  assert.deepEqual(argEntries({payload:"{kein json}"}).map(x=>x.value),["{kein json}"]);assert.deepEqual(argEntries({payload:'{"assignments":true}'}),[{key:"payload › assignments",value:"true",long:false}]);
  assert.equal(argPreview({tool:"Task_Create",mode:"write",payload}),"Freigabetest");
  assert.equal(argPreview({content:"Text",title:" Mein  Titel "}),"Mein Titel");assert.equal(argPreview({b:"zwei",a:"eins"}),"eins");assert.equal(argPreview({n:1}),"1");assert.equal(argPreview({}),"");
  assert.equal(argPreview({tool:"X",text:"kurz"}),"kurz");assert.equal(argPreview({mode:"a",body:"y".repeat(60),zeta:"z"}),"y".repeat(60));
  assert.equal(argPreview({title:"x".repeat(500)}).length,160);
  assert.equal(approvalTitle(a),"Rudi möchte „LinkedIn Post“ ausführen");
  assert.equal(approvalReason(a),"Rudi darf Aktionen mit Wirkung nach außen nur mit Zustimmung ausführen (Autonomiestufe 4 „Freigabe bei Außenwirkung“).");
  assert.equal(approvalReason({agentName:"Ted",level:3,effect:"internal"}),"Ted darf Änderungen im System nur mit Zustimmung ausführen (Autonomiestufe 3 „Ausführen mit Freigabe“).");
  assert.equal(approvalReason({agentName:"Ted",level:null,effect:"external"}),"Ted darf Aktionen mit Wirkung nach außen nur mit Zustimmung ausführen.");
  assert.equal(a.display,null);
`));

test("inbox: only what waits on this user, newest first, each message links to the place to act", () => run(`
  import {parseApproval as one,approvalMessages,sprintMessages,sortInbox} from ${JSON.stringify(policy)};
  import assert from "node:assert/strict";
  const base={status:"pending",tool:"Blog_Publish",effect:"external",args:{title:"Artikel"},agentName:"Rudi",level:4,createdAt:"2026-12-11T10:00:00Z"};
  const mine=one({...base,id:1,forMe:true,canDecide:true,initiatorName:"Ada"}),foreign=one({...base,id:2,forMe:false,canDecide:true}),done=one({...base,id:3,status:"executed",forMe:true,canDecide:true});
  const m=approvalMessages([mine,foreign,done]);
  assert.deepEqual(m,[{id:"approval:1",kind:"approval",label:"Freigabe",title:"Rudi möchte „Blog Publish“ ausführen",context:"„Artikel“ · Wirkung nach außen · ausgelöst von Ada",href:"/dashboard/inbox/approvals/1",at:"2026-12-11T10:00:00.000Z"}]);
  const s=sprintMessages([{orderId:"Oabc123",title:"Webinar",updatedAt:"2026-12-11T12:00:00Z",context:"P3 · Freigabe"}]);
  assert.deepEqual(s,[{id:"sprint:Oabc123",kind:"sprint",label:"Team-Sprint",title:"Webinar",context:"P3 · Freigabe",href:"/dashboard/tasks/sprints/Oabc123",at:"2026-12-11T12:00:00.000Z"}]);
  assert.deepEqual(sortInbox([...m,...s,{...m[0],id:"approval:9",at:null}]).map(x=>x.id),["sprint:Oabc123","approval:1","approval:9"]);
`));

test("inbox tasks: own tasks waiting for acceptance or plan approval, linked to the task", () => run(`
  import {taskMessages,sortInbox} from ${JSON.stringify(policy)};
  import assert from "node:assert/strict";
  const row={title:"Wochenbericht",mine:true,canManage:true,updatedAt:"2026-12-12T09:00:00Z",assignee:"Pia"};
  const m=taskMessages([{...row,id:7,status:"review"},{...row,id:8,status:"approval",assignee:"Marketing-Team"},{...row,id:9,status:"review",assignee:""},
    {...row,id:10,status:"review",mine:false},{...row,id:11,status:"review",canManage:false},{...row,id:12,status:"running"},{...row,id:13,status:"agentReview"},
    {...row,id:14,status:"done"},{...row,id:15,status:"toString"},{...row,id:0,status:"review"}]);
  assert.deepEqual(m[0],{id:"task:7",kind:"task",label:"Abnahme",title:"Wochenbericht",context:"Pia · Ergebnis wartet auf deine Abnahme",href:"/dashboard/tasks?task=7",at:"2026-12-12T09:00:00.000Z"});
  assert.deepEqual(m[1],{id:"task:8",kind:"task",label:"Planfreigabe",title:"Wochenbericht",context:"Marketing-Team · Plan wartet auf deine Freigabe",href:"/dashboard/tasks?task=8",at:"2026-12-12T09:00:00.000Z"});
  assert.equal(m[2].context,"Ergebnis wartet auf deine Abnahme");
  assert.deepEqual(m.map(x=>x.id),["task:7","task:8","task:9"]);
  assert.deepEqual(sortInbox([{...m[0],at:null},m[1]]).map(x=>x.id),["task:8","task:7"]);
`));

test("inbox tasks server: same identity and access rules as the tasks route, bounded paging, missing API means no source", () => {
  const server = read("src/lib/inbox-server.ts"), page = read("src/app/dashboard/tasks/page.tsx"), workspace = read("src/components/task-workspace.tsx"), ui = read("src/components/inbox.tsx");
  assert.match(server, /taskInbox\(user, ctx\.config\)/);
  assert.match(server, /if \(!scoped && !admin\) return \{ messages: \[\], complete: true \}/);
  assert.match(server, /personId = portalPersonId\(user\.id\)/);
  assert.match(server, /taskAccess: \{ version: 1, source: "portal", teamIds: actor\.teamIds \}/);
  assert.match(server, /validTaskProjection\(actor, t\)/);
  assert.match(server, /error\.status === 503\) return \{ messages: \[\], complete: true \}/);
  assert.match(server, /page < TASK_PAGES/);
  assert.match(server, /!tasks\.value\.complete/);
  assert.match(page, /\/\^\[1-9\]\\d\{0,14\}\$\/\.test\(params\.task\)/);
  assert.match(workspace, /readDetail\(\{id\} as Task\)/);
  assert.match(workspace, /searchParams\.delete\("task"\)/);
  assert.match(workspace, /window\.dispatchEvent\(new Event\(INBOX_EVENT\)\)/);
  assert.match(ui, /m\.kind === "task"/);
});

test("gateway: one call, a missing webhook means not available, an unclear outcome is never retried", () => run(`
  import assert from "node:assert/strict";
  const mod=await import(${JSON.stringify(gateway)});
  const {postApprovalRequest:post,ApprovalGatewayError:E,forgetApprovalCapability,approvalsUrl}=mod;
  const config={version:2,directoryUrl:"https://n8n.example.com/webhook/ai-xforce/directory",headerToken:"secret",updatedAt:"x"};
  assert.equal(approvalsUrl(config).href,"https://n8n.example.com/webhook/ai-xforce/approvals");
  assert.throws(()=>approvalsUrl({...config,directoryUrl:"https://n8n.example.com/webhook/other"}),e=>e instanceof E&&e.unavailable);
  let calls=[],next;globalThis.fetch=async(url,init)=>{calls.push({url:String(url),init});if(next instanceof Error)throw next;return new Response(next.body,{status:next.status});};
  const fail=async(payload,expected)=>{try{await post(config,payload);assert.fail("kein Fehler")}catch(e){assert.ok(e instanceof E,String(e));for(const k in expected)assert.equal(e[k],expected[k],k+": "+e.message);return e;}};
  next={status:200,body:JSON.stringify({version:1,approvals:[],openForMe:0})};
  assert.deepEqual(await post(config,{action:"list",viewer:{}}),{version:1,approvals:[],openForMe:0});
  assert.equal(calls[0].init.headers["X-Internal-Token"],"secret");assert.equal(calls[0].init.redirect,"error");assert.equal(calls[0].init.method,"POST");
  // Fehlender Webhook (n8n antwortet ohne Vertrag): nicht verfügbar und für kurze Zeit gemerkt, aber nie für Entscheidungen.
  calls=[];next={status:404,body:JSON.stringify({code:404,message:"not registered"})};
  await fail({action:"list",viewer:{}},{status:404,unavailable:true});await fail({action:"list",viewer:{}},{status:404,unavailable:true});assert.equal(calls.length,1);
  await fail({action:"decide",id:1},{status:404,unavailable:true});assert.equal(calls.length,2);
  forgetApprovalCapability();
  // Fachliches 404 und 409 tragen den Text der Fassade.
  next={status:404,body:JSON.stringify({version:1,error:"Freigabe nicht gefunden."})};const nf=await fail({action:"get",id:9},{status:404,unavailable:false});assert.equal(nf.message,"Freigabe nicht gefunden.");
  next={status:409,body:JSON.stringify({version:1,error:"Freigabe ist nicht mehr offen oder du darfst sie nicht entscheiden."})};
  assert.match((await fail({action:"decide",id:9},{status:409})).message,/nicht mehr offen/);
  next={status:409,body:"<html>"};assert.match((await fail({action:"decide",id:9},{status:409})).message,/nicht mehr offen/);
  next={status:400,body:JSON.stringify({version:1,error:"<script>"})};assert.equal((await fail({action:"decide",id:9},{status:400})).message,"Anfrage wurde abgelehnt.");
  next={status:401,body:""};await fail({action:"list"},{status:503});
  // Unklarer Ausgang: 502 der Fassade, Netzfehler oder ungültige Antwort; genau ein Aufruf.
  calls=[];next={status:502,body:JSON.stringify({version:1,id:9,status:"executing",error:"Ausführung nicht bestätigt. Stand der Freigabe prüfen; nicht blind wiederholen."})};
  assert.match((await fail({action:"decide",id:9},{status:502})).message,/nicht blind wiederholen/);
  next=new Error("timeout");assert.match((await fail({action:"decide",id:9},{status:502})).message,/nicht blind wiederholen/);
  next={status:200,body:"kein json"};await fail({action:"decide",id:9},{status:502});
  next={status:200,body:JSON.stringify({ok:true})};await fail({action:"list"},{status:502});
  assert.equal(calls.length,4);
`));

test("server: viewer and actor come from the session; writes need the portal origin; sources are optional", () => {
  const route = read("src/app/api/workforce/approvals/route.ts"), inbox = read("src/app/api/workforce/inbox/route.ts"), server = read("src/lib/inbox-server.ts");
  assert.match(route, /guardWorkforceRequest\(request, \{ write: true \}\)/);
  assert.match(route, /parseApprovalDecision\(input\)/);
  assert.match(route, /action: "decide", id: req\.id, decision: req\.decision, note: req\.note, actor: ctx\.actor/);
  assert.match(route, /action: "get", id, viewer: ctx\.viewer/);
  assert.doesNotMatch(route, /input\.(actor|viewer|personId)|req\.(actor|viewer)/);
  assert.match(server, /approvalViewer\(portalPersonId\(user\.id\), user\.role\)/);
  assert.match(server, /error\.unavailable\) return \[\]/);
  assert.match(server, /Promise\.allSettled/);
  assert.match(server, /waitsOnViewer\(r, s\.viewer\)/);
  for (const source of [route, inbox]) { assert.match(source, /guardWorkforceRequest\(request/); assert.match(source, /"Cache-Control": "no-store"/); }
  assert.match(read("src/app/dashboard/inbox/approvals/[id]/page.tsx"), /APPROVAL_ID\.test\(id\)\)notFound\(\)/);
});

test("interface: bubble left of the gear only with open items; approve asks first and never retries", () => {
  const layout = read("src/app/dashboard/layout.tsx"), ui = read("src/components/inbox.tsx"), css = read("src/components/inbox.css");
  assert.match(layout, /<div className="account"><InboxIndicator \/><SettingsMenu/);
  assert.match(ui, /if \(!count\) return null;/);
  assert.match(ui, /href="\/dashboard\/inbox" className="inbox-indicator"/);
  assert.match(ui, /count > 99 \? "99\+" : count/);
  assert.match(ui, /confirmAction\(\{ title: "Anfrage freigeben\?"/);
  assert.doesNotMatch(ui, /window\.(confirm|alert|prompt)|"revise"/);
  // Genau ein Aufruf je Entscheidung; danach wird nur gelesen.
  assert.equal(ui.match(/api\("\/api\/workforce\/approvals", \{/g)?.length, 1);
  assert.match(ui, /if \(busy\) return;/);
  assert.match(ui, /polls\.current < 30/);
  // Nach jeder Chat-Antwort neu zählen: Der Auftrag kann eine Freigabe ausgelöst haben.
  assert.match(read("src/components/chat-panel.tsx"), /setSending\(false\);[\s\S]{0,200}window\.dispatchEvent\(new Event\(INBOX_EVENT\)\)/);
  assert.match(ui, /window\.addEventListener\(INBOX_EVENT, onChange\)/);
  // Nachfragen nur ohne Live-Stream, dann aber auch bei Zähler 0 (früher nur bei offenen Vorgängen: neue Meldung erst nach Reload).
  assert.match(ui, /if \(live\) return;/);
  assert.doesNotMatch(ui, /if \(!open\) return;/);
  assert.match(css, /overscroll-behavior:contain/);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(/);
});

test("display: the tool declares a readable view; names, values and dates are translated, nothing executable", () => run(`
  import {parseApproval as one,parseDisplay,displayAction,displayFields,displayMemberIds,approvalTitle,approvalMessages} from ${JSON.stringify(policy)};
  import assert from "node:assert/strict";
  const display={version:1,action:"eine Aufgabe anlegen",fields:[
    {label:"Aufgabe",path:"payload.task.title"},{label:"Zuständig",path:"payload.task.assigneeId",kind:"member"},
    {label:"Start",path:"payload.task.triggerType",map:{manual:"Manuell starten (einmalig)",recurring:"Wiederkehrend"}},
    {label:"Erster Start",path:"payload.task.schedule.firstAt",kind:"date"},{label:"Schlagworte",path:"payload.task.tags"},
    {label:"Fällig",path:"payload.task.dueAt",kind:"date"},{label:"Auftrag",path:"payload.task.description"}]};
  const payload=JSON.stringify({task:{title:"Wochenbericht",assigneeId:"AQ4kKJJu7jZnX1Rs",triggerType:"recurring",schedule:{firstAt:"2026-12-14T08:00:00Z"},tags:["bericht","woche"],dueAt:null,description:"x".repeat(120)}});
  const a=one({id:7,status:"pending",tool:"Task_Create",effect:"internal",args:{tool:"Task_Create",mode:"write",payload},agentName:"Ted",level:3,forMe:true,canDecide:true,display});
  assert.deepEqual(a.display,display);
  assert.equal(approvalTitle(a),"Ted möchte eine Aufgabe anlegen");
  assert.deepEqual(displayMemberIds(a),["AQ4kKJJu7jZnX1Rs"]);
  const f=displayFields(a,{AQ4kKJJu7jZnX1Rs:"Ted Test"},iso=>"D:"+iso);
  assert.deepEqual(f.map(x=>[x.label,x.value]),[["Aufgabe","Wochenbericht"],["Zuständig","Ted Test"],["Start","Wiederkehrend"],["Erster Start","D:2026-12-14T08:00:00.000Z"],["Schlagworte","bericht, woche"],["Auftrag","x".repeat(120)]]);
  assert.equal(f.at(-1).long,true);
  // Unbekannte ID bleibt sichtbar, statt zu verschwinden.
  assert.equal(displayFields(a,{},x=>x)[1].value,"AQ4kKJJu7jZnX1Rs");
  assert.equal(approvalMessages([a])[0].context,"„Wochenbericht“ · Änderung im System");
  // Aktion abhängig von einem Parameter.
  const upd={version:1,action:{path:"payload.operation",map:{archive:"eine Aufgabe archivieren"},default:"eine Aufgabe ändern"},fields:[{label:"Aufgabe Nr.",path:"payload.id"}]};
  assert.equal(displayAction({display:upd,args:{payload:JSON.stringify({id:6,operation:"archive"})}}),"eine Aufgabe archivieren");
  assert.equal(displayAction({display:upd,args:{payload:JSON.stringify({id:6,operation:"edit"})}}),"eine Aufgabe ändern");
  assert.equal(displayAction({display:upd,args:{payload:'{"operation":"toString"}'}}),"eine Aufgabe ändern");
  assert.equal(approvalMessages([one({id:8,status:"pending",tool:"Task_Update",effect:"internal",args:{payload:JSON.stringify({id:6,operation:"archive"})},agentName:"Ted",forMe:true,canDecide:true,display:upd})])[0].context,"„Aufgabe Nr. 6“ · Änderung im System");
  // Fehlerhafte Beschreibungen fallen ganz weg; die Seite zeigt dann die allgemeine Ansicht.
  for(const bad of [null,"x",[],{...display,version:2},{...display,action:""},{...display,fields:"x"},{...display,fields:[{label:"A",path:"a[0]"}]},
    {...display,fields:[{label:"A",path:"a",kind:"script"}]},{...display,fields:[{label:"",path:"a"}]},{...display,fields:[{label:"A",path:"a",map:{x:1}}]},
    {...display,action:{path:"a",map:{},default:""}},{...display,fields:Array(41).fill({label:"A",path:"a"})}])
    assert.equal(parseDisplay(bad),null,JSON.stringify(bad)?.slice(0,60));
  assert.equal(displayFields({display:null,args:{}},{},x=>x),null);
  // Bindestrich im Feldnamen (LinkedIn: image-link); Punkt am Rand oder leere Ebene bleibt ungültig.
  const li={version:1,action:"einen Beitrag auf LinkedIn veröffentlichen",fields:[{label:"Titel",path:"payload.title"},{label:"Bild",path:"payload.image-link"}]};
  assert.deepEqual(parseDisplay(li),li);
  assert.deepEqual(displayFields({display:li,args:{tool:"LinkedIn_Post",payload:JSON.stringify({title:"Hallo","image-link":"asset:1"})}},{},x=>x).map(x=>x.value),["Hallo","asset:1"]);
  for(const path of ["payload..x",".payload","payload.","payload x"])assert.equal(parseDisplay({...li,fields:[{label:"A",path}]}),null,path);
  assert.equal(approvalTitle({...a,display:null}),"Ted möchte „Task Create“ ausführen");
`));

test("display html: e-mail text shown as readable plain text, links with URL, nothing rendered", () => run(`
  import {parseDisplay,displayFields,htmlText} from ${JSON.stringify(policy)};
  import assert from "node:assert/strict";
  const d={version:1,action:"eine E-Mail an externe Empfänger senden",fields:[{label:"An",path:"to"},{label:"Text",path:"html",kind:"html"}]};
  assert.deepEqual(parseDisplay(d),d);
  const html='<p>Hallo Robert,</p><p>hier ist Pia &amp; Co.</p><p>Viele Grüße<br>Pia<br>Web: <a href="https://www.future-fit.work">www.future-fit.work</a><br>Mail: <a href="mailto:mail@future-fit.work">mail@future-fit.work</a><br><a href="https://x.de/a">Seminare</a></p><script>alert(1)</script><ul><li>eins</li><li>zwei</li></ul>';
  const f=displayFields({display:d,args:{to:"mail@rgies.de",html}},{},x=>x);
  assert.equal(f[1].value,"Hallo Robert,\\n\\nhier ist Pia & Co.\\n\\nViele Grüße\\nPia\\nWeb: www.future-fit.work (https://www.future-fit.work)\\nMail: mail@future-fit.work\\nSeminare (https://x.de/a)\\n\\n• eins\\n• zwei");
  assert.equal(f[1].long,true);
  assert.equal(htmlText("a &lt;b&gt; &#252; &#x1F600; &bogus; &#99999999;"),"a <b> ü 😀 &bogus; &#99999999;");
  assert.equal(htmlText("Nur Text"),"Nur Text");
`));

test("outcome: origin only for the requester, one plain message per finished approval, no model call", () => run(`
  import {parseApproval as one,approvalOutcomeText} from ${JSON.stringify(policy)};
  import assert from "node:assert/strict";
  const display={version:1,action:"eine Office-Datei erstellen",fields:[{label:"Format",path:"payload.format"},{label:"Titel",path:"payload.title"}]};
  const base={id:6,status:"executed",tool:"Office_File_Create",effect:"internal",args:{tool:"Office_File_Create",payload:JSON.stringify({format:"docx",title:"Test Gate"})},agentName:"Ted Test",display,
    requestedByMe:true,origin:{session:"a".repeat(40),agentId:"AQ4kKJJu7jZnX1Rs",teamId:"global",channel:"PortalChat"}};
  assert.deepEqual(one(base).origin,{session:"a".repeat(40),agentId:"AQ4kKJJu7jZnX1Rs",teamId:"global"});
  assert.equal(one({...base,requestedByMe:false}).origin,null);
  assert.equal(one({...base,origin:{...base.origin,session:"task-run"}}).origin.session,null);
  assert.equal(one({...base,origin:{...base.origin,agentId:"x y"}}).origin,null);
  assert.equal(one({...base,origin:{...base.origin,teamId:undefined}}).origin.teamId,"global");
  const t=s=>approvalOutcomeText(one({...base,...s}));
  assert.equal(t({}),"**Ausgeführt:** eine Office-Datei erstellen – docx · [Freigabe Nr. 6](/dashboard/inbox/approvals/6)");
  assert.match(t({status:"failed",result:{error:"Datei zu groß"}}),/^\\*\\*Nicht ausgeführt:\\*\\* .* · Fehler: Datei zu groß · /);
  assert.match(t({status:"rejected",note:"Nicht jetzt"}),/^\\*\\*Abgelehnt:\\*\\* .* · nicht ausgeführt · Grund: Nicht jetzt · /);
  assert.match(t({status:"expired"}),/^\\*\\*Abgelaufen:\\*\\* .* · nicht ausgeführt · /);
  for(const status of ["pending","approved","executing","changes_requested"])assert.equal(t({status}),null,status);
  assert.equal(approvalOutcomeText(one({...base,display:null,args:{}})),"**Ausgeführt:** „Office File Create“ ausführen · [Freigabe Nr. 6](/dashboard/inbox/approvals/6)");
`));

test("followup: agent reply after the decision only for the requester and only when done", () => run(`
  import {parseApproval as one,approvalFollowupText} from ${JSON.stringify(policy)};
  import assert from "node:assert/strict";
  const base={id:7,status:"executed",tool:"LinkedIn_Post",effect:"external",args:{},agentName:"Marc",requestedByMe:true,
    origin:{session:"a".repeat(40),agentId:"C28aflaCC3e6Y8Ex",teamId:"global"},followup:{status:"done",reply:"Post ist online, Link an Rudi geschickt."}};
  assert.deepEqual(one(base).followup,{status:"done",reply:"Post ist online, Link an Rudi geschickt."});
  assert.equal(approvalFollowupText(one(base)),"Post ist online, Link an Rudi geschickt.");
  assert.equal(one({...base,requestedByMe:false}).followup,null);
  assert.deepEqual(one({...base,followup:{status:"running",reply:"x"}}).followup,{status:"running",reply:null});
  assert.equal(approvalFollowupText(one({...base,followup:{status:"running"}})),null);
  assert.equal(one({...base,followup:{status:"bogus"}}).followup,null);
  assert.equal(one({...base,followup:undefined}).followup,null);
  assert.equal(approvalFollowupText(one({...base,followup:{status:"done",reply:"x".repeat(8001)}})),null);
`));

test("image preview: only the requester, only an image named in the approval, only from the origin conversation", () => {
  const r = read("src/app/api/workforce/approvals/preview/route.ts"), ui = read("src/components/inbox.tsx");
  assert.match(r, /guardWorkforceRequest/);
  assert.match(r, /APPROVAL_ID\.test\(id\)/);
  assert.match(r, /approval\.requestedByMe/);
  assert.match(r, /origin\?\.session/);
  assert.match(r, /"asset:" \+ assetId/);
  assert.match(r, /conversationsBySession\(session\.user\.id\)/);
  assert.match(r, /smartFileScope\(session\.user\.id, conversationId/);
  assert.match(r, /verifySmartImageResult/);
  assert.match(r, /isChatImage\(file\.mimeType\)/);
  assert.match(r, /default-src 'none'; sandbox/);
  assert.match(r, /nosniff/);
  assert.match(r, /private, no-store/);
  assert.doesNotMatch(r, /export async function (POST|PUT|PATCH|DELETE)/);
  assert.match(ui, /a\.requestedByMe \? <AssetValue/);
  assert.match(ui, /if \(!asset \|\| failed\) return <>\{value\}<\/>/);
  assert.match(ui, /onError=\{\(\) => setFailed\(true\)\}/);
});
