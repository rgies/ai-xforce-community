export const PROFILE_LIMITS = {firstName:50,lastName:80,preferredName:30,profession:80,bio:500,preferences:300,mission:300} as const;
export type PersonalProfile = {-readonly [K in keyof typeof PROFILE_LIMITS]:string};
export type PersonalContext = {addressName:string;profession?:string;bio?:string;preferences?:string};

export function parsePersonalProfile(value:unknown):PersonalProfile|null {
  if(!value||typeof value!=="object"||Array.isArray(value))return null;
  const raw=value as Record<string,unknown>,result={} as PersonalProfile;
  for(const key of Object.keys(PROFILE_LIMITS) as (keyof PersonalProfile)[]){
    // Mission kam später dazu; ältere Profile ohne das Feld bleiben gültig.
    const v=key==="mission"&&raw[key]===undefined?"":raw[key];
    if(typeof v!=="string"||v.length>PROFILE_LIMITS[key]||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v)||(!["bio","preferences","mission"].includes(key)&&/[\r\n\t]/.test(v)))return null;
    result[key]=v.trim();
  }
  return result.firstName&&result.lastName?result:null;
}
export function legacyProfile(name:string):PersonalProfile {
  const clean=name.replace(/[\u0000-\u001f\u007f]/g," ").trim();
  const [firstName="",...rest]=clean.split(/\s+/);
  return {firstName,lastName:rest.join(" "),preferredName:"",profession:"",bio:"",preferences:"",mission:""};
}
export function toPersonalContext(profile:PersonalProfile):PersonalContext {
  const addressName=(profile.preferredName||profile.firstName||"Benutzer").slice(0,50);
  return {addressName,...(profile.profession?{profession:profile.profession}:{}),...(profile.bio?{bio:profile.bio}:{}),...(profile.preferences?{preferences:profile.preferences}:{})};
}
