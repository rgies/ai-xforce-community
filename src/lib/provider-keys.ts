/** Vertrag mit der n8n-Fassade `provider-keys-api`: Schlüssel der KI-Anbieter prüfen und ersetzen (nur Systemadministratoren).
 *  Schlüssel gehen nur Richtung n8n; Antworten tragen nie einen Schlüssel, nur Status und die letzten vier Zeichen. */
export const PROVIDER_IDS=["openai","openai-admin","gemini","anthropic"] as const;
/** Ältere Fassaden kennen Anthropic noch nicht; diese drei müssen immer geliefert werden. */
const REQUIRED:readonly ProviderId[]=["openai","openai-admin","gemini"];
export type ProviderId=typeof PROVIDER_IDS[number];
/** "none": bewusst entfernt (Platzhalter im Credential), nicht eingerichtet. */
export type ProviderKeyState="ok"|"failed"|"unknown"|"none";
export type ProviderKeyStatus={provider:ProviderId;status:ProviderKeyState;last4:string|null;checkedAt:string|null;message:string};
export type ProviderKeyRequest={action:"list"}|{action:"test";provider:ProviderId}|{action:"set";provider:ProviderId;key:string}|{action:"remove";provider:ProviderId};

/** `required`: ohne geprüften Schlüssel ist die Workforce nicht einsatzbereit. `short`: neutrales Kürzel statt Anbieterlogo. */
export const providerKeyInfo:Record<ProviderId,{label:string;short:string;required:boolean;purpose:string;placeholder:string;hint:string}>={
  openai:{label:"OpenAI",short:"OA",required:true,purpose:"API-Key · Modellnutzung",placeholder:"sk-…",hint:"Pflicht: Agenten, Wissen und Embeddings laufen über OpenAI."},
  "openai-admin":{label:"OpenAI Admin",short:"OA",required:false,purpose:"Admin-Key · Rechnungskosten (nur Lesen)",placeholder:"sk-admin-…",hint:"Optional: ohne ihn zeigt das Activity Center keine Rechnungskosten."},
  gemini:{label:"Google Gemini",short:"G",required:false,purpose:"API-Key · Google AI Studio",placeholder:"AIza…",hint:"Optional: nur für Agenten mit Gemini-Modell."},
  anthropic:{label:"Anthropic Claude",short:"AC",required:false,purpose:"API-Key · Claude Console",placeholder:"sk-ant-api03-…",hint:"Optional: nur für Agenten mit Claude-Modell."},
};
/** KI-Anbieter, dessen Schlüssel ein Modell des Katalogs nutzt (Modellkatalog → Schlüsselpflege). */
export const keyProviderForModel=(provider:"openai"|"google"|"anthropic"):ProviderId=>provider==="google"?"gemini":provider;

const keyShape:Record<ProviderId,RegExp>={
  openai:/^sk-(?!admin-)[A-Za-z0-9_-]{20,300}$/,
  "openai-admin":/^sk-admin-[A-Za-z0-9_-]{20,300}$/,
  gemini:/^[A-Za-z0-9._-]{20,200}$/,
  anthropic:/^sk-ant-api\d{2}-[A-Za-z0-9_-]{20,300}$/,
};
const isRecord=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
export const isProviderId=(v:unknown):v is ProviderId=>typeof v==="string"&&(PROVIDER_IDS as readonly string[]).includes(v);
export const validProviderKey=(provider:ProviderId,key:string)=>keyShape[provider].test(key.trim());

export function parseProviderKeyRequest(v:unknown):ProviderKeyRequest|null{
  if(!isRecord(v))return null;
  if(v.action==="list")return {action:"list"};
  if(!isProviderId(v.provider))return null;
  if(v.action==="test")return {action:"test",provider:v.provider};
  if(v.action==="set"&&typeof v.key==="string"&&validProviderKey(v.provider,v.key))return {action:"set",provider:v.provider,key:v.key.trim()};
  // Pflichtschlüssel (OpenAI) lassen sich nur ersetzen, nie entfernen.
  if(v.action==="remove"&&!providerKeyInfo[v.provider].required)return {action:"remove",provider:v.provider};
  return null;
}

/** Übernimmt nur bekannte Felder; eine Antwort mit Lücken oder Dubletten gilt als ungültig. */
export function parseProviderKeyList(v:unknown):ProviderKeyStatus[]|null{
  if(!isRecord(v)||v.version!==1||!Array.isArray(v.providers)||v.providers.length>PROVIDER_IDS.length)return null;
  const found=new Map<ProviderId,ProviderKeyStatus>();
  for(const p of v.providers){
    if(!isRecord(p)||!isProviderId(p.provider)||found.has(p.provider)||!["ok","failed","unknown","none"].includes(p.status as string))return null;
    const last4=p.last4===null?null:typeof p.last4==="string"&&/^[A-Za-z0-9._-]{1,4}$/.test(p.last4)?p.last4:undefined;
    const checkedAt=p.checkedAt===null?null:typeof p.checkedAt==="string"&&p.checkedAt.length<=40&&Number.isFinite(Date.parse(p.checkedAt))?p.checkedAt:undefined;
    if(last4===undefined||checkedAt===undefined||typeof p.message!=="string")return null;
    found.set(p.provider,{provider:p.provider,status:p.status as ProviderKeyState,last4,checkedAt,message:p.message.slice(0,300)});
  }
  if(REQUIRED.some(id=>!found.has(id)))return null;
  return PROVIDER_IDS.filter(id=>found.has(id)).map(id=>found.get(id)!);
}
