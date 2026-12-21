// Portal: Plugin-Verträge streng prüfen; Menüpunkt und Routen nur für Systemadministratoren.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const run=code=>{const r=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});assert.equal(r.status,0,r.stderr);};
const lib=JSON.stringify(new URL("../src/lib/plugins.ts",import.meta.url).href);

test("Anfragen streng; installierte Plugins und Katalog lassen Ungültiges aus statt alles zu verwerfen",()=>run(`
 import {parsePluginRequest as req,parseInstalledPlugins as inst,parsePluginCatalog as cat,compareVersions as cmp} from ${lib};
 import assert from "node:assert/strict";
 assert.deepEqual(req({action:"install",pluginId:"google-calendar",actor:"x"}),{action:"install",pluginId:"google-calendar"});
 assert.deepEqual(req({action:"remove",pluginId:"google-calendar",purge:true}),{action:"remove",pluginId:"google-calendar",purge:true});
 assert.deepEqual(req({action:"repair",pluginId:"google-calendar"}),{action:"repair",pluginId:"google-calendar"});
 assert.deepEqual(req({action:"rollback",pluginId:"google-calendar"}),{action:"rollback",pluginId:"google-calendar"});
 for(const bad of [null,{action:"install",pluginId:"Google"},{action:"list"},{action:"remove",pluginId:"../x"}])assert.equal(req(bad),null);
 const row={pluginId:"google-calendar",name:"Google Kalender",version:"1.0.0",status:"ready",installedAt:"2026-12-14T19:00:00.000Z",installedBy:"Robert",tools:["Google_Calendar_Read"],api:{path:"ai-xforce/plugin/google-calendar"}};
 assert.equal(inst({version:1,plugins:[row]})[0].hasPage,true);
 assert.deepEqual(inst({version:1,plugins:[{...row,tools:["bad name"]}]}),[]);
 assert.equal(inst({version:1,plugins:[row,row]}).length,1);
 assert.equal(inst({version:1,plugins:[{...row,previousVersion:"0.9.0"}]})[0].previousVersion,"0.9.0");
 assert.equal(inst({version:2,plugins:[]}),null);
 const entry={id:"google-calendar",name:"Google Kalender",version:"1.1.0",description:"D",author:"AI-XForce",license:"Apache-2.0",tier:"official",pluginApi:1,supported:true,installedVersion:"1.0.0",tools:["Google_Calendar_Read"],sha256:"a".repeat(64),access:{internet:["www.googleapis.com"],evil:1}};
 const c=cat({version:1,plugins:[entry]});
 assert.deepEqual(c[0].access,{internet:["www.googleapis.com"],coreData:[],notes:[]});
 assert.deepEqual(cat({version:1,plugins:[{...entry,tier:"unknown"}]}),[]);
 assert.equal(cat({version:1,plugins:[{...entry,tier:"unknown"},{...entry,id:"other"}]})[0].id,"other");
 assert.equal(cat({version:1,plugins:[{...entry,icon:"data:image/png;base64,iVBORw0KGgo="}]})[0].icon,"data:image/png;base64,iVBORw0KGgo=");
 for(const icon of ["https://evil.example/x.png","data:image/svg+xml;base64,PHN2Zz4=","data:image/png;base64,"+"A".repeat(20000)])assert.equal(cat({version:1,plugins:[{...entry,icon}]})[0].icon,null);
 assert.equal(cat({version:1,plugins:[{...entry,leftoverVersion:"0.5.0"}]})[0].leftoverVersion,"0.5.0");
 assert.deepEqual([inst({version:1,plugins:[row]})[0].skills,inst({version:1,plugins:[{...row,skills:["Google_Calendar_Planning"]}]})[0].skills],[[],["Google_Calendar_Planning"]]);
 assert.deepEqual(inst({version:1,plugins:[{...row,skills:["bad name"]}]}),[]);
 assert.deepEqual([c[0].skills,cat({version:1,plugins:[{...entry,skills:["Google_Calendar_Planning"]}]})[0].skills],[[],["Google_Calendar_Planning"]]);
 assert.ok(cmp("1.10.0","1.9.9")>0&&cmp("1.0.0","1.0.0")===0&&cmp("0.9.0","1.0.0")<0);
`));

test("Plugin-Seite: vier Bausteine, Aktionen nur von der Seite selbst",()=>run(`
 import {parsePluginPage as page,parsePluginAction as act} from ${lib};
 import assert from "node:assert/strict";
 const p=page({title:"Google Kalender",status:{label:"Bereit",tone:"ok"},sections:[
  {type:"status",id:"account",title:"Dienstkonto",items:[{label:"Adresse",value:"x@y.iam.gserviceaccount.com",copy:true},{label:"Schlüssel",value:"gültig",tone:"ok"}]},
  {type:"form",id:"key",title:"Schlüssel hochladen",fields:[{name:"key",label:"JSON-Schlüssel",type:"file",required:true,maxBytes:8000}],submit:{label:"Prüfen und speichern",action:"key-upload"}},
  {type:"form",id:"link",title:"Zuordnung",fields:[{name:"memberId",label:"KI-Mitarbeiter",type:"select",required:true,options:[{value:"3",label:"Eva"}]},{name:"calendarId",label:"Kalender-ID",type:"email",required:true}],submit:{label:"Hinzufügen",action:"link-set"}},
  {type:"rows",id:"links",title:"Kalender",columns:[{key:"agent",label:"KI-Mitarbeiter"},{key:"calendar",label:"Kalender-ID"}],rows:[{id:"3",cells:{agent:"Eva",calendar:"a@b.de"},tone:"ok",status:"Lesen und Schreiben"}],actions:[{label:"Testen",action:"link-test"},{label:"Entfernen",action:"link-remove",danger:true}]}]});
 assert.ok(p&&p.sections.length===4&&p.sections[1].fields[0].accept===".json");
 assert.deepEqual(act({action:"key-upload",values:{key:"{}"}},p),{action:"key-upload",values:{key:"{}"}});
 assert.equal(act({action:"key-upload",values:{key:"x".repeat(8001)}},p),null);
 assert.equal(act({action:"key-upload",values:{}},p),null);
 assert.equal(act({action:"link-set",values:{memberId:"9",calendarId:"a@b.de"}},p),null);
 assert.deepEqual(act({action:"link-test",rowId:"3"},p),{action:"link-test",rowId:"3"});
 assert.equal(act({action:"link-test",rowId:"4"},p),null);
 assert.equal(act({action:"other"},p),null);
 // Unbekannte Bausteine (neuerer Plugin-Vertrag) werden als Hinweis angezeigt, nicht als Fehler der ganzen Seite.
 assert.deepEqual(page({title:"X",sections:[{type:"chart",id:"a",title:"Verlauf"}]}).sections[0],{type:"unsupported",id:"a",title:"Verlauf",links:[]});
 const f=page({title:"X",sections:[{type:"form",id:"f",title:"F",fields:[{name:"a",label:"A",type:"text"},{name:"b",label:"B",type:"checkbox"}],submit:{label:"OK",action:"save"}}]});
 assert.deepEqual(f.sections[0].fields.map(x=>x.name),["a"],"unbekanntes optionales Feld wird ausgelassen");
 assert.equal(page({title:"X",sections:[{type:"form",id:"f",title:"F",fields:[{name:"b",label:"B",type:"checkbox",required:true}],submit:{label:"OK",action:"save"}}]}).sections[0].type,"unsupported");
 const sec=page({title:"X",sections:[{type:"form",id:"f",title:"F",fields:[{name:"apiKey",label:"API-Schlüssel",type:"secret",required:true,default:"geheim"}],submit:{label:"OK",action:"save"}}]});
 assert.equal(sec.sections[0].fields[0].type,"secret"); assert.equal(sec.sections[0].fields[0].default,undefined,"Geheimnisse nie vorbelegen");
 assert.deepEqual(act({action:"save",values:{apiKey:"sk-1"}},sec),{action:"save",values:{apiKey:"sk-1"}});
 assert.equal(page({title:"X",sections:[{type:"status",id:"a",title:"x",items:[]},{type:"status",id:"a",title:"y",items:[]}]}),null);
 // Mehrzeiliges Feld (bis 4000 Zeichen, vorbelegbar) und Textbaustein (z. B. Prompt-Vorschau, unverändert in Festbreitenschrift).
 const ta=page({title:"X",sections:[{type:"form",id:"ci",title:"CI",fields:[{name:"rules",label:"Textregeln",type:"textarea",default:"Zeile 1\\n\\nZeile 2"}],submit:{label:"Speichern",action:"ci-save"}}]});
 assert.equal(ta.sections[0].fields[0].type,"textarea"); assert.equal(ta.sections[0].fields[0].default,"Zeile 1\\n\\nZeile 2");
 assert.deepEqual(act({action:"ci-save",values:{rules:"x".repeat(4000)}},ta),{action:"ci-save",values:{rules:"x".repeat(4000)}});
 assert.equal(act({action:"ci-save",values:{rules:"x".repeat(4001)}},ta),null);
 assert.equal(page({title:"X",sections:[{type:"form",id:"ci",title:"CI",fields:[{name:"rules",label:"R",type:"text",default:"x".repeat(1001)}],submit:{label:"OK",action:"save"}}]}).sections[0].fields[0].default,undefined,"einzeiliges Feld bleibt bei 1000 Zeichen");
 const tx=page({title:"X",sections:[{type:"text",id:"preview",title:"Prompt-Vorschau",body:"  Motiv\\n\\nStil  ",monospace:true}]});
 assert.deepEqual(tx.sections[0],{type:"text",id:"preview",title:"Prompt-Vorschau",text:undefined,links:[],body:"  Motiv\\n\\nStil  ",monospace:true});
 assert.equal(page({title:"X",sections:[{type:"text",id:"t",title:"T",body:"x".repeat(8001)}]}),null);
 assert.equal(page({title:"X",sections:[{type:"text",id:"t",title:"T"}]}),null);
`));

test("Menüpunkt und Routen nur für Systemadministratoren, Aufträge mit Ursprungsprüfung",()=>{
  assert.match(read("src/components/settings-menu.tsx"),/isSystemAdmin && <Link href="\/dashboard\/plugins"/);
  for(const f of ["src/app/api/workforce/plugins/route.ts","src/app/api/workforce/plugins/[id]/route.ts"]){
    const s=read(f);
    assert.match(s,/guardWorkforceRequest\(request,\{admin:true,system:true\}\)/);
    assert.match(s,/guardWorkforceRequest\(request,\{admin:true,system:true,write:true\}\)/);
  }
  for(const f of ["src/app/dashboard/plugins/page.tsx","src/app/dashboard/plugins/[id]/page.tsx"])assert.match(read(f),/isSystemAdministrator\(session\.user\.role\)/);
  assert.doesNotMatch(read("src/components/plugins-panel.tsx")+read("src/components/plugin-page.tsx"),/window\.confirm|alert\(/);
});

test("Plugin-Seite: Links nur https, Vorbelegung nur für gültige Werte",()=>run(`
 import {parsePluginPage as page} from ${lib};
 import assert from "node:assert/strict";
 const form=(over={})=>({type:"form",id:"f",title:"T",fields:[{name:"m",label:"M",type:"select",options:[{value:"3",label:"Eva"}],default:"3"},{name:"c",label:"C",type:"text",default:"a@b.de"}],submit:{label:"OK",action:"link-set"},...over});
 const p=page({title:"X",sections:[form({links:[{label:"Anleitung",url:"https://github.com/rgies/ai-xforce-plugins"}]})]});
 assert.deepEqual(p.sections[0].links,[{label:"Anleitung",url:"https://github.com/rgies/ai-xforce-plugins"}]);
 assert.deepEqual(p.sections[0].fields.map(f=>f.default),["3","a@b.de"]);
 assert.deepEqual(page({title:"X",sections:[form()]}).sections[0].links,[]);
 for(const url of ["http://example.org","javascript:alert(1)","https://","https://a b.de"])assert.equal(page({title:"X",sections:[form({links:[{label:"L",url}]})]}),null,url);
 assert.equal(page({title:"X",sections:[form({links:[1,2,3,4,5].map(i=>({label:"L"+i,url:"https://a.de/"+i}))})]}),null);
 assert.equal(page({title:"X",sections:[form({fields:[{name:"m",label:"M",type:"select",options:[{value:"3",label:"Eva"}],default:"9"}]})]}),null);
`));
