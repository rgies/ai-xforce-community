import {parseModelDescriptions} from "@/lib/model-settings";
import {parseTeamIds} from "@/lib/team-access-policy";
import {normalizeDna,type AgentDna} from "@/lib/agent-dna";
export const roles = ["Beobachter","Spezialist","Erfinder","Teamarbeiter","Wegbereiter","Koordinator","Umsetzer","Macher","Perfektionist"] as const;

// Verständliche Kurzbeschreibungen der Belbin-Teamrollen für die UI.
export const roleDescriptions: Record<typeof roles[number],string> = {
  Macher:"Treibt Entscheidungen und Ergebnisse voran, stellt sich Hindernissen und erzeugt Handlungsdruck.",
  Umsetzer:"Übersetzt Ideen und Entscheidungen in konkrete Pläne, strukturierte Abläufe und verlässliche Umsetzung.",
  Perfektionist:"Prüft Ergebnisse auf Fehler, Vollständigkeit und Qualität und sorgt für einen sorgfältigen Abschluss.",
  Koordinator:"Klärt gemeinsame Ziele, erkennt Stärken im Team und verteilt Aufgaben passend zu den Fähigkeiten.",
  Teamarbeiter:"Fördert Zusammenarbeit und Zusammenhalt, hört aufmerksam zu und vermittelt bei Spannungen.",
  Wegbereiter:"Entdeckt neue Möglichkeiten, knüpft Kontakte und bringt Impulse und Ressourcen von außen ins Team.",
  Erfinder:"Entwickelt originelle Ideen, hinterfragt Konventionen und findet kreative Lösungen für komplexe Probleme.",
  Beobachter:"Analysiert Sachverhalte nüchtern, wägt Alternativen ab und beurteilt Risiken und Chancen objektiv.",
  Spezialist:"Bringt vertieftes Fachwissen und besondere Expertise in anspruchsvolle Aufgaben ein."
};

export const fields = [["name","Name"],["jobTitle","Jobtitel"],["employeeType","Mitarbeitertyp"],["summary","Kurzbeschreibung"],["image","Profilbild"],["email","E-Mail"],["color","Farbkennung"],["symbol","Persönliches Symbol"],["phone","Telefon"],["contactPerson","Bezugsperson"],["language","Sprache"],["timezone","Zeitzone"],["mission","Mission"]] as const;
export type ProfileField = typeof fields[number][0];
export type Category = {id:string;name:string;mode:string;selected:string[];excluded:string[];catalogStatus?:string};
export const validModelId=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9._-]{1,128}$/.test(v);
export type ModelConfiguration={provider:"openai";selectedModelId:string|null;defaultModelId:string;allowedModelIds:string[]};
export type MailConfiguration={addressEditable:boolean;signature:string};
export type CapabilityCounts = Record<"Tools"|"Skills"|"Experts"|"Stakeholder",number>;
export type Personnel = {capabilityCounts?:CapabilityCounts;modelDescriptions?:Record<string,string>;modelConfiguration?:ModelConfiguration;mailConfiguration?:MailConfiguration;memberId:number;workflowId:string|null;teamIds?:string[];profile:Record<ProfileField,string>;belbin:Record<typeof roles[number],number>;dna:AgentDna|null;responsibility:string;behavior:string;capabilities:Category[];integratedTools:{id:string;name:string}[];workflowVersion:string|null;promptKey:string|null;promptSuffix:string;masterVersion:string;sourceVersion:string;version:string};
function csv(text:string):Record<string,string>[] {
  const rows:string[][]=[];let row:string[]=[],field="",quoted=false;
  const push=()=>{row.push(field);field="";};
  for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else quoted=false;}else field+=c;}else if(c==='"'&&!field){quoted=true;}else if(c===","){push();}else if(c==="\r"||c==="\n"){if(c==="\r"&&text[i+1]==="\n")i++;push();if(row.some(Boolean))rows.push(row);row=[];}else field+=c;}
  if(quoted)throw Error("Unvollständiges CSV-Feld.");push();if(row.some(Boolean))rows.push(row);const header=rows.shift()||[];if(!header.includes("profile"))throw Error("CSV-Spalte profile fehlt.");
  return rows.map(r=>Object.fromEntries(header.map((h,i)=>[h,r[i]??""])));
}
const isObject=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const strings=(x:unknown):x is string[]=>Array.isArray(x)&&x.every(v=>typeof v==="string");
export function parsePersonnel(raw:string):Personnel[]{
  if(raw.length>8_000_000)throw Error("Importdatei zu groß.");
  const text=raw.replace(/^\uFEFF/,"").trim();const input:unknown=/^[\[{]/.test(text)?JSON.parse(text):csv(text);
  const rows=Array.isArray(input)?input:isObject(input)&&Array.isArray(input.rows)?input.rows:null;
  if(!rows||!rows.length||rows.length>200)throw Error("Ungültiger Personalakten-Export.");
  const result=rows.map(row=>{
    if(!isObject(row))throw Error("Ungültiger Datensatz.");
    const r:unknown=typeof row.profile==="string"?JSON.parse(row.profile):row;
    if(!isObject(r)||!Number.isInteger(r.memberId)||!isObject(r.profile)||!isObject(r.belbin))throw Error("Ungültige Personalakte.");
    const p=r.profile,b=r.belbin;
    if(!fields.every(([k])=>typeof p[k]==="string")||!String(p.name).trim()||!["AI","Human"].includes(String(p.employeeType)))throw Error("Ungültiges Profil.");
    if(Object.keys(b).length!==9||!roles.every(k=>typeof b[k]==="number"&&Number.isInteger(b[k])&&Number(b[k])>=0&&Number(b[k])<=5))throw Error("Belbin: ausschließlich ganze Werte 0–5.");
    for(const key of ["responsibility","behavior","masterVersion","sourceVersion","version"])if(typeof r[key]!=="string")throw Error("Fehlendes Feld: "+key);
    if(!Array.isArray(r.capabilities)||!r.capabilities.every(c=>isObject(c)&&typeof c.id==="string"&&typeof c.name==="string"&&typeof c.mode==="string"&&strings(c.selected)&&strings(c.excluded)))throw Error("Ungültige Fähigkeiten.");
    if(!Array.isArray(r.integratedTools)||!r.integratedTools.every(t=>isObject(t)&&typeof t.id==="string"&&typeof t.name==="string"))throw Error("Ungültige integrierte Tools.");
    for(const key of ["workflowId","workflowVersion","promptKey"])if(r[key]!==null&&typeof r[key]!=="string")throw Error("Ungültige Referenz.");
    const teamIds=r.teamIds===undefined?[]:parseTeamIds(r.teamIds);
    if(!teamIds)throw Error("Ungültige Teammitgliedschaften.");
    const model=r.modelConfiguration;
    if(model!==undefined&&(!isObject(model)||Object.keys(model).length!==4||model.provider!=="openai"||!(model.selectedModelId===null||validModelId(model.selectedModelId))||!validModelId(model.defaultModelId)||!Array.isArray(model.allowedModelIds)||!model.allowedModelIds.length||model.allowedModelIds.length>100||!model.allowedModelIds.every(validModelId)||new Set(model.allowedModelIds).size!==model.allowedModelIds.length||!model.allowedModelIds.includes(model.defaultModelId)||p.employeeType!=="AI"))throw Error("Ungültige Modellkonfiguration.");
    const modelDescriptions=r.modelDescriptions===undefined?undefined:isObject(model)&&Array.isArray(model.allowedModelIds)?parseModelDescriptions(r.modelDescriptions,model.allowedModelIds as string[]):(()=>{throw Error("Modellbeschreibung ohne Modellkonfiguration.");})();
    const mail=r.mailConfiguration;
    if(mail!==undefined&&(!isObject(mail)||Object.keys(mail).length!==2||typeof mail.addressEditable!=="boolean"||typeof mail.signature!=="string"||mail.signature.length>2000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(mail.signature)||p.employeeType!=="AI"))throw Error("Ungültige E-Mail-Konfiguration.");
    const policy=r.capabilityPolicy,groups=isObject(policy)&&isObject(policy.groups)?policy.groups:null;
    const capabilityCounts=groups&&(["Tools","Skills","Experts","Stakeholder"] as const).every(k=>strings(groups[k]))?Object.fromEntries((["Tools","Skills","Experts","Stakeholder"] as const).map(k=>[k,(groups[k] as string[]).length])) as CapabilityCounts:undefined;
    return {...(capabilityCounts?{capabilityCounts}:{}),...(model!==undefined?{modelConfiguration:model}:{}),...(modelDescriptions!==undefined?{modelDescriptions}:{}),...(mail!==undefined?{mailConfiguration:mail}:{}),memberId:r.memberId,workflowId:r.workflowId,teamIds,profile:Object.fromEntries(fields.map(([k])=>[k,p[k]])),belbin:Object.fromEntries(roles.map(k=>[k,b[k]])),dna:normalizeDna(r.dna===undefined?null:r.dna),responsibility:r.responsibility,behavior:r.behavior,capabilities:r.capabilities,integratedTools:r.integratedTools,workflowVersion:r.workflowVersion,promptKey:r.promptKey,promptSuffix:typeof r.promptSuffix==="string"?r.promptSuffix:"",masterVersion:r.masterVersion,sourceVersion:r.sourceVersion,version:r.version} as Personnel;
  });
  if(new Set(result.map(r=>r.memberId)).size!==result.length)throw Error("Doppelte Personalakten-ID.");
  return result;
}
export function composePreview(master:string,original:Personnel,draft:Personnel):string{
  if(!draft.workflowId||!master.trim())throw Error("Kein ausführbarer Agent oder Master Prompt nicht geladen.");
  // Keep the imported operative suffix and every non-Belbin byte, unless a field can be updated exactly.
  let suffix=original.promptSuffix;
  const replaceOne=(needle:string,value:string)=>{if(!needle||suffix.indexOf(needle)<0||suffix.indexOf(needle)!==suffix.lastIndexOf(needle))throw Error("Vorlage enthält eine individuelle Abweichung. Automatische Vorschau für diese Änderung nicht möglich.");suffix=suffix.replace(needle,()=>value);};
  const line=/^([ \t]*- Belbin-Rollen: )[^\r\n]+$/gm;const matches=[...suffix.matchAll(line)];if(matches.length!==1)throw Error("Belbin-Block nicht eindeutig.");
  replaceOne(matches[0][0],matches[0][1]+"Unabhängige Ausprägungsstufen von 0 (nicht gezielt ausgeprägt) bis 5 (sehr stark ausgeprägt), keine feste Gesamtsumme: "+roles.map(k=>k+" ("+draft.belbin[k]+"/5)").join(", ")+".");
  for(const [key] of fields)if(original.profile[key]!==draft.profile[key])throw Error("Profilfeld-Änderungen sind in dieser Testphase noch nicht Teil der Prompt-Komposition.");
  for(const key of ["responsibility","behavior"] as const)if(original[key]!==draft[key])throw Error("Textänderungen werden in diesem Entwurf noch nicht automatisch in die operative Vorlage übernommen.");
  if(JSON.stringify(original.capabilities)!==JSON.stringify(draft.capabilities))throw Error("Fähigkeiten werden erst nach Anbindung der Workflow-API wirksam.");
  return master+suffix;
}
