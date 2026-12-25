import {validModelId,type Personnel,type ProfileField,type Category} from "@/lib/personnel-preview";
import {normalizeDna,validPhone} from "@/lib/agent-dna";
import {identityColors,validSymbol} from "@/lib/agent-identity";
import {validTeamId} from "@/lib/team-access-policy";
import {validAutonomy} from "@/lib/autonomy";
import {providerForModel,providerLabel} from "@/lib/model-settings";
export const editableFields=["jobTitle","summary","image","color","symbol","phone","contactPerson","language","timezone","mission"] as const satisfies readonly ProfileField[];
export type EditableField=typeof editableFields[number];
export type EditableMail={email:string;signature:string};
export type PersonnelEditable={profile:Record<EditableField,string>;dna:Personnel["dna"];responsibility:string;behavior:string;mail?:EditableMail;modelId?:string|null;autonomy?:number|null;contactPersonId?:string|null;reachability?:"internal"|"public"};
export const validContactPersonId=(v:unknown):v is string=>typeof v==="string"&&/^portal:[a-f0-9]{40}$/.test(v);
export type PersonnelHistory={version:string;revision:string;editable:PersonnelEditable;recordedAt:string;changedBy:string;status:"observed"|"published"};
export const capabilityKeys=["Tools","Skills","Stakeholder","Experts"] as const;
export type CapabilityGroup=typeof capabilityKeys[number];
export type CapabilityGroups=Record<CapabilityGroup,string[]>;
export type CapabilityDescriptions=Partial<Record<CapabilityGroup,Record<string,string>>>;
/** Mögliche Gate-Wirkungen je Werkzeug; null = ohne Stufenprüfung. */
export type CapabilityEffects=Record<string,("read"|"internal"|"external")[]|null>;
export type CapabilityPolicy={version:1;groups:CapabilityGroups};
type LiveCapabilitiesBase={version:1;memberId:number;workflowVersion:string;capabilities:Category[];integratedTools:Personnel["integratedTools"];editable:false;stakeholderLabels?:Record<string,string>;descriptions?:CapabilityDescriptions};
export type LiveCapabilities=LiveCapabilitiesBase&({policyEditable:true;personnelVersion:string;catalog:CapabilityGroups;policy:CapabilityPolicy;effects?:CapabilityEffects}|{policyEditable:false;catalogError?:string});
/** Only expose display names for stakeholder identities already visible in this response. */
export function stakeholderDisplayLabels(live:LiveCapabilities,stakeholders:readonly {toolName:string;name:string}[]):Record<string,string>{
 const visible=new Set(live.policyEditable?[...live.catalog.Stakeholder,...live.policy.groups.Stakeholder]:live.capabilities.filter(c=>c.name==="Stakeholder").flatMap(c=>[...c.selected,...c.excluded]));
 return Object.fromEntries(stakeholders.filter(s=>visible.has(s.toolName)).map(s=>[s.toolName,s.name]));
}
export function capabilityDisplayLabel(name:string,group:string,labels?:Record<string,string>):string{
 return group==="Stakeholder"&&labels&&Object.hasOwn(labels,name)?labels[name]:name.replaceAll("_"," ");
}
export function capabilityMatchesQuery(name:string,group:string,query:string,labels?:Record<string,string>):boolean{
 const fold=(s:string)=>s.normalize("NFC").toLocaleLowerCase("de");
 return fold(capabilityDisplayLabel(name,group,labels)).includes(fold(query.trim()))||fold(name.replaceAll("_"," ")).includes(fold(query.trim()));
}
const protectedMcpTools=new Set(["Agent_History_Search","Internal_Message_Send"]);
/** Fest im Agenten verbundene Werkzeuge in Alltagssprache; auch Namen älterer n8n-Stände. */
const emailAbility="E-Mails schreiben und beantworten (wenn E-Mail eingerichtet ist)";
const basicAbility=new Map([["Agent_History_Search","Eigene Gesprächshistorie durchsuchen"],["Internal_Message_Send","Andere KI-Mitarbeiter anschreiben"],["Email_Send",emailAbility],["Send_email",emailAbility],["Company_Brain_Ask","Firmenwissen nachschlagen"],["Company_Brain_Knowledge_Push","Firmenwissen speichern"]]);
export function basicAbilities(tools:readonly {name:string}[]):string{
 return [...new Set(tools.map(t=>basicAbility.get(t.name.replaceAll(" ","_"))??t.name.replaceAll("_"," ")))].join(" · ");
}
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const exact=(x:unknown,keys:readonly string[]):x is Record<string,unknown>=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const limits:Record<EditableField,number>={jobTitle:120,summary:1000,image:1400000,color:40,symbol:16,phone:16,contactPerson:120,language:50,timezone:80,mission:1000};
export function validEditableMail(value:unknown):value is EditableMail{
 return exact(value,["email","signature"])&&typeof value.email==="string"&&value.email.length<=254&&value.email===value.email.trim().toLowerCase()&&(!value.email||/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(value.email))&&typeof value.signature==="string"&&value.signature.length<=2000&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value.signature);
}
export function normalizeEditable(x:unknown):PersonnelEditable {
  if(!object(x)||!exact(x,["profile","dna","responsibility","behavior",...(Object.hasOwn(x,"mail")?["mail"]:[]),...(Object.hasOwn(x,"modelId")?["modelId"]:[]),...(Object.hasOwn(x,"autonomy")?["autonomy"]:[]),...(Object.hasOwn(x,"contactPersonId")?["contactPersonId"]:[]),...(Object.hasOwn(x,"reachability")?["reachability"]:[])])||(Object.hasOwn(x,"reachability")&&!["internal","public"].includes(x.reachability as string))||(Object.hasOwn(x,"autonomy")&&x.autonomy!==null&&!validAutonomy(x.autonomy))||(Object.hasOwn(x,"contactPersonId")&&x.contactPersonId!==null&&!validContactPersonId(x.contactPersonId))||(Object.hasOwn(x,"mail")&&!validEditableMail(x.mail))||(Object.hasOwn(x,"modelId")&&x.modelId!==null&&!validModelId(x.modelId))||!exact(x.profile,editableFields))throw Error("Ungültige Personalaktenfelder.");
  const profile=x.profile;
  if(!editableFields.every(k=>typeof profile[k]==="string"&&String(profile[k]).length<=limits[k])||typeof x.responsibility!=="string"||x.responsibility.length>20000||typeof x.behavior!=="string"||x.behavior.length>20000||!validPhone(profile.phone))throw Error("Ungültige Personalaktenwerte.");
  const dna=normalizeDna(x.dna);
  return {profile:Object.fromEntries(editableFields.map(k=>[k,profile[k]])) as PersonnelEditable["profile"],dna,responsibility:x.responsibility,behavior:x.behavior,...(validEditableMail(x.mail)?{mail:{email:x.mail.email,signature:x.mail.signature}}:{}),...(x.modelId===null||validModelId(x.modelId)?{modelId:x.modelId}:{}),...(x.autonomy===null||validAutonomy(x.autonomy)?{autonomy:x.autonomy}:{}),...(x.contactPersonId===null||validContactPersonId(x.contactPersonId)?{contactPersonId:x.contactPersonId}:{}),...(x.reachability==="internal"||x.reachability==="public"?{reachability:x.reachability}:{})};
}
export function editablePersonnel(p:Personnel,includeMail=true,includeModel=true,includeAutonomy=true,includeContact=true,includeReach=true):PersonnelEditable{return normalizeEditable({profile:Object.fromEntries(editableFields.map(k=>[k,p.profile[k]])),dna:p.dna,responsibility:p.responsibility,behavior:p.behavior,...(includeMail&&p.mailConfiguration?{mail:{email:p.profile.email,signature:p.mailConfiguration.signature}}:{}),...(includeModel&&p.modelConfiguration?{modelId:p.modelConfiguration.selectedModelId}:{}),...(includeAutonomy&&p.autonomy!==undefined?{autonomy:p.autonomy}:{}),...(includeContact&&p.contactPersonId!==undefined?{contactPersonId:p.contactPersonId}:{}),...(includeReach&&p.reachability!==undefined?{reachability:p.reachability}:{})});}
export function applyEditable(p:Personnel,e:PersonnelEditable):Personnel{return {...p,profile:{...p.profile,...e.profile,...(p.mailConfiguration?.addressEditable&&e.mail?{email:e.mail.email}:{})},dna:e.dna,responsibility:e.responsibility,behavior:e.behavior,...(p.mailConfiguration&&e.mail?{mailConfiguration:{...p.mailConfiguration,signature:e.mail.signature}}:{}),...(p.modelConfiguration&&e.modelId!==undefined&&(e.modelId===null||p.modelConfiguration.allowedModelIds.includes(e.modelId))?{modelConfiguration:{...p.modelConfiguration,selectedModelId:e.modelId}}:{}),...(p.autonomy!==undefined&&e.autonomy!==undefined?{autonomy:e.autonomy}:{}),...(p.contactPersonId!==undefined&&e.contactPersonId!==undefined?{contactPersonId:e.contactPersonId}:{}),...(p.reachability!==undefined&&e.reachability!==undefined?{reachability:e.reachability}:{})};}
export function publicPersonnel(p:Personnel):Personnel{return {...p,promptSuffix:"",capabilities:[],integratedTools:[]};}
export function sameEditable(a:PersonnelEditable,b:PersonnelEditable){return JSON.stringify(normalizeEditable(a))===JSON.stringify(normalizeEditable(b));}
export function validMemberId(v:unknown):v is number{return typeof v==="number"&&Number.isSafeInteger(v)&&v>0&&v<=999999999;}
export function validPersonnelVersion(v:unknown):v is string{return typeof v==="string"&&/^\d{1,8}\.\d{1,8}$/.test(v);}
export function nextPersonnelVersion(v:string){if(!validPersonnelVersion(v))throw Error("Ungültige Version.");const [major,minor]=v.split(".").map(Number);if(minor>=99999999)throw Error("Versionsgrenze.");return major+"."+(minor+1);}
const str=(v:unknown,max=256):v is string=>typeof v==="string"&&v.length>0&&v.length<=max;
const strs=(v:unknown):v is string[]=>Array.isArray(v)&&v.length<=1000&&v.every(s=>str(s));
export function normalizeCapabilityGroups(x:unknown):CapabilityGroups{
 if(!exact(x,capabilityKeys))throw Error("Ungültige Fähigkeitskategorien.");
 const groups=Object.fromEntries(capabilityKeys.map(k=>{
  const names=x[k];
  if(!Array.isArray(names)||names.length>1000||!names.every(t=>typeof t==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(t)&&t!=="Capability_Status"&&(k!=="Tools"||!protectedMcpTools.has(t)))||new Set(names).size!==names.length)throw Error("Ungültige Fähigkeitenfreigaben.");
  return [k,names.slice().sort()];
 })) as CapabilityGroups;
 return groups;
}
export function normalizeCapabilityPolicy(x:unknown):CapabilityPolicy{
 if(!exact(x,["version","groups"])||x.version!==1)throw Error("Ungültige Fähigkeitenkonfiguration.");
 return {version:1,groups:normalizeCapabilityGroups(x.groups)};
}
// Fähigkeitenbestätigung: abgeleitete Zählung und Version ändern sich erwartungsgemäß; alle übrigen Felder müssen unverändert bleiben.
export function sameUnchangedPersonnel(current:Personnel,next:Personnel){const strip=({capabilityCounts:_c,version:_v,...rest}:Personnel)=>rest;return JSON.stringify(strip(next))===JSON.stringify(strip(current));}
export function sameCapabilityPolicy(a:CapabilityPolicy,b:CapabilityPolicy){return JSON.stringify(normalizeCapabilityPolicy(a))===JSON.stringify(normalizeCapabilityPolicy(b));}
export function capabilityPolicyWithinCatalog(p:CapabilityPolicy,catalog:CapabilityGroups){return capabilityKeys.every(k=>p.groups[k].every(t=>catalog[k].includes(t)));}
export function capabilityDiff(a:CapabilityPolicy,b:CapabilityPolicy){
 return capabilityKeys.flatMap(group=>[
  ...b.groups[group].filter(name=>!a.groups[group].includes(name)).map(name=>({group,name,kind:"add" as const})),
  ...a.groups[group].filter(name=>!b.groups[group].includes(name)).map(name=>({group,name,kind:"remove" as const})),
 ]);
}
/** Project only descriptions for identities in the corresponding visible category. */
/** Kurzbeschreibung für Menschen: erster Absatz der Werkzeugbeschreibung, ohne Absatz der erste Satz. Der Rest steuert nur den Agenten. */
export function capabilitySummary(text:string):string{
 const first=text.trim().split(/\n\s*\n/)[0].trim();
 if(first!==text.trim())return first;
 const sentence=first.match(/^[\s\S]*?[.!?](?=\s+[A-ZÄÖÜ„"]|$)/)?.[0];
 return (sentence??first).trim();
}
export function visibleCapabilityDescriptions(value:unknown,groups:Partial<CapabilityGroups>):CapabilityDescriptions{
 if(!object(value))return {};
 return Object.fromEntries(capabilityKeys.flatMap(k=>{
  const entries=value[k],names=groups[k];if(!object(entries)||!names)return [];
  const visible=Object.fromEntries(names.flatMap(name=>{
   const d=Object.hasOwn(entries,name)?entries[name]:null;
   return typeof d==="string"&&d.trim()&&d.length<=4000?[[name,capabilitySummary(d)]]:[];
  }));
  return Object.keys(visible).length?[[k,visible]]:[];
 }));
}
/** Nur Werkzeuge aus dem Katalog und nur bekannte Wirkungen; alles Unklare entfällt (kein Chip). */
export function capabilityEffects(value:unknown,tools:readonly string[]):CapabilityEffects{
 if(!object(value))return {};
 const known=["read","internal","external"] as const;
 return Object.fromEntries(tools.flatMap((t):[string,CapabilityEffects[string]][]=>{
  if(!Object.hasOwn(value,t))return [];
  const e=value[t];if(e===null)return [[t,null]];
  if(!Array.isArray(e)||!e.length||e.length>3||new Set(e).size!==e.length||!e.every(x=>(known as readonly unknown[]).includes(x)))return [];
  return [[t,known.filter(x=>e.includes(x))]];
 }));
}
export function parseLiveCapabilities(v:unknown,id:number):LiveCapabilities{
 if(!object(v)||v.version!==1||v.memberId!==id||!str(v.workflowVersion)||v.editable!==false||!Array.isArray(v.capabilities)||v.capabilities.length>100||!Array.isArray(v.integratedTools)||v.integratedTools.length>1000)throw Error("Ungültige Live-Fähigkeiten.");
 const capabilities=v.capabilities.map(c=>{if(!object(c)||!str(c.id)||!str(c.name)||!["all","except","selected"].includes(String(c.mode))||!strs(c.selected)||!strs(c.excluded))throw Error("Ungültige MCP-Konfiguration.");return {id:c.id,name:c.name,mode:String(c.mode),selected:c.selected,excluded:c.excluded,catalogStatus:"live-config"};});
 const integratedTools=v.integratedTools.map(t=>{if(!object(t)||!str(t.id)||!str(t.name))throw Error("Ungültiges integriertes Tool.");return {id:t.id,name:t.name};});
 const base:LiveCapabilitiesBase={version:1,memberId:id,workflowVersion:v.workflowVersion,capabilities,integratedTools,editable:false};
 if(v.policyEditable===true){
  if(!validPersonnelVersion(v.personnelVersion)||capabilities.length!==4||new Set(capabilities.map(c=>c.id)).size!==4||new Set(capabilities.map(c=>c.name)).size!==4||!capabilityKeys.every(k=>capabilities.some(c=>c.name===k&&c.mode==="selected"&&c.excluded.length===0)))throw Error("Dynamische Fähigkeiten nicht eindeutig bestätigt.");
  const policy=normalizeCapabilityPolicy({version:1,groups:Object.fromEntries(capabilities.map(c=>[c.name,c.selected]))});
  const catalog=normalizeCapabilityGroups(v.catalog),descriptions=visibleCapabilityDescriptions(v.descriptions,catalog),effects=capabilityEffects(v.effects,catalog.Tools);
  return {...base,policyEditable:true,personnelVersion:v.personnelVersion,catalog,policy,...(Object.keys(descriptions).length?{descriptions}:{}),...(Object.keys(effects).length?{effects}:{})};
 }
 if(v.policyEditable!==undefined&&v.policyEditable!==false)throw Error("Ungültige Fähigkeiten-Schreibfreigabe.");
 const descriptions=visibleCapabilityDescriptions(v.descriptions,Object.fromEntries(capabilities.map(c=>[c.name,[...c.selected,...c.excluded]])));
 return {...base,policyEditable:false,...(Object.keys(descriptions).length?{descriptions}:{}),...(typeof v.catalogError==="string"?{catalogError:v.catalogError.slice(0,250)}:{})};
}

/** Transitional public identity for agents executing on the shared runtime. */
export function isRuntimeAgentId(id:unknown):id is string{return typeof id==="string"&&/^runtime-[1-9][0-9]{0,8}$/.test(id);}
const runtimeCreateKeys=["name","jobTitle","summary","responsibility","behavior"] as const;
const runtimeCreateExtras=["mission","symbol","color","dna","capabilities","teamIds"] as const;
/** Pflichtangaben; die Erweiterung (KI-gestützte Einstellung) wird nur vollständig übertragen. */
export type RuntimeAgentCreate=Record<typeof runtimeCreateKeys[number],string>&Partial<{mission:string;symbol:string;color:string;dna:Personnel["dna"];capabilities:CapabilityGroups;teamIds:string[]}>;
export function normalizeRuntimeAgentCreate(value:unknown):RuntimeAgentCreate{
 const extended=exact(value,[...runtimeCreateKeys,...runtimeCreateExtras]);
 if(!(extended||exact(value,runtimeCreateKeys))||!runtimeCreateKeys.every(k=>typeof value[k]==="string"))throw Error("Ungültige Angaben.");
 const v=Object.fromEntries(runtimeCreateKeys.map(k=>[k,String(value[k]).trim()])) as unknown as RuntimeAgentCreate;
 const single=(s:string)=>!/[\u0000-\u001f\u007f<>]/.test(s);
 const multi=(s:string)=>!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s);
 if(!v.name||v.name.length>100||!single(v.name)||!v.jobTitle||v.jobTitle.length>120||!single(v.jobTitle)||v.summary.length>1000||!multi(v.summary)||!v.responsibility||v.responsibility.length>20000||!multi(v.responsibility)||!v.behavior||v.behavior.length>20000||!multi(v.behavior))throw Error("Name, Jobtitel, Verantwortung und Verhalten sind erforderlich. Bitte Feldlängen prüfen.");
 if(!extended)return v;
 const mission=typeof value.mission==="string"?value.mission.trim():null;
 if(mission===null||mission.length>1000||!multi(mission))throw Error("Mission: höchstens 1.000 Zeichen.");
 const symbol=typeof value.symbol==="string"?value.symbol.trim():"";
 if(!symbol||/[<>]/.test(symbol)||!validSymbol(symbol))throw Error("Bitte genau ein Symbol wählen.");
 if(typeof value.color!=="string"||!(identityColors as readonly string[]).includes(value.color))throw Error("Bitte eine Farbkennung wählen.");
 const teamIds=value.teamIds;
 if(!Array.isArray(teamIds)||teamIds.length>20||!teamIds.every(validTeamId)||new Set(teamIds).size!==teamIds.length)throw Error("Ungültige Teamauswahl.");
 return {...v,mission,symbol,color:value.color,dna:normalizeDna(value.dna),capabilities:normalizeCapabilityGroups(value.capabilities),teamIds:teamIds.slice()};
}
export function confirmedRuntimeAgent(p:Personnel,draft:RuntimeAgentCreate):boolean{
 const base=validMemberId(p.memberId)&&p.workflowId==="runtime-"+p.memberId&&p.version==="1.0"&&p.profile.employeeType==="AI"&&p.profile.name===draft.name&&p.profile.jobTitle===draft.jobTitle&&p.profile.summary===draft.summary&&p.responsibility===draft.responsibility&&p.behavior===draft.behavior&&p.profile.email===""&&p.profile.phone==="";
 if(!base)return false;
 if(draft.teamIds===undefined)return (p.teamIds??[]).length===0;
 const teams=(p.teamIds??[]).slice().sort().join(",");
 return p.profile.mission===draft.mission&&p.profile.symbol===draft.symbol&&p.profile.color===draft.color&&JSON.stringify(p.dna)===JSON.stringify(draft.dna??null)&&teams===draft.teamIds.slice().sort().join(",");
}

/** A dismissal must be explicitly advertised by the authoritative Workforce facade. */
export function personnelDismissalAvailability(enabled:unknown,ids:unknown,rows:readonly Personnel[]):{enabled:boolean;memberIds:number[]}{
 if(enabled!==true||!Array.isArray(ids)||ids.length>200||!ids.every(validMemberId)||new Set(ids).size!==ids.length||!ids.every(id=>rows.some(p=>p.memberId===id&&p.profile.employeeType==="AI"&&!!p.workflowId)))return {enabled:false,memberIds:[]};
 return {enabled:true,memberIds:ids.slice()};
}
/** `purge` löscht zusätzlich alle Daten endgültig; ohne bleibt die Personalakte im Archiv. */
export type PersonnelDismissal={action:"dismissRuntimeAgent";memberId:number;expectedVersion:string;purge?:true};
export function normalizePersonnelDismissal(value:unknown):PersonnelDismissal{
 if(!object(value)||!exact(value,["action","memberId","expectedVersion",...(Object.hasOwn(value,"purge")?["purge"]:[])])||(Object.hasOwn(value,"purge")&&typeof value.purge!=="boolean")||value.action!=="dismissRuntimeAgent"||!validMemberId(value.memberId)||!validPersonnelVersion(value.expectedVersion))throw Error("Ungültige Entlassungsanfrage.");
 return {action:"dismissRuntimeAgent",memberId:value.memberId,expectedVersion:value.expectedVersion,...(value.purge===true?{purge:true as const}:{})};
}
export function confirmedPersonnelDismissal(value:unknown,member:Personnel,purge=false):boolean{
 return exact(value,["version","ok","memberId","workflowId",...(purge?["purged"]:[])])&&(!purge||value.purged===true)&&value.version===1&&value.ok===true&&value.memberId===member.memberId&&value.workflowId===member.workflowId;
}

export type ReadOnlyModel={status:"static"|"dynamic"|"ambiguous"|"unavailable";provider:string|null;modelId:string|null};
/** Kopfzeilen-Chip der Personalakte: wirksames Sprachmodell, nur wenn es belegt ist (sonst kein Chip). */
export function headerModel(p:Pick<Personnel,"modelConfiguration">,custom:ReadOnlyModel|null|undefined):{label:string;title:string}|null{
 const m=p.modelConfiguration;
 if(m){const id=m.selectedModelId??m.defaultModelId;return id?{label:id,title:providerLabel(providerForModel(id))+" · "+(m.selectedModelId?"individuell gewählt":"Systemstandard")}:null;}
 if(custom?.status==="static"&&custom.modelId)return {label:custom.modelId,title:(custom.provider?custom.provider+" · ":"")+"im n8n-Workflow verwaltet"};
 if(custom?.status==="dynamic")return {label:"dynamisch",title:"Modell wird im n8n-Workflow dynamisch gewählt"};
 if(custom?.status==="ambiguous")return {label:"mehrere",title:"Der n8n-Workflow nutzt mehrere Modelle"};
 return null;
}
export function parseReadOnlyModel(value:unknown,memberId:number):ReadOnlyModel{
 if(!object(value)||value.version!==1||value.memberId!==memberId||!exact(value.model,["status","provider","modelId"]))throw Error("Ungültige Modellansicht.");
 const m=value.model;
 if(!["static","dynamic","ambiguous","unavailable"].includes(String(m.status))||!(m.provider===null||typeof m.provider==="string"&&/^[A-Za-z0-9 ._-]{1,60}$/.test(m.provider))||(m.status==="static"?typeof m.modelId!=="string"||!/^[A-Za-z0-9._:/-]{1,128}$/.test(m.modelId):m.modelId!==null))throw Error("Ungültige Modellansicht.");
 return {status:m.status as ReadOnlyModel["status"],provider:m.provider as string|null,modelId:m.modelId as string|null};
}
