/** Fachliche Änderungsliste zwischen zwei Ständen einer Personalakte (Speichern-Dialog, Versionen; UI-10/UI-11). */
import {fields} from "@/lib/personnel-preview";
import {dnaTraits,dnaTraitLabels,dnaLevelLabels,dnaStyleLabels,type AgentDna} from "@/lib/agent-dna";
import type {PersonnelEditable} from "@/lib/personnel-management";
import {autonomyLabel,DEFAULT_AUTONOMY} from "@/lib/autonomy";

export type PersonnelChange={key:string;label:string;from:string;to:string;kind:"dna"|"team"|"text"|"field";note?:string};
const fieldLabel=Object.fromEntries(fields) as Record<string,string>;
const short=(v:string)=>{const t=v.replace(/\s+/g," ").trim();return t?t.length>80?t.slice(0,79)+"…":t:"leer";};
const style=(d:AgentDna|null)=>d?dnaStyleLabels[d.communication.primary]+(d.communication.secondary?" / "+dnaStyleLabels[d.communication.secondary]:""):"keiner";
const team=(r:string|null)=>r??"keine";

export function personnelChanges(before:PersonnelEditable,after:PersonnelEditable):PersonnelChange[]{
  const out:PersonnelChange[]=[];
  for(const k of Object.keys(after.profile) as (keyof PersonnelEditable["profile"])[]){
    const a=before.profile[k]??"",b=after.profile[k]??"";
    if(a===b)continue;
    if(k==="image")out.push({key:k,label:"Profilbild",from:a?"vorhanden":"leer",to:b?"neu":"entfernt",kind:"field"});
    else out.push({key:k,label:fieldLabel[k]??k,from:short(a),to:short(b),kind:k==="mission"?"text":"field",note:k==="mission"?"Erscheint im Kopfbereich und im Prompt":k==="color"||k==="symbol"?"Nur Darstellung im Portal":undefined});
  }
  const da=before.dna,db=after.dna;
  if(!da&&db)out.push({key:"dna",label:"Agenten-DNA",from:"nicht festgelegt",to:"festgelegt",kind:"dna",note:"Arbeitsweise und Ton im Prompt"});
  else if(da&&!db)out.push({key:"dna",label:"Agenten-DNA",from:"festgelegt",to:"nicht festgelegt",kind:"dna"});
  if(da&&db){
    for(const t of dnaTraits)if(da.traits[t]!==db.traits[t])out.push({key:"dna."+t,label:dnaTraitLabels[t],from:dnaLevelLabels[da.traits[t]-1],to:dnaLevelLabels[db.traits[t]-1],kind:"dna",note:"Neuer Verhaltensanker"});
    if(style(da)!==style(db))out.push({key:"dna.style",label:"Kommunikationsstil",from:style(da),to:style(db),kind:"dna",note:"Neuer Ton im Prompt"});
  }
  if(team(da?.team.primary??null)!==team(db?.team.primary??null)||team(da?.team.secondary??null)!==team(db?.team.secondary??null))
    out.push({key:"dna.team",label:"Teamrolle",from:[da?.team.primary,da?.team.secondary].filter(Boolean).join(" / ")||"keine",to:[db?.team.primary,db?.team.secondary].filter(Boolean).join(" / ")||"keine",kind:"team",note:"Wirkt nur im Teamkontext"});
  if(before.responsibility!==after.responsibility)out.push({key:"responsibility",label:"Rolle und Verantwortung",from:"",to:"geändert",kind:"text"});
  if(before.behavior!==after.behavior)out.push({key:"behavior",label:"Verhaltensregeln",from:"",to:"geändert",kind:"text"});
  if(before.mail&&after.mail){if(before.mail.email!==after.mail.email)out.push({key:"mail.email",label:"E-Mail-Adresse",from:short(before.mail.email),to:short(after.mail.email),kind:"field"});if(before.mail.signature!==after.mail.signature)out.push({key:"mail.signature",label:"E-Mail-Signatur",from:"",to:"geändert",kind:"text"});}
  if(before.modelId!==undefined&&after.modelId!==undefined&&before.modelId!==after.modelId)out.push({key:"modelId",label:"Sprachmodell",from:before.modelId??"Systemstandard",to:after.modelId??"Systemstandard",kind:"field",note:"Ab dem nächsten Auftrag"});
  if(before.autonomy!==undefined&&after.autonomy!==undefined&&before.autonomy!==after.autonomy){const label=(v:number|null)=>v===null?"Standard ("+autonomyLabel(DEFAULT_AUTONOMY)+")":autonomyLabel(v);out.push({key:"autonomy",label:"Autonomiestufe",from:label(before.autonomy),to:label(after.autonomy),kind:"field",note:"Ab dem nächsten Auftrag"});}
  if(before.reachability!==undefined&&after.reachability!==undefined&&before.reachability!==after.reachability){const label=(v:string)=>v==="public"?"Public":"Intern";out.push({key:"reachability",label:"Erreichbarkeit",from:label(before.reachability),to:label(after.reachability),kind:"field",note:"Wer per E-Mail-Eingang auslösen darf"});}
  return out;
}
/** Eine Zeile „was sich geändert hat“ für die Versionshistorie. */
export function changeSummary(changes:PersonnelChange[]):string{
  if(!changes.length)return "Keine fachliche Änderung";
  const names=[...new Set(changes.map(c=>c.key.startsWith("dna.")&&c.kind==="dna"?"Agenten-DNA":c.label))];
  return names.slice(0,4).join(", ")+(names.length>4?" und "+(names.length-4)+" weitere":"");
}
