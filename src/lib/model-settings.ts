export type ModelProvider="openai"|"google"|"anthropic";
const MODEL_PROVIDERS:readonly ModelProvider[]=["openai","google","anthropic"];
export type ModelSettings={defaultModelId:string;allowedModelIds:string[];modelDescriptions?:Record<string,string>};
export type ModelSettingsView=ModelSettings&{version:1|2;provider?:"openai";supportedProviders?:ModelProvider[];usedModelIds:string[];connectionRevision:string};
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const exact=(x:unknown,keys:string[]):x is Record<string,unknown>=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
export const validModelId=(x:unknown):x is string=>typeof x==="string"&&/^[A-Za-z0-9._-]{1,128}$/.test(x);
export const providerForModel=(id:string):ModelProvider=>id.startsWith("gemini-")?"google":id.startsWith("claude-")?"anthropic":"openai";
export const providerLabel=(provider:ModelProvider)=>provider==="google"?"Google Gemini":provider==="anthropic"?"Anthropic Claude":"OpenAI";
/** Modell-IDs je Anbieter: Gemini mit gemini-, Claude mit claude-, alles andere OpenAI. */
export const modelIdPrefixHint=(provider:ModelProvider)=>provider==="google"?"gemini-…":provider==="anthropic"?"claude-…":"gpt-…";
export const validModelDescription=(x:unknown):x is string=>typeof x==="string"&&x.length<=400&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(x);
function ids(x:unknown,max:number):x is string[]{return Array.isArray(x)&&x.length<=max&&x.every(validModelId)&&new Set(x).size===x.length;}
export function parseModelDescriptions(x:unknown,allowedModelIds:string[]):Record<string,string>{
 if(!object(x)||Object.keys(x).length>100||Object.entries(x).some(([id,d])=>!allowedModelIds.includes(id)||!validModelDescription(d)))throw Error("Ungültige Modellbeschreibungen.");
 return Object.fromEntries(allowedModelIds.filter(id=>Object.hasOwn(x,id)&&x[id]!=="").map(id=>[id,x[id] as string]));
}
export function descriptionForModel(descriptions:Record<string,string>|undefined,id:string):string{
 return descriptions&&Object.hasOwn(descriptions,id)?descriptions[id]:"";
}
export function parseModelSettings(x:unknown):ModelSettings{
 if(!object(x)||!exact(x,["defaultModelId","allowedModelIds",...(Object.hasOwn(x,"modelDescriptions")?["modelDescriptions"]:[])])||!validModelId(x.defaultModelId)||!ids(x.allowedModelIds,100)||!x.allowedModelIds.includes(x.defaultModelId))throw Error("Ungültige Modellkonfiguration.");
 return {defaultModelId:x.defaultModelId,allowedModelIds:x.allowedModelIds,...(Object.hasOwn(x,"modelDescriptions")?{modelDescriptions:parseModelDescriptions(x.modelDescriptions,x.allowedModelIds)}:{})};
}
export function parseModelSettingsView(x:unknown,connectionRevision:string):ModelSettingsView{
 if(!object(x)||!connectionRevision||!ids(x.usedModelIds,1000))throw Error("Ungültige Modellkatalog-Antwort.");
 if(x.version===1&&exact(x,["version","provider","defaultModelId","allowedModelIds","usedModelIds"])&&x.provider==="openai")
  return {version:1,provider:"openai",...parseModelSettings({defaultModelId:x.defaultModelId,allowedModelIds:x.allowedModelIds}),usedModelIds:x.usedModelIds as string[],connectionRevision};
 if(x.version===2&&exact(x,["version","defaultModelId","allowedModelIds","modelDescriptions","usedModelIds","supportedProviders"])&&Array.isArray(x.supportedProviders)&&x.supportedProviders.length>0&&x.supportedProviders.every(p=>MODEL_PROVIDERS.includes(p))&&new Set(x.supportedProviders).size===x.supportedProviders.length){
  const settings=parseModelSettings({defaultModelId:x.defaultModelId,allowedModelIds:x.allowedModelIds,modelDescriptions:x.modelDescriptions});
  const supportedProviders=x.supportedProviders as ModelProvider[];
  if(settings.allowedModelIds.some(id=>!supportedProviders.includes(providerForModel(id))))throw Error("Modellanbieter nicht unterstützt.");
  return {version:2,...settings,usedModelIds:x.usedModelIds as string[],supportedProviders,connectionRevision};
 }
 throw Error("Ungültige Modellkatalog-Antwort.");
}
export function sameModelSettings(a:ModelSettings,b:ModelSettings){return a.defaultModelId===b.defaultModelId&&JSON.stringify(a.allowedModelIds)===JSON.stringify(b.allowedModelIds)&&a.allowedModelIds.every(id=>descriptionForModel(a.modelDescriptions,id)===descriptionForModel(b.modelDescriptions,id));}
export function readModelSettingsChange(x:unknown){
 if(!exact(x,["connectionRevision","expected","changes"])||typeof x.connectionRevision!=="string"||!x.connectionRevision||x.connectionRevision.length>128)throw Error("Ungültige Änderungsanfrage.");
 const expected=parseModelSettings(x.expected),changes=parseModelSettings(x.changes);
 if((expected.modelDescriptions===undefined)!==(changes.modelDescriptions===undefined))throw Error("Uneinheitlicher Modellkatalog-Vertrag.");
 return {connectionRevision:x.connectionRevision,expected,changes};
}
