import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const policy = new URL("../src/lib/reminder-policy.ts", import.meta.url).href;
const run = code => {
  const r = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", code], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
};

test("reminders: strict list contract, only due reminders become messages", () => run(`
  import {parseReminderList as list,reminderMessages as msgs,reminderIdOf,parseReminderDone as done,REMINDER_ID} from ${JSON.stringify(policy)};
  import assert from "node:assert/strict";
  const raw={id:3,text:"Küche aufräumen",dueAt:"2026-12-14T11:07:00.000Z",agentName:"Arno",createdAt:"x",due:true,personId:"secret"};
  const l=list({version:1,reminders:[raw,{...raw,id:4,due:false},{...raw,id:"5"},{...raw,id:6,text:""},{...raw,id:7,dueAt:"gestern"},{...raw,id:8,due:"ja"},{...raw,id:9,text:"a\\u0000b"}],dueCount:1});
  assert.deepEqual(l.map(r=>r.id),[3,4]);assert.equal("personId" in l[0],false);
  assert.throws(()=>list({reminders:[]}));assert.throws(()=>list({version:1,reminders:"x"}));assert.throws(()=>list(null));
  const m=msgs(l);
  assert.deepEqual(m,[{id:"reminder:3",kind:"reminder",label:"Erinnerung",title:"Küche aufräumen",context:"angelegt von Arno",href:"/dashboard/inbox",at:"2026-12-14T11:07:00.000Z"}]);
  assert.equal(msgs([{...l[0],agentName:null}])[0].context,"");
  assert.equal(reminderIdOf("reminder:3"),3);for(const bad of ["reminder:0","reminder:x","approval:3","reminder:3 "])assert.equal(reminderIdOf(bad),null,bad);
  assert.deepEqual(done({id:3}),{id:3});
  for(const bad of [null,[],{},{id:"3"},{id:0},{id:1.5},{id:3,viewer:{}},{id:3,personId:"portal:x"}])assert.equal(typeof done(bad),"string",JSON.stringify(bad));
  assert.ok(REMINDER_ID.test("12"));assert.ok(!REMINDER_ID.test("012"));
`));

test("reminders: optional inbox source, identity from session, no automatic retry", () => {
  const server = read("src/lib/inbox-server.ts");
  assert.match(server, /postReminderRequest\(ctx\.config, \{ action: "list", viewer: ctx\.viewer \}/);
  assert.match(server, /ReminderGatewayError && error\.unavailable\) return \[\]/);
  assert.match(server, /reminders\.status === "rejected"/);
  const route = read("src/app/api/workforce/reminders/route.ts");
  assert.match(route, /guardWorkforceRequest\(request, \{ write: true \}\)/);
  assert.match(route, /action: "done", id: req\.id, viewer: ctx\.viewer/);
  const gateway = read("src/lib/reminder-gateway.ts");
  assert.match(gateway, /"\/reminders"/);
  assert.doesNotMatch(gateway, /retry/i);
  const ui = read("src/components/inbox.tsx");
  assert.match(ui, /m\.kind === "reminder"/);
  assert.match(ui, /\/api\/workforce\/reminders/);
});
