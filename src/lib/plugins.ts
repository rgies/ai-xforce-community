/** Vertrag mit der n8n-Fassade `plugins-api` und den Plugin-Webhooks `plugin/<id>` (nur Systemadministratoren).
 *  Das Portal speichert nichts davon; es zeigt nur, was n8n und das Plugin liefern. Unbekannte Felder werden verworfen. */
export type PluginTier="official"|"community";
export type InstalledPlugin={pluginId:string;name:string;version:string;status:string;installedAt:string|null;installedBy:string;tools:string[];skills:string[];hasPage:boolean;menu:PluginMenu|null;previousVersion:string|null};
export type CatalogPlugin={id:string;name:string;version:string;description:string;author:string;license:string;tier:PluginTier;supported:boolean;installedVersion:string|null;leftoverVersion:string|null;icon:string|null;tools:string[];skills:string[];access:{internet:string[];coreData:string[];notes:string[]};sha256:string};
export type PluginRequest={action:"install"|"update"|"repair"|"rollback";pluginId:string}|{action:"remove";pluginId:string;purge:boolean};

const isRecord=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const str=(v:unknown,max:number)=>typeof v==="string"&&v.length<=max?v:null;
const strs=(v:unknown,max:number,len=200)=>Array.isArray(v)&&v.length<=max&&v.every(x=>typeof x==="string"&&x.length<=len)?v as string[]:null;
export const PLUGIN_ID=/^[a-z][a-z0-9-]{1,39}$/;
// Rechte je Benutzer an Plugins mit Hauptmenüpunkt (Plugin-Vertrag 7); Regeln in plugin-access-policy.ts.
export const pluginLevels=["none","reader","editor","manager"] as const;
export type PluginLevel=typeof pluginLevels[number];
export type PluginMenuPage={key:string;label:string;level:Exclude<PluginLevel,"none">};
export type PluginMenu={label:string;pages:PluginMenuPage[];levels:Partial<Record<PluginLevel,string>>};
export const isPluginLevel=(v:unknown):v is PluginLevel=>pluginLevels.some(l=>l===v);
export const PAGE_KEY=/^[a-z][a-z0-9-]{0,39}$/,ITEM_ID=/^[A-Za-z0-9_-]{1,80}$/;
const VERSION=/^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const TOOL=/^[A-Za-z0-9_-]{1,128}$/;
// Plugin-Icon: nur ein PNG als data-URL aus dem Katalog (von der Prüfsumme des Katalogs gedeckt), nie eine fremde Adresse.
const ICON=/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;
const date=(v:unknown)=>v===null||v===undefined?null:typeof v==="string"&&v.length<=40&&Number.isFinite(Date.parse(v))?v:undefined;

export function parsePluginRequest(v:unknown):PluginRequest|null{
  if(!isRecord(v)||typeof v.pluginId!=="string"||!PLUGIN_ID.test(v.pluginId))return null;
  if(v.action==="install"||v.action==="update"||v.action==="repair"||v.action==="rollback")return {action:v.action,pluginId:v.pluginId};
  if(v.action==="remove")return {action:"remove",pluginId:v.pluginId,purge:v.purge===true};
  return null;
}

/** Hauptmenüpunkt mit Unterseiten. Ungültiges ergibt keinen Menüpunkt, das Plugin bleibt sonst nutzbar. */
export function parsePluginMenu(v:unknown):PluginMenu|null{
  const label=(x:unknown,max:number)=>typeof x==="string"&&x.length<=max&&x.trim()?x.trim():null;
  if(!isRecord(v)||!Array.isArray(v.pages)||!v.pages.length||v.pages.length>6)return null;
  const name=label(v.label,20),pages:PluginMenuPage[]=[];if(!name)return null;
  for(const p of v.pages){
    const title=isRecord(p)?label(p.label,30):null,level=isRecord(p)?p.level??"reader":null;
    if(!isRecord(p)||!title||typeof p.key!=="string"||!PAGE_KEY.test(p.key)||!isPluginLevel(level)||level==="none"||pages.some(x=>x.key===p.key))return null;
    pages.push({key:p.key,label:title,level});
  }
  const levels:PluginMenu["levels"]={};
  if(isRecord(v.levels))for(const l of pluginLevels){const t=label(v.levels[l],160);if(t)levels[l]=t;}
  return {label:name,pages,levels};
}

export function parseInstalledPlugins(v:unknown):InstalledPlugin[]|null{
  // Ungültige oder überzählige Einträge werden ausgelassen, nicht die ganze Liste (ältere Portale bleiben mit neueren Kernen nutzbar).
  if(!isRecord(v)||v.version!==1||!Array.isArray(v.plugins))return null;
  const out:InstalledPlugin[]=[];
  for(const p of v.plugins.slice(0,500)){
    if(!isRecord(p)||typeof p.pluginId!=="string"||!PLUGIN_ID.test(p.pluginId)||out.some(x=>x.pluginId===p.pluginId))continue;
    const name=str(p.name,80),version=typeof p.version==="string"&&VERSION.test(p.version)?p.version:null,tools=strs(p.tools,50,128),skills=strs(p.skills??[],50,128),installedAt=date(p.installedAt);
    if(!name||!version||!tools||!tools.every(t=>TOOL.test(t))||!skills||!skills.every(t=>TOOL.test(t))||installedAt===undefined)continue;
    const previousVersion=typeof p.previousVersion==="string"&&VERSION.test(p.previousVersion)?p.previousVersion:null;
    out.push({pluginId:p.pluginId,name,version,status:str(p.status,30)||"ready",installedAt,installedBy:str(p.installedBy,120)??"",tools,skills,hasPage:isRecord(p.api),menu:isRecord(p.api)?parsePluginMenu(p.menu):null,previousVersion});
  }
  return out;
}

export function parsePluginCatalog(v:unknown):CatalogPlugin[]|null{
  if(!isRecord(v)||v.version!==1||!Array.isArray(v.plugins))return null;
  const out:CatalogPlugin[]=[];
  const ver=(x:unknown)=>x===null||x===undefined?null:typeof x==="string"&&VERSION.test(x)?x:undefined;
  for(const p of v.plugins.slice(0,500)){
    if(!isRecord(p)||typeof p.id!=="string"||!PLUGIN_ID.test(p.id)||out.some(x=>x.id===p.id))continue;
    const name=str(p.name,80),description=str(p.description,600),author=str(p.author,120),license=str(p.license,60),tools=strs(p.tools??[],50,128),skills=strs(p.skills??[],50,128);
    if(!name||!description||!author||!license||!tools||!skills||!skills.every(t=>TOOL.test(t))||typeof p.version!=="string"||!VERSION.test(p.version)||!["official","community"].includes(p.tier as string)||typeof p.sha256!=="string"||!/^[0-9a-f]{64}$/.test(p.sha256))continue;
    const installedVersion=ver(p.installedVersion),leftoverVersion=ver(p.leftoverVersion);
    if(installedVersion===undefined||leftoverVersion===undefined)continue;
    const a=isRecord(p.access)?p.access:{};
    const icon=typeof p.icon==="string"&&p.icon.length<=16000&&ICON.test(p.icon)?p.icon:null;
    out.push({id:p.id,name,version:p.version,description,author,license,tier:p.tier as PluginTier,supported:p.supported!==false,installedVersion,leftoverVersion,icon,tools,skills,sha256:p.sha256,
      access:{internet:strs(a.internet,20,253)??[],coreData:strs(a.coreData,20,120)??[],notes:strs(a.notes,20,200)??[]}});
  }
  return out;
}

/** Vergleich zweier Versionen x.y.z; > 0, wenn a neuer ist. */
export function compareVersions(a:string,b:string){
  const x=a.split(".").map(Number),y=b.split(".").map(Number);
  for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]-y[i];
  return 0;
}

// ---------- Plugin-Seite: fünf generische Bausteine, Inhalt und Aktionen liefert das Plugin ----------
export type Tone="ok"|"warn"|"error"|"neutral";
export type StatusItem={label:string;value:string;tone?:Tone;copy?:boolean};
export type FieldType="text"|"email"|"select"|"file"|"secret"|"textarea"|"date";
export type FormField={name:string;label:string;type:FieldType;placeholder?:string;help?:string;required?:boolean;options?:{value:string;label:string}[];accept?:string;maxBytes?:number;default?:string};
export type SectionLink={label:string;url:string};
/** Sprung zu einer Seite des Plugins oder zu einem Eintrag darin; ohne `page` auf derselben Seite. */
export type PluginTarget={page?:string;item?:string};
export type TimelineEntry={id:string;title:string;text?:string;date?:string;note?:string;tone?:Tone;status?:string;open?:PluginTarget;reply?:{label:string;action:string;placeholder?:string}};
export type PluginRow={id:string;cells:Record<string,string>;note?:string;tone?:Tone;status?:string;open?:PluginTarget};
export type PluginSection=
  |{type:"status";id:string;title:string;text?:string;links:SectionLink[];items:StatusItem[]}
  |{type:"form";id:string;title:string;text?:string;links:SectionLink[];fields:FormField[];submit:{label:string;action:string};collapsed:boolean}
  |{type:"rows";id:string;title:string;text?:string;links:SectionLink[];columns:{key:string;label:string}[];rows:PluginRow[];actions:{label:string;action:string;danger?:boolean}[];search:boolean}
  // Einträge untereinander, z. B. ein Verlauf oder offene Fragen; `reply` öffnet ein Antwortfeld (Wert `text`).
  |{type:"timeline";id:string;title:string;text?:string;links:SectionLink[];entries:TimelineEntry[]}
  // Längerer Text zum Lesen, z. B. eine Vorschau; mit monospace unverändert (Zeilen und Leerzeichen) in Festbreitenschrift.
  |{type:"text";id:string;title:string;text?:string;links:SectionLink[];body:string;monospace:boolean}
  // Baustein, den dieses Portal nicht kennt (neuerer Plugin-Vertrag): wird als Hinweis angezeigt, nicht als Fehler der ganzen Seite.
  |{type:"unsupported";id:string;title:string;links:SectionLink[]};
export type PluginPage={title:string;status:{label:string;tone:Tone}|null;sections:PluginSection[];counts:Record<string,number>};

const KEY=/^[A-Za-z][A-Za-z0-9_-]{0,39}$/,ACTION=/^[a-z][a-z0-9-]{0,39}$/;
// Höchstlänge je Feldwert: mehrzeilige Felder für längere Texte (z. B. Regeln, Vorlagen), sonst eine Zeile.
const maxValue=(f:FormField)=>f.type==="file"?(f.maxBytes??16384):f.type==="textarea"?4000:1000;
const tone=(v:unknown):Tone|undefined=>["ok","warn","error","neutral"].includes(v as string)?v as Tone:undefined;
const text=(v:unknown,max:number)=>v===undefined?undefined:str(v,max)??undefined;
const day=(v:unknown)=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().startsWith(v);
export function parsePluginTarget(v:unknown):PluginTarget|undefined{
  if(!isRecord(v))return undefined;
  const page=typeof v.page==="string"&&PAGE_KEY.test(v.page)?v.page:undefined,item=typeof v.item==="string"&&ITEM_ID.test(v.item)?v.item:undefined;
  return (v.page!==undefined&&!page)||(v.item!==undefined&&!item)||(!page&&!item)?undefined:{...(page?{page}:{}),...(item?{item}:{})};
}

function parseSection(s:unknown):PluginSection|null{
  if(!isRecord(s)||typeof s.id!=="string"||!KEY.test(s.id))return null;
  const title=str(s.title,120);if(!title)return null;
  // Links nur https, höchstens vier je Abschnitt; das Portal öffnet sie in einem neuen Tab ohne Verweis auf die Herkunft.
  if(s.links!==undefined&&(!Array.isArray(s.links)||s.links.length>4))return null;
  const links:SectionLink[]=[];
  for(const l of (s.links as unknown[])??[]){const label=isRecord(l)?str(l.label,60):null,url=isRecord(l)&&typeof l.url==="string"&&l.url.length<=500&&/^https:\/\/[^\s/?#]+[^\s]*$/.test(l.url)?l.url:null;if(!label||!url)return null;links.push({label,url});}
  const base={id:s.id,title,text:text(s.text,1200),links};
  if(s.type==="status"){
    if(!Array.isArray(s.items)||s.items.length>30)return null;
    const items:StatusItem[]=[];
    for(const i of s.items){const label=isRecord(i)?str(i.label,80):null,value=isRecord(i)?str(i.value,500):null;if(!label||value===null)return null;items.push({label,value,tone:tone((i as Record<string,unknown>).tone),copy:(i as Record<string,unknown>).copy===true});}
    return {type:"status",...base,items};
  }
  if(s.type==="form"){
    if(!Array.isArray(s.fields)||!s.fields.length||s.fields.length>12||!isRecord(s.submit))return null;
    const fields:FormField[]=[];
    for(const f of s.fields){
      if(!isRecord(f)||typeof f.name!=="string"||!KEY.test(f.name))return null;
      // Unbekannter Feldtyp: optional → auslassen; Pflichtfeld → Formular als „neueres Portal nötig“ anzeigen.
      if(!["text","email","select","file","secret","textarea","date"].includes(f.type as string)){if(f.required===true)return {type:"unsupported",id:s.id,title,links};continue;}
      const label=str(f.label,80);if(!label)return null;
      let options:FormField["options"];
      if(f.type==="select"){if(!Array.isArray(f.options)||f.options.length>200)return null;options=[];for(const o of f.options){if(!isRecord(o)||!str(o.value,200)||!str(o.label,120))return null;options.push({value:o.value as string,label:o.label as string});}}
      const maxBytes=f.type==="file"?(Number.isSafeInteger(f.maxBytes)&&(f.maxBytes as number)>0&&(f.maxBytes as number)<=65536?f.maxBytes as number:16384):undefined;
      const def=f.type==="file"||f.type==="secret"?undefined:text(f.default,f.type==="textarea"?4000:1000);
      if(def!==undefined&&f.type==="select"&&!options?.some(o=>o.value===def))return null;
      if(def&&f.type==="date"&&!day(def))return null;
      fields.push({name:f.name,label,type:f.type as FieldType,placeholder:text(f.placeholder,120),help:text(f.help,400),required:f.required===true,options,accept:f.type==="file"?text(f.accept,60)??".json":undefined,maxBytes,default:def});
    }
    const sl=str(s.submit.label,40),sa=typeof s.submit.action==="string"&&ACTION.test(s.submit.action)?s.submit.action:null;
    if(!sl||!sa||new Set(fields.map(f=>f.name)).size!==fields.length)return null;
    return {type:"form",...base,fields,submit:{label:sl,action:sa},collapsed:s.collapsed===true};
  }
  if(s.type==="rows"){
    if(!Array.isArray(s.columns)||!s.columns.length||s.columns.length>8||!Array.isArray(s.rows)||s.rows.length>500||!Array.isArray(s.actions??[])||((s.actions as unknown[])??[]).length>4)return null;
    const columns:{key:string;label:string}[]=[];
    for(const c of s.columns){if(!isRecord(c)||typeof c.key!=="string"||!KEY.test(c.key)||!str(c.label,60))return null;columns.push({key:c.key,label:c.label as string});}
    const rows:PluginRow[]=[];
    for(const r of s.rows){
      if(!isRecord(r)||!str(r.id,80)||!isRecord(r.cells))return null;
      const cells:Record<string,string>={};for(const c of columns){const v=r.cells[c.key];cells[c.key]=typeof v==="string"?v.slice(0,300):typeof v==="number"?String(v):"";}
      const note=text(r.note,200),open=parsePluginTarget(r.open);
      rows.push({id:r.id as string,cells,tone:tone(r.tone),status:text(r.status,60),...(note?{note}:{}),...(open?{open}:{})});
    }
    const actions:{label:string;action:string;danger?:boolean}[]=[];
    for(const a of (s.actions as unknown[])??[]){if(!isRecord(a)||!str(a.label,30)||typeof a.action!=="string"||!ACTION.test(a.action))return null;actions.push({label:a.label as string,action:a.action,danger:a.danger===true});}
    return {type:"rows",...base,columns,rows,actions,search:s.search===true};
  }
  if(s.type==="timeline"){
    if(!Array.isArray(s.entries)||s.entries.length>200)return null;
    const entries:TimelineEntry[]=[];
    for(const e of s.entries){
      const id=isRecord(e)?str(e.id,80):null,head=isRecord(e)?str(e.title,300):null;if(!isRecord(e)||!id||!head)return null;
      let reply:TimelineEntry["reply"];
      if(e.reply!==undefined){const r=isRecord(e.reply)?e.reply:{},l=str(r.label,30);if(!l||typeof r.action!=="string"||!ACTION.test(r.action))return null;reply={label:l,action:r.action,placeholder:text(r.placeholder,120)};}
      entries.push({id,title:head,text:text(e.text,4000),date:text(e.date,40),note:text(e.note,300),tone:tone(e.tone),status:text(e.status,60),open:parsePluginTarget(e.open),reply});
    }
    return new Set(entries.map(e=>e.id)).size===entries.length?{type:"timeline",...base,entries}:null;
  }
  if(s.type==="text"){
    const body=str(s.body,8000);if(!body)return null;
    return {type:"text",...base,body,monospace:s.monospace===true};
  }
  return typeof s.type==="string"&&/^[a-z][a-z0-9-]{0,39}$/.test(s.type)?{type:"unsupported",id:s.id,title,links}:null;
}

/** Antwort von `describe` und von Aktionen (`page`). Ungültige Seiten werden nicht teilweise angezeigt. */
export function parsePluginPage(v:unknown):PluginPage|null{
  if(!isRecord(v))return null;
  const title=str(v.title,80);if(!title||!Array.isArray(v.sections)||v.sections.length>12)return null;
  const status=isRecord(v.status)&&str(v.status.label,60)&&tone(v.status.tone)?{label:v.status.label as string,tone:tone(v.status.tone)!}:null;
  const sections:PluginSection[]=[];
  for(const s of v.sections){const p=parseSection(s);if(!p)return null;sections.push(p);}
  // Zähler für die Reiter (z. B. offene Fragen), je Seitenschlüssel.
  const counts=Object.fromEntries(Object.entries(isRecord(v.counts)?v.counts:{}).filter((e):e is [string,number]=>PAGE_KEY.test(e[0])&&Number.isSafeInteger(e[1])&&(e[1] as number)>0).slice(0,6));
  return new Set(sections.map(s=>s.id)).size===sections.length?{title,status,sections,counts}:null;
}

/** Aktion an das Plugin: nur Aktionen, die die Seite selbst anbietet; Werte nur als Zeichenketten. */
export function parsePluginAction(v:unknown,page:PluginPage|null):{action:string;values?:Record<string,string>;rowId?:string}|null{
  if(!isRecord(v)||typeof v.action!=="string"||!ACTION.test(v.action))return null;
  if(v.action==="describe")return {action:"describe"};
  if(!page)return null;
  const form=page.sections.find(s=>s.type==="form"&&s.submit.action===v.action) as Extract<PluginSection,{type:"form"}>|undefined;
  if(form){
    if(!isRecord(v.values))return null;
    const values:Record<string,string>={};
    for(const f of form.fields){
      const x=v.values[f.name];
      if(x===undefined||x===""){if(f.required)return null;continue;}
      if(typeof x!=="string"||x.length>maxValue(f))return null;
      if(f.type==="select"&&!f.options?.some(o=>o.value===x))return null;
      if(f.type==="date"&&!day(x))return null;
      values[f.name]=x;
    }
    return {action:v.action,values};
  }
  const rows=page.sections.find(s=>s.type==="rows"&&s.actions.some(a=>a.action===v.action)) as Extract<PluginSection,{type:"rows"}>|undefined;
  if(rows&&typeof v.rowId==="string"&&rows.rows.some(r=>r.id===v.rowId))return {action:v.action,rowId:v.rowId};
  // Antwort im Verlauf: nur auf Einträge, die gerade ein Antwortfeld mit dieser Aktion anbieten.
  if(typeof v.rowId==="string"&&page.sections.some(s=>s.type==="timeline"&&s.entries.some(e=>e.id===v.rowId&&e.reply?.action===v.action))){
    const answer=isRecord(v.values)&&typeof v.values.text==="string"?v.values.text.trim():"";
    return answer&&answer.length<=4000?{action:v.action,rowId:v.rowId,values:{text:answer}}:null;
  }
  return null;
}
