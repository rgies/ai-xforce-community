"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { avatarSrc, initials } from "@/lib/avatar-policy";
type Identity = { id:string; name:string; image:string|null };
type Context = Identity & { setImage:(image:string|null)=>void };
const CurrentUser = createContext<Context|null>(null);
export function CurrentUserAvatarProvider({user,children}:{user:Identity;children:ReactNode}) {
  const [image,setImage]=useState(user.image);
  useEffect(()=>setImage(user.image),[user.image]);
  return <CurrentUser.Provider value={{...user,image,setImage}}>{children}</CurrentUser.Provider>;
}
export function useCurrentAvatar() {
  const user=useContext(CurrentUser);
  if (!user) throw Error("Benutzerprofil nicht verfügbar.");
  return user;
}
export function UserAvatar({userId,name,image,size=32}:{userId?:string;name?:string;image?:string|null;size?:number}) {
  const current=useContext(CurrentUser);
  const own=!!current&&(!userId||current.id===userId);
  const identity=own?current:{id:userId??"",name:name??"",image:image??null};
  const src=avatarSrc(identity.id,identity.image);
  const [failedSrc,setFailedSrc]=useState<string|null>(null);
  return <span className="portal-user-avatar" style={{width:size,height:size,fontSize:size*.36}} aria-hidden="true">
    {src&&src!==failedSrc?<img key={src} src={src} alt="" loading="lazy" decoding="async" onError={()=>setFailedSrc(src)}/>:initials(identity.name)}
  </span>;
}
