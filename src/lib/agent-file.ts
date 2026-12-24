/** Export und Import eines KI-Mitarbeiters als Datei (Architektur › Export und Import).
 * Vertrag: `formatVersion` steigt nur bei einem Umbau; jede alte Version bleibt über `upgrades` dauerhaft lesbar.
 * Neue Angaben kommen als optionale Felder dazu. Der Leser füllt Fehlendes mit Standardwerten und meldet, was er nicht übernimmt. */
import {normalizeDna,validPhone,type AgentDna} from "@/lib/agent-dna";
import {displayColor,identityColors,validSymbol} from "@/lib/agent-identity";
import {DEFAULT_AUTONOMY,validAutonomy} from "@/lib/autonomy";
import {capabilityKeys,editablePersonnel,normalizeEditable,sameEditable,validEditableMail,type CapabilityGroup,type CapabilityGroups,type LiveCapabilities,type PersonnelEditable,type RuntimeAgentCreate} from "@/lib/personnel-management";
import {validModelId,type Personnel} from "@/lib/personnel-preview";

export const AGENT_FILE_FORMAT="ai-xforce-agent";
export const AGENT_FILE_VERSION=1;
export const MAX_AGENT_FILE_CHARS=3_000_000;
export type AgentFileAgent={
  name:string;jobTitle:string;summary:string;mission:string;responsibility:string;behavior:string;dna:AgentDna|null;
  symbol:string;color:string;image:string;language:string;timezone:string;
  autonomy:number|null;modelId:string|null;email:string;phone:string;signature:string;
  teams:string[];capabilities:CapabilityGroups;
};
export type AgentFile={format:typeof AGENT_FILE_FORMAT;formatVersion:number;exportedAt:string;personnelVersion:string;agent:AgentFileAgent};
export type ReadAgentFile={agent:AgentFileAgent;exportedAt:string;personnelVersion:string;notes:string[]};

type Json=Record<string,unknown>;
const object=(x:unknown):x is Json=>!!x&&typeof x==="object"&&!Array.isArray(x);
const DEFAULT_COLOR="#4a9bd9",DEFAULT_SYMBOL="🤖",DEFAULT_LANGUAGE="Deutsch",DEFAULT_TIMEZONE="Europe/Berlin";
const emptyGroups=():CapabilityGroups=>({Tools:[],Skills:[],Stakeholder:[],Experts:[]});

/** Hebt eine alte Formatversion um genau eine an: `upgrades[1]` macht aus Version 1 die Version 2. Einträge nie entfernen. */
const upgrades:Record<number,(file:Json)=>Json>={};
/** Umbenannte (neuer Name) und entfallene (null) Fähigkeiten, damit alte Exporte ihren Umfang behalten.
 * Gleichstand mit `migrateCatalogTools` in ops/n8n-install.mjs prüft tests/agent-file.test.mjs. Einträge nie entfernen. */
export const capabilityRenames:Partial<Record<CapabilityGroup,Record<string,string|null>>>={
  Tools:{Reminders:"Reminder_Manage",Email_Reply:null},
};

/** Freigaben für den Export. `incomplete` nennt Kategorien ohne feste Auswahl (Custom Agents mit „alle“ oder „alle außer“). */
export function exportCapabilities(live:LiveCapabilities):{groups:CapabilityGroups;incomplete:string[]}{
  if(live.policyEditable)return {groups:live.policy.groups,incomplete:[]};
  const groups=emptyGroups(),incomplete:string[]=[];
  for(const c of live.capabilities){
    const key=capabilityKeys.find(k=>k===c.name);
    if(key&&c.mode==="selected")groups[key]=[...new Set([...groups[key],...c.selected])].sort();
    else incomplete.push(c.name);
  }
  return {groups,incomplete};
}
export function buildAgentFile(p:Personnel,capabilities:CapabilityGroups,teamNames:Readonly<Record<string,string>>,now=new Date()):AgentFile{
  const f=p.profile;
  return {format:AGENT_FILE_FORMAT,formatVersion:AGENT_FILE_VERSION,exportedAt:now.toISOString(),personnelVersion:p.version,agent:{
    name:f.name,jobTitle:f.jobTitle,summary:f.summary,mission:f.mission,responsibility:p.responsibility,behavior:p.behavior,dna:p.dna,
    symbol:f.symbol,color:f.color,image:f.image,language:f.language,timezone:f.timezone,
    autonomy:p.autonomy??null,modelId:p.modelConfiguration?.selectedModelId??null,email:f.email,phone:f.phone,signature:p.mailConfiguration?.signature??"",
    teams:(p.teamIds??[]).flatMap(id=>Object.hasOwn(teamNames,id)?[teamNames[id]]:[]),capabilities,
  }};
}
export function agentFileName(name:string):string{
  const slug=name.toLowerCase().replaceAll("ä","ae").replaceAll("ö","oe").replaceAll("ü","ue").replaceAll("ß","ss").normalize("NFKD").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,60);
  return (slug||"ki-mitarbeiter")+".xforce-agent.json";
}

const agentKeys=["name","jobTitle","summary","mission","responsibility","behavior","dna","symbol","color","image","language","timezone","autonomy","modelId","email","phone","signature","teams","capabilities"];
const validTimezone=(v:string)=>{try{new Intl.DateTimeFormat("de-DE",{timeZone:v});return true;}catch{return false;}};

/** Liest eine Exportdatei jeder bisherigen Version. Wirft nur, wenn daraus kein KI-Mitarbeiter entstehen kann. */
export function readAgentFile(raw:string):ReadAgentFile{
  if(raw.length>MAX_AGENT_FILE_CHARS)throw Error("Die Datei ist zu groß für den Export eines KI-Mitarbeiters.");
  let file:unknown;try{file=JSON.parse(raw.replace(/^\uFEFF/,""));}catch{throw Error("Die Datei ist kein gültiger AI-XForce-Export.");}
  if(!object(file)||file.format!==AGENT_FILE_FORMAT||!Number.isInteger(file.formatVersion)||(file.formatVersion as number)<1)throw Error("Die Datei ist kein gültiger AI-XForce-Export.");
  if((file.formatVersion as number)>AGENT_FILE_VERSION)throw Error("Die Datei stammt aus einer neueren AI-XForce. Bitte zuerst dieses System aktualisieren.");
  for(let v=file.formatVersion as number;v<AGENT_FILE_VERSION;v++)file=upgrades[v](file as Json);
  const a=(file as Json).agent;
  if(!object(a))throw Error("Die Datei enthält keine Personalakte.");
  const notes:string[]=[];
  const clean=(v:string,multi:boolean)=>(multi?v.replace(/\r\n?/g,"\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,""):v.replace(/[\u0000-\u001f\u007f]/g," ").replace(/[<>]/g,"")).trim();
  const required=(key:string,label:string,max:number,multi=true)=>{
    const v=typeof a[key]==="string"?clean(a[key] as string,multi):"";
    if(!v)throw Error(label+" fehlt in der Datei.");
    if(v.length>max)throw Error(label+" ist länger als erlaubt ("+max.toLocaleString("de-DE")+" Zeichen).");
    return v;
  };
  const optional=(key:string,label:string,max:number,multi=true)=>{
    const v=typeof a[key]==="string"?clean(a[key] as string,multi):"";
    if(v.length<=max)return v;
    notes.push(label+" ist zu lang und wird nicht übernommen.");return "";
  };
  const name=required("name","Name",100,false),jobTitle=required("jobTitle","Jobtitel",120,false),responsibility=required("responsibility","Rolle und Verantwortung",20000),behavior=required("behavior","Verhaltensregeln",20000);
  let dna:AgentDna|null=null;
  if(a.dna!==undefined&&a.dna!==null)try{dna=normalizeDna(a.dna);}catch{notes.push("Die Verhaltens-DNA ist nicht lesbar und wird nicht übernommen.");}
  const symbol=typeof a.symbol==="string"&&a.symbol&&validSymbol(a.symbol)&&!/[<>]/.test(a.symbol)?a.symbol:DEFAULT_SYMBOL;
  const known=typeof a.color==="string"?displayColor(a.color):null;
  const color=known&&(identityColors as readonly string[]).includes(known)?known:DEFAULT_COLOR;
  if(typeof a.color==="string"&&a.color&&color!==known)notes.push("Die Farbkennung gibt es hier nicht; es gilt die Standardfarbe.");
  let image="";
  if(typeof a.image==="string"&&a.image){
    if(a.image.length<=1_400_000&&/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(a.image))image=a.image;
    else notes.push("Das Profilbild liegt nicht in der Datei und wird nicht übernommen.");
  }
  const language=optional("language","Sprache",50,false)||DEFAULT_LANGUAGE;
  const zone=optional("timezone","Zeitzone",80,false),timezone=zone&&validTimezone(zone)?zone:DEFAULT_TIMEZONE;
  if(zone&&zone!==timezone)notes.push("Die Zeitzone ist unbekannt; es gilt "+DEFAULT_TIMEZONE+".");
  const mail=typeof a.email==="string"?a.email.trim().toLowerCase():"",email=validEditableMail({email:mail,signature:""})?mail:"";
  const phone=typeof a.phone==="string"&&validPhone(a.phone)?a.phone:"";
  const capabilities=emptyGroups(),stored=object(a.capabilities)?a.capabilities:{};
  for(const group of capabilityKeys){
    const names=stored[group];if(!Array.isArray(names))continue;
    const renames=capabilityRenames[group]??{};
    capabilities[group]=[...new Set(names.slice(0,1000).flatMap(n=>{
      if(typeof n!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(n))return [];
      const next=Object.hasOwn(renames,n)?renames[n]:n;return next===null?[]:[next];
    }))].sort();
  }
  const teams=Array.isArray(a.teams)?[...new Set(a.teams.filter((t):t is string=>typeof t==="string"&&!!t.trim()&&t.length<=200))].slice(0,20):[];
  const unknown=[...Object.keys(a).filter(k=>!agentKeys.includes(k)),...Object.keys(stored).filter(k=>!(capabilityKeys as readonly string[]).includes(k))];
  if(unknown.length)notes.push("Diese Version kennt "+(unknown.length===1?"eine Angabe":unknown.length+" Angaben")+" der Datei nicht: "+unknown.slice(0,5).map(k=>k.slice(0,40)).join(", ")+(unknown.length>5?" …":"")+".");
  const f=file as Json;
  return {notes,exportedAt:typeof f.exportedAt==="string"&&!Number.isNaN(Date.parse(f.exportedAt))?f.exportedAt:"",personnelVersion:typeof f.personnelVersion==="string"&&/^\d{1,8}\.\d{1,8}$/.test(f.personnelVersion)?f.personnelVersion:"",agent:{
    name,jobTitle,summary:optional("summary","Kurzbeschreibung",1000),mission:optional("mission","Mission",1000),responsibility,behavior,dna,symbol,color,image,language,timezone,
    autonomy:validAutonomy(a.autonomy)?a.autonomy:null,modelId:validModelId(a.modelId)?a.modelId:null,email,phone,signature:optional("signature","E-Mail-Signatur",2000),teams,capabilities}};
}

/** Abgleich mit dem Zielsystem: nur vorhandene Fähigkeiten, Teams (nach Namen) und Modelle. `catalog` null = nicht lesbar. */
export type ImportTarget={teams:readonly {id:string;name:string}[];catalog:CapabilityGroups|null;allowedModelIds:readonly string[]|null};
export type AgentImportPlan={capabilities:CapabilityGroups;missing:{group:CapabilityGroup;name:string}[];teamIds:string[];missingTeams:string[];modelMissing:boolean};
export function planAgentImport(agent:AgentFileAgent,target:ImportTarget):AgentImportPlan{
  const capabilities=emptyGroups(),missing:AgentImportPlan["missing"]=[];
  for(const group of capabilityKeys)for(const name of agent.capabilities[group])if(target.catalog?.[group].includes(name))capabilities[group].push(name);else missing.push({group,name});
  const fold=(s:string)=>s.trim().toLocaleLowerCase("de"),teamIds:string[]=[],missingTeams:string[]=[];
  for(const name of agent.teams){const t=target.teams.find(x=>fold(x.name)===fold(name));if(t)teamIds.push(t.id);else missingTeams.push(name);}
  return {capabilities,missing,teamIds:[...new Set(teamIds)],missingTeams,modelMissing:agent.modelId!==null&&target.allowedModelIds!==null&&!target.allowedModelIds.includes(agent.modelId)};
}
export function importCreateBody(agent:AgentFileAgent,plan:AgentImportPlan,name:string,teamIds:readonly string[]):RuntimeAgentCreate{
  return {name:name.trim(),jobTitle:agent.jobTitle,summary:agent.summary,responsibility:agent.responsibility,behavior:agent.behavior,mission:agent.mission,symbol:agent.symbol,color:agent.color,dna:agent.dna,capabilities:plan.capabilities,teamIds:[...new Set(teamIds)]};
}
/** Höhere Stufen als der Standard gelten nur auf ausdrückliche Wahl. */
export const raisedAutonomy=(agent:AgentFileAgent)=>agent.autonomy!==null&&agent.autonomy>DEFAULT_AUTONOMY;
/** Angaben, die der Anlage-Vertrag nicht kennt: eine einzige Veröffentlichung direkt nach der Anlage; null = nichts zu tun. */
export function importFollowUp(created:Personnel,agent:AgentFileAgent,acceptAutonomy:boolean):{expected:PersonnelEditable;changes:PersonnelEditable}|null{
  const expected=editablePersonnel(created);
  const changes=normalizeEditable({...expected,profile:{...expected.profile,image:agent.image,language:agent.language,timezone:agent.timezone},
    ...(expected.mail?{mail:{...expected.mail,signature:agent.signature}}:{}),
    ...(expected.modelId!==undefined&&agent.modelId&&created.modelConfiguration?.allowedModelIds.includes(agent.modelId)?{modelId:agent.modelId}:{}),
    ...(expected.autonomy!==undefined&&(!raisedAutonomy(agent)||acceptAutonomy)?{autonomy:agent.autonomy}:{})});
  return sameEditable(expected,changes)?null:{expected,changes};
}
