export type GraphNode={id:string;label:string;source:string;updated:string};
export type GraphEdge={source:string;target:string;similarity:number};
export type KnowledgeGraph={version:1;total:number;nodes:GraphNode[];edges:GraphEdge[]};
const recordId=(id:unknown):id is string=>typeof id==="string"&&/^(?:[0-9]{1,19}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(id);
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const short=(x:unknown,n:number):x is string=>typeof x==="string"&&x.length<=n;
export function parseKnowledgeGraph(x:unknown):KnowledgeGraph|null{
 if(!obj(x)||x.version!==1||typeof x.total!=="number"||!Number.isSafeInteger(x.total)||!Array.isArray(x.nodes)||!Array.isArray(x.edges)||x.nodes.length>250||x.edges.length>1250||x.total<x.nodes.length)return null;
 const nodes:GraphNode[]=[],edges:GraphEdge[]=[],ids=new Set<string>(),pairs=new Set<string>();
 for(const n of x.nodes){if(!obj(n)||!recordId(n.id)||ids.has(n.id)||!short(n.label,240)||!n.label.trim()||!short(n.source,600)||!short(n.updated,160))return null;ids.add(n.id);nodes.push({id:n.id,label:n.label,source:n.source,updated:n.updated});}
 for(const e of x.edges){if(!obj(e)||!recordId(e.source)||!recordId(e.target)||e.source===e.target||!ids.has(e.source)||!ids.has(e.target)||typeof e.similarity!=="number"||!Number.isFinite(e.similarity)||e.similarity<0.45||e.similarity>1)return null;const key=[e.source,e.target].sort().join("|");if(pairs.has(key))return null;pairs.add(key);edges.push({source:e.source,target:e.target,similarity:e.similarity});}
 return {version:1,total:x.total,nodes,edges};
}
export function clusterGraph(g:KnowledgeGraph){
 const parents=new Map(g.nodes.map(n=>[n.id,n.id]));
 function root(id:string):string{let r=id;while(parents.get(r)!==r)r=parents.get(r)!;return r;}
 for(const e of g.edges){if(e.similarity>=0.72){const a=root(e.source),b=root(e.target);if(a!==b)parents.set(b,a);}}
 const groups=new Map<string,string[]>();for(const n of g.nodes){const r=root(n.id);const members=groups.get(r)??[];members.push(n.id);groups.set(r,members);}
 return [...groups.values()].sort((a,b)=>b.length-a.length||a[0].localeCompare(b[0]));
}
export type Point={x:number;y:number};
export function graphLayout(g:KnowledgeGraph):Record<string,Point> {
 const groups=clusterGraph(g), result:Record<string,Point>={}, packed:(Point&{r:number})[]=[];
 const golden=2.399963229728653;
 for(let k=0;k<groups.length;k++){
  const members=groups[k], n=members.length, radius=n===1?10:Math.sqrt(n)*12+10;
  let center={x:0,y:0};
  if(k>0){
   // Compact circle packing, with no rectangular boundary during layout.
   for(let j=1;j<=12000;j++){
    const d=9*Math.sqrt(j),a=j*golden;
    const candidate={x:Math.cos(a)*d*1.35,y:Math.sin(a)*d*.80};
    if(packed.every(p=>Math.hypot(candidate.x-p.x,candidate.y-p.y)>=radius+p.r+7)){center=candidate;break;}
    if(j===12000)center={x:Math.max(...packed.map(p=>p.x+p.r))+radius+8,y:0};
   }
  }
  packed.push({...center,r:radius});
  const pts=members.map((_,i)=>({x:Math.cos(i*golden+k)*Math.sqrt(i)*11,y:Math.sin(i*golden+k)*Math.sqrt(i)*11}));
  const index=new Map(members.map((id,i)=>[id,i]));
  const links=g.edges.filter(e=>e.similarity>=.72&&index.has(e.source)&&index.has(e.target)).map(e=>({a:index.get(e.source)!,b:index.get(e.target)!,s:e.similarity}));
  // Local forces: short links and collision avoidance within each semantic cluster.
  for(let iter=0;iter<85&&n>1;iter++){
   const delta=pts.map(p=>({x:-p.x*.018,y:-p.y*.018}));
   for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
    const a=pts[i],b=pts[j],dx=a.x-b.x,dy=a.y-b.y,d=Math.max(.1,Math.hypot(dx,dy));
    const push=(d<15?(15-d)*.48:0)+20/(d+2);
    const fx=dx/d*push,fy=dy/d*push;
    delta[i].x+=fx;delta[i].y+=fy;delta[j].x-=fx;delta[j].y-=fy;
   }
   for(const l of links){const a=pts[l.a],b=pts[l.b],dx=b.x-a.x,dy=b.y-a.y,d=Math.max(.1,Math.hypot(dx,dy)),f=(d-(34-12*l.s))*.045/d;delta[l.a].x+=dx*f;delta[l.a].y+=dy*f;delta[l.b].x-=dx*f;delta[l.b].y-=dy*f;}
   const cooling=1-iter/100;
   for(let i=0;i<n;i++){const p=pts[i],v=delta[i],d=Math.max(1,Math.hypot(v.x,v.y)/5);p.x+=v.x/d*cooling;p.y+=v.y/d*cooling;}
  }
  const extent=Math.max(1,...pts.map(p=>Math.hypot(p.x,p.y)));
  const scale=Math.min(1,(radius-8)/extent);
  for(let i=0;i<n;i++)result[members[i]]={x:center.x+pts[i].x*scale,y:center.y+pts[i].y*scale};
 }
 const points=Object.values(result);if(!points.length)return result;
 const minX=Math.min(...points.map(p=>p.x)),maxX=Math.max(...points.map(p=>p.x)),minY=Math.min(...points.map(p=>p.y)),maxY=Math.max(...points.map(p=>p.y));
 const scale=Math.min(800/Math.max(1,maxX-minX),390/Math.max(1,maxY-minY),groups.length===1&&g.nodes.length===1?1:2.6);
 for(const p of points){p.x=450+(p.x-(minX+maxX)/2)*scale;p.y=245+(p.y-(minY+maxY)/2)*scale;}
 return result;
}

export type GraphCamera={x:number;y:number;zoom:number};
export const overviewCamera:GraphCamera={x:450,y:245,zoom:1};
export function cameraViewBox(c:GraphCamera,aspect=900/490){
 // Extend the visible world to fill a differently shaped viewport, without distorting
 // nodes or changing the camera center / meet-scale used by the original viewBox.
 const ratio=Number.isFinite(aspect)&&aspect>0?aspect:900/490;
 const w=Math.max(900,490*ratio)/c.zoom,h=Math.max(490,900/ratio)/c.zoom;
 return [c.x-w/2,c.y-h/2,w,h].join(" ");
}
export function zoomCamera(c:GraphCamera,zoom:number,anchor:Point={x:c.x,y:c.y}):GraphCamera{
 const z=Math.max(.65,Math.min(6,zoom)),ratio=c.zoom/z;
 return {x:anchor.x+(c.x-anchor.x)*ratio,y:anchor.y+(c.y-anchor.y)*ratio,zoom:z};
}
export function fitGraphCamera(points:Point[],maxZoom=4):GraphCamera{
 if(!points.length)return {...overviewCamera};
 const minX=Math.min(...points.map(p=>p.x)),maxX=Math.max(...points.map(p=>p.x)),minY=Math.min(...points.map(p=>p.y)),maxY=Math.max(...points.map(p=>p.y));
 return {x:(minX+maxX)/2,y:(minY+maxY)/2,zoom:Math.max(.65,Math.min(maxZoom,760/Math.max(1,maxX-minX+60),390/Math.max(1,maxY-minY+60)))};
}
export function focusGraphCamera(p:Point,neighbors:Point[]):GraphCamera{
 const dx=Math.max(0,...neighbors.map(n=>Math.abs(n.x-p.x))),dy=Math.max(0,...neighbors.map(n=>Math.abs(n.y-p.y)));
 return {x:p.x,y:p.y,zoom:Math.max(2.15,Math.min(3.8,380/(dx+28),190/(dy+28)))};
}
// Breadth-first traversal of actual thresholded undirected edges, not cluster membership.
export function graphNeighborhood(edges:GraphEdge[],id:string,depth:number):Map<string,number>{
 const distances=new Map<string,number>();if(!id)return distances;
 distances.set(id,0);const queue=[id],maxDepth=Math.max(0,Math.min(3,Math.floor(depth)));
 for(let i=0;i<queue.length;i++){const current=queue[i],d=distances.get(current)!;if(d>=maxDepth)continue;
  for(const e of edges){const next=e.source===current?e.target:e.target===current?e.source:null;if(next&&!distances.has(next)){distances.set(next,d+1);queue.push(next);}}
 }
 return distances;
}
export function localGraphLayout(distances:Map<string,number>):Record<string,Point>{
 const result:Record<string,Point>={};const rings=[0,1,2,3].map(d=>[...distances].filter(([,n])=>n===d).map(([id])=>id).sort());
 for(let d=0;d<rings.length;d++){
  const ids=rings[d];if(!d){for(const id of ids)result[id]={x:450,y:245};continue;}
  // Split crowded rings into concentric sub-rings, preserving hop order.
  const chunks=Math.max(1,Math.ceil(ids.length/(d*14+4))),inner=34+(d-1)*65;
  for(let i=0;i<ids.length;i++){const band=Math.floor(i/(d*14+4)),offset=band*(58/chunks),first=band*(d*14+4),size=Math.min(d*14+4,ids.length-first),a=(i-first)*Math.PI*2/size+d*.7+band*.35;
   const r=inner+offset+22;result[ids[i]]={x:450+Math.cos(a)*r*1.6,y:245+Math.sin(a)*r*.9};
  }
 }
 return result;
}
const clusterStop=new Set("aber alle als also am an auch auf aus bei bis das dem den der des die durch ein eine einer eines einem einen er es für hat im in ist kann können mit nach nicht noch nur oder ohne sein seine sich sie sind soll sowie über um und unter vom von vor war was werden wie wird zu zum zur the and for with from that this are can use using have has into tool tools update agent agenten ai".split(" "));
export function graphClusterName(nodes:GraphNode[],ids:string[]):string{
 const wanted=new Set(ids),counts=new Map<string,{count:number;label:string}>();
 for(const n of nodes){if(!wanted.has(n.id))continue;const seen=new Set<string>();
  for(const word of n.label.match(/[\p{L}][\p{L}\p{N}-]{2,}/gu)??[]){const key=word.toLocaleLowerCase("de");if(clusterStop.has(key)||seen.has(key))continue;seen.add(key);const old=counts.get(key);counts.set(key,{count:(old?.count??0)+1,label:old?.label??word});}
 }
 const words=[...counts.values()].filter(v=>v.count>=Math.max(2,Math.ceil(ids.length*.12))).sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,"de")).slice(0,3).map(v=>v.label);
 return words.join(" · ");
}

export const knowledgeChangedEvent="ai-xforce:knowledge-changed";
export const brainLoaderDelay=220;

export const brainMorphDuration=950;
const brainOutlines=[
"M 193 253 C 175 232 181 204 193 184 C 192 155 216 132 241 123 C 253 99 278 89 310 90 C 335 67 368 64 398 76 C 425 57 460 61 486 75 C 515 62 551 73 570 91 C 606 89 636 106 648 127 C 678 131 697 151 703 177 C 724 193 727 218 717 238 C 732 266 713 291 687 298 C 661 318 626 311 602 307 C 580 330 551 333 522 322 C 494 346 462 345 436 330 C 409 352 373 349 349 328 C 316 337 286 324 274 304 C 238 307 207 286 193 253 Z",
"M 515 326 C 548 333 579 321 603 312 C 630 316 655 315 679 307 C 688 329 676 353 652 364 C 632 382 601 385 576 376 C 546 373 526 353 515 326 Z",
"M 501 332 C 515 336 533 349 549 359 C 550 381 567 397 568 411 L 546 415 C 526 397 516 383 515 367 C 500 353 491 344 501 332 Z"
];
const brainFolds:[string,number][]=[
["M 226 179 C 270 146 293 168 290 207 S 246 256 277 282",11],
["M 295 114 C 330 132 350 150 333 183 S 305 221 326 254 S 367 283 349 310",14],
["M 400 94 C 376 128 400 163 384 192 S 357 236 396 260 S 434 289 424 322",14],
["M 468 88 C 491 116 462 141 476 170 S 521 197 499 231 S 475 281 504 306",14],
["M 552 109 C 586 127 551 153 568 182 S 611 219 582 243 S 553 285 580 301",13],
["M 632 153 C 607 169 636 203 626 229 S 650 263 676 270",10],
["M 545 337 Q 596 350 661 327",9],["M 557 350 Q 606 369 650 345",8]];
// Flatten the authored SVG paths without DOM APIs; identical in SSR and browser.
function flattenBrainPath(path:string):Point[]{
 const tokens=path.split(" "),out:Point[]=[];let i=0,p:Point={x:0,y:0},first=p,previousControl:Point|null=null;
 const read=():Point=>({x:Number(tokens[i++]),y:Number(tokens[i++])});
 while(i<tokens.length){const cmd=tokens[i++];if(cmd==="M"){p=read();first=p;out.push(p);previousControl=null;continue;}
  if(cmd==="Z"){out.push(first);break;}
  if(cmd==="L"){p=read();out.push(p);previousControl=null;continue;}
  const start=p;let c1:Point,c2:Point,end:Point;
  if(cmd==="Q"){const q=read();end=read();c1={x:start.x+2*(q.x-start.x)/3,y:start.y+2*(q.y-start.y)/3};c2={x:end.x+2*(q.x-end.x)/3,y:end.y+2*(q.y-end.y)/3};}
  else {c1=cmd==="S"?(previousControl?{x:2*p.x-previousControl.x,y:2*p.y-previousControl.y}:p):read();c2=read();end=read();}
  for(let k=1;k<=32;k++){const t=k/32,u=1-t;out.push({x:u*u*u*start.x+3*u*u*t*c1.x+3*u*t*t*c2.x+t*t*t*end.x,y:u*u*u*start.y+3*u*u*t*c1.y+3*u*t*t*c2.y+t*t*t*end.y});}p=end;previousControl=cmd==="Q"?null:c2;
 }return out;
}
const outlinePolygons=brainOutlines.map(flattenBrainPath);
const dist2=(a:Point,b:Point)=>(a.x-b.x)**2+(a.y-b.y)**2;
function insidePolygon(p:Point,poly:Point[]):boolean{
 let inside=false;
 for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)inside=!inside;}
 return inside;
}
export function brainContains(p:Point):boolean{return outlinePolygons.some(poly=>insidePolygon(p,poly)||poly.some(q=>dist2(p,q)<4));}
function sampleBrainPath(poly:Point[],count:number,closed:boolean):Point[]{
 const lengths=[0];for(let i=1;i<poly.length;i++)lengths.push(lengths[i-1]+Math.sqrt(dist2(poly[i],poly[i-1])));
 const total=lengths[lengths.length-1];let j=1;return Array.from({length:count},(_,i)=>{const d=total*i/Math.max(1,closed?count:count-1);while(j<lengths.length-1&&lengths[j]<d)j++;const t=(d-lengths[j-1])/Math.max(1e-8,lengths[j]-lengths[j-1]),a=poly[j-1],b=poly[j];return{x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};});
}
export type BrainSeed=Point&{color:string;radius:number};
export type BrainLink={a:number;b:number};
export function buildBrainSeed():{points:BrainSeed[];links:BrainLink[]}{
 const pts:Point[]=[],links:BrainLink[]=[],keys=new Set<string>();
 const add=(a:number,b:number)=>{if(a===b)return;const x=Math.min(a,b),y=Math.max(a,b),key=x+":"+y;if(!keys.has(key)){keys.add(key);links.push({a:x,b:y});}};
 const track=(poly:Point[],count:number,closed=false)=>{const first=pts.length;for(const p of sampleBrainPath(poly,count,closed)){if(!closed&&!brainContains(p))continue;pts.push(p);if(pts.length>first+1)add(pts.length-2,pts.length-1);}if(closed)add(first,pts.length-1);};
 [76,24,9].forEach((n,i)=>track(outlinePolygons[i],n,true));
 for(const [path,n] of brainFolds)track(flattenBrainPath(path),n);
 let seed=90210;const rand=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;};
 // Deterministic best-candidate interior fill; bounded loop with interior fallback.
 while(pts.length<250){let best:Point={x:450,y:200},score=-1;for(let k=0;k<55;k++){const p={x:180+rand()*550,y:65+rand()*350};if(!outlinePolygons.some(poly=>insidePolygon(p,poly)))continue;const d=Math.min(...pts.map(q=>dist2(p,q)));if(d>score){best=p;score=d;}}pts.push(best);}
 for(let i=0;i<pts.length;i++){const near=pts.map((q,j)=>({j,d:dist2(pts[i],q)})).filter(v=>v.j!==i).sort((a,b)=>a.d-b.d||a.j-b.j);for(const q of near.slice(0,3))add(i,q.j);if(i%6===0&&near[6].d<95**2)add(i,near[6].j);}
 // Ensure every decorative point belongs to one connected component.
 const parent=pts.map((_,i)=>i),root=(i:number):number=>{while(parent[i]!==i)i=parent[i];return i;};
 for(const e of links)parent[root(e.a)]=root(e.b);
 const pairs=pts.flatMap((p,i)=>pts.slice(i+1).map((q,j)=>({a:i,b:i+1+j,d:dist2(p,q)}))).sort((a,b)=>a.d-b.d);
 for(const e of pairs){const a=root(e.a),b=root(e.b);if(a!==b){add(e.a,e.b);parent[a]=b;}}
 const centers=[{x:270,y:216,c:"#80d5ba"},{x:440,y:170,c:"#7fb9eb"},{x:615,y:177,c:"#ffb475"},{x:650,y:285,c:"#b9a2e8"},{x:590,y:356,c:"#d5a5c1"},{x:375,y:305,c:"#e6d18b"}];
 return {points:pts.map((p,i)=>({...p,color:centers.reduce((a,b)=>dist2(p,a)<dist2(p,b)?a:b).c,radius:i%17===0?4.7:2.2+rand()*1.5})),links};
}
// Greedy shortest-distance matching, unique seed/target pair even for small graphs.
export function matchBrainTargets(points:Point[],targets:Point[]):number[]{
 const pairs=points.flatMap((p,i)=>targets.map((q,j)=>({i,j,d:dist2(p,q)}))).sort((a,b)=>a.d-b.d||a.i-b.i||a.j-b.j);
 const match=points.map(()=>-1),used=new Set<number>();
 for(const p of pairs){if(match[p.i]<0&&!used.has(p.j)){match[p.i]=p.j;used.add(p.j);if(used.size===Math.min(points.length,targets.length))break;}}return match;
}

// Stable per-node phase and bounded organic drift in graph units; zoom never amplifies it.
export function neuralFloatSeed(id:string):number{
 let hash=2166136261;for(let i=0;i<id.length;i++)hash=Math.imul(hash^id.charCodeAt(i),16777619);
 return (hash>>>0)/4294967296;
}
export function neuralFloatOffset(seed:number,seconds:number,zoom:number):Point{
 const phase=seed*Math.PI*2,t=Math.max(0,seconds),ramp=Math.min(1,t/1.4),scale=ramp*ramp*(3-2*ramp)/Math.max(1,zoom);
 return {x:scale*(2.25*Math.sin(t*(.66+seed*.29)+phase)+.65*Math.sin(t*.31+phase*1.6)),
         y:scale*(2.45*Math.cos(t*(.73+seed*.32)+phase)+.6*Math.sin(t*.38+phase))};
}

// Rendering policy is independent of graph semantics and browser APIs.
export function neuralCanAnimate(s:{visible:boolean;hidden:boolean;reduced:boolean;morph:boolean;modal:boolean;dragging:boolean}):boolean{
 return s.visible&&!s.hidden&&!s.reduced&&!s.morph&&!s.modal&&!s.dragging;
}
export function adaptiveNeuralFps(nodes:number,edges:number,drawCostMs:number,frameGapMs:number):number{
 const ceiling=nodes>=200||edges>=500?24:30;
 if(drawCostMs>=12||frameGapMs>=42)return 8;
 if(drawCostMs>=7||frameGapMs>=30)return 12;
 if(drawCostMs>=4||frameGapMs>=23)return Math.min(18,ceiling);
 return ceiling;
}
