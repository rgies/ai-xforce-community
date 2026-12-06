import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("knowledge permission matrix denies unknown and unauthorized actions",()=>{
 const module=new URL("../src/lib/knowledge-access-policy.ts",import.meta.url).href;
 const code=`
 import {canAccessKnowledge as can,parseKnowledgeAccess as parse} from ${JSON.stringify(module)};
 import assert from "node:assert/strict";
 const actions=["ask","graph","get","search","capture","plan","revise","archive","restore","history","delete","unknown"];
 for(const [level,count] of [["none",0],["reader",4],["editor",7],["manager",10]]) {
  for(const [i,action] of actions.entries())assert.equal(can(level,action),i<count,level+" "+action);
 }
 for(const v of [undefined,null,{},true,"admin","Reader",""])assert.equal(parse(v),null);
 assert.equal(parse("editor"),"editor");
 `;
 const r=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});assert.equal(r.status,0,r.stderr);
});
test("human rights use session, scoped storage, origin and server-side enforcement; agent chat stays independent",()=>{
 const auth=read("src/lib/knowledge-access.ts"),route=read("src/app/api/workforce/knowledge/manage/route.ts");
 assert.match(auth,/guardWorkforceRequest\(request, \{write\}\)/);
 assert.match(auth,/getKnowledgeAccess\(session.user.id, session.user.role, config\?\.directoryUrl\)/);
 assert.match(auth,/if \(isAdministrator\(role\)\) return "manager"/);
 assert.match(auth,/directoryScope\(directoryUrl\)/);
 assert.match(route,/if\(!canAccessKnowledge\(level,action.action\)\)/);
 assert.match(route,/level==="editor"&&action.action==="revise"/);
 assert.match(route,/current.status!=="active"/);
 assert.match(route,/versions:\[\]/);
 assert.match(route,/if\(data.status!=="active"\)return json\(\{found:false\}\)/);
 assert.doesNotMatch(read("src/app/api/workforce/chat/route.ts"),/knowledge-access|knowledgeAccess/);
 assert.match(read("src/components/knowledge-chat.tsx"),/canEdit&&<button/);
 assert.match(read("src/components/knowledge-map.tsx"),/canManage&&/);
});
