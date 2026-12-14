"use client";
import {useState,type FormEvent} from "react";
import {useRouter} from "next/navigation";
import {PROFILE_LIMITS,type PersonalProfile} from "@/lib/personal-context";
export function ProfileForm({profile,email}:{profile:PersonalProfile;email:string}){
  const router=useRouter();
  const [value,setValue]=useState(profile),[saved,setSaved]=useState(profile);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const changed=JSON.stringify(value)!==JSON.stringify(saved);
  const valid=value.firstName.trim()&&value.lastName.trim()&&Object.entries(PROFILE_LIMITS).every(([k,n])=>value[k as keyof PersonalProfile].length<=n);
  const set=(key:keyof PersonalProfile,v:string)=>setValue(prev=>({...prev,[key]:v}));
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!valid||!changed||busy)return;
    setBusy(true);setMessage("");
    try{
      const response=await fetch("/api/profile",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(value)});
      const result=await response.json();
      if(!response.ok){setMessage(result.error||"Profil konnte nicht gespeichert werden.");return;}
      setSaved(result.profile);setValue(result.profile);setMessage("Profil gespeichert.");router.refresh();
    }catch{setMessage("Verbindungsfehler.");}finally{setBusy(false);}
  }
  const input=(key:keyof PersonalProfile,label:string,placeholder?:string,required=false,autoComplete?:string)=><label>{label}<input value={value[key]} onChange={e=>set(key,e.target.value)} maxLength={PROFILE_LIMITS[key]} placeholder={placeholder} required={required} autoComplete={autoComplete} disabled={busy}/><small className="muted">{value[key].length} / {PROFILE_LIMITS[key]} Zeichen</small></label>;
  const area=(key:"bio"|"preferences"|"mission",label:string,placeholder:string)=><label>{label}<textarea rows={4} value={value[key]} onChange={e=>set(key,e.target.value)} maxLength={PROFILE_LIMITS[key]} placeholder={placeholder} disabled={busy}/><small className="muted">{value[key].length} / {PROFILE_LIMITS[key]} Zeichen</small></label>;
  return <form className="stack" onSubmit={submit}>
    {input("firstName","Vorname",undefined,true,"given-name")}
    {input("lastName","Nachname",undefined,true,"family-name")}
    <label>E-Mail-Adresse<input type="email" value={email} readOnly autoComplete="email"/></label>
    <p className="muted">Die E-Mail-Adresse dient der Anmeldung und ist hier nicht änderbar.</p>
    {area("mission","Meine Mission","Wofür stehst du in deiner Arbeit? Erscheint im Kopf deiner Personalakte.")}
    <hr/>
    <h2>Persönlicher KI-Kontext</h2>
    <p className="muted">Optional: Deine Agenten kennen deinen Hintergrund und sprechen dich per Du an.</p>
    {input("preferredName","Bevorzugte Namensansprache","Standardmäßig dein Vorname")}
    {input("profession","Beruf / Funktion","Deine berufliche Rolle")}
    {area("bio","Über mich","Was sollten deine KI-Agenten über dich wissen?")}
    {area("preferences","Meine Wünsche an die Zusammenarbeit","Wie möchtest du mit deiner AI-XForce zusammenarbeiten?")}
    <p className="muted">Dein Kontext wird bei Agentenanfragen übermittelt und kann in Ausführungsprotokollen enthalten sein. Keine automatische Speicherung im Company Brain. Bitte keine vertraulichen Zugangsdaten eintragen.</p>
    {message&&<p role="status">{message}</p>}
    <button type="submit" disabled={busy||!valid||!changed}>{busy?"Speichert…":"Profil speichern"}</button>
  </form>;
}
