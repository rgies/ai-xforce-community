import {portalDataPool} from "@/lib/chat-store";
import {legacyProfile,parsePersonalProfile,type PersonalProfile} from "@/lib/personal-context";

let ready:Promise<void>|null=null;
async function ensureProfileSchema(){
  if(!ready)ready=portalDataPool().query(`CREATE TABLE IF NOT EXISTS ai_portal.personal_profiles (
    user_id TEXT PRIMARY KEY REFERENCES ai_portal."user"(id) ON DELETE CASCADE,
    profile JSONB NOT NULL
  )`).then(()=>{}).catch(error=>{ready=null;throw error;});
  await ready;
}
export async function readPersonalProfile(userId:string,name:string):Promise<PersonalProfile>{
  await ensureProfileSchema();
  const result=await portalDataPool().query('SELECT profile FROM ai_portal.personal_profiles WHERE user_id=$1',[userId]);
  const stored=parsePersonalProfile(result.rows[0]?.profile);
  if(!stored)return legacyProfile(name);
  // Respect an administrative name change without losing the optional context.
  if(stored.firstName+" "+stored.lastName!==name){
    const legacy=legacyProfile(name);
    return {...stored,firstName:legacy.firstName,lastName:legacy.lastName};
  }
  return stored;
}
export async function savePersonalProfile(userId:string,profile:PersonalProfile){
  await ensureProfileSchema();
  const client=await portalDataPool().connect();
  try{
    await client.query("BEGIN");
    const result=await client.query('UPDATE ai_portal."user" SET name=$2,"updatedAt"=NOW() WHERE id=$1',[userId,profile.firstName+" "+profile.lastName]);
    if(result.rowCount!==1)throw Error("Benutzer nicht gefunden.");
    await client.query('INSERT INTO ai_portal.personal_profiles(user_id,profile) VALUES ($1,$2::jsonb) ON CONFLICT(user_id) DO UPDATE SET profile=EXCLUDED.profile',[userId,JSON.stringify(profile)]);
    await client.query("COMMIT");
  }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
}
