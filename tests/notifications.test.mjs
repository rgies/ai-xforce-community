import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import pg from "pg";
const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const policy = new URL("../src/lib/notification-policy.ts", import.meta.url).href;
const run = code => {
  const r = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", code], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
};

test("settings input: exactly mode, daily time and a real time zone; stored garbage falls back to off", () => run(`
  import {parseNotificationSettings as p,storedSettings,validTimeZone,DEFAULT_NOTIFICATION_SETTINGS} from ${JSON.stringify(policy)};
  import assert from "node:assert/strict";
  assert.deepEqual(p({mode:"daily",dailyTime:"08:00",timeZone:"Europe/Berlin"}),{mode:"daily",dailyTime:"08:00",timeZone:"Europe/Berlin"});
  for(const bad of [null,[],{},{mode:"weekly",dailyTime:"08:00",timeZone:"UTC"},{mode:"off",dailyTime:"08:30",timeZone:"UTC"},{mode:"off",dailyTime:"8:00",timeZone:"UTC"},
    {mode:"off",dailyTime:"08:00",timeZone:"Mars/Base"},{mode:"off",dailyTime:"08:00",timeZone:"../x"},{mode:"off",dailyTime:"08:00",timeZone:"UTC",email:"x@y.de"},
    {mode:"off",dailyTime:"08:00",timeZone:"UTC",userId:"other"}])
    assert.equal(typeof p(bad),"string",JSON.stringify(bad));
  assert.ok(validTimeZone("America/New_York"));assert.ok(!validTimeZone(""));assert.ok(!validTimeZone(5));
  assert.deepEqual(storedSettings(undefined),DEFAULT_NOTIFICATION_SETTINGS);
  assert.deepEqual(storedSettings({mode:"hourly",daily_time:"08:00",time_zone:"UTC"}),DEFAULT_NOTIFICATION_SETTINGS);
  assert.deepEqual(storedSettings({mode:"instant",daily_time:"09:00",time_zone:"Europe/Berlin"}),{mode:"instant",dailyTime:"09:00",timeZone:"Europe/Berlin"});
`));

test("daily digest: once per local day after the chosen hour; saving after that hour waits for tomorrow", () => run(`
  import {dailyDue,initialDigestDate,localClock} from ${JSON.stringify(policy)};
  import assert from "node:assert/strict";
  const s={mode:"daily",dailyTime:"08:00",timeZone:"Europe/Berlin"};
  // 06:59 UTC = 07:59 Berlin (winter)
  assert.deepEqual(localClock(new Date("2026-12-13T06:59:00Z"),"Europe/Berlin"),{date:"2026-12-13",time:"07:59"});
  assert.equal(dailyDue(s,null,new Date("2026-12-13T06:59:00Z")).due,false);
  assert.deepEqual(dailyDue(s,null,new Date("2026-12-13T07:00:00Z")),{due:true,date:"2026-12-13"});
  assert.equal(dailyDue(s,"2026-12-13",new Date("2026-12-13T20:00:00Z")).due,false);
  assert.deepEqual(dailyDue(s,"2026-12-13",new Date("2026-12-13T23:30:00Z")),{due:false,date:"2026-12-14"});
  assert.equal(dailyDue({...s,mode:"instant"},null,new Date("2026-12-13T12:00:00Z")).due,false);
  // Zeitzone zählt: 08:00 in New York ist 13:00 UTC
  assert.equal(dailyDue({...s,timeZone:"America/New_York"},null,new Date("2026-12-13T12:30:00Z")).due,false);
  assert.equal(initialDigestDate(s,new Date("2026-12-13T08:51:00Z")),"2026-12-13");
  assert.equal(initialDigestDate(s,new Date("2026-12-13T05:00:00Z")),null);
  assert.equal(initialDigestDate({...s,mode:"instant"},new Date("2026-12-13T12:00:00Z")),null);
`));

test("mail: only new messages for instant, titles and links only, approvals and sprints without context, everything escaped", () => run(`
  import {notificationMail,unsentMessages,mailLine} from ${JSON.stringify(policy)};
  import assert from "node:assert/strict";
  const approval={id:"approval:5",kind:"approval",label:"Freigabe",title:"Rudi möchte „LinkedIn Post“ ausführen",context:"„Geheimer Entwurf“ · Wirkung nach außen",href:"/dashboard/inbox/approvals/5"};
  const sprint={id:"sprint:O1",kind:"sprint",label:"Team-Sprint",title:"Webinar",context:"P3 · interne Rückfrage des Teams",href:"/dashboard/tasks/sprints/O1"};
  const task={id:"task:26",kind:"task",label:"Abnahme",title:"<b>Bericht</b> & mehr",context:"Rudi · Ergebnis wartet auf deine Abnahme",href:"/dashboard/tasks?task=26"};
  assert.deepEqual(unsentMessages([approval,sprint,task],new Set(["approval:5"])).map(m=>m.id),["sprint:O1","task:26"]);
  assert.equal(mailLine(approval).context,"");assert.equal(mailLine(sprint).context,"");assert.equal(mailLine(task).context,task.context);
  const m=notificationMail("instant",[approval,task],3,"https://portal.example");
  assert.equal(m.subject,"AI-XForce – 2 Nachrichten warten auf dich");
  for(const body of [m.text,m.html]){assert.doesNotMatch(body,/Geheimer Entwurf|interne Rückfrage/);assert.match(body,/https:\\/\\/portal\\.example\\/dashboard\\/inbox\\/approvals\\/5/);assert.match(body,/dashboard\\/profile\\?tab=notifications/);}
  assert.match(m.text,/Insgesamt sind gerade 3 Nachrichten offen\\. Freigaben verfallen nach 7 Tagen/);
  assert.match(m.html,/&lt;b&gt;Bericht&lt;\\/b&gt; &amp; mehr/);assert.doesNotMatch(m.html,/<b>Bericht/);
  assert.equal(notificationMail("instant",[task],1,"https://p.example").subject,"AI-XForce – 1 Nachricht wartet auf dich");
  assert.doesNotMatch(notificationMail("daily",[task],1,"https://p.example").text,/verfallen/);
  assert.match(notificationMail("daily",[task,sprint],2,"https://p.example").subject,/Tägliche Zusammenfassung: 2 Nachrichten offen/);
  const odd=notificationMail("instant",[{...task,href:"//evil.example/x"}],1,"https://p.example");
  assert.doesNotMatch(odd.text,/evil\\.example/);assert.match(odd.text,/https:\\/\\/p\\.example\\/dashboard\\/inbox/);
  assert.match(notificationMail("test",[],0,"https://p.example").text,/Keine offenen Nachrichten/);
`));

test("worker: same inbox as the bubble, send before marking, forget only with a complete list, one run at a time, never during build", () => {
  const worker = read("src/lib/notification-worker.ts"), store = read("src/lib/notification-store.ts"), inst = read("src/instrumentation.ts");
  assert.match(worker, /await inboxFor\(\{ id: r\.id, name: r\.name, role: r\.role \}\)/);
  assert.match(worker, /await sendNotificationMail\(mail, r\.email, notificationMail\("instant", fresh, messages\.length, base\)\);\n\s+await markMessagesSent/);
  assert.match(worker, /if \(!partial\) await forgetClosedMessages/);
  assert.match(worker, /if \(daily && !daily\.due\) return 0;\n\s+const \{ messages, partial \} = await inboxFor/);
  assert.match(worker, /withNotificationLock/);
  assert.match(worker, /if \(!isPortalConfigured\(\)\) return/);
  assert.match(store, /pg_try_advisory_lock/);
  assert.match(store, /WHERE s\.mode <> 'off' AND u\.banned IS NOT TRUE/);
  assert.match(store, /REFERENCES ai_portal\."user"\(id\) ON DELETE CASCADE[\s\S]*REFERENCES ai_portal\."user"\(id\) ON DELETE CASCADE/);
  assert.match(inst, /NEXT_RUNTIME !== "nodejs" \|\| process\.env\.NEXT_PHASE === "phase-production-build"/);
});

test("routes: own settings only, writes need the portal origin, test mail to the own address once a minute", () => {
  const route = read("src/app/api/profile/notifications/route.ts"), testRoute = read("src/app/api/profile/notifications/test/route.ts");
  assert.match(route, /guardWorkforceRequest\(request, \{ write: true \}\)/);
  assert.match(route, /saveNotificationSettings\(session\.user\.id, settings\)/);
  assert.match(route, /readNotificationSettings\(session\.user\.id\)/);
  assert.match(route, /settings\.mode !== "off" && !resolvePortalMailConfig\(\)\.config\) return reply\(\{ error: "Für E-Mails fehlt das Systemkonto des Portals\." \}, 409\)/);
  assert.match(testRoute, /guardWorkforceRequest\(request, \{ write: true \}\)/);
  assert.match(testRoute, /sendNotificationMail\(mail, session\.user\.email,/);
  assert.match(testRoute, /< 60_000\) return reply/);
  for (const r of [route, testRoute]) assert.match(r, /"Cache-Control": "no-store"/);
  const page = read("src/app/dashboard/profile/page.tsx");
  assert.match(page, /\["notifications", "Benachrichtigungen"\]/);
  assert.match(page, /\?\? "data"/);
});

const url = process.env.TEST_DATABASE_URL;
test("PostgreSQL: settings per user, sent ids are remembered, closed ones forgotten, banned or off users get nothing, lock is exclusive", { skip: !url }, async () => {
  const source = read("src/lib/notification-store.ts"), schema = "notifytest_" + randomUUID().replaceAll("-", "");
  const sql = re => { const m = source.match(re); assert.ok(m, String(re)); return m[1].replaceAll("ai_portal", schema); };
  const create = sql(/\.query\(`(CREATE TABLE[\s\S]*?)`\)\.then/), upsert = sql(/\.query\(`(INSERT INTO ai_portal\.notification_settings[\s\S]*?)`,/);
  const recipients = sql(/\.query\(`(SELECT u\.id[\s\S]*?)`\)/), mark = sql(/\.query\(`(INSERT INTO ai_portal\.notifications_sent[\s\S]*?)`,/);
  const sent = sql(/\.query\("(SELECT message_id[^"]+)"/), forget = sql(/\.query\("(DELETE FROM ai_portal\.notifications_sent[^"]+)"/);
  const a = new pg.Client({ connectionString: url }), b = new pg.Client({ connectionString: url });
  await a.connect(); await b.connect();
  try {
    await a.query(`CREATE SCHEMA ${schema};CREATE TABLE ${schema}."user"(id TEXT PRIMARY KEY,name TEXT,email TEXT,role TEXT,banned BOOLEAN);
      INSERT INTO ${schema}."user" VALUES ('alice','Alice','alice@example.test','user',NULL),('bob','Bob','bob@example.test','admin',true),('carl','Carl','carl@example.test',NULL,false)`);
    await a.query(create); await a.query(create);
    await a.query(upsert, ["alice", "instant", "08:00", "Europe/Berlin", null]);
    await a.query(upsert, ["bob", "daily", "08:00", "UTC", null]);
    await a.query(upsert, ["carl", "off", "08:00", "UTC", null]);
    assert.deepEqual((await a.query(recipients)).rows.map(r => r.id), ["alice"]);
    await a.query(upsert, ["alice", "daily", "09:00", "UTC", "2026-12-13"]);
    const row = (await a.query(`SELECT mode,daily_time,last_digest_on FROM ${schema}.notification_settings WHERE user_id='alice'`)).rows[0];
    assert.deepEqual(row, { mode: "daily", daily_time: "09:00", last_digest_on: "2026-12-13" });
    await assert.rejects(a.query(upsert, ["alice", "hourly", "08:00", "UTC", null]));
    await a.query(mark, ["alice", ["task:26", "approval:5"]]); await a.query(mark, ["alice", ["task:26"]]);
    await a.query(mark, ["carl", ["task:26"]]);
    assert.deepEqual((await a.query(sent, ["alice"])).rows.map(r => r.message_id).sort(), ["approval:5", "task:26"]);
    await a.query(forget, ["alice", ["approval:5"]]);
    assert.deepEqual((await a.query(sent, ["alice"])).rows.map(r => r.message_id), ["approval:5"]);
    assert.deepEqual((await a.query(sent, ["carl"])).rows.map(r => r.message_id), ["task:26"]);
    await a.query(forget, ["alice", []]);
    assert.equal((await a.query(sent, ["alice"])).rowCount, 0);
    await a.query(`DELETE FROM ${schema}."user" WHERE id='carl'`);
    assert.equal((await a.query(`SELECT count(*)::int n FROM ${schema}.notifications_sent WHERE user_id='carl'`)).rows[0].n, 0);
    const key = Number(source.match(/LOCK_KEY = ([\d_]+)/)[1].replaceAll("_", ""));
    assert.equal((await a.query("SELECT pg_try_advisory_lock($1) ok", [key])).rows[0].ok, true);
    assert.equal((await b.query("SELECT pg_try_advisory_lock($1) ok", [key])).rows[0].ok, false);
    await a.query("SELECT pg_advisory_unlock($1)", [key]);
  } finally {
    await a.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => {});
    await a.end(); await b.end();
  }
});
