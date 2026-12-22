import {parseModelDescriptions,parseModelSettings,validModelId,type ModelSettings} from "./model-settings";
/** `modelId`: Sprachmodell der Persona (nur Experten und Stakeholder, nur wenn die Fassade `models` liefert). */
export type StakeholderDraft={name:string;description:string;systemPrompt:string;modelId?:string};
/** `plugin`: ID des Plugins, das den Eintrag mitbringt (nur lesbar, ändern nur über eine eigene Kopie); null bei eigenen Einträgen. */
export type Stakeholder=Omit<StakeholderDraft,"modelId">&{id:string;toolName:string;enabled:boolean;plugin:string|null;modelId:string|null};
export type StakeholderAction="create"|"update"|"delete"|"generate"|"test";
export type StakeholderCatalog={version:1;workflowVersion:string;activeVersion:string;active:true;writeEnabled:boolean;capabilities:Record<StakeholderAction,boolean>;stakeholders:Stakeholder[];/** Freigegebene Modelle; null bei Skills und älteren Fassaden (dann keine Modellauswahl). */models:ModelSettings|null};
export type StakeholderRequest={action:"generate";brief:string}|{action:"test";id:string;expectedVersion:string;prompt:string}|{action:"create";expectedVersion:string;draft:StakeholderDraft}|{action:"update";expectedVersion:string;id:string;draft:Omit<StakeholderDraft,"name">}|{action:"delete";expectedVersion:string;id:string};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const exact=(x:unknown,keys:readonly string[]):x is Record<string,unknown>=>obj(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const version=(x:unknown):x is string=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const id=(x:unknown):x is string=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const plain=(x:unknown,max:number):x is string=>typeof x==="string"&&x.trim().length>0&&x.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(x);
const actions=["create","update","delete","generate","test"] as const;
export function validStakeholderName(x:unknown):x is string{return typeof x==="string"&&/^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,59}$/u.test(x.trim())&&/^[A-Za-z0-9_-]{1,60}$/.test(x.trim().replace(/[^A-Za-z0-9_-]+/g,"_").replace(/^[-_]+|[-_]+$/g,""))&&x.trim().replace(/[^A-Za-z0-9_-]+/g,"_").toLowerCase()!=="capability_status";}
function draftFields(x:unknown,maxPrompt:number):x is {description:string;systemPrompt:string}{return obj(x)&&plain(x.description,4000)&&plain(x.systemPrompt,maxPrompt)&&!x.description.trim().startsWith("=")&&!x.systemPrompt.trim().startsWith("=");}
const withModel=(x:unknown,keys:string[])=>obj(x)&&Object.hasOwn(x,"modelId")?validModelId(x.modelId)&&exact(x,[...keys,"modelId"]):exact(x,keys);
const modelOf=(x:unknown)=>obj(x)&&typeof x.modelId==="string"?{modelId:x.modelId}:{};
export function normalizeStakeholderDraft(x:unknown,maxPrompt=40000):StakeholderDraft{
 if(!obj(x)||!withModel(x,["name","description","systemPrompt"])||!validStakeholderName(x.name)||!draftFields(x,maxPrompt))throw Error("Ungültiges Stakeholder-Profil.");
 return {name:String((x as Record<string,unknown>).name).trim(),description:x.description.trim(),systemPrompt:x.systemPrompt.trim(),...modelOf(x)};
}
export function normalizeStakeholderRequest(x:unknown,maxPrompt=40000):StakeholderRequest{
 if(!obj(x))throw Error("Ungültige Stakeholder-Anfrage.");
 if(x.action==="generate"&&exact(x,["action","brief"])&&plain(x.brief,8000)&&x.brief.trim().length>=10)return {action:"generate",brief:x.brief.trim()};
 if(!version(x.expectedVersion))throw Error("Ungültige Workflow-Version.");
 if(x.action==="create"&&exact(x,["action","expectedVersion","draft"]))return {action:"create",expectedVersion:x.expectedVersion as string,draft:normalizeStakeholderDraft(x.draft,maxPrompt)};
 if(!id(x.id))throw Error("Ungültige Stakeholder-ID.");
 if(x.action==="update"&&exact(x,["action","expectedVersion","id","draft"])&&withModel(x.draft,["description","systemPrompt"])&&draftFields(x.draft,maxPrompt))return {action:"update",expectedVersion:x.expectedVersion as string,id:x.id as string,draft:{description:x.draft.description.trim(),systemPrompt:x.draft.systemPrompt.trim(),...modelOf(x.draft)}};
 if(x.action==="delete"&&exact(x,["action","expectedVersion","id"]))return {action:"delete",expectedVersion:x.expectedVersion as string,id:x.id as string};
 if(x.action==="test"&&exact(x,["action","expectedVersion","id","prompt"])&&plain(x.prompt,16000))return {action:"test",expectedVersion:x.expectedVersion as string,id:x.id as string,prompt:x.prompt.trim()};
 throw Error("Ungültige Stakeholder-Anfrage.");
}
function parseStakeholder(x:unknown,maxPrompt:number):Stakeholder{
 if(!obj(x)||!id(x.id)||!plain(x.name,128)||typeof x.toolName!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(x.toolName)||typeof x.description!=="string"||x.description.length>4000||typeof x.systemPrompt!=="string"||x.systemPrompt.length>maxPrompt||typeof x.enabled!=="boolean"||(x.plugin!==undefined&&x.plugin!==null&&(typeof x.plugin!=="string"||!/^[a-z][a-z0-9-]{1,39}$/.test(x.plugin))))throw Error("Ungültiger Stakeholder-Katalog.");
 return {id:x.id,name:x.name,toolName:x.toolName,description:x.description,systemPrompt:x.systemPrompt,enabled:x.enabled,plugin:typeof x.plugin==="string"?x.plugin:null,modelId:validModelId(x.modelId)?x.modelId:null};
}
/** Ein ungültiger Modellkatalog blendet nur die Modellauswahl aus, nicht die Persona-Verwaltung. */
function parseModels(x:unknown):ModelSettings|null{
 if(!obj(x))return null;
 try{const s=parseModelSettings({defaultModelId:x.defaultModelId,allowedModelIds:x.allowedModelIds});return {...s,modelDescriptions:parseModelDescriptions(x.modelDescriptions??{},s.allowedModelIds)};}catch{return null;}
}
export function parseStakeholderCatalog(x:unknown,maxPrompt=40000):StakeholderCatalog{
 if(!obj(x)||x.version!==1||x.active!==true||!version(x.workflowVersion)||!version(x.activeVersion)||typeof x.writeEnabled!=="boolean"||!obj(x.capabilities)||!Array.isArray(x.stakeholders)||x.stakeholders.length>200)throw Error("Stakeholder-Fassade nicht eindeutig verfügbar.");
 const c=x.capabilities;
 if(!actions.every(a=>typeof c[a]==="boolean"))throw Error("Ungültige Stakeholder-Fähigkeiten.");
 const stakeholders=x.stakeholders.map(s=>parseStakeholder(s,maxPrompt));
 if(new Set(stakeholders.map(s=>s.id)).size!==stakeholders.length||new Set(stakeholders.map(s=>s.toolName)).size!==stakeholders.length)throw Error("Stakeholder-Katalog nicht eindeutig.");
 const writeEnabled=x.writeEnabled&&x.workflowVersion===x.activeVersion;
 return {version:1,workflowVersion:x.workflowVersion,activeVersion:x.activeVersion,active:true,writeEnabled,capabilities:{create:writeEnabled&&c.create===true,update:writeEnabled&&c.update===true,delete:writeEnabled&&c.delete===true,generate:c.generate===true,test:c.test===true&&x.workflowVersion===x.activeVersion},stakeholders,models:parseModels(x.models)};
}
/** n8n liefert Agent-Werkzeuge über MCP als JSON-Text `[{"output":"…"}]`; angezeigt wird nur der Antworttext. */
export function personaAnswer(raw:string):string{
 try{
  const data:unknown=JSON.parse(raw),items=Array.isArray(data)?data:[data];
  const texts=items.map(x=>obj(x)&&typeof x.output==="string"?x.output.trim():"");
  if(texts.length&&texts.every(Boolean))return texts.join("\n\n");
 }catch{/* Klartext, z. B. Skills */}
 return raw;
}
export function confirmStakeholderResult(x:unknown,request:StakeholderRequest,maxPrompt=40000){
 if(!obj(x)||x.version!==1||x.ok!==true)throw Error("Stakeholder-Antwort nicht eindeutig bestätigt.");
 if(request.action==="generate")return {version:1,ok:true,draft:normalizeStakeholderDraft(x.draft,maxPrompt)};
 if(request.action==="test"){if(x.id!==request.id||!plain(x.response,200000))throw Error("Testantwort nicht eindeutig bestätigt.");return {version:1,ok:true,id:request.id,response:personaAnswer(x.response)};}
 if(!version(x.workflowVersion)||x.activeVersion!==x.workflowVersion||typeof x.changed!=="boolean"||(request.action!=="update"&&!x.changed)||(!x.changed&&x.workflowVersion!==request.expectedVersion)||(x.changed&&x.workflowVersion===request.expectedVersion))throw Error("Workflow-Änderung nicht eindeutig bestätigt.");
 const stakeholder=parseStakeholder(x.stakeholder,maxPrompt);
 if((request.action==="create"||request.action==="update")&&request.draft.modelId!==undefined&&stakeholder.modelId!==request.draft.modelId)throw Error("Sprachmodell nicht eindeutig bestätigt.");
 if(request.action==="create"){if(stakeholder.name!==request.draft.name||stakeholder.description!==request.draft.description||stakeholder.systemPrompt!==request.draft.systemPrompt)throw Error("Anlage nicht eindeutig bestätigt.");}
 else if(stakeholder.id!==request.id||(request.action==="update"&&(stakeholder.description!==request.draft.description||stakeholder.systemPrompt!==request.draft.systemPrompt)))throw Error("Änderung nicht eindeutig bestätigt.");
 return {version:1,ok:true,changed:x.changed,workflowVersion:x.workflowVersion,activeVersion:x.activeVersion,stakeholder};
}
