/** Vertrag mit der n8n-Fassade `plugins-api` und den Plugin-Webhooks `plugin/<id>` (nur Systemadministratoren).
 *  Das Portal speichert nichts davon; es zeigt nur, was n8n und das Plugin liefern. Unbekannte Felder werden verworfen. */
import type {EmailDraft} from "./email-draft";
export type PluginTier="official"|"community";
export type InstalledPlugin={pluginId:string;name:string;version:string;status:string;installedAt:string|null;installedBy:string;tools:string[];skills:string[];hasPage:boolean;menu:PluginMenu|null;profile:{label:string}|null;previousVersion:string|null};
export type CatalogPlugin={id:string;name:string;version:string;description:string;author:string;license:string;tier:PluginTier;supported:boolean;installedVersion:string|null;leftoverVersion:string|null;icon:string|null;tools:string[];skills:string[];packages:string[];access:{internet:string[];coreData:string[];notes:string[]};sha256:string};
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
const PACKAGE=/^(@[a-z0-9][a-z0-9._-]{0,60}\/)?n8n-nodes-[a-z0-9][a-z0-9._-]{0,80}$/;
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

/** Reiter im Profil (Plugin-Vertrag 10): jeder Benutzer sieht dort nur seine eigene Seite. */
export function parsePluginProfile(v:unknown):{label:string}|null{
  const label=isRecord(v)?str(v.label,30)?.trim():null;return label?{label}:null;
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
    out.push({pluginId:p.pluginId,name,version,status:str(p.status,30)||"ready",installedAt,installedBy:str(p.installedBy,120)??"",tools,skills,hasPage:isRecord(p.api),menu:isRecord(p.api)?parsePluginMenu(p.menu):null,profile:isRecord(p.api)?parsePluginProfile(p.profile):null,previousVersion});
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
    // Zusatzpakete für n8n (Plugin-Vertrag 12); ein älterer Kern meldet keine.
    const packages=(Array.isArray(p.packages)?p.packages:[]).slice(0,5).flatMap(x=>isRecord(x)&&typeof x.name==="string"&&PACKAGE.test(x.name)&&typeof x.version==="string"&&VERSION.test(x.version)?[x.name+" "+x.version]:[]);
    const icon=typeof p.icon==="string"&&p.icon.length<=16000&&ICON.test(p.icon)?p.icon:null;
    out.push({id:p.id,name,version:p.version,description,author,license,tier:p.tier as PluginTier,supported:p.supported!==false,installedVersion,leftoverVersion,icon,tools,skills,packages,sha256:p.sha256,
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
/** Feste Symbole des Portals; Plugins nennen nur den Namen, nie eigene Grafik. */
export const pluginGlyphs=["users","bot","phone","mail","calendar","note","question","flag"] as const;
export type PluginGlyph=typeof pluginGlyphs[number];
export type StatusItem={label:string;value:string;tone?:Tone;copy?:boolean;icon?:PluginGlyph};
/** `checks`: mehrere Optionen ankreuzen; der Wert ist eine JSON-Liste der gewählten Werte, `max` begrenzt die Anzahl. */
export type FieldType="text"|"email"|"select"|"file"|"secret"|"textarea"|"date"|"checks";
export type FormField={name:string;label:string;type:FieldType;placeholder?:string;help?:string;required?:boolean;options?:{value:string;label:string}[];accept?:string;maxBytes?:number;default?:string;half?:boolean;max?:number};
export type SectionLink={label:string;url:string};
/** Sprung zu einer Seite des Plugins oder zu einem Eintrag darin; ohne `page` auf derselben Seite. */
export type PluginTarget={page?:string;item?:string};
export type TimelineEntry={id:string;title:string;text?:string;date?:string;note?:string;tone?:Tone;status?:string;icon?:PluginGlyph;open?:PluginTarget;reply?:{label:string;action:string;placeholder?:string};view?:PluginView};
/** Knopf, der etwas zum Lesen holt (z. B. die Original-E-Mail) und in einem Fenster zeigt; die Seite und offene Eingaben bleiben, wie sie sind. */
export type PluginView={label:string;action:string};
/** Inhalt dieses Fensters: immer reiner Text, nie HTML. Das Portal speichert ihn nicht. */
export type PluginDocument={title:string;items:{label:string;value:string}[];body:string;hint?:string};
/** Knopf, der ein Formular derselben Seite an Ort und Stelle öffnet (in einer Zeile oder in einem Textblock). */
export type FormButton={section:string;label:string};
/** `avatar`: Name, aus dem das Portal Kürzel und Farbe bildet; `progress`: Balken unter dem Status; `hints`: zweite Zeile je Spalte; `form`: Formular dieser Seite, das ein Knopf direkt in der Zeile öffnet; `values`: heutige Werte für das gemeinsame Formular `edit` der Liste. */
export type PluginRow={id:string;cells:Record<string,string>;note?:string;tone?:Tone;status?:string;open?:PluginTarget;avatar?:string;progress?:{value:number;max:number};hints?:Record<string,{text:string;tone?:Tone;icon?:PluginGlyph}>;form?:FormButton;values?:Record<string,string>};
/** Ein Formular für alle Zeilen einer Liste: Jede Zeile mit `values` bekommt den Knopf, das Portal sendet ihre `rowId` mit. */
export type RowEdit={label:string;fields:FormField[];submit:{label:string;action:string}};
export type PluginColumn={key:string;label:string;as?:"chip"|"avatar";tone?:Tone};
/** Seiten des Portals, auf die ein Abschnitt verweisen darf (feste Liste, nie freie Adressen). */
export const pluginPortalLinks={users:"/dashboard/users",teams:"/dashboard/teams"} as const;
/** `mail`: Entwurf, den der Benutzer ändert und in seinem Mailprogramm verschickt; das Portal versendet nichts und meldet dem Plugin nur `action` mit dem Betreff. `choices`: der Knopf fragt erst nach einer Auswahl.
 *  `copy`: Entwurf für ein anderes Programm; das Portal kopiert ihn, öffnet `url` und meldet dem Plugin den Text. `form`: mehrere Felder statt des einen `field`. */
export type AgendaAction={label:string;action:string;primary?:boolean;choices?:{value:string;label:string}[]};
export type AgendaItem={id:string;title:string;note?:string;reason?:string;tone?:Tone;text?:string;hint?:string;avatar?:string;open?:PluginTarget;
  mail?:EmailDraft&{action:string};field?:{label:string;default?:string;placeholder?:string;multiline?:boolean;submit:{label:string;action:string}};
  copy?:{label:string;body:string;url:string;button:string;action:string};form?:{fields:FormField[];submit:{label:string;action:string}};links?:SectionLink[];actions:AgendaAction[];handover?:AgendaHandover;task?:AgendaTask;view?:PluginView};
/** Vorlage für das Aufgabenfenster des Portals; angelegt wird erst dort. `note`: Feld im Formular des Eintrags, dessen Text mitgeht. */
export type AgendaHandover={label:string;action:string;title:string;description:string;outcome?:string;due?:string;note?:string};
/** Abgegebener Eintrag: Das Plugin kennt nur die Nummer der Aufgabe, Stand und Ergebnis liest das Portal mit den Rechten des Betrachters. */
export type AgendaTask={id:number;title:string;assignee:string;kind:TaskKind;action?:string};
export const taskKinds=["human","agent","team","workflow"] as const;
export type TaskKind=typeof taskKinds[number];
export type PluginSection=
  |{type:"status";id:string;title:string;text?:string;links:SectionLink[];items:StatusItem[];highlight?:boolean;avatar?:string}
  |{type:"form";id:string;title:string;text?:string;links:SectionLink[];fields:FormField[];submit:{label:string;action:string};collapsed:boolean;highlight?:boolean;primary?:boolean}
  |{type:"rows";id:string;title:string;text?:string;links:SectionLink[];columns:PluginColumn[];statusLabel?:string;rows:PluginRow[];actions:{label:string;action:string;danger?:boolean}[];search:boolean;edit?:RowEdit}
  // Einträge untereinander, z. B. ein Verlauf oder offene Fragen; `reply` öffnet ein Antwortfeld (Wert `text`).
  |{type:"timeline";id:string;title:string;text?:string;links:SectionLink[];entries:TimelineEntry[]}
  // Längerer Text zum Lesen, z. B. eine Vorschau; mit monospace unverändert (Zeilen und Leerzeichen) in Festbreitenschrift.
  |{type:"text";id:string;title:string;text?:string;links:SectionLink[];body:string;monospace:boolean;icon?:PluginGlyph;eyebrow?:string;hint?:string;portal?:{label:string;to:keyof typeof pluginPortalLinks};form?:FormButton}
  // Liste zum Abarbeiten: links die Einträge, rechts der gewählte (schmal: aufgeklappt) mit E-Mail-Entwurf, Eingabefeld und Knöpfen.
  |{type:"agenda";id:string;title:string;text?:string;links:SectionLink[];items:AgendaItem[]}
  // Baustein, den dieses Portal nicht kennt (neuerer Plugin-Vertrag): wird als Hinweis angezeigt, nicht als Fehler der ganzen Seite.
  |{type:"unsupported";id:string;title:string;links:SectionLink[]};
/** Kopf der Seite, alles freiwillig: `subtitle`, `eyebrow`, Kennzahlen, Links; in der Akte eines Eintrags `avatar` und die Stufenleiste `steps`. */
export type PluginPage={title:string;status:{label:string;tone:Tone}|null;sections:PluginSection[];counts:Record<string,number>;
  subtitle?:string;eyebrow?:string;avatar?:string;links?:SectionLink[];metrics?:{label:string;value:string;tone?:Tone;open?:PluginTarget}[];steps?:{labels:string[];current:number}};

const TASK_ID=/^[1-9]\d{0,8}$/,KEY=/^[A-Za-z][A-Za-z0-9_-]{0,39}$/,ACTION=/^[a-z][a-z0-9-]{0,39}$/;
// Höchstlänge je Feldwert: mehrzeilige Felder für längere Texte (z. B. Regeln, Vorlagen), sonst eine Zeile.
/** Liste eines Felds `checks`; null, wenn es keine Liste von Texten ist. */
export function checkedValues(v:string|undefined):string[]|null{try{const l=JSON.parse(v||"[]");return Array.isArray(l)&&l.every(x=>typeof x==="string")?l:null;}catch{return null;}}
/** Nur angebotene Werte, jeder einmal, in der Reihenfolge der Optionen. */
const checked=(v:unknown,options:{value:string}[])=>Array.isArray(v)?options.map(o=>o.value).filter(o=>v.includes(o)):[];
const maxValue=(f:FormField)=>f.type==="file"?(f.maxBytes??16384):f.type==="checks"?100000:f.type==="textarea"?4000:1000;
const tone=(v:unknown):Tone|undefined=>["ok","warn","error","neutral"].includes(v as string)?v as Tone:undefined;
const text=(v:unknown,max:number)=>v===undefined?undefined:str(v,max)??undefined;
const glyph=(v:unknown):PluginGlyph|undefined=>pluginGlyphs.includes(v as PluginGlyph)?v as PluginGlyph:undefined;
/** Nur gesetzte Werte übernehmen: Gestaltungsfelder sind freiwillig, ein unbekannter Wert ändert nur das Aussehen, nie die Gültigkeit der Seite. */
const some=<T extends object>(o:T):Partial<T>=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!==undefined&&v!==false&&v!=="")) as Partial<T>;
const day=(v:unknown)=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().startsWith(v);
export function parsePluginTarget(v:unknown):PluginTarget|undefined{
  if(!isRecord(v))return undefined;
  const page=typeof v.page==="string"&&PAGE_KEY.test(v.page)?v.page:undefined,item=typeof v.item==="string"&&ITEM_ID.test(v.item)?v.item:undefined;
  return (v.page!==undefined&&!page)||(v.item!==undefined&&!item)||(!page&&!item)?undefined:{...(page?{page}:{}),...(item?{item}:{})};
}

/** Links nur https; das Portal öffnet sie in einem neuen Tab ohne Verweis auf die Herkunft. */
function parseLinks(v:unknown,max:number):SectionLink[]|null{
  if(v===undefined)return [];
  if(!Array.isArray(v)||v.length>max)return null;
  const links:SectionLink[]=[];
  for(const l of v){const label=isRecord(l)?str(l.label,60):null,url=isRecord(l)&&typeof l.url==="string"&&l.url.length<=500&&/^https:\/\/[^\s/?#]+[^\s]*$/.test(l.url)?l.url:null;if(!label||!url)return null;links.push({label,url});}
  return links;
}
/** Ein Zusatz: Ist der Knopf unbrauchbar, fehlt nur er, nicht die Seite. */
function parseView(v:unknown):PluginView|undefined{
  const label=isRecord(v)?str(v.label,40):null;
  return isRecord(v)&&label&&typeof v.action==="string"&&ACTION.test(v.action)?{label,action:v.action}:undefined;
}
function formButton(v:unknown):FormButton|undefined{
  const label=isRecord(v)?str(v.label,30):null;
  return isRecord(v)&&label&&typeof v.section==="string"&&KEY.test(v.section)?{section:v.section,label}:undefined;
}
/** Heutige Werte einer Zeile für das gemeinsame Formular; Geheimnisse und Dateien nie, eine nicht mehr angebotene Auswahl bleibt leer. */
function rowValues(fields:FormField[],v:Record<string,unknown>):Record<string,string>{
  const out:Record<string,string>={};
  for(const f of fields){
    if(f.type==="file"||f.type==="secret"||v[f.name]===undefined)continue;
    const x=f.type==="checks"?JSON.stringify(checked(typeof v[f.name]==="string"?checkedValues(v[f.name] as string):v[f.name],f.options??[])):text(v[f.name],maxValue(f));
    if(x&&(f.type!=="select"||f.options?.some(o=>o.value===x))&&(f.type!=="date"||day(x)))out[f.name]=x;
  }
  return out;
}
function parseSection(s:unknown):PluginSection|null{
  if(!isRecord(s)||typeof s.id!=="string"||!KEY.test(s.id))return null;
  const title=str(s.title,120);if(!title)return null;
  const links=parseLinks(s.links,4);if(!links)return null;
  const base={id:s.id,title,text:text(s.text,1200),links};
  if(s.type==="status"){
    if(!Array.isArray(s.items)||s.items.length>30)return null;
    const items:StatusItem[]=[];
    for(const i of s.items){const label=isRecord(i)?str(i.label,80):null,value=isRecord(i)?str(i.value,500):null;if(!label||value===null)return null;items.push({label,value,tone:tone((i as Record<string,unknown>).tone),copy:(i as Record<string,unknown>).copy===true,...some({icon:glyph((i as Record<string,unknown>).icon)})});}
    return {type:"status",...base,items,...some({highlight:s.highlight===true,avatar:text(s.avatar,120)})};
  }
  if(s.type==="form"){
    if(!Array.isArray(s.fields)||!s.fields.length||s.fields.length>12||!isRecord(s.submit))return null;
    const fields:FormField[]=[];
    for(const f of s.fields){
      if(!isRecord(f)||typeof f.name!=="string"||!KEY.test(f.name))return null;
      // Unbekannter Feldtyp: optional → auslassen; Pflichtfeld → Formular als „neueres Portal nötig“ anzeigen.
      if(!["text","email","select","file","secret","textarea","date","checks"].includes(f.type as string)){if(f.required===true)return {type:"unsupported",id:s.id,title,links};continue;}
      const label=str(f.label,80);if(!label)return null;
      let options:FormField["options"];
      if(f.type==="select"||f.type==="checks"){if(!Array.isArray(f.options)||f.options.length>200)return null;options=[];for(const o of f.options){if(!isRecord(o)||!str(o.value,200)||!str(o.label,120))return null;options.push({value:o.value as string,label:o.label as string});}}
      const maxBytes=f.type==="file"?(Number.isSafeInteger(f.maxBytes)&&(f.maxBytes as number)>0&&(f.maxBytes as number)<=65536?f.maxBytes as number:16384):undefined;
      const def=f.type==="file"||f.type==="secret"?undefined:f.type==="checks"?JSON.stringify(checked(typeof f.default==="string"?checkedValues(f.default):f.default,options!)):text(f.default,f.type==="textarea"?4000:1000);
      if(def!==undefined&&f.type==="select"&&!options?.some(o=>o.value===def))return null;
      if(def&&f.type==="date"&&!day(def))return null;
      fields.push({name:f.name,label,type:f.type as FieldType,placeholder:text(f.placeholder,120),help:text(f.help,400),required:f.required===true,options,accept:f.type==="file"?text(f.accept,60)??".json":undefined,maxBytes,default:def,...some({half:f.half===true,max:f.type==="checks"&&Number.isSafeInteger(f.max)&&(f.max as number)>0?f.max as number:undefined})});
    }
    const sl=str(s.submit.label,40),sa=typeof s.submit.action==="string"&&ACTION.test(s.submit.action)?s.submit.action:null;
    if(!sl||!sa||new Set(fields.map(f=>f.name)).size!==fields.length)return null;
    return {type:"form",...base,fields,submit:{label:sl,action:sa},collapsed:s.collapsed===true,...some({highlight:s.highlight===true,primary:s.primary===true})};
  }
  if(s.type==="rows"){
    if(!Array.isArray(s.columns)||!s.columns.length||s.columns.length>8||!Array.isArray(s.rows)||s.rows.length>500||!Array.isArray(s.actions??[])||((s.actions as unknown[])??[]).length>4)return null;
    const columns:PluginColumn[]=[];
    for(const c of s.columns){if(!isRecord(c)||typeof c.key!=="string"||!KEY.test(c.key)||!str(c.label,60))return null;columns.push({key:c.key,label:c.label as string,...some({as:c.as==="chip"||c.as==="avatar"?c.as as "chip"|"avatar":undefined,tone:tone(c.tone)})});}
    // Gemeinsames Formular zum Bearbeiten: gleiche Regeln wie ein eigenes; ist es ungültig oder braucht es ein neueres Portal, fehlt nur der Knopf.
    const editLabel=isRecord(s.edit)?str(s.edit.label,30):null,editForm=isRecord(s.edit)&&editLabel?parseSection({type:"form",id:s.id,title,fields:s.edit.fields,submit:s.edit.submit}):null;
    const edit:RowEdit|undefined=editForm?.type==="form"&&editLabel?{label:editLabel,fields:editForm.fields,submit:editForm.submit}:undefined;
    const rows:PluginRow[]=[];
    for(const r of s.rows){
      if(!isRecord(r)||!str(r.id,80)||!isRecord(r.cells))return null;
      const cells:Record<string,string>={};for(const c of columns){const v=r.cells[c.key];cells[c.key]=typeof v==="string"?v.slice(0,300):typeof v==="number"?String(v):"";}
      const note=text(r.note,200),open=parsePluginTarget(r.open);
      const p=isRecord(r.progress)?r.progress:{},progress=Number.isSafeInteger(p.value)&&Number.isSafeInteger(p.max)&&(p.max as number)>=1&&(p.max as number)<=10&&(p.value as number)>=0&&(p.value as number)<=(p.max as number)?{value:p.value as number,max:p.max as number}:undefined;
      const hintsIn=isRecord(r.hints)?r.hints:{},hints:NonNullable<PluginRow["hints"]>={};
      for(const c of columns){const h=hintsIn[c.key],t=isRecord(h)?str(h.text,120):null;if(isRecord(h)&&t)hints[c.key]={text:t,...some({tone:tone(h.tone),icon:glyph(h.icon)})};}
      const form=formButton(r.form),values=edit&&isRecord(r.values)?rowValues(edit.fields,r.values):undefined;
      rows.push({id:r.id as string,cells,tone:tone(r.tone),status:text(r.status,60),...(note?{note}:{}),...(open?{open}:{}),...some({avatar:text(r.avatar,120),progress,hints:Object.keys(hints).length?hints:undefined,form,values})});
    }
    const actions:{label:string;action:string;danger?:boolean}[]=[];
    for(const a of (s.actions as unknown[])??[]){if(!isRecord(a)||!str(a.label,30)||typeof a.action!=="string"||!ACTION.test(a.action))return null;actions.push({label:a.label as string,action:a.action,danger:a.danger===true});}
    return {type:"rows",...base,columns,rows,actions,search:s.search===true,...some({statusLabel:text(s.statusLabel,30),edit})};
  }
  if(s.type==="timeline"){
    if(!Array.isArray(s.entries)||s.entries.length>200)return null;
    const entries:TimelineEntry[]=[];
    for(const e of s.entries){
      const id=isRecord(e)?str(e.id,80):null,head=isRecord(e)?str(e.title,300):null;if(!isRecord(e)||!id||!head)return null;
      let reply:TimelineEntry["reply"];
      if(e.reply!==undefined){const r=isRecord(e.reply)?e.reply:{},l=str(r.label,30);if(!l||typeof r.action!=="string"||!ACTION.test(r.action))return null;reply={label:l,action:r.action,placeholder:text(r.placeholder,120)};}
      entries.push({id,title:head,text:text(e.text,4000),date:text(e.date,40),note:text(e.note,300),tone:tone(e.tone),status:text(e.status,60),open:parsePluginTarget(e.open),reply,...some({icon:glyph(e.icon),view:parseView(e.view)})});
    }
    return new Set(entries.map(e=>e.id)).size===entries.length?{type:"timeline",...base,entries}:null;
  }
  if(s.type==="agenda"){
    if(!Array.isArray(s.items)||s.items.length>50)return null;
    const items:AgendaItem[]=[];
    for(const i of s.items){
      const id=isRecord(i)?str(i.id,80):null,head=isRecord(i)?str(i.title,120):null;if(!isRecord(i)||!id||!head)return null;
      let mail:AgendaItem["mail"],field:AgendaItem["field"];const actions:AgendaAction[]=[];
      if(i.mail!==undefined){
        // Eine unbrauchbare Adresse bleibt leer (im Mailprogramm ergänzen) und macht nicht die ganze Seite unbrauchbar.
        const m=isRecord(i.mail)?i.mail:{},subject=str(m.subject,300)?.replace(/[\x00-\x1f\x7f]+/g," ").trim(),body=str(m.body,4000);if(!subject||!body?.trim()||typeof m.action!=="string"||!ACTION.test(m.action))return null;
        mail={to:typeof m.to==="string"&&m.to.length<=254&&/^[^\s@,;:<>"()?&]+@[^\s@,;:<>"()?&]+\.[^\s@,;:<>"()?&]+$/.test(m.to)?m.to:"",subject,body,action:m.action};
      }
      if(i.field!==undefined){
        const f=isRecord(i.field)?i.field:{},sub=isRecord(f.submit)?f.submit:{},l=str(f.label,80),sl=str(sub.label,40);if(!l||!sl||typeof sub.action!=="string"||!ACTION.test(sub.action))return null;
        field={label:l,submit:{label:sl,action:sub.action},...some({default:text(f.default,4000),placeholder:text(f.placeholder,200),multiline:f.multiline===true})};
      }
      let copy:AgendaItem["copy"];
      if(i.copy!==undefined){
        const c=isRecord(i.copy)?i.copy:{},l=str(c.label,80),body=str(c.body,4000),button=str(c.button,40),to=parseLinks([{label:"x",url:c.url}],1);if(!l||!body?.trim()||!button||!to||typeof c.action!=="string"||!ACTION.test(c.action))return null;
        copy={label:l,body,url:to[0].url,button,action:c.action};
      }
      // Gleiche Regeln wie ein eigenes Formular; ist es ungültig oder braucht es ein neueres Portal, fehlt nur das Formular.
      const inner=isRecord(i.form)?parseSection({type:"form",id:s.id,title:head,fields:i.form.fields,submit:i.form.submit}):null,form=inner?.type==="form"?{fields:inner.fields,submit:inner.submit}:undefined;
      const itemLinks=parseLinks(i.links,2);if(!itemLinks)return null;
      // Abgeben ist ein Zusatz: Eine unbrauchbare Vorlage kostet nur den Knopf, nie die Seite.
      const h=isRecord(i.handover)?i.handover:{},hl=str(h.label,40),ht=str(h.title,150)?.replace(/[\x00-\x1f\x7f]+/g," ").trim(),hd=str(h.description,4000);
      const handover:AgendaHandover|undefined=hl&&ht&&hd?.trim()&&typeof h.action==="string"&&ACTION.test(h.action)?{label:hl,action:h.action,title:ht,description:hd,...some({outcome:text(h.outcome,2000),due:day(h.due)?h.due as string:undefined,note:typeof h.note==="string"&&KEY.test(h.note)?h.note:undefined})}:undefined;
      const k=isRecord(i.task)?i.task:{},kt=str(k.title,150),ka=str(k.assignee,120);
      const task:AgendaTask|undefined=TASK_ID.test(String(k.id))&&kt&&ka&&taskKinds.includes(k.kind as TaskKind)?{id:Number(k.id),title:kt,assignee:ka,kind:k.kind as TaskKind,...some({action:typeof k.action==="string"&&ACTION.test(k.action)?k.action:undefined})}:undefined;
      if(!Array.isArray(i.actions??[])||((i.actions as unknown[])??[]).length>3)return null;
      for(const a of (i.actions as unknown[])??[]){
        const l=isRecord(a)?str(a.label,40):null;if(!isRecord(a)||!l||typeof a.action!=="string"||!ACTION.test(a.action))return null;
        let choices:AgendaAction["choices"];
        if(a.choices!==undefined){if(!Array.isArray(a.choices)||!a.choices.length||a.choices.length>5)return null;choices=[];for(const c of a.choices){const v=isRecord(c)?str(c.value,40):null,cl=isRecord(c)?str(c.label,30):null;if(!v||!cl)return null;choices.push({value:v,label:cl});}}
        actions.push({label:l,action:a.action,...some({primary:a.primary===true,choices})});
      }
      items.push({id,title:head,actions,...some({note:text(i.note,200),reason:text(i.reason,120),tone:tone(i.tone),text:text(i.text,1500),hint:text(i.hint,400),avatar:text(i.avatar,120),open:parsePluginTarget(i.open),mail,field,copy,form,links:itemLinks.length?itemLinks:undefined,handover,task,view:parseView(i.view)})});
    }
    return new Set(items.map(i=>i.id)).size===items.length?{type:"agenda",...base,items}:null;
  }
  if(s.type==="text"){
    const body=str(s.body,8000);if(!body)return null;
    const to=isRecord(s.portal)&&typeof s.portal.to==="string"&&Object.hasOwn(pluginPortalLinks,s.portal.to)?s.portal.to as keyof typeof pluginPortalLinks:null,go=isRecord(s.portal)?str(s.portal.label,40):null;
    return {type:"text",...base,body,monospace:s.monospace===true,...some({icon:glyph(s.icon),eyebrow:text(s.eyebrow,40),hint:text(s.hint,300),portal:to&&go?{label:go,to}:undefined,form:formButton(s.form)})};
  }
  return typeof s.type==="string"&&/^[a-z][a-z0-9-]{0,39}$/.test(s.type)?{type:"unsupported",id:s.id,title,links}:null;
}

/** Alles auf der Seite, was einen Formularknopf tragen kann: Textblöcke und Zeilen. */
const formHolders=(sections:PluginSection[]):{form?:FormButton}[]=>sections.flatMap<{form?:FormButton}>(s=>s.type==="rows"?s.rows:s.type==="text"?[s]:[]);
/** Formulare, die ein Knopf in einer Zeile oder einem Textblock öffnet; sie stehen nicht noch einmal für sich auf der Seite. */
export const placedForms=(sections:PluginSection[])=>new Set(formHolders(sections).flatMap(h=>h.form?[h.form.section]:[]));

/** Antwort von `describe` und von Aktionen (`page`). Ungültige Seiten werden nicht teilweise angezeigt. */
export function parsePluginPage(v:unknown):PluginPage|null{
  if(!isRecord(v))return null;
  const title=str(v.title,80);if(!title||!Array.isArray(v.sections)||v.sections.length>12)return null;
  const status=isRecord(v.status)&&str(v.status.label,60)&&tone(v.status.tone)?{label:v.status.label as string,tone:tone(v.status.tone)!}:null;
  const sections:PluginSection[]=[];
  for(const s of v.sections){const p=parseSection(s);if(!p)return null;sections.push(p);}
  // Knopf ohne passendes Formular (oder dasselbe Formular an zwei Stellen): weglassen, das Formular steht dann für sich.
  const taken=new Set<string>();
  for(const h of formHolders(sections))if(h.form){const id=h.form.section;if(taken.has(id)||!sections.some(x=>x.type==="form"&&x.id===id))delete h.form;else taken.add(id);}
  // Zähler für die Reiter (z. B. offene Fragen), je Seitenschlüssel.
  const counts=Object.fromEntries(Object.entries(isRecord(v.counts)?v.counts:{}).filter((e):e is [string,number]=>PAGE_KEY.test(e[0])&&Number.isSafeInteger(e[1])&&(e[1] as number)>0).slice(0,6));
  const metrics=(Array.isArray(v.metrics)?v.metrics:[]).slice(0,4).flatMap(m=>{const l=isRecord(m)?str(m.label,30):null,x=isRecord(m)?typeof m.value==="number"?String(m.value):str(m.value,20):null;return isRecord(m)&&l&&x?[{label:l,value:x,...some({tone:tone(m.tone),open:parsePluginTarget(m.open)})}]:[];});
  const st=isRecord(v.steps)?v.steps:{},labels=Array.isArray(st.labels)&&st.labels.length>=2&&st.labels.length<=10&&st.labels.every(x=>str(x,30))?st.labels as string[]:null;
  const steps=labels&&Number.isSafeInteger(st.current)&&(st.current as number)>=0&&(st.current as number)<labels.length?{labels,current:st.current as number}:undefined;
  const links=parseLinks(v.links,2);
  const head=some({subtitle:text(v.subtitle,200),eyebrow:text(v.eyebrow,40),avatar:text(v.avatar,120),links:links?.length?links:undefined,metrics:metrics.length?metrics:undefined,steps});
  return new Set(sections.map(s=>s.id)).size===sections.length?{title,status,sections,counts,...head}:null;
}

/** Antwort auf eine Leseaktion; null, wenn sie nicht lesbar ist. */
export function parsePluginDocument(v:unknown):PluginDocument|null{
  if(!isRecord(v)||!Array.isArray(v.items??[])||((v.items as unknown[])??[]).length>12)return null;
  const title=str(v.title,300),body=str(v.body,100000);if(!title||body===null)return null;
  const items:PluginDocument["items"]=[];
  for(const i of (v.items as unknown[])??[]){const label=isRecord(i)?str(i.label,40):null,value=isRecord(i)?str(i.value,2000):null;if(!label||value===null)return null;items.push({label,value});}
  return {title,items,body,...some({hint:text(v.hint,300)})};
}

/** Eingaben eines Formulars prüfen: nur seine Felder, Pflicht, Länge und angebotene Auswahl; null, wenn etwas nicht passt. */
function formValues(fields:FormField[],v:unknown):Record<string,string>|null{
  if(!isRecord(v))return null;
  const values:Record<string,string>={};
  for(const f of fields){
    const x=v[f.name];
    if(x===undefined||x===""){if(f.required)return null;continue;}
    if(typeof x!=="string"||x.length>maxValue(f))return null;
    if(f.type==="select"&&!f.options?.some(o=>o.value===x))return null;
    if(f.type==="date"&&!day(x))return null;
    if(f.type==="checks"){const l=checkedValues(x),ok=checked(l,f.options??[]);if(!l||ok.length!==l.length||(f.required&&!ok.length)||ok.length>(f.max??Infinity))return null;values[f.name]=JSON.stringify(ok);continue;}
    values[f.name]=x;
  }
  return values;
}

/** Aktion an das Plugin: nur Aktionen, die die Seite selbst anbietet; Werte nur als Zeichenketten. Mit `task` ergänzt der Portalserver die Angaben zur Aufgabe selbst, mit `view` erwartet er etwas zum Lesen. */
export function parsePluginAction(v:unknown,page:PluginPage|null):{action:string;values?:Record<string,string>;rowId?:string;task?:number;view?:true}|null{
  if(!isRecord(v)||typeof v.action!=="string"||!ACTION.test(v.action))return null;
  if(v.action==="describe")return {action:"describe"};
  if(!page)return null;
  // Lesen: nur, was dieser Eintrag gerade zum Lesen anbietet; Werte aus dem Browser zählen dabei nicht.
  if(typeof v.rowId==="string"&&page.sections.some(s=>s.type==="agenda"?s.items.some(i=>i.id===v.rowId&&i.view?.action===v.action):s.type==="timeline"&&s.entries.some(e=>e.id===v.rowId&&e.view?.action===v.action)))return {action:v.action,rowId:v.rowId,view:true};
  // Zeile bearbeiten: nur Zeilen, die das gemeinsame Formular gerade anbieten.
  const edited=page.sections.flatMap(s=>s.type==="rows"&&s.edit&&s.edit.submit.action===v.action?[{fields:s.edit.fields,rows:s.rows}]:[])[0];
  if(edited&&typeof v.rowId==="string"){
    const values=edited.rows.some(r=>r.id===v.rowId&&r.values)?formValues(edited.fields,v.values):null;
    return values&&{action:v.action,rowId:v.rowId,values};
  }
  const form=page.sections.find(s=>s.type==="form"&&s.submit.action===v.action) as Extract<PluginSection,{type:"form"}>|undefined;
  if(form){
    const values=formValues(form.fields,v.values);
    return values&&{action:v.action,values};
  }
  const rows=page.sections.find(s=>s.type==="rows"&&s.actions.some(a=>a.action===v.action)) as Extract<PluginSection,{type:"rows"}>|undefined;
  if(rows&&typeof v.rowId==="string"&&rows.rows.some(r=>r.id===v.rowId))return {action:v.action,rowId:v.rowId};
  // Liste zum Abarbeiten: nur, was dieser Eintrag gerade anbietet.
  const item=typeof v.rowId==="string"?page.sections.flatMap(s=>s.type==="agenda"?s.items:[]).find(i=>i.id===v.rowId):undefined;
  if(item){
    const done={action:v.action,rowId:item.id},given=isRecord(v.values)?v.values:{},t=typeof given.text==="string"?given.text.trim():"";
    if(item.mail?.action===v.action)return t.length<=998?{...done,values:t?{text:t}:{}}:null;
    if(item.copy?.action===v.action)return t&&t.length<=4000?{...done,values:{text:t}}:null;
    if(item.form?.submit.action===v.action){const values=formValues(item.form.fields,v.values);return values&&{...done,values};}
    if(item.field?.submit.action===v.action)return t&&t.length<=4000?{...done,values:{text:t}}:null;
    if(item.handover?.action===v.action)return TASK_ID.test(String(given.task))?{...done,task:Number(given.task)}:null;
    if(item.task?.action===v.action)return {...done,task:item.task.id};
    const a=item.actions.find(x=>x.action===v.action);
    if(a)return !a.choices?done:a.choices.some(c=>c.value===given.choice)?{...done,values:{choice:given.choice as string}}:null;
  }
  // Antwort im Verlauf: nur auf Einträge, die gerade ein Antwortfeld mit dieser Aktion anbieten.
  if(typeof v.rowId==="string"&&page.sections.some(s=>s.type==="timeline"&&s.entries.some(e=>e.id===v.rowId&&e.reply?.action===v.action))){
    const answer=isRecord(v.values)&&typeof v.values.text==="string"?v.values.text.trim():"";
    return answer&&answer.length<=4000?{action:v.action,rowId:v.rowId,values:{text:answer}}:null;
  }
  return null;
}
