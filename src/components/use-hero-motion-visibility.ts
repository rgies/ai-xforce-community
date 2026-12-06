"use client";
import {useEffect,useRef,useState} from "react";

/** Animate decorative hero graphics only while their element and browser tab are visible. */
export function useHeroMotionVisibility(){
 const ref=useRef<HTMLElement>(null);
 const [visible,setVisible]=useState(false);
 useEffect(()=>{
  const el=ref.current;if(!el)return;
  let intersects=typeof IntersectionObserver==="undefined";
  const update=()=>setVisible(intersects&&document.visibilityState==="visible");
  const observer=typeof IntersectionObserver==="undefined"?null:new IntersectionObserver(entries=>{intersects=entries.some(e=>e.isIntersecting);update();},{threshold:.05});
  observer?.observe(el);document.addEventListener("visibilitychange",update);update();
  return()=>{observer?.disconnect();document.removeEventListener("visibilitychange",update);};
 },[]);
 return {ref,visible};
}
