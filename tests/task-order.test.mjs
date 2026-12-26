import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
const read=f=>readFileSync(new URL("../src/"+f,import.meta.url),"utf8");
const ts=code=>{const r=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",'import assert from "node:assert/strict";import {readTaskOrder,parseOrderChange,inOrder,orderBoard,placed,ORDER_MAX} from '+JSON.stringify(new URL("../src/lib/task-order.ts",import.meta.url).href)+";\n"+code],{encoding:"utf8"});assert.equal(r.status,0,r.stderr);};

test("Eigene Reihenfolge: neue Karten oben, ohne Reihenfolge bleibt die Automatik, Erledigt unberührt",()=>ts(`
const rows=[1,2,3,4].map(id=>({id})),ids=x=>x.map(t=>t.id);
assert.equal(inOrder(rows),rows);assert.deepEqual(ids(inOrder(rows,[3,1,99])),[2,4,3,1]);
const b=orderBoard({todo:rows,doing:rows,blocked:[],review:[],done:rows},{todo:[4,3,2,1],done:[4,3,2,1]});
assert.deepEqual([ids(b.todo),ids(b.doing),ids(b.done)],[[4,3,2,1],[1,2,3,4],[1,2,3,4]]);assert.deepEqual(ids(orderBoard({todo:rows,doing:[],blocked:[],review:[]},null).todo),[1,2,3,4]);`));

test("Ablegen: vor eine Karte oder ans Ende; Ausgefiltertes behält seinen Platz",()=>ts(`
assert.deepEqual(placed([1,2,3],[1,2,3],3,1),[3,1,2]);assert.deepEqual(placed([1,2,3],[1,2,3],1,3),[2,1,3]);assert.deepEqual(placed([1,2,3],[1,2,3],1,null),[2,3,1]);
assert.deepEqual(placed([1,9,2,8],[1,2],1,null),[9,2,1,8],"8 ist ausgefiltert und bleibt dahinter");
assert.deepEqual(placed([1,2],[1,2],7,2),[1,7,2],"aus anderer Spalte");assert.deepEqual(placed([],[],7,null),[7]);assert.deepEqual(placed([1],[1],1,null),[1]);`));

test("Nur gültige Spalten und eindeutige Kennungen werden angenommen",()=>ts(`
assert.deepEqual(parseOrderChange({column:"todo",ids:[2,1],userId:"x"}),{column:"todo",ids:[2,1]});assert.deepEqual(parseOrderChange({reset:true}),{reset:true});
for(const bad of [null,[],{},{column:"done",ids:[1]},{column:"todo",ids:[1,1]},{column:"todo",ids:["1"]},{column:"todo",ids:[0]},{column:"todo"},{column:"todo",ids:Array.from({length:ORDER_MAX+1},(_,i)=>i+1)}])assert.equal(parseOrderChange(bad),null);
assert.deepEqual(readTaskOrder({todo:[1],doing:"x",done:[1]}),{todo:[1]});assert.deepEqual(readTaskOrder(null),{});`));

test("Reihenfolge gehört dem angemeldeten Benutzer und berührt weder Aufgabe noch n8n",()=>{
 const route=read("app/api/profile/task-order/route.ts"),store=read("lib/task-order-store.ts"),ws=read("components/task-workspace.tsx"),board=read("components/task-board.tsx");
 assert.match(route,/guardWorkforceRequest\(request,\{write:true\}\)/);assert.match(route,/saveTaskOrder\(session\.user\.id,change\)/);assert.doesNotMatch(route+store,/workforce-gateway|task-server|userId=.*json/);
 assert.match(store,/ON DELETE CASCADE/);assert.match(store,/columns\|\|EXCLUDED\.columns/);
 assert.match(ws,/if\(!order\)return;/,"ohne geladenen Stand wird nichts überschrieben");
 for(const label of ["Ganz nach oben","Nach oben","Nach unten"])assert.ok(board.includes(label),"Tastatur und Handy: "+label);
});
