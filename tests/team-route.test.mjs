import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const code = (lines) => {
  const run = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", lines.join("\n")], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /PASS/);
};
const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("Team als Empfänger: route statt agentId, Auswahl nur mit gültigem routing", () => {
  const moduleUrl = new URL("../src/lib/workforce-gateway.ts", import.meta.url).href;
  code([
    'import {createWorkforceGateway} from ' + JSON.stringify(moduleUrl) + ';',
    'const teamId="12345678-1234-1234-1234-123456789abc";let sent,answer;',
    'globalThis.fetch=async(url,opts)=>{sent=JSON.parse(opts.body);return new Response(JSON.stringify(answer));};',
    'const g=createWorkforceGateway({version:2,directoryUrl:"https://example.test/directory",headerToken:"test",updatedAt:""});',
    'const user={personId:"portal:"+"b".repeat(40),displayName:"Test",role:"user",type:"human",channel:"PortalChat",taskTeamIds:[teamId]};',
    'const routing={teamId,teamName:"Marketing",agentId:"agent-rudi",agentName:"Rudi",reason:"LinkedIn-Kennzahlen",mode:"model",alternatives:[{agentId:"agent-marc",agentName:"Marc"},{agentId:"agent-rudi",agentName:"Rudi"},{agentId:"x",agentName:"zu kurz"}]};',
    'answer={version:2,mode:"operational",agentId:"agent-rudi",agentName:"Rudi",reply:"ok",teamId,routing};',
    'const r=await g.sendMessage({route:{teamId},message:"Wie liefen die Posts?",sharedContext:"Lena: drei Posts",sessionId:"a".repeat(40),userContext:user});',
    'if(sent.agentId!==undefined||sent.teamId!==undefined||sent.route.type!=="team"||sent.route.teamId!==teamId||sent.sharedContext!=="Lena: drei Posts")throw Error("payload "+JSON.stringify(sent));',
    'if(r.agentId!=="agent-rudi"||r.routing.agentName!=="Rudi"||r.routing.alternatives.length!==1||r.routing.alternatives[0].agentId!=="agent-marc")throw Error("result "+JSON.stringify(r));',
    // Fehlende oder widersprüchliche Auswahl wird nie angezeigt.
    'for(const bad of [undefined,{...routing,agentId:"agent-marc"},{...routing,teamId:"global"},{...routing,mode:"guess"}]){answer={version:2,mode:"operational",agentId:"agent-rudi",agentName:"Rudi",reply:"ok",teamId,routing:bad};let rejected=false;try{await g.sendMessage({route:{teamId},message:"x",sessionId:"a".repeat(40),userContext:user})}catch{rejected=true}if(!rejected)throw Error("accepted "+JSON.stringify(bad));}',
    // Direkte Chats bleiben unverändert: agentId statt route, kein sharedContext ohne Angabe.
    'answer={version:2,mode:"operational",agentId:"agent-rudi",agentName:"Rudi",reply:"ok"};',
    'await g.sendMessage({agentId:"agent-rudi",message:"x",sessionId:"a".repeat(40),userContext:user});',
    'if(sent.agentId!=="agent-rudi"||sent.route!==undefined||sent.sharedContext!==undefined)throw Error("direct "+JSON.stringify(sent));',
    'let both=false;try{await g.sendMessage({agentId:"agent-rudi",route:{teamId},message:"x",sessionId:"a".repeat(40),userContext:user})}catch{both=true}if(!both)throw Error("agentId and route together");',
    'console.log("PASS");',
  ]);
});

test("Gemeinsames Gespräch: Team nur, wenn alle Menschen es nutzen dürfen; „alle“ nur unter Admins", () => {
  const moduleUrl = new URL("../src/lib/team-route-policy.ts", import.meta.url).href;
  code([
    'import {teamRouteAllowedFor,TEAM_ROUTE_ID} from ' + JSON.stringify(moduleUrl) + ';',
    'const lena={admin:false,teamIds:["t1"]},ben={admin:false,teamIds:["t1","t2"]},admin={admin:true,teamIds:[]};',
    'if(!teamRouteAllowedFor("t1",[lena,ben,admin])||teamRouteAllowedFor("t2",[lena,ben]))throw Error("team");',
    'if(teamRouteAllowedFor("global",[lena,admin])||!teamRouteAllowedFor("global",[admin,admin]))throw Error("global");',
    'if(teamRouteAllowedFor("t1",[lena,null]))throw Error("unknown person");',
    'if(TEAM_ROUTE_ID!=="route:team")throw Error("id");',
    'console.log("PASS");',
  ]);
});

test("Verlauf anderer Menschen geht getrennt an n8n, nie in die eigene Nachricht", () => {
  const route = read("src/app/api/workforce/chat/route.ts");
  assert.match(route, /shared && !separateContext \? sharedConversationMessage/);
  assert.match(route, /separateContext && \(shared \|\| switchContext\.length\) \? sharedConversationContext\(switchContext, shared, !isRoute\)/);
  // Rechte und D1 werden vor dem Speichern geprüft.
  assert.ok(route.indexOf("teamRouteAllowedFor") < route.indexOf("beginUserMessage({"));
  assert.match(route, /directory\.teamRouteVersion!==1/);
});

test("Agentenwechsel: neuer KI-Mitarbeiter bekommt den Verlauf seit seiner letzten Antwort, auch Antworten anderer", () => {
  const store = read("src/lib/chat-store.ts"), route = read("src/app/api/workforce/chat/route.ts");
  assert.match(store, /export async function conversationContextSince\(conversationId: string, excludeId: string, agentId: string \| null\)/);
  assert.match(store, /m\.role IN \('user', 'agent'\)/);
  assert.match(store, /a\.role = 'agent' AND \$3::text IS NOT NULL AND a\.agent_id = \$3/);
  assert.match(route, /conversationContextSince\(conversationId, requestId, isRoute \? null : agentId\)/);
  assert.ok(route.indexOf("conversationContextSince(") < route.indexOf("beginUserMessage({"));
});

test("Kontexttext: einzeln gekürzt, gesamt begrenzt, Kopf passt zum Gesprächstyp", () => {
  const moduleUrl = new URL("../src/lib/shared-chat-policy.ts", import.meta.url).href;
  code([
    'import {sharedConversationContext} from ' + JSON.stringify(moduleUrl) + ';',
    'const one=sharedConversationContext([{name:"Robert Gies → Arno",text:"Top 5 Konferenzen?"},{name:"Arno",text:"x".repeat(5000)}],false);',
    'if(!one.startsWith("Bisheriger Verlauf dieses Gesprächs")||!one.includes("Robert Gies → Arno: Top 5")||one.length>2400)throw Error(one.slice(0,200)+" "+one.length);',
    'const many=sharedConversationContext(Array.from({length:30},(_,i)=>({name:"A"+i,text:"y".repeat(1900)})),true);',
    'if(!many.startsWith("Gemeinsames Gespräch")||many.length>6500||!many.includes("A29:"))throw Error("cap "+many.length);',
    'const team=sharedConversationContext([{name:"Robert",text:"Frage"}],false,false);',
    'if(!team.includes("Letzte Nachrichten im Gespräch:")||team.includes("seit deiner letzten Antwort"))throw Error(team);',
    'console.log("PASS");',
  ]);
});

test("@Erwähnungen: Empfänger nicht in der Nachricht, benannte Teams vor @Team/@alle", () => {
  const mentions = new URL("../src/lib/chat-mentions.ts", import.meta.url).href;
  const teams = new URL("../src/lib/team-contract.ts", import.meta.url).href;
  code([
    'import {withoutLeadingMention} from ' + JSON.stringify(mentions) + ';',
    'import {resolveTeamMention} from ' + JSON.stringify(teams) + ';',
    'if(withoutLeadingMention("@Arno @Arno Suche Konferenzen","Arno")!=="Suche Konferenzen")throw Error("double");',
    'if(withoutLeadingMention("@arno  Hallo @Bernd","Arno")!=="Hallo @Bernd"||withoutLeadingMention("@Arnold Hallo","Arno")!=="@Arnold Hallo"||withoutLeadingMention("@Arno","Arno")!=="")throw Error("strip");',
    'const t=[{id:"a",name:"Team Nord"},{id:"b",name:"Alle Projekte"},{id:"c",name:"Marketing"}];',
    'const n=resolveTeamMention("@Team Nord Hallo","c",t),p=resolveTeamMention("@Alle Projekte Hallo","c",t);',
    'if(n.teamId!=="a"||n.text!=="Hallo"||p.teamId!=="b"||p.text!=="Hallo")throw Error("named first");',
    'if(resolveTeamMention("@Team Hallo","c",t).teamId!=="c"||resolveTeamMention("@alle Hallo","c",t).teamId!=="global")throw Error("generic");',
    'console.log("PASS");',
  ]);
  const panel = read("src/components/chat-panel.tsx");
  assert.match(panel, /message:agentText,conversationId/);
});
