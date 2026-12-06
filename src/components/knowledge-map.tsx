"use client";
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type PointerEvent as ReactPointerEvent} from "react";
import {clusterGraph,graphLayout,parseKnowledgeGraph,cameraViewBox,zoomCamera,fitGraphCamera,focusGraphCamera,graphNeighborhood,localGraphLayout,graphClusterName,overviewCamera,buildBrainSeed,matchBrainTargets,brainLoaderDelay,brainMorphDuration,neuralFloatSeed,neuralFloatOffset,adaptiveNeuralFps,neuralCanAnimate,knowledgeChangedEvent,type GraphCamera,type KnowledgeGraph,type Point} from "@/lib/knowledge-graph";
import {type KnowledgeRecord} from "@/lib/knowledge-management";
import {canAccessKnowledge,type KnowledgeAccess} from "@/lib/knowledge-access-policy";
import {KnowledgeMapCuration,type MapCuration} from "./knowledge-map-curation";
import {type WriteResult} from "@/lib/knowledge-management";
import "./knowledge-map.css";
const palette=["#7fb9eb","#80d5ba","#b9a2e8","#ffb475","#e6d18b","#93b5cd","#d5a5c1"];
const empty:KnowledgeGraph={version:1,total:0,nodes:[],edges:[]};
const {points:brainPoints,links:brainLinks}=buildBrainSeed();
function MapIcon({name}:{name:"options"|"expand"|"collapse"|"home"|"refresh"|"search"|"close"}){
 const paths={options:"M4 6h16M4 12h16M4 18h16M9 3v6M15 9v6M8 15v6",expand:"M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5",collapse:"M3 8h5V3M21 8h-5V3M16 21v-5h5M8 21v-5H3",home:"M3 11l9-8 9 8M5 10v11h14V10M10 21v-7h4v7",refresh:"M20 7v5h-5M20 12a8 8 0 1 0-2 5",search:"M15.5 15.5 21 21M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0",close:"m6 6 12 12M18 6 6 18"};
 return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>;
}
function BrainLoading({animate}:{animate:boolean}){
 return <div className="km-brain-loading" role="status" aria-label="Wissenslandkarte wird geladen"><svg viewBox="0 0 900 490" aria-hidden="true">
 <g className={animate?"km-brain-pulse":""}>{brainLinks.map(({a,b})=><line key={a+":"+b} x1={brainPoints[a].x} y1={brainPoints[a].y} x2={brainPoints[b].x} y2={brainPoints[b].y} stroke="#92bad8" strokeOpacity=".40" strokeWidth=".85"/>)}
 {brainPoints.map((p,i)=><g key={i}><circle cx={p.x} cy={p.y} r={p.radius+2.7} fill={p.color} opacity=".13"/><circle cx={p.x} cy={p.y} r={p.radius} fill={p.color} opacity=".94"/></g>)}</g></svg><span>Company Brain wird geladen …</span></div>;
}
type MorphTarget=Point&{id:string;color:string;radius:number};
type MorphEdge={source:string;target:string;similarity:number};
function BrainMorph({targets,edges,finish}:{targets:MorphTarget[];edges:MorphEdge[];finish:(value:boolean)=>void}){
 const canvas=useRef<HTMLCanvasElement>(null);
 // Snapshot the initial layout. Cancellation unmounts the overlay immediately.
 const snapshot=useRef({targets,edges,finish});
 useLayoutEffect(()=>{const el=canvas.current,ctx=el?.getContext("2d");const {targets,edges,finish}=snapshot.current;if(!el||!ctx){finish(false);return;}
  if(window.matchMedia("(prefers-reduced-motion: reduce)").matches){finish(false);return;}
  const match=matchBrainTargets(brainPoints,targets),byId=new Map<string,number>();match.forEach((j,i)=>{if(j>=0)byId.set(targets[j].id,i);});
  const real=edges.flatMap(e=>{const a=byId.get(e.source),b=byId.get(e.target);return a===undefined||b===undefined?[]:[{a,b,s:e.similarity}];});
  const rgb=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
  const mix=(a:string,b:string,t:number)=>"rgb("+rgb(a).map((v,i)=>Math.round(v+(rgb(b)[i]-v)*t)).join(",")+")";
  const lerp=(a:number,b:number,t:number)=>a+(b-a)*t;
  let raf=0;const start=performance.now(),dpr=Math.min(2,window.devicePixelRatio||1);el.width=900*dpr;el.height=490*dpr;ctx.scale(dpr,dpr);
  const draw=(t:number)=>{const e=t*t*(3-2*t),p=brainPoints.map((s,i)=>{const q=targets[match[i]];return q?{x:lerp(s.x,q.x,e),y:lerp(s.y,q.y,e)}:s;});
   ctx.clearRect(0,0,900,490);ctx.strokeStyle="#92bad8";ctx.lineWidth=.85;ctx.globalAlpha=.40*(1-e);ctx.beginPath();
   for(const {a,b} of brainLinks){ctx.moveTo(p[a].x,p[a].y);ctx.lineTo(p[b].x,p[b].y);}ctx.stroke();
   ctx.strokeStyle="#90aecb";for(const {a,b,s} of real){ctx.globalAlpha=(.11+(s-.45)*.24)*e;ctx.lineWidth=.38+s*.25;ctx.beginPath();ctx.moveTo(p[a].x,p[a].y);ctx.lineTo(p[b].x,p[b].y);ctx.stroke();}
   for(let i=0;i<p.length;i++){const a=p[i],s=brainPoints[i],q=targets[match[i]],r=q?lerp(s.radius,q.radius,e):s.radius*(1-e),alpha=q?1:1-e;if(r<=0)continue;ctx.fillStyle=q?mix(s.color,q.color,e):s.color;ctx.globalAlpha=.13*alpha*(1-e);ctx.beginPath();ctx.arc(a.x,a.y,r+2.7,0,Math.PI*2);ctx.fill();ctx.globalAlpha=.94*alpha;ctx.beginPath();ctx.arc(a.x,a.y,r,0,Math.PI*2);ctx.fill();if(q&&e>0){ctx.strokeStyle="#e0eaf5";ctx.lineWidth=.35;ctx.globalAlpha=.94*e;ctx.stroke();}}
   ctx.globalAlpha=1;
  };
  draw(0);const tick=(now:number)=>{const t=Math.min(1,(now-start)/brainMorphDuration);draw(t);if(t<1)raf=requestAnimationFrame(tick);else finish(false);};raf=requestAnimationFrame(tick);return()=>cancelAnimationFrame(raf);
 },[]);
 return <div className="km-morph-overlay" aria-hidden="true"><canvas ref={canvas} width={900} height={490}/><span>Wissenslandkarte entsteht …</span></div>;
}
export function KnowledgeMap({configured,access}:{configured:boolean;access:KnowledgeAccess}){
 const canEdit=canAccessKnowledge(access,"capture"),canManage=canAccessKnowledge(access,"archive");
 const [graph,setGraph]=useState<KnowledgeGraph|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(false),[reload,setReload]=useState(0);
 const [showBrain,setShowBrain]=useState(false),[morph,setMorph]=useState(false);
 const graphRef=useRef<KnowledgeGraph|null>(null),optionsRef=useRef<HTMLDetailsElement>(null);
 const [selected,setSelected]=useState(""),[search,setSearch]=useState(""),[group,setGroup]=useState("all"),[strength,setStrength]=useState(.76),[camera,setCamera]=useState<GraphCamera>(overviewCamera),[positions,setPositions]=useState<Record<string,Point>>({}),[expanded,setExpanded]=useState(false);
 const [hovered,setHovered]=useState(""),[local,setLocal]=useState(false),[depth,setDepth]=useState(1),[hideIsolated,setHideIsolated]=useState(false);
 const cameraRef=useRef<GraphCamera>(overviewCamera),animation=useRef<number|null>(null);
 const wheelFrame=useRef<number|null>(null),wheelPending=useRef<{delta:number;clientX:number;clientY:number}|null>(null);
 const quietUntil=useRef(0),pauseFloat=useRef<(ms:number)=>void>(()=>{});
 const deferFloat=(ms:number)=>{quietUntil.current=Math.max(quietUntil.current,performance.now()+ms);pauseFloat.current(ms);};
 const stopFlight=()=>{if(animation.current!==null){cancelAnimationFrame(animation.current);animation.current=null;}};
 const stopCamera=()=>{stopFlight();if(wheelFrame.current!==null)cancelAnimationFrame(wheelFrame.current);wheelFrame.current=null;wheelPending.current=null;};
 const updateCamera=(c:GraphCamera)=>{cameraRef.current=c;setCamera(c);};
 const fly=(target:GraphCamera)=>{setMorph(false);stopCamera();deferFloat(600);const from=cameraRef.current;if(window.matchMedia("(prefers-reduced-motion: reduce)").matches){updateCamera(target);return;}const begin=performance.now();const tick=(now:number)=>{const t=Math.min(1,(now-begin)/420),e=1-Math.pow(1-t,3);updateCamera({x:from.x+(target.x-from.x)*e,y:from.y+(target.y-from.y)*e,zoom:from.zoom*Math.pow(target.zoom/from.zoom,e)});animation.current=t<1?requestAnimationFrame(tick):null;};animation.current=requestAnimationFrame(tick);};
 useEffect(()=>()=>{if(animation.current!==null)cancelAnimationFrame(animation.current);if(wheelFrame.current!==null)cancelAnimationFrame(wheelFrame.current);wheelPending.current=null;},[]);
 const [detail,setDetail]=useState<KnowledgeRecord|null>(null),[detailError,setDetailError]=useState(""),[detailLoading,setDetailLoading]=useState(false);
 const [curation,setCuration]=useState<MapCuration|null>(null),[receipt,setReceipt]=useState<WriteResult|null>(null);
 const preserveRefresh=useRef(false),selectedRef=useRef("");
 useEffect(()=>{selectedRef.current=selected;},[selected]);
 const written=(result:WriteResult)=>{setReceipt(result);if(result.status==="archived"){setGraph(old=>old?{...old,total:Math.max(0,old.total-Number(old.nodes.some(n=>n.id===result.id))),nodes:old.nodes.filter(n=>n.id!==result.id),edges:old.edges.filter(e=>e.source!==result.id&&e.target!==result.id)}:old);if(selectedRef.current===result.id){setSelected("");setLocal(false);}}if(result.created!==false||result.status==="archived")window.dispatchEvent(new Event(knowledgeChangedEvent));};
 const [viewportAspect,setViewportAspect]=useState(900/490);
 const svg=useRef<SVGSVGElement>(null),root=useRef<HTMLElement>(null),drag=useRef<{id:string;point:Point;original:Point;matrix:DOMMatrix;client:Point;moved:boolean;pointer:number}|null>(null);
 useEffect(()=>{if(!configured)return;const controller=new AbortController();let alive=true,shown=false;const initial=!graphRef.current;const preserve=preserveRefresh.current&&!initial;preserveRefresh.current=false;const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;setLoading(true);setError("");setMorph(false);setShowBrain(false);
  const timer=initial?setTimeout(()=>{if(alive){shown=true;setShowBrain(true);}},brainLoaderDelay):undefined;
  fetch("/api/workforce/knowledge/graph",{cache:"no-store",signal:controller.signal}).then(async r=>{const data=await r.json();if(!r.ok)throw Error(data.error||"Wissenslandkarte nicht verfügbar.");const g=parseKnowledgeGraph(data);if(!g)throw Error("Ungültige Graphdaten.");if(alive){const next=graphLayout(g);graphRef.current=g;setGraph(g);if(preserve){setPositions(old=>Object.fromEntries(g.nodes.map(n=>[n.id,old[n.id]??next[n.id]])));if(!g.nodes.some(n=>n.id===selectedRef.current)){setSelected("");setLocal(false);}setGroup("all");setHovered("");}else{setPositions(next);setSelected("");setHovered("");setGroup("all");setSearch("");setLocal(false);stopCamera();updateCamera(overviewCamera);}if(shown&&!reduced&&g.nodes.length){setMorph(true);}}}).catch(e=>{if(alive)setError(e instanceof Error?e.message:"Wissenslandkarte nicht verfügbar.");}).finally(()=>{if(timer!==undefined)clearTimeout(timer);if(alive){setLoading(false);setShowBrain(false);}});
  return()=>{alive=false;controller.abort();if(timer!==undefined)clearTimeout(timer);};
 },[configured,reload]);
 useEffect(()=>{const changed=()=>{preserveRefresh.current=true;setReload(r=>r+1);};window.addEventListener(knowledgeChangedEvent,changed);return()=>window.removeEventListener(knowledgeChangedEvent,changed);},[]);
 useEffect(()=>{const outside=(e:PointerEvent)=>{const el=optionsRef.current;if(el?.open&&e.target instanceof Node&&!el.contains(e.target))el.open=false;};const escape=(e:KeyboardEvent)=>{if(e.key==="Escape"&&optionsRef.current?.open){e.stopPropagation();optionsRef.current.open=false;optionsRef.current.querySelector("summary")?.focus();}};document.addEventListener("pointerdown",outside);document.addEventListener("keydown",escape,true);return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape,true);};},[]);
 useEffect(()=>{if(!selected)return;const c=new AbortController();let alive=true;setDetail(null);setDetailError("");setDetailLoading(true);
  fetch("/api/workforce/knowledge/manage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"get",record_id:selected}),signal:c.signal,cache:"no-store"}).then(async r=>{const data=await r.json();if(!r.ok)throw Error(data.error||"Eintrag nicht verfügbar.");if(alive){if(data.found===true&&typeof data.text==="string"&&data.status==="active")setDetail(data as KnowledgeRecord);else setDetailError("Der Eintrag ist nicht mehr aktiv oder verfügbar.");}}).catch(e=>{if(alive)setDetailError(e instanceof Error?e.message:"Eintrag nicht verfügbar.");}).finally(()=>{if(alive)setDetailLoading(false);});
  return()=>{alive=false;c.abort();};
 },[selected,reload]);
 useEffect(()=>{if(!expanded)return;const key=(e:KeyboardEvent)=>{if(e.key==="Escape"&&!curation)setExpanded(false);};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key);},[expanded,curation]);
 const g=graph??empty,groups=useMemo(()=>clusterGraph(g),[g]);
 const membership=useMemo(()=>new Map(groups.flatMap((ids,i)=>ids.map(id=>[id,i] as const))),[groups]);
 const names=useMemo(()=>groups.map(ids=>graphClusterName(g.nodes,ids)),[g,groups]);
 const edges=useMemo(()=>g.edges.filter(e=>e.similarity>=strength),[g,strength]);
 const degree=useMemo(()=>{const d=new Map<string,number>();for(const e of edges){d.set(e.source,(d.get(e.source)??0)+1);d.set(e.target,(d.get(e.target)??0)+1);}return d;},[edges]);
 const distances=useMemo(()=>graphNeighborhood(edges,selected,depth),[edges,selected,depth]);
 const localPositions=useMemo(()=>localGraphLayout(distances),[distances]);
 const mapPositions=local?localPositions:positions;
 const q=search.trim().toLocaleLowerCase();
 const matches=useMemo(()=>g.nodes.filter(n=>(group==="all"||String(membership.get(n.id))===group)&&(!hideIsolated||degree.has(n.id))&&(!q||[n.label,n.source,n.id].some(t=>t.toLocaleLowerCase().includes(q)))),[g,group,membership,hideIsolated,degree,q]);
 const visible=useMemo(()=>local?g.nodes.filter(n=>distances.has(n.id)):matches,[local,g,distances,matches]);
 const links=useMemo(()=>{const ids=new Set(visible.map(n=>n.id));return edges.filter(e=>ids.has(e.source)&&ids.has(e.target));},[edges,visible]);
 // The semantic layout remains stable. Only visible, idle presentation is animated.
 const floatTime=useRef(0),modalOpen=!!curation;
 useLayoutEffect(()=>{
  const el=svg.current;if(!el)return;
  const reduced=window.matchMedia("(prefers-reduced-motion: reduce)");
  const nodes=Array.from(el.querySelectorAll<SVGGElement>("[data-km-float-node]")).flatMap(node=>{
   const id=node.getAttribute("data-km-float-node")??"",base=mapPositions[id];
   return base?[{id,node,base,seed:neuralFloatSeed(id),point:base,applied:false,changed:false}]:[];
  });
  const byId=new Map(nodes.map(n=>[n.id,n]));
  const wires=Array.from(el.querySelectorAll<SVGLineElement>("[data-km-float-source]")).flatMap(line=>{
   const a=byId.get(line.getAttribute("data-km-float-source")??""),b=byId.get(line.getAttribute("data-km-float-target")??"");
   return a&&b?[{line,a,b,applied:false}]:[];
  });
  if(!nodes.length)return;
  let frame:number|null=null,timer:ReturnType<typeof setTimeout>|null=null;
  let visibleInViewport=typeof IntersectionObserver==="undefined",lastDraw=0,lastTick=0,drawCost=0,frameGap=16.7,stopped=false;
  const setMotion=(active:boolean)=>{const value=active?"running":"paused";if(el.dataset.kmMotion!==value)el.dataset.kmMotion=value;};
  const draw=(reset:boolean)=>{
   const zoom=Math.max(1,cameraRef.current.zoom),step=.25/zoom;
   for(const n of nodes){
    const pinned=n.node.classList.contains("km-selected")||drag.current?.id===n.id;
    const held=n.node.getAttribute("data-km-hovered")==="true"||!!drag.current;
    const offset=reset||pinned||held?null:neuralFloatOffset(n.seed,floatTime.current,zoom);
    const next=reset||pinned?n.base:held?n.point:{x:n.base.x+Math.round(offset!.x/step)*step,y:n.base.y+Math.round(offset!.y/step)*step};
    n.changed=!n.applied||next.x!==n.point.x||next.y!==n.point.y;
    if(n.changed){n.point=next;n.node.setAttribute("transform","translate("+n.point.x+" "+n.point.y+")");n.applied=true;}
   }
   for(const wire of wires){
    const {line,a,b}=wire;
    if(!wire.applied||a.changed){line.setAttribute("x1",String(a.point.x));line.setAttribute("y1",String(a.point.y));}
    if(!wire.applied||b.changed){line.setAttribute("x2",String(b.point.x));line.setAttribute("y2",String(b.point.y));}
    wire.applied=true;
   }
  };
  const cancel=()=>{if(frame!==null)cancelAnimationFrame(frame);frame=null;if(timer!==null)clearTimeout(timer);timer=null;setMotion(false);};
  const allowed=()=>neuralCanAnimate({visible:visibleInViewport,hidden:document.hidden,reduced:reduced.matches,morph,modal:modalOpen,dragging:!!drag.current});
  const tick=(now:number)=>{
   frame=null;if(stopped||!allowed()||now<quietUntil.current){wake();return;}
   if(lastTick)frameGap=frameGap*.85+Math.min(100,now-lastTick)*.15;
   lastTick=now;
   const fps=adaptiveNeuralFps(nodes.length,wires.length,drawCost,frameGap);
   if(now-lastDraw>=1000/fps-1){
    floatTime.current+=Math.min(.10,(now-lastDraw)/1000);lastDraw=now;
    const start=performance.now();draw(false);drawCost=drawCost*.8+(performance.now()-start)*.2;
   }
   frame=requestAnimationFrame(tick);
  };
  function wake(){
   cancel();if(stopped)return;
   if(reduced.matches||morph){floatTime.current=0;draw(true);return;}
   if(!allowed())return;
   const delay=quietUntil.current-performance.now();
   if(delay>0){timer=setTimeout(wake,Math.ceil(delay));return;}
   lastDraw=performance.now();lastTick=0;frameGap=16.7;setMotion(true);frame=requestAnimationFrame(tick);
  }
  const onScroll=()=>{quietUntil.current=Math.max(quietUntil.current,performance.now()+180);wake();};
  const observer=typeof IntersectionObserver==="undefined"?null:new IntersectionObserver(entries=>{
   const entry=entries[entries.length-1];if(!entry)return;
   const next=entry.isIntersecting&&entry.intersectionRatio>=.05;
   if(next!==visibleInViewport){visibleInViewport=next;wake();}
  },{threshold:[0,.05]});
  observer?.observe(el);
  pauseFloat.current=()=>wake();
  setMotion(false);wake();
  window.addEventListener("scroll",onScroll,{capture:true,passive:true});
  document.addEventListener("visibilitychange",wake);reduced.addEventListener("change",wake);
  return()=>{stopped=true;cancel();observer?.disconnect();pauseFloat.current=()=>{};window.removeEventListener("scroll",onScroll,true);document.removeEventListener("visibilitychange",wake);reduced.removeEventListener("change",wake);};
 },[graph,mapPositions,visible,links,morph,modalOpen]);
 const focus=hovered||selected;
 const highlighted=new Set(edges.filter(e=>e.source===focus||e.target===focus).map(e=>e.source===focus?e.target:e.source));
 const chosen=g.nodes.find(n=>n.id===selected),neighbors=edges.filter(e=>e.source===selected||e.target===selected).sort((a,b)=>b.similarity-a.similarity).map(e=>({id:e.source===selected?e.target:e.source,s:e.similarity}));
 const selectNode=(id:string)=>{setMorph(false);const p=positions[id];if(!p)return;setSelected(id);setHovered("");setSearch("");setGroup("all");setHideIsolated(false);if(local){fly(overviewCamera);return;}const nearby=edges.filter(e=>e.source===id||e.target===id).map(e=>positions[e.source===id?e.target:e.source]).filter(Boolean);fly(focusGraphCamera(p,nearby));};
 const overview=()=>{setMorph(false);setSelected("");setHovered("");setLocal(false);setSearch("");setGroup("all");setHideIsolated(false);fly(overviewCamera);};
 const toggleLocal=()=>{if(!selected)return;setHovered("");if(local){setLocal(false);const p=positions[selected];if(p)fly(focusGraphCamera(p,neighbors.map(n=>positions[n.id]).filter(Boolean)));}else{setLocal(true);fly(overviewCamera);}};
 const filterGroup=(value:string)=>{setMorph(false);setGroup(value);setSelected("");setHovered("");setLocal(false);const found=g.nodes.filter(n=>(value==="all"||String(membership.get(n.id))===value)&&(!hideIsolated||degree.has(n.id))&&(!q||[n.label,n.source,n.id].some(t=>t.toLocaleLowerCase().includes(q))));fly(value==="all"&&!q?overviewCamera:fitGraphCamera(found.map(n=>positions[n.id]).filter(Boolean),3));};
 const searchFor=(value:string)=>{setMorph(false);setSearch(value);setSelected("");setHovered("");setLocal(false);const term=value.trim().toLocaleLowerCase(),found=g.nodes.filter(n=>(group==="all"||String(membership.get(n.id))===group)&&(!hideIsolated||degree.has(n.id))&&(!term||[n.label,n.source,n.id].some(t=>t.toLocaleLowerCase().includes(term))));fly(term||group!=="all"?fitGraphCamera(found.map(n=>positions[n.id]).filter(Boolean),3.6):overviewCamera);};
 const point=(e:{clientX:number;clientY:number},matrix:DOMMatrix):Point=>{const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix);return {x:p.x,y:p.y};};
 const start=(e:ReactPointerEvent<SVGElement>,id:string)=>{e.stopPropagation();if(e.button!==0||!e.isPrimary||drag.current)return;setMorph(false);stopCamera();const m=svg.current?.getScreenCTM();if(!m)return;deferFloat(180);const matrix=m.inverse();drag.current={id,point:point(e,matrix),original:id&&!local?positions[id]:{x:cameraRef.current.x,y:cameraRef.current.y},matrix,client:{x:e.clientX,y:e.clientY},moved:false,pointer:e.pointerId};svg.current?.setPointerCapture(e.pointerId);pauseFloat.current(180);};
 const move=(e:ReactPointerEvent<SVGSVGElement>)=>{const d=drag.current;if(!d||d.pointer!==e.pointerId)return;if(!d.moved&&Math.hypot(e.clientX-d.client.x,e.clientY-d.client.y)<5)return;d.moved=true;const p=point(e,d.matrix),dx=p.x-d.point.x,dy=p.y-d.point.y;if(d.id&&!local)setPositions(prev=>({...prev,[d.id]:{x:d.original.x+dx,y:d.original.y+dy}}));else updateCamera({...cameraRef.current,x:d.original.x-dx,y:d.original.y-dy});};
 const finish=(e:ReactPointerEvent<SVGSVGElement>)=>{const d=drag.current;if(!d||d.pointer!==e.pointerId)return;drag.current=null;deferFloat(180);if(d.id&&!d.moved)selectNode(d.id);};
 // Coalesce trackpad / wheel input into one cursor-anchored camera update per frame.
 useEffect(()=>{const el=svg.current;if(!el)return;
  const wheel=(e:WheelEvent)=>{
   if(drag.current)return;e.preventDefault();setMorph(false);stopFlight();deferFloat(180);
   const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?490:1);
   wheelPending.current={delta:(wheelPending.current?.delta??0)+Math.max(-180,Math.min(180,delta)),clientX:e.clientX,clientY:e.clientY};
   if(wheelFrame.current!==null)return;
   wheelFrame.current=requestAnimationFrame(()=>{
    wheelFrame.current=null;const pending=wheelPending.current;wheelPending.current=null;
    if(!pending||drag.current)return;const m=el.getScreenCTM();if(!m)return;
    const current=cameraRef.current;updateCamera(zoomCamera(current,current.zoom*Math.exp(-pending.delta*.0025),point(pending,m.inverse())));
   });
  };
  el.addEventListener("wheel",wheel,{passive:false});
  return()=>{el.removeEventListener("wheel",wheel);if(wheelFrame.current!==null)cancelAnimationFrame(wheelFrame.current);wheelFrame.current=null;wheelPending.current=null;};
 },[graph]);
 // Observe the actual SVG viewport, including the narrower detail layout.
 useLayoutEffect(()=>{const el=svg.current;if(!el)return;const measure=()=>{const w=el.clientWidth,h=el.clientHeight;if(w>0&&h>0)setViewportAspect(w/h);};measure();const observer=new ResizeObserver(measure);observer.observe(el);return()=>observer.disconnect();},[graph]);
 const color=(id:string)=>{const i=membership.get(id)??0;return groups[i]?.length===1?"#91a7bc":palette[i%palette.length];};
 const labelIds=new Set<string>();const boxes:{x:number;y:number;w:number;h:number}[]=[];
 const labelText=(s:string)=>s.length>36?s.slice(0,35)+"…":s;
 const labelSize=10.5/camera.zoom;
 const candidates=visible.filter(n=>n.id===focus||n.id===selected||((local||camera.zoom>=1.8||visible.length<=16)&&(highlighted.has(n.id)||local||visible.length<=16||(degree.get(n.id)??0)>=4))).sort((a,b)=>Number(b.id===focus)-Number(a.id===focus)||Number(b.id===selected)-Number(a.id===selected)||Number(highlighted.has(b.id))-Number(highlighted.has(a.id))||(degree.get(b.id)??0)-(degree.get(a.id)??0));
 for(const n of candidates){const p=mapPositions[n.id];if(!p)continue;const w=labelText(n.label).length*labelSize*.56,h=labelSize*1.5,x=p.x-w/2,y=p.y+9/camera.zoom;
  if(n.id!==focus&&n.id!==selected&&(boxes.length>=28||boxes.some(b=>x<b.x+b.w&&x+w>b.x&&y<b.y+b.h&&y+h>b.y)))continue;
  labelIds.add(n.id);boxes.push({x,y,w,h});
 }
 const formattedDate=chosen?.updated?new Date(chosen.updated):null;
 return <section ref={root} className={"km-card"+(expanded?" km-expanded":"")} aria-label="Company Brain - Wissenslandkarte">
  <header className="km-header"><div className="km-hero-copy"><div className="km-eyebrow">AI-XFORCE · COMPANY BRAIN</div><h1>Wissen</h1><p>{canEdit?"Entdecke, verknüpfe und pflege das Wissen deiner AI-Workforce.":"Entdecke und verknüpfe das Wissen deiner AI-Workforce."}</p></div><div className="km-actions">
    {configured&&graph&&canEdit&&<><button type="button" className="km-add-knowledge" onClick={()=>setCuration({mode:"capture"})} title="Wissen hinzufügen">＋ Wissen</button>{canManage&&<button type="button" className="km-icon" title="Archivierte Einträge und Versionshistorie" aria-label="Archivierte Einträge und Versionshistorie" onClick={()=>setCuration({mode:"history"})}>↺</button>}</>}
    {graph&&<details className="km-options" ref={optionsRef}><summary aria-label="Darstellungsoptionen" title="Darstellungsoptionen"><MapIcon name="options"/>{(group!=="all"||hideIsolated||strength!==.76)&&<span className="km-filter-indicator"/>}</summary><div className="km-options-panel"><strong>Darstellung</strong><label className="km-option-field">Themencluster<select aria-label="Themencluster" value={group} onChange={e=>filterGroup(e.target.value)}><option value="all">Alle Cluster</option>{groups.filter(m=>m.length>1).map(m=><option key={m[0]} value={String(membership.get(m[0]))}>{names[membership.get(m[0])!]||"Cluster "+(membership.get(m[0])!+1)} · {m.length} Knoten</option>)}</select></label><label>Ähnlichkeit {Math.round(strength*100)} % <input type="range" min=".45" max=".95" step=".01" value={strength} onChange={e=>{setMorph(false);setStrength(Number(e.target.value));}}/></label><label className="km-isolated"><input type="checkbox" checked={hideIsolated} onChange={e=>{setMorph(false);if(e.target.checked&&selected&&!degree.has(selected)&&!local)overview();setHideIsolated(e.target.checked);}}/> Isolierte ausblenden</label><p className="km-option-note">Filter beziehen sich auf die geladene Übersicht. Der lokale Graph zeigt verbundene Knoten.</p><div className="km-option-actions"><button type="button" onClick={()=>{setStrength(.76);overview();if(optionsRef.current)optionsRef.current.open=false;}}>Zurücksetzen</button><button type="button" disabled={loading} onClick={()=>{setReload(r=>r+1);if(optionsRef.current)optionsRef.current.open=false;}}><MapIcon name="refresh"/> Neu laden</button></div></div></details>}
    <button className="km-icon" type="button" aria-label={expanded?"Vollbild verlassen":"Vollbild"} title={expanded?"Vollbild verlassen":"Vollbild"} onClick={()=>setExpanded(v=>!v)}><MapIcon name={expanded?"collapse":"expand"}/></button>
  </div></header>
  {receipt&&<div className="km-curation-receipt" role="status"><span>{receipt.status==="archived"?"Wissen archiviert":receipt.created===false?"Eintrag bereits vorhanden":"Wissen gespeichert"} · Version {receipt.version} · ID {receipt.id}{receipt.status==="active"&&receipt.indexed!==true?" · Indexierung nicht bestätigt.":""}{receipt.warning?" · "+receipt.warning:""}</span><button type="button" onClick={()=>setReceipt(null)} aria-label="Meldung schließen">×</button></div>}
  {curation&&<KnowledgeMapCuration initial={curation} onClose={()=>setCuration(null)} onWritten={written} onUncertain={()=>{setDetail(null);preserveRefresh.current=true;setReload(r=>r+1);}}/>}
  {!configured?<p className="km-message">Bitte zuerst AI-Workforce verbinden.</p>:null}
  {configured&&(!error||graph)&&<div className="km-search"><MapIcon name="search"/><input disabled={!graph} aria-label="Wissen suchen" placeholder="Wissen entdecken …" value={search} onChange={e=>searchFor(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&matches.length){e.preventDefault();selectNode(matches[0].id);}}}/>{search&&<button className="km-icon" type="button" title="Suche löschen" aria-label="Suche löschen" onClick={()=>searchFor("")}><MapIcon name="close"/></button>}{loading&&graph&&<span className="km-sync" role="status">Lädt …</span>}</div>}
  {configured&&!graph&&!error&&<div className="km-stage km-loading-stage" aria-busy="true">{showBrain&&<BrainLoading animate={!window.matchMedia("(prefers-reduced-motion: reduce)").matches}/>}</div>}
  {error?<div className="km-message" role="alert">{error}{graph?" · Letzter erfolgreicher Stand bleibt sichtbar.":""} <button type="button" disabled={loading} onClick={()=>setReload(r=>r+1)}>Erneut versuchen</button></div>:null}
  {graph&&<>
  {q&&!local&&<div className="km-results" aria-label="Suchtreffer"><span>{matches.length} Treffer im geladenen Ausschnitt</span>{matches.slice(0,5).map(n=><button type="button" key={n.id} title={n.label} onClick={()=>selectNode(n.id)}>{n.label}</button>)}</div>}
  <div className={"km-body"+(chosen?" km-detail-open":"")}><div className={"km-stage"+(morph?" km-morph":"")}>
  <svg ref={svg} role="group" aria-label="Interaktive Wissenslandkarte" viewBox={cameraViewBox(camera,morph?900/490:viewportAspect)} onPointerDown={e=>start(e,"")} onPointerMove={move} onPointerUp={finish} onPointerLeave={()=>setHovered("")} onPointerCancel={()=>{drag.current=null;deferFloat(180);setHovered("");}} onLostPointerCapture={()=>{drag.current=null;deferFloat(180);}}>
    <g className="km-real-links">{links.map(e=>{const a=mapPositions[e.source],b=mapPositions[e.target];if(!a||!b)return null;const active=e.source===focus||e.target===focus;return <line key={e.source+"|"+e.target} data-km-float-source={e.source} data-km-float-target={e.target} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={active?"#ffb475":"#90aecb"} strokeWidth={active?1.45:.38+e.similarity*.25} opacity={active?.9:local?.34:focus?.045:.11+(e.similarity-.45)*.24} pointerEvents="none"/>;})}</g>
    {visible.map(n=>{const p=mapPositions[n.id];if(!p)return null;const active=selected===n.id,r=Math.min(6.6,2.1+Math.sqrt(degree.get(n.id)??0)*.95),highlight=n.id===focus||highlighted.has(n.id);return <g key={n.id} data-km-float-node={n.id} data-km-hovered={hovered===n.id?"true":undefined} transform={`translate(${p.x} ${p.y})`} className={"km-node"+(active?" km-selected":"")} role="button" tabIndex={morph?-1:0} aria-label={n.label} onPointerDown={e=>start(e,n.id)} onPointerEnter={e=>{if(e.pointerType==="mouse")setHovered(n.id);}} onPointerLeave={()=>setHovered(v=>v===n.id?"":v)} onFocus={()=>setHovered(n.id)} onBlur={()=>setHovered(v=>v===n.id?"":v)} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();selectNode(n.id);}}}><title>{n.label}</title><g><circle r={Math.max(r+2/camera.zoom,7/camera.zoom)} fill="transparent"/>{active&&<circle className="km-halo" r={r+6} fill="none" stroke="#ffb475"/>}<circle className="km-glyph" r={r} fill={active||n.id===hovered?"#ffb475":color(n.id)} stroke="#e0eaf5" strokeWidth=".35" opacity={!local&&focus&&!highlight?.27:.94}/>{labelIds.has(n.id)&&<text y={r+11/camera.zoom} textAnchor="middle" fill="#e1edf9" fontSize={labelSize} stroke="#142438" strokeWidth={2.8/camera.zoom} paintOrder="stroke" pointerEvents="none">{labelText(n.label)}</text>}</g></g>;})}
  </svg>
  {morph&&<BrainMorph targets={visible.flatMap(n=>mapPositions[n.id]?[{...mapPositions[n.id],id:n.id,color:color(n.id),radius:Math.min(6.6,2.1+Math.sqrt(degree.get(n.id)??0)*.95)}]:[])} edges={links} finish={setMorph}/>}
  {!visible.length&&<div className="km-empty">{g.nodes.length?"Keine passenden Wissensknoten.":"Noch keine aktiven Wissensknoten."}</div>}
  <div className="km-hint">{local?"Lokales Wissensnetz":"Klicken · Ziehen · Scrollen"}</div><div className="km-zoom"><button type="button" onClick={()=>fly(zoomCamera(cameraRef.current,cameraRef.current.zoom/1.3))} aria-label="Verkleinern">−</button><span>{Math.round(camera.zoom*100)} %</span><button type="button" onClick={()=>fly(zoomCamera(cameraRef.current,cameraRef.current.zoom*1.3))} aria-label="Vergrößern">+</button>{(selected||q||group!=="all"||camera.zoom!==1||camera.x!==450||camera.y!==245)&&<button className="km-icon" type="button" aria-label="Zur Gesamtansicht" title="Zur Gesamtansicht" onClick={overview}><MapIcon name="home"/></button>}</div></div>
  {chosen&&<aside className="km-detail"><button type="button" onClick={overview} aria-label="Detail schließen">×</button><h3>Wissensknoten</h3><div className="km-context-actions"><button type="button" aria-pressed={local} onClick={toggleLocal}>{local?"Gesamtnetz im Fokus":"Lokales Netz"}</button>{local&&<div className="km-depth" role="group" aria-label="Verbindungstiefe"><span>Tiefe</span>{[1,2,3].map(d=><button type="button" key={d} aria-pressed={depth===d} onClick={()=>{setDepth(d);fly(overviewCamera);}}>{d}</button>)}</div>}</div><div className="km-node-title">{chosen.label}</div><p className="km-source">{chosen.source||"Quelle nicht angegeben"}{formattedDate&&!Number.isNaN(formattedDate.getTime())?" · "+formattedDate.toLocaleDateString("de-DE"):""}</p>{detailLoading?<p>Eintrag wird geladen …</p>:detailError?<p role="alert">{detailError}</p>:detail?<p className="km-text">{detail.text}</p>:<p>{chosen.label}</p>}{detail&&detail.id===selected&&!detailLoading&&<><small>Version {detail.version}</small>{canEdit&&<div className="km-curation-actions"><span>WISSEN PFLEGEN</span><button type="button" onClick={()=>setCuration({mode:"revise",record:detail})}>✎ Bearbeiten</button>{canManage&&<><button type="button" onClick={()=>setCuration({mode:"history",record:detail})}>↺ Versionshistorie</button><button type="button" onClick={()=>setCuration({mode:"archive",record:detail})}>□ Archivieren</button></>}</div>}</>}<h4>Verwandte Einträge</h4>{neighbors.length?neighbors.slice(0,15).map(e=><button type="button" className="km-related" key={e.id} onClick={()=>selectNode(e.id)}>{g.nodes.find(n=>n.id===e.id)?.label} <small>{Math.round(e.s*100)} %</small></button>):<p>Keine Verbindungen bei dieser Schwelle.</p>}</aside>}</div>
  <footer className="km-footer"><span>{visible.length} Knoten · {links.length} Verbindungen{g.total>g.nodes.length?" · "+g.nodes.length+" von "+g.total+" geladen":" · "+g.total+" aktiv"}</span><details className="km-legend"><summary>So liest du die Karte</summary><p>Linien zeigen semantische Ähnlichkeit, keine bestätigten Beziehungen. Farben markieren automatisch ermittelte Cluster. Clusterbezeichnungen sind abgeleitete Stichwörter.</p></details></footer></>}
 </section>;
}
