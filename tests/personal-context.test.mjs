import {test} from "node:test";
import {strict as assert} from "node:assert";
import {spawnSync} from "node:child_process";
import {readFileSync} from "node:fs";
const moduleUrl=new URL("../src/lib/personal-context.ts",import.meta.url).href;
test("personal context is compact, deterministic and bounded",()=>{
  const code=`import assert from "node:assert/strict";import {PROFILE_LIMITS,parsePersonalProfile,legacyProfile,toPersonalContext} from ${JSON.stringify(moduleUrl)};
  const raw={...legacyProfile("Anna von Beispiel"),bio:"  Test  "};
  const p=parsePersonalProfile(raw);assert.equal(p.lastName,"von Beispiel");assert.deepEqual(toPersonalContext(p),{addressName:"Anna",bio:"Test"});
  assert.equal(toPersonalContext({...p,preferredName:"Anni"}).addressName,"Anni");
  for(const [key,n] of Object.entries(PROFILE_LIMITS))assert.equal(parsePersonalProfile({...p,[key]:"x".repeat(n+1)}),null);
  assert.equal(parsePersonalProfile({...p,firstName:""}),null);
  assert.equal(parsePersonalProfile({...p,bio:"\\u0000"}),null);
  assert.deepEqual(toPersonalContext(p),toPersonalContext(p));
  const {mission,...older}=p;assert.equal(mission,"");assert.equal(parsePersonalProfile(older).mission,"");
  assert.equal(parsePersonalProfile({...p,mission:"Wirkung\\nentfalten"}).mission,"Wirkung\\nentfalten");
  assert.equal("mission" in toPersonalContext({...p,mission:"x"}),false);`;
  const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});assert.equal(run.status,0,run.stderr);
});
test("profile writes are scoped to session and guarded",()=>{
  const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
  const route=read("src/app/api/profile/route.ts");assert.match(route,/guardWorkforceRequest\(request,\{write:true\}\)/);assert.match(route,/savePersonalProfile\(session.user.id,profile\)/);
  assert.match(read("src/lib/profile-store.ts"),/WHERE user_id=\$1/);
  for(const path of ["src/app/api/workforce/chat/route.ts"])assert.match(read(path),/readPersonalProfile\(userId,session.user.name\)/);
});
