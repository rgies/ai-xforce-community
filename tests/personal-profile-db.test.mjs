import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import pg from "pg";
const source=readFileSync(new URL("../src/lib/profile-store.ts",import.meta.url),"utf8");
const url=process.env.TEST_DATABASE_URL;
test("PostgreSQL: profile data stays private, updates atomically and cascades on account deletion",{skip:!url},async()=>{
 const client=new pg.Client({connectionString:url}),schema="profiletest_"+randomUUID().replaceAll("-","");
 const sql=(pattern)=>{const match=source.match(pattern);assert.ok(match);return match[1].replaceAll("ai_portal",schema);};
 const create=sql(/\.query\(`(CREATE TABLE[\s\S]*?)`\)/);
 const read=sql(/\.query\('(SELECT profile[^']+)'/);
 const name=sql(/\.query\('(UPDATE ai_portal[^']+)'/);
 const upsert=sql(/\.query\('(INSERT INTO ai_portal[^']+)'/);
 await client.connect();
 try{
  await client.query("BEGIN");
  await client.query(`CREATE SCHEMA ${schema};CREATE TABLE ${schema}."user"(id TEXT PRIMARY KEY,name TEXT,"updatedAt" TIMESTAMPTZ DEFAULT NOW());INSERT INTO ${schema}."user"(id,name) VALUES ('alice','Alice Example'),('bob','Bob Example');`);
  await client.query(create);await client.query(create);
  assert.equal((await client.query(read,["alice"])).rowCount,0);
  await client.query(name,["alice","Alice New"]);
  await client.query(upsert,["alice",JSON.stringify({bio:"private Alice"})]);
  assert.equal((await client.query(read,["alice"])).rows[0].profile.bio,"private Alice");
  assert.equal((await client.query(read,["bob"])).rowCount,0);
  await client.query(upsert,["bob",JSON.stringify({bio:"private Bob"})]);
  await client.query("SAVEPOINT profile_change");
  await client.query(name,["alice","Alice Wrong"]);
  await client.query(upsert,["alice",JSON.stringify({bio:"changed"})]);
  await client.query("ROLLBACK TO profile_change");
  assert.equal((await client.query(read,["alice"])).rows[0].profile.bio,"private Alice");
  assert.equal((await client.query(`SELECT name FROM ${schema}."user" WHERE id='alice'`)).rows[0].name,"Alice New");
  await client.query(`DELETE FROM ${schema}."user" WHERE id='alice'`);
  assert.equal((await client.query(read,["alice"])).rowCount,0);
  assert.equal((await client.query(read,["bob"])).rows[0].profile.bio,"private Bob");
 }finally{await client.query("ROLLBACK");await client.end();}
});
