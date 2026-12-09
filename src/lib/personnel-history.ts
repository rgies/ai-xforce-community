import {createHash} from "node:crypto";
import {portalDataPool} from "@/lib/chat-store";
import type {Personnel} from "@/lib/personnel-preview";
import {editablePersonnel,normalizeEditable,type PersonnelHistory} from "@/lib/personnel-management";
let ready:Promise<void>|null=null;
async function ensureSchema(){
 if(!ready)ready=portalDataPool().query(`CREATE TABLE IF NOT EXISTS ai_portal.personnel_versions (
 directory_scope TEXT NOT NULL,member_id BIGINT NOT NULL,version TEXT NOT NULL,revision TEXT NOT NULL,
 editable JSONB NOT NULL,changed_by TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('observed','published')),
 recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(directory_scope,member_id,version,revision)
 )`).then(()=>portalDataPool().query(
 // Personalakte v2 (DNA, Telefon, Mission): ältere Snapshots einmalig auf das aktuelle Format heben.
 `UPDATE ai_portal.personnel_versions SET editable=jsonb_set(jsonb_set(editable,'{profile}',(editable->'profile')||'{"phone":"","mission":""}'::jsonb),'{dna}','null'::jsonb) WHERE NOT (editable ? 'dna')`
 )).then(()=>undefined).catch(e=>{ready=null;throw e;});
 await ready;
}
const scope=(url:string)=>createHash("sha256").update(url).digest("hex");
export async function observePersonnel(url:string,p:Personnel,actor="n8n (unbekannt)",status:"observed"|"published"="observed"){
 await ensureSchema();const editable=editablePersonnel(p);const revision=createHash("sha256").update(JSON.stringify(editable)).digest("hex");
 await portalDataPool().query("INSERT INTO ai_portal.personnel_versions(directory_scope,member_id,version,revision,editable,changed_by,status) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7) ON CONFLICT(directory_scope,member_id,version,revision) DO UPDATE SET status='published',changed_by=EXCLUDED.changed_by WHERE EXCLUDED.status='published' AND ai_portal.personnel_versions.status='observed'",[scope(url),p.memberId,p.version,revision,JSON.stringify(editable),actor,status]);
}
export async function readPersonnelHistory(url:string,p:Personnel):Promise<PersonnelHistory[]>{
 await observePersonnel(url,p);
 const r=await portalDataPool().query('SELECT version,revision,editable,changed_by AS "changedBy",status,recorded_at AS "recordedAt" FROM ai_portal.personnel_versions WHERE directory_scope=$1 AND member_id=$2 ORDER BY recorded_at DESC,revision LIMIT 30',[scope(url),p.memberId]);
 return r.rows.map(row=>({version:String(row.version),revision:String(row.revision),editable:normalizeEditable(row.editable),changedBy:String(row.changedBy),status:row.status==="published"?"published":"observed",recordedAt:new Date(row.recordedAt).toISOString()}));
}
