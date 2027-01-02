// Portal: Plugin-Verträge streng prüfen; Menüpunkt und Routen nur für Systemadministratoren.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {build} from "esbuild";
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
 assert.deepEqual([c[0].packages,cat({version:1,plugins:[{...entry,packages:[{name:"n8n-nodes-imap",version:"3.2.0"},{name:"lodash",version:"1.0.0"},{name:"n8n-nodes-x",version:"latest"},null]}]})[0].packages],[[],["n8n-nodes-imap 3.2.0"]]);
 assert.ok(cmp("1.10.0","1.9.9")>0&&cmp("1.0.0","1.0.0")===0&&cmp("0.9.0","1.0.0")<0);
`));

test("Plugin-Seite: Bausteine, Aktionen nur von der Seite selbst",()=>run(`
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

test("Hauptmenü aus Plugins: strenges Menü, Liste mit Suche und Sprung, Verlauf mit Antwort, Datumsfeld",()=>run(`
 import {parsePluginMenu as menu,parseInstalledPlugins as inst,parsePluginPage as page,parsePluginAction as act,parsePluginTarget as target} from ${lib};
 import assert from "node:assert/strict";
 const m={label:"CRM",pages:[{key:"vorgaenge",label:"Vorgänge",level:"reader"},{key:"pflege",label:"Pflege",level:"manager"}],levels:{reader:"Ansehen.",evil:"x"}};
 assert.deepEqual(menu(m),{...m,levels:{reader:"Ansehen."}});
 for(const bad of [null,{...m,label:" "},{...m,pages:[]},{...m,pages:[{key:"A",label:"x"}]},{...m,pages:[{key:"a",label:"x",level:"none"}]},{...m,pages:[m.pages[0],m.pages[0]]}])assert.equal(menu(bad),null);
 const row={pluginId:"crm",name:"CRM",version:"1.0.0",status:"ready",tools:[],api:{path:"x"}};
 assert.equal(inst({version:1,plugins:[{...row,menu:m}]})[0].menu.label,"CRM");
 assert.deepEqual([inst({version:1,plugins:[row]})[0].menu,inst({version:1,plugins:[{...row,api:null,menu:m}]})[0].menu,inst({version:1,plugins:[{...row,menu:{label:"x"}}]})[0].menu],[null,null,null]);
 assert.deepEqual(target({page:"kontakte",item:"12"}),{page:"kontakte",item:"12"});
 for(const bad of [null,{},{item:"../x"},{page:"X"},{page:"a",item:"b/c"}])assert.equal(target(bad),undefined);
 const p=page({title:"CRM",counts:{fragen:3,"../x":1,leer:0},sections:[
  {type:"rows",id:"l",title:"Vorgänge",search:true,columns:[{key:"t",label:"Vorgang"}],rows:[{id:"1",cells:{t:"Pilot"},note:"Firma",status:"Interesse",open:{item:"1"}},{id:"2",cells:{t:"B"},open:{item:"a b"}}]},
  {type:"timeline",id:"v",title:"Verlauf",entries:[{id:"e1",title:"Was kam heraus?",date:"26.12.2026",reply:{label:"Antworten",action:"answer"}},{id:"e2",title:"Telefonat"}]},
  {type:"form",id:"f",title:"Eintrag",collapsed:true,fields:[{name:"d",label:"Termin",type:"date",default:"2027-01-05"}],submit:{label:"OK",action:"add"}}]});
 assert.deepEqual(p.counts,{fragen:3});
 assert.deepEqual([p.sections[0].search,p.sections[0].rows[0].open,p.sections[0].rows[0].note,p.sections[0].rows[1].open],[true,{item:"1"},"Firma",undefined]);
 assert.equal(p.sections[2].collapsed,true);
 assert.deepEqual(act({action:"answer",rowId:"e1",values:{text:" Gut. ",evil:"x"}},p),{action:"answer",rowId:"e1",values:{text:"Gut."}});
 for(const bad of [{rowId:"e2",values:{text:"x"}},{rowId:"e1",values:{text:" "}},{rowId:"e1"},{rowId:"e1",values:{text:"x".repeat(4001)}}])assert.equal(act({action:"answer",...bad},p),null);
 assert.deepEqual(act({action:"add",values:{d:"2027-02-28"}},p),{action:"add",values:{d:"2027-02-28"}});
 for(const d of ["2027-02-30","28.02.2027"])assert.equal(act({action:"add",values:{d}},p),null,d);
 assert.equal(page({title:"X",sections:[{type:"timeline",id:"v",title:"V",entries:[{id:"a",title:"A"},{id:"a",title:"B"}]}]}),null);
`));

test("Gestaltungsfelder: freiwillig, unbekannte Werte ändern nur das Aussehen, Portal-Links nur aus fester Liste",()=>run(`
  import * as m from ${lib};import assert from "node:assert/strict";
  const page=extra=>({title:"T",sections:[],...extra}),one=(s,extra)=>m.parsePluginPage(page({sections:[{id:"a",title:"A",...s}],...extra}))?.sections[0];
  // Eine Seite ohne die neuen Felder bleibt genau wie bisher.
  assert.deepEqual(Object.keys(m.parsePluginPage(page())).sort(),["counts","sections","status","title"]);
  const p=m.parsePluginPage(page({eyebrow:"X",subtitle:"S",avatar:"Erika Muster",links:[{label:"Anleitung",url:"https://example.org"}],steps:{labels:["A","B"],current:1},metrics:[{label:"Offen",value:3,tone:"warn",open:{page:"questions"}},{label:"",value:"1"},{label:"Kaputt"}]}));
  assert.deepEqual(p.metrics,[{label:"Offen",value:"3",tone:"warn",open:{page:"questions"}}]);assert.deepEqual(p.steps,{labels:["A","B"],current:1});assert.equal(p.links[0].label,"Anleitung");
  const odd=m.parsePluginPage(page({subtitle:5,steps:{labels:["A"],current:0},metrics:"x",links:[{label:"L",url:"http://unsicher"}]}));
  assert.ok(odd);for(const k of ["subtitle","steps","metrics","links"])assert.equal(k in odd,false,k);
  assert.equal(m.parsePluginPage(page({steps:{labels:["A","B"],current:2}})).steps,undefined);
  const text=one({type:"text",body:"B",icon:"bot",eyebrow:"Schritt 1",hint:"H",portal:{label:"Zu den Teams",to:"teams"}});
  assert.deepEqual([text.icon,text.eyebrow,text.hint,text.portal],["bot","Schritt 1","H",{label:"Zu den Teams",to:"teams"}]);
  for(const to of ["https://example.org","/dashboard/users","constructor","__proto__",7])assert.equal(one({type:"text",body:"B",portal:{label:"L",to}}).portal,undefined,String(to));
  assert.equal(one({type:"text",body:"B",icon:"<svg>"}).icon,undefined);
  const rows=one({type:"rows",statusLabel:"Stufe",columns:[{key:"n",label:"N"},{key:"q",label:"Q",as:"chip",tone:"warn"},{key:"w",label:"W",as:"html"}],rows:[{id:"1",cells:{n:"A"},avatar:"Beispiel GmbH",progress:{value:3,max:7},hints:{n:{text:"08.01.",icon:"calendar",tone:"warn"},fremd:{text:"x"}}},{id:"2",cells:{},progress:{value:9,max:7},hints:{n:{text:""}}}]});
  assert.deepEqual(rows.columns,[{key:"n",label:"N"},{key:"q",label:"Q",as:"chip",tone:"warn"},{key:"w",label:"W"}]);assert.equal(rows.statusLabel,"Stufe");
  assert.deepEqual([rows.rows[0].progress,rows.rows[0].hints,rows.rows[0].avatar],[{value:3,max:7},{n:{text:"08.01.",tone:"warn",icon:"calendar"}},"Beispiel GmbH"]);
  assert.deepEqual([rows.rows[1].progress,rows.rows[1].hints],[undefined,undefined]);
  const form=one({type:"form",highlight:true,primary:true,collapsed:true,submit:{label:"OK",action:"go"},fields:[{name:"a",label:"A",type:"text",half:true},{name:"b",label:"B",type:"text"}]});
  assert.deepEqual([form.highlight,form.primary,form.fields[0].half,"half" in form.fields[1]],[true,true,true,false]);
`));

test("Plugin-Rechte: Standard kein Zugriff, Menü nur mit erlaubter Seite, Eingabe nur für installierte Plugins",async()=>{
  const root=new URL("../",import.meta.url).pathname;
  const out=await build({entryPoints:[root+"src/lib/plugin-access-policy.ts"],bundle:true,format:"esm",platform:"neutral",write:false,absWorkingDir:root,tsconfig:root+"tsconfig.json"});
  const p=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
  const menu={label:"CRM",pages:[{key:"einstellungen",label:"Einstellungen",level:"manager"},{key:"vorgaenge",label:"Vorgänge",level:"reader"}],levels:{}};
  const plugins=[{pluginId:"crm",menu},{pluginId:"image",menu:null}],nav=level=>p.pluginNavigation(plugins,()=>level);
  assert.deepEqual(nav("none"),[]);
  assert.deepEqual([nav("reader")[0].href,nav("reader")[0].pages.length],["/dashboard/app/crm/vorgaenge",1],"erste erlaubte Seite");
  assert.equal(nav("manager")[0].pages.length,2);
  assert.deepEqual(p.parsePluginAccess({crm:"editor",x1:"root","../y":"reader"}),{crm:"editor"});
  assert.deepEqual(p.parsePluginAccess(null),{});
  assert.deepEqual(p.pluginAccessInput({crm:"reader"},["crm"]),{crm:"reader"});
  for(const bad of [{other:"reader"},{crm:"root"},{constructor:"reader"},[],"x"])assert.equal(p.pluginAccessInput(bad,["crm"]),null);
});

test("Hauptmenü-Seiten: Recht serverseitig vor jedem Aufruf, Person und Stufe nur vom Server, Löschen der Daten nimmt Rechte mit",()=>{
  const api=read("src/app/api/workforce/plugin-pages/[id]/[page]/route.ts"),access=read("src/lib/plugin-access.ts"),page=read("src/app/dashboard/app/[...path]/page.tsx"),plugins=read("src/app/api/workforce/plugins/route.ts");
  assert.match(api,/guardWorkforceRequest\(request,\{write\}\)/);
  assert.ok(api.indexOf("pluginPageAccess(session.user.id,session.user.role,id,page)")<api.indexOf("await describe(r.id,r.context)"));
  assert.match(api,/viewer:\{personId:portalPersonId\(session\.user\.id\),name,level:access\.level\}/);
  assert.match(api,/\{\.\.\.call,\.\.\.values,\.\.\.r\.context,actor:r\.name\}/,"Serverwerte stehen hinter den Eingaben");
  assert.match(access,/if \(isAdministrator\(role\)\) return \(\) => "manager"/);
  assert.match(access,/Object\.hasOwn\(access, id\) \? access\[id\] : "none"/);
  assert.match(page,/if \(!plugin \|\| rest\.length/);assert.match(page,/notFound\(\)/);
  assert.match(plugins,/req\.action==="remove"&&req\.purge/);
  assert.match(read("src/app/dashboard/layout.tsx"),/plugins\.map\(p => <Link key=\{p\.id\} href=\{p\.href\} className="nav-secondary">/);
});

test("Nach Installieren oder Entfernen baut das Portal das Hauptmenü ohne Neuladen neu auf",()=>{
  const panel=readFileSync(new URL("../src/components/plugins-panel.tsx",import.meta.url),"utf8");
  assert.match(panel,/setData\(body\);setMessage\([^\n]+\n[^\n]*\n\s*router\.refresh\(\);/);
});

test("Formular in einer Zeile: Knopf nur mit passendem Formular, je Formular eine Zeile, Aktion bleibt erlaubt",()=>run(`
 import {parsePluginPage as page,parsePluginAction as act,placedForms} from ${lib};
 import assert from "node:assert/strict";
 const form=id=>({type:"form",id,title:id+" bearbeiten",collapsed:true,fields:[{name:"folder",label:"Ordner",type:"text"}],submit:{label:"Speichern",action:"edit-"+id}});
 const row=(id,form)=>({id,cells:{n:id},form});
 const p=page({title:"T",sections:[{type:"rows",id:"l",title:"L",columns:[{key:"n",label:"N"}],actions:[],rows:[row("1",{section:"m1",label:"Bearbeiten"}),row("2",{section:"fehlt",label:"Bearbeiten"}),row("3",{section:"m1",label:"Noch einmal"}),row("4",{section:"l",label:"Kein Formular"}),row("5",{section:"m2"})]},form("m1"),form("m2")]});
 assert.deepEqual(p.sections[0].rows.map(r=>r.form),[{section:"m1",label:"Bearbeiten"},undefined,undefined,undefined,undefined]);
 assert.deepEqual([...placedForms(p.sections)],["m1"]);
 assert.deepEqual(act({action:"edit-m1",values:{folder:"INBOX"}},p),{action:"edit-m1",values:{folder:"INBOX"}});
`));

test("Gemeinsames Formular einer Liste: vorbelegt je Zeile, Aktion nur mit angebotener Zeile und geprüften Werten",()=>run(`
 import {parsePluginPage as page,parsePluginAction as act} from ${lib};
 import assert from "node:assert/strict";
 const fields=[{name:"name",label:"Name",type:"text",required:true},{name:"cal",label:"Kalender",type:"select",required:true,options:[{value:"a",label:"A"},{value:"b",label:"B"}]},{name:"key",label:"Schlüssel",type:"secret"}];
 const row=(id,values)=>({id,cells:{n:id},...(values?{values}:{})});
 const make=(edit,rows)=>page({title:"T",sections:[{type:"rows",id:"l",title:"L",columns:[{key:"n",label:"N"}],actions:[{label:"Testen",action:"link-test"}],edit,rows}]});
 const edit={label:"Bearbeiten",fields,submit:{label:"Speichern",action:"link-edit"}};
 // Mehr Zeilen als Abschnitte je Seite: Das Formular steht nur einmal in der Liste.
 const p=make(edit,[row("1",{name:"Organisation",cal:"a",key:"geheim",fremd:"x"}),row("2",{name:"Alt",cal:"weg"}),row("3"),...Array.from({length:40},(_,i)=>row("m"+i,{name:"N",cal:"b"}))]);
 assert.equal(p.sections.length,1);assert.equal(p.sections[0].edit.label,"Bearbeiten");
 assert.deepEqual(p.sections[0].rows.slice(0,3).map(r=>r.values),[{name:"Organisation",cal:"a"},{name:"Alt"},undefined]);
 assert.equal(JSON.stringify(page(JSON.parse(JSON.stringify(p)))),JSON.stringify(p));
 const ok={name:"Team",cal:"b"};
 assert.deepEqual(act({action:"link-edit",rowId:"1",values:{...ok,fremd:"x"}},p),{action:"link-edit",rowId:"1",values:ok});
 for(const bad of [{rowId:"3",values:ok},{rowId:"99",values:ok},{values:ok},{rowId:"1"},{rowId:"1",values:{name:"Team",cal:"weg"}},{rowId:"1",values:{cal:"b"}}])assert.equal(act({action:"link-edit",...bad},p),null,JSON.stringify(bad));
 assert.deepEqual(act({action:"link-test",rowId:"3"},p),{action:"link-test",rowId:"3"});
 // Ungültiges oder neueres Formular: Die Liste bleibt, nur der Knopf fehlt.
 for(const e of [{...edit,label:""},{...edit,fields:[]},{...edit,fields:[{name:"x",label:"X",type:"zukunft",required:true}]}]){const q=make(e,[row("1",ok)]);assert.equal(q.sections[0].edit,undefined);assert.equal(q.sections[0].rows[0].values,undefined);}
`));

test("Formular in einem Textblock: Knopf nur mit passendem Formular, jedes Formular nur an einer Stelle",()=>run(`
 import {parsePluginPage as page,placedForms} from ${lib};
 import assert from "node:assert/strict";
 const form=id=>({type:"form",id,title:id,collapsed:true,fields:[{name:"a",label:"A",type:"text"}],submit:{label:"Speichern",action:"save-"+id}}),text=(id,form)=>({type:"text",id,title:id,body:"B",icon:"mail",form});
 const p=page({title:"T",sections:[text("t1",{section:"f1",label:"Einstellen"}),text("t2",{section:"fehlt",label:"X"}),text("t3",{section:"f1",label:"Doppelt"}),text("t4",{section:"f2"}),{type:"rows",id:"l",title:"L",columns:[{key:"n",label:"N"}],actions:[],rows:[{id:"1",cells:{n:"1"},form:{section:"f1",label:"Auch doppelt"}}]},form("f1"),form("f2")]});
 assert.deepEqual(p.sections.slice(0,4).map(s=>s.form),[{section:"f1",label:"Einstellen"},undefined,undefined,undefined]);
 assert.equal(p.sections[4].rows[0].form,undefined);assert.deepEqual([...placedForms(p.sections)],["f1"]);
 assert.equal(JSON.stringify(page(JSON.parse(JSON.stringify(p)))),JSON.stringify(p));
`));

test("Feld zum Ankreuzen: nur angebotene Werte, Vorauswahl bereinigt, Höchstzahl und Pflicht geprüft",()=>run(`
 import {parsePluginPage as page,parsePluginAction as act} from ${lib};
 import assert from "node:assert/strict";
 const make=f=>page({title:"T",sections:[{type:"form",id:"f",title:"F",fields:[{name:"folder",label:"Ordner",type:"checks",options:["INBOX","Gesendet, alt","Archiv"].map(value=>({value,label:value})),...f}],submit:{label:"OK",action:"save"}}]});
 const send=(p,v)=>act({action:"save",values:v===undefined?{}:{folder:v}},p)?.values.folder;
 const p=make({default:["Gesendet, alt","fremd","INBOX"],max:2});
 assert.deepEqual([p.sections[0].fields[0].default,p.sections[0].fields[0].max],['["INBOX","Gesendet, alt"]',2]);
 assert.equal(make({}).sections[0].fields[0].default,"[]");
 // Der Browser liest die schon geprüfte Seite noch einmal ein: Die Vorauswahl bleibt.
 assert.equal(JSON.stringify(page(JSON.parse(JSON.stringify(p)))),JSON.stringify(p));
 assert.equal(send(p,'["Archiv","INBOX"]'),'["INBOX","Archiv"]');assert.equal(send(p,"[]"),"[]");
 assert.deepEqual(act({action:"save",values:{}},p),{action:"save",values:{}});
 for(const bad of ['["fremd"]','["INBOX","INBOX"]','["INBOX","Archiv","Gesendet, alt"]',"INBOX",'{"a":1}',"[1]"])assert.equal(send(p,bad),undefined,bad);
 const must=make({required:true});for(const bad of ["[]",undefined])assert.equal(act({action:"save",values:bad?{folder:bad}:{}},must),null);
 assert.equal(make({options:undefined}),null);
`));

test("Liste zum Abarbeiten: Entwurf, Feld und Knöpfe streng geprüft, Aktion nur für den angebotenen Eintrag",()=>run(`
 import {parsePluginPage as page,parsePluginAction as act} from ${lib};
 import assert from "node:assert/strict";
 const make=(...items)=>page({title:"T",sections:[{type:"agenda",id:"a",title:"Heute dran",items}]});
 const later={label:"Später",action:"later",choices:[{value:"1",label:"Morgen"},{value:"7",label:"1 Woche"}]};
 const mail={id:"1",title:"Beispiel GmbH",note:"Erika",reason:"Heute",tone:"warn",avatar:"Beispiel GmbH",open:{page:"deals",item:"1"},mail:{to:"erika@example.org",subject:"Hallo",body:"Text",action:"mail"},actions:[later,{label:"Ruht",action:"rest"}]};
 const note={id:"2",title:"Demo KG",field:{label:"Was kam heraus?",multiline:true,submit:{label:"Eintragen",action:"note"}},fremd:1};
 const p=make(mail,note);
 assert.deepEqual(p.sections[0].items[0],{...mail,actions:[later,{label:"Ruht",action:"rest"}]});assert.deepEqual(p.sections[0].items[1].actions,[]);assert.equal(p.sections[0].items[1].fremd,undefined);
 // Der Browser liest die geprüfte Seite noch einmal ein.
 assert.equal(JSON.stringify(page(JSON.parse(JSON.stringify(p)))),JSON.stringify(p));
 assert.deepEqual(act({action:"mail",rowId:"1",values:{text:" Hallo ",body:"geheim"}},p),{action:"mail",rowId:"1",values:{text:"Hallo"}});
 assert.deepEqual(act({action:"later",rowId:"1",values:{choice:"7"}},p),{action:"later",rowId:"1",values:{choice:"7"}});
 assert.deepEqual(act({action:"rest",rowId:"1",values:{choice:"x"}},p),{action:"rest",rowId:"1"});
 assert.deepEqual(act({action:"note",rowId:"2",values:{text:"Gut."}},p),{action:"note",rowId:"2",values:{text:"Gut."}});
 for(const bad of [{action:"mail",rowId:"2"},{action:"mail"},{action:"later",rowId:"1"},{action:"later",rowId:"1",values:{choice:"30"}},{action:"note",rowId:"2",values:{text:" "}},{action:"note",rowId:"1",values:{text:"x"}},{action:"rest",rowId:"9"}])assert.equal(act(bad,p),null,JSON.stringify(bad));
 // Unbrauchbare Adresse: leer statt Seite verwerfen; keine zusätzlichen Kopfzeilen über die Adresse.
 for(const to of ["kaputt","a@b.de?bcc=x@y.de","a@b.de,c@d.de",7])assert.equal(make({...mail,mail:{...mail.mail,to}}).sections[0].items[0].mail.to,"",String(to));
 for(const bad of [{...mail,mail:{...mail.mail,body:""}},{...mail,mail:{...mail.mail,action:"X"}},{...note,field:{label:"x"}},{...mail,actions:[{...later,choices:[]}]},{...mail,actions:Array(4).fill(later)},{title:"ohne id"}])assert.equal(make(bad),null,JSON.stringify(bad));
 assert.equal(make(mail,mail),null);assert.equal(page({title:"T",sections:[{type:"agenda",id:"a",title:"A",items:[]}]}).sections[0].items.length,0);
`));

test("Liste zum Abarbeiten: Kopiervorlage, mehrere Felder und Links; nur https, Text kommt zurück",()=>run(`
 import {parsePluginPage as page,parsePluginAction as act} from ${lib};
 import assert from "node:assert/strict";
 const make=item=>page({title:"T",sections:[{type:"agenda",id:"a",title:"Heute dran",items:[{id:"1",title:"Demo KG",...item}]}]});
 const copy={label:"Deine Antwort",body:"Danke dir.",url:"https://www.example.org/x?y=(1,2)",button:"Kopieren und öffnen",action:"copy"};
 const form={fields:[{name:"post",label:"Beitrag",type:"textarea",required:true},{name:"thought",label:"Gedanke",type:"textarea"}],submit:{label:"Entwerfen",action:"draft"}},links=[{label:"Profil öffnen",url:"https://www.example.org/in/demo"}];
 const p=make({copy,form,links}),i=p.sections[0].items[0];assert.deepEqual([i.copy,i.links,i.form.submit,i.form.fields.map(f=>f.name)],[copy,links,form.submit,["post","thought"]]);
 assert.equal(JSON.stringify(page(JSON.parse(JSON.stringify(p)))),JSON.stringify(p));
 assert.deepEqual(act({action:"copy",rowId:"1",values:{text:" Hallo "}},p),{action:"copy",rowId:"1",values:{text:"Hallo"}});
 assert.deepEqual(act({action:"draft",rowId:"1",values:{post:"Text",fremd:"x"}},p),{action:"draft",rowId:"1",values:{post:"Text"}});
 for(const bad of [{action:"copy",rowId:"1",values:{text:" "}},{action:"copy",rowId:"2",values:{text:"x"}},{action:"copy",values:{text:"x"}},{action:"draft",rowId:"1",values:{thought:"x"}},{action:"draft",values:{post:"x"}}])assert.equal(act(bad,p),null,JSON.stringify(bad));
 for(const url of ["http://example.org","javascript:alert(1)","",undefined])assert.equal(make({copy:{...copy,url}}),null,String(url));
 for(const bad of [{copy:{...copy,body:" "}},{copy:{...copy,action:"X"}},{links:[...links,...links,...links]},{links:[{label:"x",url:"http://example.org"}]}])assert.equal(make(bad),null,JSON.stringify(bad));
 // Ein Formular mit unbekanntem Pflichtfeld fehlt, der Eintrag bleibt.
 assert.equal(make({form:{...form,fields:[{name:"x",label:"X",type:"neu",required:true}]}}).sections[0].items[0].form,undefined);
`));

test("Abgeben: Vorlage und Verknüpfung streng geprüft; aus dem Browser zählt nur die Nummer der Aufgabe",()=>run(`
 import {parsePluginPage as page,parsePluginAction as act} from ${lib};
 import assert from "node:assert/strict";
 const make=(...items)=>page({title:"T",sections:[{type:"agenda",id:"a",title:"Heute dran",items}]});
 const handover={label:"Abgeben",action:"give",title:"Angebot ausarbeiten",description:"Kontext",outcome:"Fertiges Angebot",due:"2027-01-08",note:"text"},task={id:12,title:"Angebot",assignee:"Bernd",kind:"agent",action:"back"};
 const p=make({id:"1",title:"Demo KG",handover},{id:"task-1",title:"Muster AG",task});
 assert.deepEqual([p.sections[0].items[0].handover,p.sections[0].items[1].task],[handover,task]);assert.equal(JSON.stringify(page(JSON.parse(JSON.stringify(p)))),JSON.stringify(p));
 assert.deepEqual(act({action:"give",rowId:"1",values:{task:"12",result:"gefälscht",assignee:"x"}},p),{action:"give",rowId:"1",task:12});
 assert.deepEqual(act({action:"back",rowId:"task-1",values:{task:"99"}},p),{action:"back",rowId:"task-1",task:12});
 for(const bad of [{action:"give",rowId:"1"},{action:"give",rowId:"1",values:{task:"0"}},{action:"give",rowId:"1",values:{task:"1e3"}},{action:"give",rowId:"task-1",values:{task:"12"}},{action:"back",rowId:"1"}])assert.equal(act(bad,p),null,JSON.stringify(bad));
 // Eine unbrauchbare Vorlage oder Verknüpfung kostet nur den Zusatz, nicht die Seite.
 for(const bad of [{...handover,title:""},{...handover,description:" "},{...handover,action:"X"},{...handover,title:"x".repeat(151)},7])assert.equal(make({id:"1",title:"A",handover:bad}).sections[0].items[0].handover,undefined);
 for(const bad of [{...task,id:0},{...task,id:"1;2"},{...task,kind:"robot"},{...task,assignee:""},null])assert.equal(make({id:"1",title:"A",task:bad}).sections[0].items[0].task,undefined);
 assert.equal(make({id:"1",title:"A",handover:{...handover,due:"morgen"}}).sections[0].items[0].handover.due,undefined);
`));

test("Abgegeben: Der Stand der Aufgabe entscheidet, ob sie auf den Betrachter wartet",()=>run(`
 import {linkedStep as step,handoverDraft,splitAgenda} from ${JSON.stringify(new URL("../src/lib/plugin-tasks.ts",import.meta.url).href)};
 import assert from "node:assert/strict";
 const bernd={kind:"agent",assignee:"Bernd"},team={kind:"team",assignee:"Vertrieb"},t=(status,o={})=>({task:{status,assigneeType:"agent",canManage:true,canReview:true,nextRunAt:null,work:null,...o},sprint:null}),s=(o={})=>({task:t("running",{assigneeType:"team"}).task,sprint:{status:"running",planning:false,pending:false,plan:false,...o}});
 const is=(l,x,want)=>assert.deepEqual([step(l,x).step,step(l,x).text],want);
 is(bernd,t("running"),["wait","Bernd arbeitet gerade"]);is(bernd,t("review"),["result","Ergebnis von Bernd ist da"]);is(bernd,t("review",{canReview:false}),["wait","Ergebnis von Bernd wird geprüft"]);
 is(team,s({planning:true}),["wait","Team Vertrieb plant das Vorgehen"]);is(team,s({pending:true,plan:true}),["plan","Team Vertrieb braucht deine Freigabe"]);is(team,s({pending:true}),["open","Team Vertrieb braucht eine Entscheidung"]);is(team,s(),["wait","Team Vertrieb arbeitet im Sprint"]);
 is({kind:"team",assignee:"Team Nord"},s(),["wait","Team Nord arbeitet im Sprint"]);
 is(bernd,t("blocked"),["open","Bernd kommt nicht weiter"]);is(bernd,t("waiting"),["open","Bernd kommt nicht weiter"]);is(bernd,t("open"),["open","Aufgabe für Bernd ist nicht gestartet"]);is({kind:"human",assignee:"Erika"},t("open",{assigneeType:"human"}),["wait","Erika ist dran"]);
 for(const x of ["done","cancelled"])assert.equal(step(bernd,t(x)).step,"settle");
 for(const x of ["review","approval","blocked","uncertain","open"])assert.equal(step(bernd,t(x,{canManage:false,canReview:false})).step,"wait",x);
 assert.equal(step(bernd,null).step,"wait");
 const d=handoverDraft({label:"Abgeben",action:"give",title:"T",description:"D".repeat(4000),due:"2027-01-08"}," Bitte kurz ","CRM");
 assert.ok(d.description.startsWith("Bitte kurz\\n\\nD")&&d.description.length===4000);assert.deepEqual([d.tags,d.dueAt.slice(0,10),d.expectedOutcome],[["CRM"],"2027-01-08",""]);
 const item=(id,task)=>({id,title:id,actions:[],...(task?{task:{id:task,title:"x",assignee:"Bernd",kind:"agent"}}:{})}),r=splitAgenda([item("a"),item("b",1),item("c",2),item("d",3)],{1:t("review"),2:t("running")});
 assert.deepEqual([r.own,r.back.map(x=>x.item),r.away.map(x=>x.item)].map(l=>l.map(i=>i.id)),[["a"],["b"],["c","d"]]);assert.equal(r.away[1].state,null);
`));

test("Abgeben: Angaben zur Aufgabe liest der Portalserver selbst, und gestartet wird erst nach der Verknüpfung",()=>{
 const route=read("src/app/api/workforce/plugin-pages/[id]/[page]/route.ts"),page=read("src/components/plugin-page.tsx"),receipt=read("src/lib/task-server.ts");
 assert.match(route,/\{task,view,\.\.\.call\}=action/);assert.match(route,/values:await taskReceipt\(r\.user,task\)/);assert.match(receipt,/taskRequest\(config,caller,\{action:"detail",id\}\)/);
 const hand=page.slice(page.indexOf("const handOver="));assert.ok(hand.indexOf("await post(")<hand.indexOf("startTask(t)"));
});

test("Lesen: Knopf je Eintrag, nur der angebotene; Inhalt ist geprüfter reiner Text",()=>run(`
 import {parsePluginPage as page,parsePluginAction as act,parsePluginDocument as doc} from ${lib};
 import assert from "node:assert/strict";
 const view={label:"E-Mail anzeigen",action:"mail-view"},make=(item,entry)=>page({title:"T",sections:[{type:"agenda",id:"a",title:"Heute dran",items:[{id:"1",title:"Demo KG",...item}]},{type:"timeline",id:"t",title:"Verlauf",entries:[{id:"7",title:"E-Mail",...entry},{id:"8",title:"Notiz"}]}]});
 const p=make({view:{...view,action:"deal-view"}},{view});
 assert.deepEqual([p.sections[0].items[0].view.action,p.sections[1].entries[0].view,p.sections[1].entries[1].view],["deal-view",view,undefined]);
 assert.equal(JSON.stringify(page(JSON.parse(JSON.stringify(p)))),JSON.stringify(p));
 assert.deepEqual(act({action:"mail-view",rowId:"7",values:{mailId:"fremd"}},p),{action:"mail-view",rowId:"7",view:true});assert.deepEqual(act({action:"deal-view",rowId:"1"},p),{action:"deal-view",rowId:"1",view:true});
 for(const bad of [{action:"mail-view",rowId:"8"},{action:"mail-view",rowId:"1"},{action:"mail-view"},{action:"deal-view",rowId:"7"}])assert.equal(act(bad,p),null,JSON.stringify(bad));
 // Ein unbrauchbarer Knopf fehlt, die Seite bleibt.
 for(const bad of [{label:"",action:"x"},{label:"x",action:"X"},{label:"x".repeat(41),action:"x"},7,null])assert.equal(make({view:bad},{view:bad}).sections[0].items[0].view,undefined,JSON.stringify(bad));
 const d={title:"Betreff",items:[{label:"Von",value:"Erika <erika@example.org>"}],body:"<b>Hallo</b>",hint:"Gekürzt."};
 assert.deepEqual(doc({...d,html:"<script>"}),d);assert.deepEqual(doc({title:"Leer",body:""}),{title:"Leer",items:[],body:""});
 for(const bad of [null,{},{...d,title:""},{...d,body:undefined},{...d,body:"x".repeat(100001)},{...d,items:[{label:"Von"}]},{...d,items:Array(13).fill(d.items[0])}])assert.equal(doc(bad),null);
`));
