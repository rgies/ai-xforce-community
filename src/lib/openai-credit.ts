import {portalDataPool} from "@/lib/chat-store";
import {boundedCache,installationKey,readProviderCosts} from "@/lib/activity-server";
import {creditNotice,estimateCredit,spentOnDay,type CreditEntry,type CreditEstimate,type CreditNotice} from "@/lib/openai-credit-policy";
import type {ProviderCosts} from "@/lib/provider-cost-policy";
import type {WorkforceConfig} from "@/lib/workforce-config";

/** Eingetragenes OpenAI-Guthaben: reine Portaldaten (eine Zeile), n8n liest oder benötigt sie nicht. */
let ready:Promise<void>|null=null;
async function ensureCreditSchema(){
  if(!ready)ready=portalDataPool().query(`CREATE TABLE IF NOT EXISTS ai_portal.openai_credit (
    id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    balance_usd DOUBLE PRECISION NOT NULL CHECK (balance_usd >= 0),
    spent_usd DOUBLE PRECISION NOT NULL CHECK (spent_usd >= 0),
    entered_at TIMESTAMPTZ NOT NULL
  )`).then(()=>{}).catch(error=>{ready=null;throw error;});
  await ready;
}
export async function readCreditEntry():Promise<CreditEntry|null>{
  await ensureCreditSchema();
  const {rows}=await portalDataPool().query("SELECT balance_usd, spent_usd, entered_at FROM ai_portal.openai_credit WHERE id = 1");
  return rows.length?{balanceUsd:Number(rows[0].balance_usd),spentUsd:Number(rows[0].spent_usd),enteredAt:new Date(rows[0].entered_at).toISOString()}:null;
}
/** Die Costs API antwortet teils sehr langsam; gewartet wird nur kurz, der Abruf läuft im Hintergrund weiter. */
async function within<T>(promise:Promise<T>,ms:number):Promise<T>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([promise,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error("Provider costs pending")),ms);})]);}
  finally{clearTimeout(timer);}
}
export async function saveCreditBalance(config:WorkforceConfig,balanceUsd:number|null):Promise<CreditEntry|null>{
  await ensureCreditSchema();
  if(balanceUsd===null){await portalDataPool().query("DELETE FROM ai_portal.openai_credit WHERE id = 1");return null;}
  const costs=await within(readProviderCosts(config),15_000).catch(()=>null);
  // Ohne Kostenstand zählt der ganze Eingabetag als Verbrauch: lieber etwas zu niedrig als zu hoch.
  const enteredAt=new Date().toISOString(),spentUsd=spentOnDay(costs,enteredAt);
  await portalDataPool().query(`INSERT INTO ai_portal.openai_credit(id,balance_usd,spent_usd,entered_at) VALUES (1,$1,$2,$3)
    ON CONFLICT(id) DO UPDATE SET balance_usd=EXCLUDED.balance_usd, spent_usd=EXCLUDED.spent_usd, entered_at=EXCLUDED.entered_at`,[balanceUsd,spentUsd,enteredAt]);
  return {balanceUsd,spentUsd,enteredAt};
}
/** Schätzung zur Eingabe; `null`, wenn die Kosten gerade nicht verfügbar sind. */
export async function readCreditEstimate(config:WorkforceConfig,entry:CreditEntry):Promise<CreditEstimate|null>{
  return within(readProviderCosts(config),20_000).then(costs=>estimateCredit(costs,entry),()=>null);
}
// Die Nachrichtenzentrale fragt minütlich je Person; für eine Warnung in Tagen genügt ein Kostenstand je Stunde.
const noticeCosts=boundedCache<ProviderCosts>(2,60*60_000);
/** Ohne Eingabe kein Kostenabruf. Fehlen die Kosten, wirft die Quelle und die Liste gilt als unvollständig. */
export async function readCreditNotice(config:WorkforceConfig):Promise<CreditNotice[]>{
  const entry=await readCreditEntry();
  if(!entry)return [];
  return creditNotice(estimateCredit(await within(noticeCosts(installationKey(config),()=>readProviderCosts(config)),8000),entry));
}
