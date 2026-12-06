"use client";
import {useRef,useState,type ChangeEvent} from "react";
import {useRouter} from "next/navigation";
import {UserAvatar,useCurrentAvatar} from "@/components/user-avatar";
import {avatarVersion} from "@/lib/avatar-policy";
import {normalizeAvatar} from "@/lib/avatar-image";

export function ProfileAvatarEditor(){
  const user=useCurrentAvatar(),router=useRouter(),input=useRef<HTMLInputElement>(null),lock=useRef(false);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState(false);
  async function change(file?:File,remove=false){
    if(lock.current||(!file&&!remove))return;
    lock.current=true;setBusy(true);setMessage("");setError(false);
    try{
      const body=remove?undefined:await normalizeAvatar(file!);
      const response=await fetch("/api/profile/avatar",{method:remove?"DELETE":"POST",...(body?{headers:{"Content-Type":"image/jpeg"},body}:{})});
      const result=await response.json();
      if(!response.ok)throw Error(result.error||"Profilbild konnte nicht gespeichert werden.");
      if(result.image!==null&&!avatarVersion(result.image))throw Error("Ungültige Serverantwort.");
      user.setImage(result.image);
      setMessage(remove?"Profilbild entfernt.":"Profilbild gespeichert.");
      router.refresh();
    }catch(e){setError(true);setMessage(e instanceof Error?e.message:"Profilbild konnte nicht gespeichert werden.");}
    finally{lock.current=false;setBusy(false);if(input.current)input.current.value="";}
  }
  function select(e:ChangeEvent<HTMLInputElement>){void change(e.target.files?.[0]);}
  return <section className="portal-avatar-editor" aria-label="Profilbild">
    <UserAvatar size={84}/>
    <div className="stack">
      <strong>Profilbild</strong>
      <p className="muted">JPG, PNG oder WebP · maximal 5 MB. Das Bild wird quadratisch zugeschnitten und direkt gespeichert.</p>
      <div className="portal-avatar-actions">
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={select} disabled={busy}/>
        <button type="button" className="secondary" disabled={busy} onClick={()=>input.current?.click()}>{busy?"Speichert …":avatarVersion(user.image)?"Bild austauschen":"Bild hochladen"}</button>
        {avatarVersion(user.image)&&<button type="button" className="secondary" disabled={busy} onClick={()=>void change(undefined,true)}>Bild entfernen</button>}
      </div>
      {message&&<small role="status" className={error?"error":"success"}>{message}</small>}
    </div>
  </section>;
}
