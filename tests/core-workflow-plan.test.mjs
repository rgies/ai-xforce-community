import test from 'node:test';
import assert from 'node:assert/strict';
import {renderCoreWorkflow,planCoreUpdate,bindNodeIds} from '../ops/n8n/core-workflow-plan.mjs';
const template={name:'Tasks API',active:false,nodes:[{name:'A',parameters:{id:'{{TABLE:Tasks}}'}}],connections:{}};
const bindings={TABLE:{Tasks:'table1'},WORKFLOW:{'Tasks API':'workflow1'}};
const inventory=[{id:'workflow1',active:true,versionId:'v1',activeVersionId:'v1'}];
test('renders without mutating source',()=>{assert.equal(renderCoreWorkflow(template,bindings).nodes[0].parameters.id,'table1');assert.equal(template.nodes[0].parameters.id,'{{TABLE:Tasks}}')});
test('preserves existing ID and version',()=>{const [p]=planCoreUpdate([template],bindings,inventory);assert.equal(p.id,'workflow1');assert.equal(p.expectedVersionId,'v1');assert.equal(p.operation,'update-existing')});
test('rejects missing and unsafe bindings',()=>{assert.throws(()=>renderCoreWorkflow(template,{}));assert.throws(()=>renderCoreWorkflow(template,{TABLE:{Tasks:"bad'id"}}))});
test('rejects unpublished changes and missing targets',()=>{assert.throws(()=>planCoreUpdate([template],bindings,[{...inventory[0],activeVersionId:'v0'}]));assert.throws(()=>planCoreUpdate([template],bindings,[]))});
test('creation is explicit and inactive',()=>{const b={TABLE:bindings.TABLE};assert.throws(()=>planCoreUpdate([template],b,[]));assert.equal(planCoreUpdate([template],b,[],{allowCreate:true})[0].workflow.active,false);assert.throws(()=>planCoreUpdate([template],b,[{name:template.name}],{allowCreate:true}))});
test('rejects dangling edges',()=>assert.throws(()=>renderCoreWorkflow({...template,connections:{A:{main:[[{node:'B'}]]}}},bindings)));

test('preserves existing node IDs and generates stable new IDs',()=>{
 const w={name:'Core',nodes:[{name:'A',type:'set'},{name:'B',type:'code'}]};
 const old=[{name:'A',type:'set',id:'existing-id'}];
 const a=bindNodeIds(w,old),b=bindNodeIds(w,old);
 assert.equal(a.nodes[0].id,'existing-id');
 assert.match(a.nodes[1].id,/^[a-f0-9-]{36}$/);
 assert.deepEqual(a,b);
 assert.throws(()=>bindNodeIds(w,[{...old[0],type:'other'}]),/type changed/);
});
