/** KI-gestützte Einstellung: Entwurfsanfrage und geprüfter, unverbindlicher Entwurf der n8n-Fassade `personnel-draft`.
 * Der Entwurf schreibt nichts; eingestellt wird ausschließlich über `personnel-create`. */
import {normalizeDna,dnaTraits,type AgentDna} from "@/lib/agent-dna";
import {identityColors,validSymbol} from "@/lib/agent-identity";
import {validTeamId} from "@/lib/team-access-policy";
import {capabilityKeys,normalizeCapabilityGroups,type CapabilityGroup,type CapabilityGroups,type RuntimeAgentCreate} from "@/lib/personnel-management";

export type HireRequest={version:1;description:string;teamId:string;revision?:string;previous?:HireDraft};
export type HireCapability={group:CapabilityGroup;name:string;reason:string;selected:boolean};
export type HireDraft={names:string[];namingNote:string;jobTitle:string;summary:string;mission:string;responsibility:string;behavior:string;dna:AgentDna;dnaReasons:Record<string,string>;symbol:string;color:string;capabilities:HireCapability[];teamId:string;teamNote:string};

const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const exact=(x:unknown,keys:readonly string[]):x is Record<string,unknown>=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const single=(s:string)=>!/[\u0000-\u001f\u007f<>]/.test(s);
const multi=(s:string)=>!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s);
const text=(v:unknown,max:number,one=false):v is string=>typeof v==="string"&&v.length<=max&&(one?single(v):multi(v));
const draftKeys=["names","namingNote","jobTitle","summary","mission","responsibility","behavior","dna","dnaReasons","symbol","color","capabilities","teamId","teamNote"] as const;
export const dnaReasonKeys=[...dnaTraits,"communication","team"] as const;
const teamId=(v:unknown):v is string=>v===""||validTeamId(v);

/** Wirft bei jeder Abweichung vom Vertrag; liefert eine kanonische Kopie. */
export function normalizeHireDraft(x:unknown):HireDraft{
  if(!exact(x,draftKeys))throw Error("Ungültiger KI-Entwurf.");
  const names=x.names;
  if(!Array.isArray(names)||names.length<1||names.length>3||!names.every(n=>typeof n==="string"&&n.trim()===n&&n.length>0&&n.length<=40&&single(n))||new Set(names.map(n=>n.toLowerCase())).size!==names.length)throw Error("Ungültige Namensvorschläge.");
  if(!text(x.namingNote,200,true)||!text(x.jobTitle,120,true)||!(x.jobTitle as string).trim()||!text(x.summary,1000)||!text(x.mission,1000)||!text(x.responsibility,20000)||!(x.responsibility as string).trim()||!text(x.behavior,20000)||!(x.behavior as string).trim()||!text(x.teamNote,300,true)||!teamId(x.teamId))throw Error("Ungültiger KI-Entwurf.");
  const dna=normalizeDna(x.dna);if(!dna)throw Error("Ungültige Agenten-DNA.");
  if(!exact(x.dnaReasons,dnaReasonKeys)||!dnaReasonKeys.every(k=>text((x.dnaReasons as Record<string,unknown>)[k],200,true)))throw Error("Ungültige DNA-Begründungen.");
  if(typeof x.symbol!=="string"||!x.symbol||/[<>]/.test(x.symbol)||!validSymbol(x.symbol))throw Error("Ungültiges Symbol.");
  if(typeof x.color!=="string"||!(identityColors as readonly string[]).includes(x.color))throw Error("Ungültige Farbe.");
  const caps=x.capabilities;
  if(!Array.isArray(caps)||caps.length>15)throw Error("Ungültige Fähigkeiten.");
  const capabilities=caps.map(c=>{
    if(!exact(c,["group","name","reason","selected"])||!capabilityKeys.includes(c.group as CapabilityGroup)||typeof c.name!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(c.name)||!text(c.reason,200,true)||typeof c.selected!=="boolean")throw Error("Ungültige Fähigkeiten.");
    return {group:c.group as CapabilityGroup,name:c.name,reason:c.reason as string,selected:c.selected};
  });
  if(new Set(capabilities.map(c=>c.group+":"+c.name)).size!==capabilities.length)throw Error("Doppelte Fähigkeiten.");
  return {names:names.slice(),namingNote:x.namingNote as string,jobTitle:x.jobTitle as string,summary:x.summary as string,mission:x.mission as string,responsibility:x.responsibility as string,behavior:x.behavior as string,dna,dnaReasons:Object.fromEntries(dnaReasonKeys.map(k=>[k,(x.dnaReasons as Record<string,string>)[k]])),symbol:x.symbol,color:x.color,capabilities,teamId:x.teamId as string,teamNote:x.teamNote as string};
}

export function normalizeHireRequest(x:unknown):HireRequest{
  const revise=exact(x,["version","description","teamId","revision","previous"]);
  if(!(revise||exact(x,["version","description","teamId"]))||x.version!==1)throw Error("Ungültige Entwurfsanfrage.");
  const description=typeof x.description==="string"?x.description.trim():"";
  if(description.length<20||description.length>2000||!multi(description))throw Error("Bitte die Rolle in 20 bis 2.000 Zeichen beschreiben.");
  const team=x.teamId;
  if(!teamId(team))throw Error("Ungültiges Team.");
  if(!revise)return {version:1,description,teamId:team};
  const revision=typeof x.revision==="string"?x.revision.trim():"";
  if(!revision||revision.length>500||!multi(revision))throw Error("Anpassungswunsch: 1 bis 500 Zeichen.");
  const previous=normalizeHireDraft(x.previous);
  if(JSON.stringify(previous).length>40000)throw Error("Bisheriger Entwurf zu groß.");
  return {version:1,description,teamId:team,revision,previous};
}

/** Antwort der Fassade: `{version:1,draft}`. */
export function parseHireDraftResponse(x:unknown):HireDraft{
  if(!exact(x,["version","draft"])||x.version!==1)throw Error("Ungültige Entwurfsantwort.");
  return normalizeHireDraft(x.draft);
}

/** Vom Menschen geprüfte Auswahl → vollständige Anlage (Mission, Identität, DNA, Fähigkeiten, Teams).
 * Der Entwurf schlägt höchstens ein Team vor; die Auswahl im Dialog darf mehrere Teams enthalten. */
export function hireCreateBody(d:HireDraft,name:string,teamIds:readonly string[]=d.teamId?[d.teamId]:[]):RuntimeAgentCreate{
  const groups=Object.fromEntries(capabilityKeys.map(g=>[g,d.capabilities.filter(c=>c.group===g&&c.selected).map(c=>c.name)])) as CapabilityGroups;
  return {name:name.trim(),jobTitle:d.jobTitle.trim(),summary:d.summary.trim(),responsibility:d.responsibility.trim(),behavior:d.behavior.trim(),mission:d.mission.trim(),symbol:d.symbol,color:d.color,dna:d.dna,capabilities:normalizeCapabilityGroups(groups),teamIds:[...new Set(teamIds)]};
}

/** Beispielrollen im Einstellungsdialog: Name, Rolle, Beschreibung. Ein Klick füllt nur das Textfeld; Entwurf und Prüfung bleiben wie bei eigenem Text. */
export const hireExamples:readonly (readonly [name:string,role:string,description:string])[]=[
  ["Pia","Persönliche Assistenz","Pia soll als persönliche Assistenz den Arbeitsalltag der Geschäftsführung organisieren: Termine koordinieren, Aufgaben nachhalten, E-Mails vorbereiten und rechtzeitig an Fristen erinnern. Vorausschauend, freundlich und knapp. Zusagen nach außen macht sie nicht selbst."],
  ["Tessa","Trendscout","Tessa soll als Trendscout im Web frühe Signale zu KI, Arbeit und neuen Geschäftsmodellen finden, mit Quellen belegen und nüchtern bewerten, auch mit Gegenbelegen. Ergebnis sind kurze Berichte, gern per E-Mail, mit klarer Empfehlung: beobachten, prüfen, ausprobieren oder verwerfen. Entscheidungen trifft sie nicht."],
  ["Bernd","Business Development","Bernd soll im Business Development passende Organisationen recherchieren, ihren Bedarf einschätzen, Kontakte im CRM pflegen und Erstansprachen vorbereiten. Er qualifiziert ehrlich, statt jede Chance schönzureden. Preise, Rabatte und Verträge entscheidet er nicht."],
  ["Rudi","Redaktion","Rudi soll als Redakteur Blogartikel und LinkedIn-Beiträge schreiben: eigene These, konkrete Beispiele, geprüfte Quellen, keine Marketingfloskeln. Er veröffentlicht erst nach Freigabe."],
  ["Marc","Marketing","Marc soll das Marketing steuern: Positionierung schärfen, Kampagnen und Newsletter planen und Kennzahlen auswerten. Zielgruppe und gewünschte Wirkung kommen vor der Wahl der Kanäle. Budgets und Veröffentlichungen gibt die Leitung frei."],
  ["Paula","Produktentwicklung","Paula soll Produkte und Angebote entwickeln: Kundenprobleme verstehen, Ideen bewerten, Nutzen und Preislogik ausarbeiten und mit kleinen Tests prüfen. Sie trennt belegte Nachfrage von Vermutung. Was gebaut wird, entscheidet die Leitung."],
  ["Arno","Allround-Assistenz","Arno soll einfache, klar umrissene Aufgaben zuverlässig erledigen und Ideen gegenprüfen: Was spricht dagegen, was fehlt, was könnte schiefgehen? Respektvoll und kurz begründet. Bei unklaren Aufträgen fragt er nach."],
];
/** Nur Beispiele, deren Name noch frei ist. */
export const freeHireExamples=(taken:readonly string[])=>{const used=new Set(taken.map(n=>n.trim().toLowerCase()));return hireExamples.filter(([name])=>!used.has(name.toLowerCase()));};

/** KI-Helfer in der Personalakte: Vorschlag für genau einen Abschnitt (n8n `personnel-suggest`, schreibt nichts). */
export const suggestTopics=["responsibility","traits","communication","team","behavior"] as const;
export type SuggestTopic=typeof suggestTopics[number];
export const suggestLabels:Record<SuggestTopic,string>={responsibility:"Rolle und Verantwortung",traits:"Verhaltens-DNA",communication:"Kommunikationsstil",team:"Beitrag im Team",behavior:"Individuelle Verhaltensregeln"};
export type SuggestCurrent={name:string;jobTitle:string;summary:string;mission:string;responsibility:string;behavior:string;dna:AgentDna|null;teamIds:string[]};
/** Optionale Anweisung des Menschen und Umgang mit vorhandenem Text (`extend` nur für Textabschnitte). Ohne beides entspricht die Anfrage dem bisherigen Vertrag. */
export type SuggestMode="extend"|"replace";
export const suggestTextTopics:readonly SuggestTopic[]=["responsibility","behavior"];
export const MAX_SUGGEST_INSTRUCTION=1000;
export type SuggestRequest={version:1;field:SuggestTopic;current:SuggestCurrent;instruction?:string;mode?:"extend"};
export type SuggestValue=string|AgentDna["traits"]|AgentDna["communication"]|AgentDna["team"];
const currentKeys=["name","jobTitle","summary","mission","responsibility","behavior","dna","teamIds"] as const;
export function normalizeSuggestRequest(x:unknown):SuggestRequest{
  if(!object(x)||!["version","field","current"].every(k=>Object.hasOwn(x,k))||!Object.keys(x).every(k=>["version","field","current","instruction","mode"].includes(k))||x.version!==1||!suggestTopics.includes(x.field as SuggestTopic)||!exact(x.current,currentKeys))throw Error("Ungültige Vorschlagsanfrage.");
  if(x.instruction!==undefined&&!text(x.instruction,MAX_SUGGEST_INSTRUCTION))throw Error("Ungültige Anweisung.");
  if(x.mode!==undefined&&(x.mode!=="extend"||!suggestTextTopics.includes(x.field as SuggestTopic)))throw Error("Ungültige Vorschlagsanfrage.");
  const c=x.current,lim={name:100,jobTitle:120,summary:1000,mission:1000,responsibility:20000,behavior:20000};
  if(!Object.entries(lim).every(([k,n])=>text(c[k],n))||!(c.name as string).trim())throw Error("Ungültige Personalakte.");
  if(!Array.isArray(c.teamIds)||c.teamIds.length>20||!c.teamIds.every(validTeamId))throw Error("Ungültige Teams.");
  const field=x.field as SuggestTopic,instruction=typeof x.instruction==="string"?x.instruction.trim():"";
  const current={name:c.name as string,jobTitle:c.jobTitle as string,summary:c.summary as string,mission:c.mission as string,responsibility:c.responsibility as string,behavior:c.behavior as string,dna:normalizeDna(c.dna),teamIds:c.teamIds.slice()};
  const extend=x.mode==="extend"&&!!(current[field as "responsibility"|"behavior"]).trim();
  return {version:1,field,current,...(instruction?{instruction}:{}),...(extend?{mode:"extend" as const}:{})};
}
/** Antwort `{version:1,field,value}`; wirft bei Abweichung. */
export function parseSuggestion(x:unknown,field:SuggestTopic):SuggestValue{
  if(!exact(x,["version","field","value"])||x.version!==1||x.field!==field)throw Error("Ungültiger KI-Vorschlag.");
  const v=x.value;
  if(field==="responsibility"||field==="behavior"){if(typeof v!=="string"||!v.trim()||!text(v,20000))throw Error("Ungültiger KI-Vorschlag.");return v.trim();}
  const base=normalizeDna({version:1,traits:{openness:3,conscientiousness:3,extraversion:3,agreeableness:3,composure:3},communication:{primary:"G",secondary:null},team:{primary:null,secondary:null}})!;
  if(field==="traits")return normalizeDna({...base,traits:v})!.traits;
  if(field==="communication")return normalizeDna({...base,communication:v})!.communication;
  return normalizeDna({...base,team:v})!.team;
}
/** Schreibt den Vorschlag in den Entwurf der Personalakte (ungespeichert). Ohne DNA entsteht eine neue mit ausgewogenen Werten. */
export function applySuggestion<T extends {responsibility:string;behavior:string;dna:AgentDna|null}>(p:T,field:SuggestTopic,value:SuggestValue):T{
  if(field==="responsibility"||field==="behavior")return {...p,[field]:value as string};
  const d=p.dna??{version:1,traits:{openness:3,conscientiousness:3,extraversion:3,agreeableness:3,composure:3},communication:{primary:"G",secondary:null},team:{primary:null,secondary:null}};
  return {...p,dna:normalizeDna({...d,[field==="traits"?"traits":field]:value})};
}
