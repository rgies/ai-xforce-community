import assert from 'node:assert/strict';
import {update} from './update-community.mjs';
const old={id:'workflow-1',name:'Example',nodes:[{name:'Example',type:'code',parameters:{value:1}}],connections:{},settings:{}};
const next=structuredClone(old);next.nodes[0].parameters.value=2;
let live={...structuredClone(old),active:true,versionId:'v1'},writes=0,backups=0;
const api=async(method,url,body)=>{if(method==='GET')return structuredClone(live);writes++;if(method==='PUT')live={...structuredClone(body),id:old.id,active:false};else live.active=url.endsWith('/activate');return structuredClone(live);};
const args={api,baseline:{example:old},target:{example:next},backup:async p=>{assert.equal(p.length,1);backups++;}};
assert.deepEqual(await update(args),['example']);assert.equal(writes,0);
assert.deepEqual(await update({...args,apply:true}),['example']);assert.equal(backups,1);assert.equal(live.nodes[0].parameters.value,2);assert.equal(live.active,true);
await assert.rejects(update(args),/differs/);
live={...structuredClone(old),active:true};let once=true;
await assert.rejects(update({...args,apply:true,api:async(m,u,b)=>{if(m==='POST'&&u.endsWith('/activate')&&once){once=false;throw Error('simulated failure');}return api(m,u,b);}}),/rollback confirmed/);
assert.equal(live.nodes[0].parameters.value,1);assert.equal(live.active,true);
console.log('Community update tests passed');

// The REST API omits the default binaryMode field, not arbitrary settings.
const binaryOld={...structuredClone(old),settings:{binaryMode:'separate'}};
live={...structuredClone(old),active:true};
assert.deepEqual(await update({...args,baseline:{example:binaryOld}}),['example']);
live.settings.binaryMode='filesystem';
await assert.rejects(update({...args,baseline:{example:binaryOld}}),/binaryMode/);
