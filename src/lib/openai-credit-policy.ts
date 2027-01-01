import {formatUsd,type ProviderCosts} from "./provider-cost-policy";

/** OpenAI-Guthaben (geschätzt): OpenAI bietet keinen API-Zugang zum Prepaid-Stand. Ein Administrator trägt den Stand ein,
 *  das Portal zieht die danach gemeldeten Kosten der Organisation ab. Reine Regeln, ohne Datenbank und Netz. */
export type CreditEntry={balanceUsd:number;/** Kosten des Eingabetags, die beim Eintragen schon angefallen waren. */spentUsd:number;enteredAt:string};
/** "projects": Kosten nur für einzelne Projekte, das Guthaben gilt aber für die Organisation. "expired": Eingabe liegt vor dem Kostenzeitraum. */
export type CreditEstimate={state:"ok";remainingUsd:number;dailyUsd:number|null;daysLeft:number|null;low:boolean;missingDays:number;enteredAt:string;asOf:string}
  |{state:"projects";enteredAt:string}|{state:"expired";enteredAt:string};
export type ProviderCostsView=ProviderCosts&{credit?:CreditEstimate|null};

export const CREDIT_WARN_DAYS=7;
export const MAX_CREDIT_USD=1_000_000;
export const OPENAI_BILLING_URL="https://platform.openai.com/settings/organization/billing/overview";
const amount=(d:ProviderCosts["days"][number])=>d.amountUsd??d.provisionalUsd??null;
const cents=(v:number)=>Math.round(v*100)/100;

export const validCreditBalance=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=MAX_CREDIT_USD&&Math.abs(v-cents(v))<1e-9;
/** Eingabe mit Komma oder Punkt, ohne Tausendertrennung: „1.234“ wäre sonst mehrdeutig. */
export function parseCreditInput(text:string):number|null{
  const t=text.trim();
  if(!/^\d{1,7}([.,]\d{1,2})?$/.test(t))return null;
  const v=Number(t.replace(",","."));
  return validCreditBalance(v)?v:null;
}
/** Anfrage aus dem Browser: genau `balanceUsd`, `null` entfernt die Eingabe. */
export function parseCreditRequest(v:unknown):{balanceUsd:number|null}|null{
  if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).join()!=="balanceUsd")return null;
  const {balanceUsd}=v as {balanceUsd:unknown};
  return balanceUsd===null||validCreditBalance(balanceUsd)?{balanceUsd}:null;
}
/** Kosten, die am Eingabetag schon gemeldet sind; sie stecken bereits im eingetragenen Stand. */
export function spentOnDay(costs:ProviderCosts|null,enteredAt:string):number{
  const day=costs?.days.find(d=>d.day===enteredAt.slice(0,10));
  return Math.max(0,(day&&amount(day))??0);
}
export function estimateCredit(costs:ProviderCosts,entry:CreditEntry):CreditEstimate{
  const start=entry.enteredAt.slice(0,10),today=costs.asOf.slice(0,10),enteredAt=entry.enteredAt;
  if(costs.scope!=="organization")return {state:"projects",enteredAt};
  if(!costs.days.length||start<costs.days[0].day)return {state:"expired",enteredAt};
  let spent=0,missingDays=0;
  for(const d of costs.days){
    if(d.day<start)continue;
    const value=amount(d);
    // Der laufende Tag ist morgens noch ohne Wert; ältere Lücken machen die Schätzung zu hoch und werden ausgewiesen.
    if(value===null){if(d.day!==today)missingDays++;continue;}
    spent+=d.day===start?Math.max(0,value-entry.spentUsd):value;
  }
  const remainingUsd=cents(entry.balanceUsd-spent);
  const recent=costs.days.filter(d=>d.day<today).slice(-7).flatMap(d=>d.amountUsd===null?[]:[d.amountUsd]);
  const dailyUsd=recent.length?Math.max(0,recent.reduce((s,v)=>s+v,0)/recent.length):null;
  const daysLeft=remainingUsd<=0?0:dailyUsd?Math.floor(remainingUsd/dailyUsd):null;
  return {state:"ok",remainingUsd,dailyUsd,daysLeft,low:remainingUsd<=0||daysLeft!==null&&daysLeft<CREDIT_WARN_DAYS,missingDays,enteredAt,asOf:costs.asOf};
}
/** „≈ 84,20 USD · reicht ca. 12 Tage“ */
export function creditText(e:CreditEstimate):string{
  if(e.state==="projects")return "Nicht schätzbar";
  if(e.state==="expired")return "Bitte neu eintragen";
  if(e.remainingUsd<=0)return "Vermutlich aufgebraucht";
  const days=e.daysLeft;
  return "≈ "+formatUsd(e.remainingUsd)+(days===null?"":days<1?" · reicht weniger als 1 Tag":days>365?" · reicht über 1 Jahr":" · reicht ca. "+days+(days===1?" Tag":" Tage"));
}
export function creditHint(e:CreditEstimate):string{
  if(e.state==="projects")return "Der Kostenabruf ist auf einzelne OpenAI-Projekte eingegrenzt, das Guthaben gilt aber für die ganze Organisation.";
  if(e.state==="expired")return "Die letzte Eingabe ist älter als der abrufbare Kostenzeitraum.";
  return e.missingDays?(e.missingDays===1?"Für 1 Tag fehlen":"Für "+e.missingDays+" Tage fehlen")+" Kosten; das Guthaben kann niedriger sein.":"";
}
export type CreditNotice={id:string;kind:"usage";label:string;title:string;context:string;href:string;at:string|null};
/** Hinweis für Administratoren in der Nachrichtenzentrale; je Eingabe einer, damit E-Mail und Push nicht täglich neu melden. */
export function creditNotice(e:CreditEstimate|null):CreditNotice[]{
  if(!e||e.state!=="ok"||!e.low)return [];
  const empty=e.remainingUsd<=0;
  return [{id:"credit:"+Date.parse(e.enteredAt),kind:"usage",label:"OpenAI-Guthaben",title:empty?"Guthaben vermutlich aufgebraucht":"Guthaben wird knapp",
    context:(empty?"":creditText(e)+". ")+"Ohne Guthaben arbeiten KI-Mitarbeiter mit OpenAI-Modellen nicht weiter. Nach dem Aufladen den neuen Stand eintragen.",
    href:"/dashboard/workforce#ki-anbieter",at:null}];
}
