import {formatUsd,providerCostPeriod,type ProviderCosts} from "./provider-cost-policy";

/** OpenAI-Guthaben (geschätzt): OpenAI bietet keinen API-Zugang zum Prepaid-Stand. Ein Administrator trägt den Stand ein,
 *  das Portal zieht die danach gemeldeten Kosten der Organisation ab. Reine Regeln, ohne Datenbank und Netz. */
export type CreditEntry={balanceUsd:number;/** Kosten des Eingabetags, die beim Eintragen schon angefallen waren. */spentUsd:number;enteredAt:string};
/** "projects": Kosten nur für einzelne Projekte, das Guthaben gilt aber für die Organisation. "expired": Eingabe liegt vor dem Kostenzeitraum. */
export type CreditEstimate={state:"ok";balanceUsd:number;remainingUsd:number;dailyUsd:number|null;daysLeft:number|null;low:boolean;missingDays:number;enteredAt:string;asOf:string}
  |{state:"projects";enteredAt:string}|{state:"expired";enteredAt:string};
/** `credit`: null = kein Guthaben eingetragen, fehlend = Eingabe gerade nicht lesbar. */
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
/** Schnitt der letzten sieben vollen UTC-Tage. */
function dailySpend(costs:ProviderCosts):number|null{
  const today=costs.asOf.slice(0,10),recent=costs.days.filter(d=>d.day<today).slice(-7).flatMap(d=>d.amountUsd===null?[]:[d.amountUsd]);
  return recent.length?Math.max(0,recent.reduce((s,v)=>s+v,0)/recent.length):null;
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
  const dailyUsd=dailySpend(costs);
  const daysLeft=remainingUsd<=0?0:dailyUsd?Math.floor(remainingUsd/dailyUsd):null;
  return {state:"ok",balanceUsd:entry.balanceUsd,remainingUsd,dailyUsd,daysLeft,low:remainingUsd<=0||daysLeft!==null&&daysLeft<CREDIT_WARN_DAYS,missingDays,enteredAt,asOf:costs.asOf};
}
export const creditAmount=(e:CreditEstimate):string=>e.state==="projects"?"Nicht schätzbar":e.state==="expired"?"Bitte neu eintragen":e.remainingUsd<=0?"Vermutlich aufgebraucht":"≈ "+formatUsd(e.remainingUsd);
/** „reicht ca. 12 Tage“, leer ohne bekannte Reichweite. */
export function creditReach(e:CreditEstimate):string{
  if(e.state!=="ok"||e.remainingUsd<=0||e.daysLeft===null)return "";
  const days=e.daysLeft;
  return days<1?"reicht weniger als 1 Tag":days>365?"reicht über 1 Jahr":"reicht ca. "+days+(days===1?" Tag":" Tage");
}
/** „≈ 84,20 USD · reicht ca. 12 Tage“ */
export const creditText=(e:CreditEstimate):string=>[creditAmount(e),creditReach(e)].filter(Boolean).join(" · ");
export const creditWarns=(e:CreditEstimate):boolean=>e.state!=="ok"||e.low;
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

export type MonthBudget={budgetUsd:number;spentUsd:number;remainingUsd:number;percent:number;estimated:boolean};
/** Stand des Monatsbudgets. Der laufende Tag darf vorläufig sein oder fehlen, ältere Lücken machen den Stand unbekannt. */
export function monthBudget(costs:ProviderCosts):MonthBudget|null{
  const month=costs.budgetUsd>0?providerCostPeriod(costs,"month"):null;
  if(!month)return null;
  const todayOpen=costs.days.at(-1)?.amountUsd===null?1:0;
  if(month.totalDays-month.knownDays>todayOpen)return null;
  const spentUsd=month.amountUsd??0;
  return {budgetUsd:costs.budgetUsd,spentUsd,remainingUsd:cents(costs.budgetUsd-spentUsd),percent:spentUsd/costs.budgetUsd*100,estimated:todayOpen===1};
}
/** Was beim Verbrauch der letzten Tage zuerst erreicht wird. Das Monatsbudget beginnt am Monatsersten neu: Reicht es bis dahin,
 *  ist das Guthaben die nächste Grenze. Ohne bekannten Verbrauch zählt der kleinere Rest. */
export function firstLimit(costs:ProviderCosts,credit:CreditEstimate|null|undefined):"budget"|"credit"|null{
  const budget=monthBudget(costs),known=credit?.state==="ok"?credit:null;
  if(!budget||!known)return budget?"budget":known?"credit":null;
  const tighter=budget.remainingUsd<known.remainingUsd?"budget":"credit",daily=dailySpend(costs);
  if(tighter==="credit"||budget.remainingUsd<=0||!daily)return tighter;
  const now=new Date(costs.asOf),monthEnd=Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+1,1);
  return budget.remainingUsd/daily<(monthEnd-now.getTime())/86400000?"budget":"credit";
}
/** Verbrauchter Anteil des eingetragenen Stands. */
export const creditPercent=(e:CreditEstimate&{state:"ok"}):number=>e.balanceUsd>0?(e.balanceUsd-e.remainingUsd)/e.balanceUsd*100:100;
