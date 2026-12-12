import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
const load=async f=>{const out=await build({entryPoints:[f],bundle:true,write:false,platform:"node",format:"esm",alias:{"@":"./src"}});return import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));};
const {normalizeSuggestRequest}=await load("src/lib/personnel-hire.ts");
const {normalizeAvatarChoice,avatarRequest,parseAvatarImages,MAX_AVATAR_VARIANTS}=await load("src/lib/personnel-avatar.ts");
const read=f=>readFileSync(f,"utf8");
const wf=f=>JSON.parse(read("n8n/workflows/"+f+".json"));
const current={name:"Pia",jobTitle:"Marketing",summary:"",mission:"",responsibility:"Bisher.",behavior:"",dna:null,teamIds:[]};

test("KI-Ausfüllagent: optionale Anweisung und Ergänzen nur bei Bedarf übertragen",()=>{
 assert.deepEqual(Object.keys(normalizeSuggestRequest({version:1,field:"traits",current})).sort(),["current","field","version"]);
 const r=normalizeSuggestRequest({version:1,field:"responsibility",current,instruction:"  Kürzer  ",mode:"extend"});
 assert.equal(r.instruction,"Kürzer");assert.equal(r.mode,"extend");
 assert.equal(normalizeSuggestRequest({version:1,field:"behavior",current,instruction:"  ",mode:"extend"}).mode,undefined,"leerer Text wird ersetzt");
 assert.equal(normalizeSuggestRequest({version:1,field:"behavior",current,instruction:"  "}).instruction,undefined);
 for(const bad of [{version:1,field:"traits",current,mode:"extend"},{version:1,field:"behavior",current,mode:"replace"},{version:1,field:"behavior",current,instruction:"x".repeat(1001)},{version:1,field:"behavior",current,instruction:"a\u0000"},{version:1,field:"behavior",current,other:1}])assert.throws(()=>normalizeSuggestRequest(bad));
 const ui=read("src/components/personnel-dna.tsx"),pv=read("src/components/personnel-preview.tsx");
 assert.match(ui,/KI-Ausfüllagent/);assert.match(ui,/Mit Anweisung ausfüllen/);assert.match(ui,/\["extend","Ergänzen"\],\["replace","Ersetzen"\]/);assert.doesNotMatch(ui,/Zuletzt verwendet/);
 assert.match(pv,/\.\.\.\(instruction\?\{instruction\}:\{\}\),\.\.\.\(extend\?\{mode:"extend"\}:\{\}\)/);assert.match(pv,/undoSuggestion/);
});

test("n8n Personnel Suggest akzeptiert Anweisung und hängt Ergänzungen deterministisch an",()=>{
 const w=wf("personnel-suggest"),code=n=>w.nodes.find(x=>x.name===n).parameters.jsCode;
 assert.match(code("Configuration"),/ALLOWED=\['version','field','current','instruction','mode'\]/);
 assert.match(code("Prepare Suggestion Context"),/anweisung:q\.instruction\|\|null/);
 assert.ok(code("Validate Suggestion").includes("q.mode==='extend'?q.current[field].trimEnd()+'\\n\\n'+s"));
 assert.match(w.nodes.find(x=>x.name==="Generate Suggestion").parameters.responses.values[0].content,/modus ergänzen/);
});

test("KI-Profilbild: Anfrage serverseitig aus der Personalakte, Antwort streng geprüft",()=>{
 assert.deepEqual(normalizeAvatarChoice({style:"team",instruction:" Brille "}),{style:"team",instruction:"Brille"});
 for(const bad of [{style:"anime",instruction:""},{style:"team"},{style:"team",instruction:"x".repeat(501)},{style:"team",instruction:"",person:{}}])assert.throws(()=>normalizeAvatarChoice(bad));
 const req=avatarRequest({style:"photo",instruction:""},{profile:{name:"Pia",jobTitle:"Marketing",summary:"S",color:"orange"},dna:{communication:{primary:"I",secondary:null}}});
 assert.deepEqual(req,{version:1,style:"photo",instruction:"",person:{name:"Pia",jobTitle:"Marketing",summary:"S",color:"#e68a40",communication:"I"}});
 const ok="data:image/jpeg;base64,/9j/AAAA";
 assert.deepEqual(parseAvatarImages({version:1,images:[ok,ok]}),[ok,ok]);
 for(const bad of [{version:1,images:[]},{version:1,images:Array(MAX_AVATAR_VARIANTS+1).fill(ok)},{version:1,images:["data:image/png;base64,iVBO"]},{version:1,images:["data:image/jpeg;base64,/9j/AA!A"]},{images:[ok]}])assert.throws(()=>parseAvatarImages(bad));
 const api=read("src/app/api/workforce/personnel/route.ts");
 assert.match(api,/action==="generateAvatar"/);assert.match(api,/"personnel-avatar"/);assert.match(api,/current\.profile\.employeeType!=="AI"/);
 const pv=read("src/components/personnel-preview.tsx");
 assert.match(pv,/onClick=\{\(\)=>setAvatarDialog\(true\)\}/);assert.match(pv,/Profilbild rückgängig/);
 const dlg=read("src/components/avatar-dialog.tsx");assert.match(dlg,/showModal\(\)/);assert.match(dlg,/onDrop=\{onDrop\}/);assert.match(dlg,/Varianten generieren/);
});

test("n8n Personnel Avatar: Konfiguration zentral, ein Bildaufruf, schreibt nichts",()=>{
 const w=wf("personnel-avatar");
 const cfg=w.nodes.find(n=>n.name==="Configuration");assert.equal(cfg.type,"n8n-nodes-base.set");
 assert.deepEqual(cfg.parameters.assignments.assignments.map(a=>a.name),["imageModel","variantCount","variationHints","imageSize","imageQuality","outputCompression","teamStyle","photoStyle","illustrationStyle"]);
 assert.match(w.nodes.find(n=>n.name==="Build Image Prompt").parameters.jsCode,/Array.from\(\{length:count\}.*n:1,/s,"ein Aufruf je Variante");
 const http=w.nodes.find(n=>n.name==="Generate Images");assert.equal(http.parameters.url,"https://api.openai.com/v1/images/generations");assert.equal(http.credentials.openAiApi.id,"{{CREDENTIAL:OpenAI}}");
 assert.equal(w.nodes.find(n=>n.type==="n8n-nodes-base.webhook").parameters.path,"ai-xforce/personnel-avatar");
 assert.ok(!w.nodes.some(n=>/dataTable|postgres/.test(n.type)),"schreibt nichts");
 assert.match(w.description,/Profilbild/);assert.ok(w.nodes.some(n=>n.type==="n8n-nodes-base.stickyNote"));
});
