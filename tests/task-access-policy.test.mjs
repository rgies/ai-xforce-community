import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
const url=new URL("../src/lib/task-access-policy.ts",import.meta.url).href;
test("task access target: owner, team reader, administrator and no implicit global access",()=>{
 const code=`
 import {canReadTask as read,canActOnTask as act,mayAssignTask as assign,validTaskProjection as projection} from ${JSON.stringify(url)};
 import assert from "node:assert/strict";
 const owner={personId:"owner",role:"user",teamIds:["marketing"]};
 const peer={personId:"peer",role:"user",teamIds:["marketing"]};
 const outsider={personId:"other",role:"user",teamIds:["sales"]};
 const admin={personId:"admin",role:"admin",teamIds:[]};
 const revoked={...owner,teamIds:[]};
 const task={createdBy:"owner",assigneeType:"agent",assigneeId:"a",teamContextId:"marketing",status:"open"};
 for(const actor of [owner,peer,admin,revoked])assert.equal(read(actor,task),true);
 assert.equal(read(outsider,task),false);
 assert.equal(projection(peer,{...task,mine:false,canManage:false,canDelete:false}),true);
 assert.equal(projection(peer,{...task,mine:false,canManage:true,canDelete:false}),false);
 assert.equal(projection(outsider,{...task,mine:false,canManage:false,canDelete:false}),false);
 assert.equal(projection(admin,{...task,mine:false,canManage:true,canDelete:false}),true);
 assert.equal(read(peer,{...task,teamContextId:""}),false);
 for(const action of ["edit","start","cancel"]){
   assert.equal(act(owner,task,action),true);
   assert.equal(act(admin,task,action),true);
   assert.equal(act(peer,task,action),false);
   assert.equal(act(outsider,task,action),false);
 }
 const done={...task,status:"done"};
 assert.equal(act(owner,done,"delete"),false);
 assert.equal(act(admin,done,"delete"),true);
 assert.equal(act(admin,task,"delete"),false);
 assert.equal(act(owner,done,"reopen"),true);
 assert.equal(act(peer,done,"reopen"),false);
 assert.equal(act(owner,{...task,status:"approval"},"approve"),true);
 assert.equal(act(peer,{...task,status:"approval"},"approve"),false);
 assert.equal(act(owner,{...task,status:"review"},"complete"),true);
 assert.equal(act(owner,{...task,status:"running"},"edit"),false);
 assert.equal(act(admin,task,"scheduledStart"),false);
 assert.equal(act(admin,task,"unknown"),false);
 const agents=["a","b","c","d"],teams=[{id:"marketing",agentIds:["a","b"]},{id:"sales",agentIds:["a","c"]},{id:"research",agentIds:["d"]}];
 assert.equal(assign(owner,task,agents,teams),true);
 assert.equal(assign(revoked,task,agents,teams),false);
 assert.equal(assign(outsider,task,agents,teams),false);
 assert.equal(assign(outsider,{...task,teamContextId:""},agents,teams),true);
 assert.equal(assign(owner,{...task,assigneeId:"c",teamContextId:""},agents,teams),false);
 assert.equal(assign(owner,{...task,completionMode:"agent",reviewerId:"b"},agents,teams),true);
 assert.equal(assign(owner,{...task,completionMode:"agent",reviewerId:"a"},agents,teams),false);
 assert.equal(assign(owner,{...task,completionMode:"agent",reviewerId:"c"},agents,teams),false);
 const teamTask={...task,assigneeType:"team",assigneeId:"marketing",teamContextId:""};
 assert.equal(read(peer,teamTask),true);
 assert.equal(assign(owner,teamTask,agents,teams),true);
 assert.equal(assign(owner,teamTask,["a"],teams),false);
 assert.equal(assign(owner,{...teamTask,completionMode:"agent",reviewerId:"b"},agents,teams),false);
 assert.equal(assign(admin,{...teamTask,completionMode:"agent",reviewerId:"d"},agents,teams),true);
 `;
 const result=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});
 assert.equal(result.status,0,result.stderr);
});

test("Workflow tasks are administrator-only and cannot inherit team access",()=>{
 const code=`
 import {canReadTask as read,canActOnTask as act,mayAssignTask as assign,validTaskProjection as projection} from ${JSON.stringify(url)};
 import assert from "node:assert/strict";
 const admin={personId:"admin",role:"admin",teamIds:[]},user={personId:"user",role:"user",teamIds:["default"]};
 const w={createdBy:"user",assigneeType:"workflow",assigneeId:"workflow-1",teamContextId:"",status:"open"};
 assert.equal(read(admin,w),true);assert.equal(read(user,w),false);
 assert.equal(act(admin,w,"start"),true);assert.equal(act(user,w,"start"),false);
 assert.equal(assign(admin,w,[],[]),true);assert.equal(assign(user,w,[],[]),false);
 assert.equal(assign(admin,{...w,teamContextId:"default"},[],[]),false);
 assert.equal(projection(user,{...w,mine:true,canManage:true,canDelete:false}),false);
 `;
 const result=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});
 assert.equal(result.status,0,result.stderr);
});

test("Task scope filters preserve existing semantics and isolate workflow assignments",()=>{
 const code=`
 import {matchesTaskScope as matches} from ${JSON.stringify(url)};
 import assert from "node:assert/strict";
 const tasks=[
  {id:1,assigneeType:"agent",assigneeId:"a",teamContextId:"",mine:true,status:"open"},
  {id:2,assigneeType:"team",assigneeId:"default",teamContextId:"",mine:false,status:"open"},
  {id:3,assigneeType:"agent",assigneeId:"a",teamContextId:"default",mine:true,status:"done"},
  {id:4,assigneeType:"workflow",assigneeId:"w",teamContextId:"",mine:true,status:"open"},
  {id:5,assigneeType:"workflow",assigneeId:"removed-w",teamContextId:"",mine:false,status:"done"}
 ];
 const ids=scope=>tasks.filter(t=>matches(t,scope)).map(t=>t.id);
 assert.deepEqual(ids("all"),[1,2,3,4,5]);
 assert.deepEqual(ids("mine"),[1,3,4]);
 assert.deepEqual(ids("team"),[2,3]);
 assert.deepEqual(ids("workflow"),[4,5]);
 `;
 const result=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});
 assert.equal(result.status,0,result.stderr);
});
