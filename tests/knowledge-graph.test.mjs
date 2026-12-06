import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("knowledge graph validates ids, bounds, edges and excludes arbitrary fields",()=>{
 const module=new URL("../src/lib/knowledge-graph.ts",import.meta.url).href;
 const code=`
 import {parseKnowledgeGraph,clusterGraph,graphLayout} from ${JSON.stringify(module)};
 import assert from "node:assert/strict";
 const nodes=[{id:"1",label:"One",source:"S",updated:"",secret:"ignore"},{id:"2",label:"Two",source:"S",updated:""}];
 const g={version:1,total:2,nodes,edges:[{source:"1",target:"2",similarity:.8}]};
 const v=parseKnowledgeGraph(g);assert.ok(v);assert.equal(v.nodes[0].secret,undefined);assert.deepEqual(clusterGraph(v),[["1","2"]]);assert.equal(Object.keys(graphLayout(v)).length,2);
 for(const invalid of [{...g,total:1},{...g,nodes:[nodes[0],nodes[0]]},{...g,edges:[{source:"1",target:"3",similarity:.8}]},{...g,edges:[{source:"1",target:"1",similarity:.8}]},{...g,edges:[{source:"1",target:"2",similarity:1.1}]},{...g,edges:[...g.edges,{source:"2",target:"1",similarity:.8}]}])assert.equal(parseKnowledgeGraph(invalid),null);
 assert.deepEqual(parseKnowledgeGraph({version:1,total:0,nodes:[],edges:[]}).nodes,[]);
 `;
 const r=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});assert.equal(r.status,0,r.stderr);
});
test("map is above chat, permission restricted, read-only and no polling",()=>{const page=read("src/app/dashboard/knowledge/page.tsx");assert.ok(page.indexOf("<KnowledgeMap configured")<page.indexOf("<KnowledgeChat configured"));const api=read("src/app/api/workforce/knowledge/graph/route.ts");assert.match(api,/authorizeKnowledge\(request,"graph"\)/);assert.match(api,/Cache-Control.*no-store/);assert.match(api,/knowledge-graph/);assert.doesNotMatch(api,/export async function POST/);assert.doesNotMatch(read("src/components/knowledge-map.tsx"),/setInterval|localStorage/);});

test("250-node layout avoids rectangular boundary pileups and keeps semantic groups local",()=>{
 const module=new URL("../src/lib/knowledge-graph.ts",import.meta.url).href;
 const code=`
 import {graphLayout} from ${JSON.stringify(module)};
 import assert from "node:assert/strict";
 const nodes=Array.from({length:250},(_,i)=>({id:String(i),label:String(i),source:"",updated:""}));
 const edges=nodes.flatMap((n,i)=>[1,2,3].filter(d=>i%25+d<25).map(d=>({source:n.id,target:String(i+d),similarity:.84})));
 const g={version:1,total:250,nodes,edges},p=graphLayout(g),points=Object.values(p);
 assert.equal(points.length,250);assert.deepEqual(p,graphLayout(g));
 assert.ok(points.every(v=>Number.isFinite(v.x)&&Number.isFinite(v.y)&&v.x>=49&&v.x<=851&&v.y>=49&&v.y<=441));
 assert.ok(new Set(points.map(v=>v.x.toFixed(2)+":"+v.y.toFixed(2))).size>=249);
 let within=0,between=0;for(let i=0;i<250;i++){const a=p[String(i)],b=p[String(Math.floor(i/25)*25)],c=p[String((Math.floor(i/25)*25+125)%250)];within+=Math.hypot(a.x-b.x,a.y-b.y);between+=Math.hypot(a.x-c.x,a.y-c.y);}
 assert.ok(within<between*.6,"semantic clusters should be closer than unrelated clusters");
 assert.deepEqual(graphLayout({version:1,total:0,nodes:[],edges:[]}),{});
 assert.deepEqual(graphLayout({version:1,total:1,nodes:nodes.slice(0,1),edges:[]}),{"0":{x:450,y:245}});
 const isolated=graphLayout({...g,edges:[]});assert.equal(Object.keys(isolated).length,250);assert.ok(Object.values(isolated).every(v=>v.x>=49&&v.x<=851&&v.y>=49&&v.y<=441));
 `;
 const r=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});assert.equal(r.status,0,r.stderr);
});

test("camera zoom preserves pointer anchor; focus and fit center the target",()=>{
 const module=new URL("../src/lib/knowledge-graph.ts",import.meta.url).href;
 const code=`
 import {overviewCamera,cameraViewBox,zoomCamera,fitGraphCamera,focusGraphCamera,graphNeighborhood,localGraphLayout,graphClusterName} from ${JSON.stringify(module)};
 import assert from "node:assert/strict";
 const anchor={x:130,y:210},c=zoomCamera(overviewCamera,3,anchor);
 assert.ok(Math.abs((anchor.x-c.x)*c.zoom-(anchor.x-overviewCamera.x))<1e-8);
 assert.ok(Math.abs((anchor.y-c.y)*c.zoom-(anchor.y-overviewCamera.y))<1e-8);
 assert.equal(zoomCamera(c,100).zoom,6);assert.equal(zoomCamera(c,0).zoom,.65);
 const focus=focusGraphCamera(anchor,[]);assert.equal(focus.x,130);assert.equal(focus.y,210);assert.ok(focus.zoom>2);
 const box=cameraViewBox(focus).split(" ").map(Number);assert.ok(Math.abs(box[0]+box[2]/2-130)<1e-9);
 const fit=fitGraphCamera([{x:100,y:100},{x:800,y:400}]);assert.equal(fit.x,450);assert.equal(fit.y,250);
 const edges=[["1","2"],["2","3"],["3","4"],["5","6"]].map(([source,target])=>({source,target,similarity:.9}));
 assert.deepEqual([...graphNeighborhood(edges,"1",1)],[["1",0],["2",1]]);
 assert.deepEqual([...graphNeighborhood(edges,"1",2)],[["1",0],["2",1],["3",2]]);
 const hops=graphNeighborhood(edges,"1",3);assert.equal(hops.size,4);assert.equal(hops.get("4"),3);assert.ok(!hops.has("5"));
 const positions=localGraphLayout(hops);assert.deepEqual(positions["1"],{x:450,y:245});assert.ok(Object.values(positions).every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)));
 assert.equal(graphNeighborhood([],"isolated",3).size,1);assert.equal(graphNeighborhood(edges,"",3).size,0);
 const words=graphClusterName([{id:"1",label:"Die Architektur und PostgreSQL"},{id:"2",label:"Architektur für PostgreSQL"},{id:"3",label:"Andere Inhalte"}],["1","2"]);
 assert.match(words,/Architektur/);assert.match(words,/PostgreSQL/);assert.ok(!words.includes("Andere"));
 `;
 const r=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});assert.equal(r.status,0,r.stderr);
});

test("side-view brain seed is deterministic, bounded, connected and maps uniquely",()=>{
 const module=new URL("../src/lib/knowledge-graph.ts",import.meta.url).href;
 const code=`
 import {buildBrainSeed,brainContains,matchBrainTargets,brainLoaderDelay,brainMorphDuration} from ${JSON.stringify(module)};
 import assert from "node:assert/strict";
 const {points:p,links}=buildBrainSeed();assert.equal(p.length,250);assert.deepEqual(buildBrainSeed(),{points:p,links});
 assert.ok(p.every(v=>Number.isFinite(v.x)&&Number.isFinite(v.y)&&v.x>=170&&v.x<=735&&v.y>=60&&v.y<=420));
 // The flattened authored outline is itself a boundary; interior samples are tested separately.
 assert.ok(p.slice(109).every(brainContains));assert.ok(p.some(v=>v.y>380));assert.ok(p.some(v=>v.y<95));
 assert.ok(links.every(({a,b})=>a<b&&b<p.length));assert.equal(new Set(links.map(e=>e.a+":"+e.b)).size,links.length);
 const seen=new Set([0]);for(let i=0;i<p.length;i++)for(const {a,b} of links){if(seen.has(a))seen.add(b);if(seen.has(b))seen.add(a);}assert.equal(seen.size,p.length);
 const exact=matchBrainTargets(p,p);assert.deepEqual(exact,p.map((_,i)=>i));const small=matchBrainTargets(p,p.slice(0,7));assert.equal(small.filter(i=>i>=0).length,7);assert.equal(new Set(small.filter(i=>i>=0)).size,7);assert.ok(matchBrainTargets(p,[]).every(i=>i===-1));
 assert.equal(brainLoaderDelay,220);assert.equal(brainMorphDuration,950);
 `;
 const r=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});assert.equal(r.status,0,r.stderr);
});
test("map refreshes only on confirmed writes or explicit retry, with contextual controls",()=>{
 const map=read("src/components/knowledge-map.tsx"),chat=read("src/components/knowledge-chat.tsx"),css=read("src/components/knowledge-map.css");
 assert.match(map,/addEventListener\(knowledgeChangedEvent,changed\)/);assert.match(chat,/if\(result.stored&&result.created!==false\)window.dispatchEvent/);assert.match(chat,/if\(result.stored\)window.dispatchEvent/);
 assert.doesNotMatch(map,/>Knotenfokus<|>Einpassen<|setInterval/);assert.match(map,/km-options-panel/);assert.match(map,/km-context-actions/);assert.match(map,/shown&&!reduced&&g.nodes.length/);assert.match(css,/prefers-reduced-motion:reduce/);
});

test("focused and fullscreen graph viewports share height and extend the camera without distortion",()=>{
 const css=read("src/components/knowledge-map.css"),map=read("src/components/knowledge-map.tsx");
 assert.match(css,/@media\(min-width:701px\)\s*\{/);
 assert.match(css,/\.km-detail-open\{aspect-ratio:900\/490;min-height:290px;grid-template-rows:minmax\(0,1fr\);align-items:stretch\}/);
 assert.match(css,/\.km-detail-open>\.km-stage\{aspect-ratio:auto;align-self:stretch;min-height:0;max-height:none\}/);
 assert.match(css,/\.km-detail-open>\.km-detail\{align-self:stretch;min-height:0;max-height:none\}/);
 assert.match(css,/\.km-expanded>\.km-body,\.km-expanded>\.km-loading-stage\{flex:1 0 290px/);
 assert.match(map,/new ResizeObserver\(measure\)/);assert.match(map,/cameraViewBox\(camera,morph\?900\/490:viewportAspect\)/);
 const module=new URL("../src/lib/knowledge-graph.ts",import.meta.url).href;
 const code=`
 import {cameraViewBox,overviewCamera} from ${JSON.stringify(module)};
 import assert from "node:assert/strict";
 const read=(c,a)=>cameraViewBox(c,a).split(" ").map(Number);
 assert.deepEqual(read(overviewCamera),[0,0,900,490]);
 const c={x:550,y:210,zoom:3};
 for(const a of [1,1.25,900/490,2.4]){
  const [x,y,w,h]=read(c,a);
  assert.ok(Math.abs(w/h-a)<1e-10);
  assert.ok(Math.abs(x+w/2-c.x)<1e-10&&Math.abs(y+h/2-c.y)<1e-10);
  assert.ok(w>=900/3&&h>=490/3);
 }
 assert.deepEqual(read(c,0),read(c));assert.deepEqual(read(c,NaN),read(c));
 `;
 const r=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});assert.equal(r.status,0,r.stderr);
});

test("Neural Float is deterministic, bounded, zoom-aware and starts at the morph target",()=>{
 const module=new URL("../src/lib/knowledge-graph.ts",import.meta.url).href;
 const code=`
 import {neuralFloatSeed,neuralFloatOffset} from ${JSON.stringify(module)};
 import assert from "node:assert/strict";
 const ids=Array.from({length:250},(_,i)=>String(i+1));
 const seeds=ids.map(neuralFloatSeed);assert.equal(new Set(seeds).size,250);assert.deepEqual(seeds,ids.map(neuralFloatSeed));
 for(const seed of seeds){
  const origin=neuralFloatOffset(seed,0,1);assert.equal(Math.hypot(origin.x,origin.y),0);
  for(let t=0;t<40;t+=.25){const a=neuralFloatOffset(seed,t,1),b=neuralFloatOffset(seed,t,4);assert.ok(Math.hypot(a.x,a.y)<4.22);assert.ok(Math.abs(a.x-4*b.x)<1e-10&&Math.abs(a.y-4*b.y)<1e-10);}
 }
 assert.notDeepEqual(neuralFloatOffset(seeds[0],4,1),neuralFloatOffset(seeds[1],4,1));
 `;
 const r=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});assert.equal(r.status,0,r.stderr);
 const map=read("src/components/knowledge-map.tsx"),css=read("src/components/knowledge-map.css");
 assert.match(map,/adaptiveNeuralFps\(nodes.length,wires.length,drawCost,frameGap\)/);assert.match(map,/hidden:document.hidden,reduced:reduced.matches,morph/);
 assert.match(map,/cancelAnimationFrame\(frame\)/);assert.match(map,/data-km-hovered/);
 assert.match(map,/drag.current\?\.id===n.id/);assert.match(map,/classList.contains\("km-selected"\)/);
 assert.match(map,/line.setAttribute\("x1",String\(a.point.x\)\)/);assert.match(map,/line.setAttribute\("y2",String\(b.point.y\)\)/);
 assert.doesNotMatch(css,/km-drift/);assert.doesNotMatch(map,/setInterval/);
});

test("Adaptive Neural Rendering budgets and visibility gates preserve idle interaction",()=>{
 const module=new URL("../src/lib/knowledge-graph.ts",import.meta.url).href;
 const code=`
 import {adaptiveNeuralFps,neuralCanAnimate} from ${JSON.stringify(module)};
 import assert from "node:assert/strict";
 const idle={visible:true,hidden:false,reduced:false,morph:false,modal:false,dragging:false};
 assert.equal(neuralCanAnimate(idle),true);
 for(const key of ["hidden","reduced","morph","modal","dragging"])assert.equal(neuralCanAnimate({...idle,[key]:true}),false);
 assert.equal(neuralCanAnimate({...idle,visible:false}),false);
 assert.equal(adaptiveNeuralFps(250,381,1,16.7),24);
 assert.equal(adaptiveNeuralFps(12,10,1,16.7),30);
 assert.equal(adaptiveNeuralFps(250,381,4,16.7),18);
 assert.equal(adaptiveNeuralFps(250,381,1,31),12);
 assert.equal(adaptiveNeuralFps(250,381,13,16.7),8);
 `;
 const r=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});assert.equal(r.status,0,r.stderr);
 const map=read("src/components/knowledge-map.tsx"),css=read("src/components/knowledge-map.css");
 assert.match(map,/new IntersectionObserver/);assert.match(map,/observer\?\.disconnect\(\)/);
 assert.match(map,/window\.addEventListener\("scroll",onScroll,\{capture:true,passive:true\}\)/);
 assert.match(map,/if\(!allowed\(\)\)return/);assert.match(map,/if\(!wire.applied\|\|a.changed\)/);assert.match(map,/if\(n.changed\)/);
 assert.match(map,/if\(wheelFrame.current!==null\)return/);assert.match(map,/wheelFrame.current=requestAnimationFrame/);
 assert.match(map,/deferFloat\(600\)/);assert.match(css,/\.km-node \.km-glyph\{filter:none/);
 assert.match(css,/animation-play-state:paused/);assert.match(map,/<BrainMorph/);
});
