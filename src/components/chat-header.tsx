"use client";
import {useEffect,useState} from "react";
import {useHeroMotionVisibility} from "./use-hero-motion-visibility";
import "./chat-header.css";

/** Compact chat header. The flow graphic is symbolic and never shows actual agent activity;
 *  it only animates while visible, in a visible tab and without reduced motion. */
export function ChatHeader(){
 const {ref,visible}=useHeroMotionVisibility();
 const [reduced,setReduced]=useState(true);
 useEffect(()=>{
  const query=window.matchMedia("(prefers-reduced-motion: reduce)");
  const update=()=>setReduced(query.matches);
  update();query.addEventListener("change",update);
  return()=>query.removeEventListener("change",update);
 },[]);
 const animate=visible&&!reduced;
 return <header ref={ref} className="xf-chat-header">
  <div className="xf-chat-header__copy">
   <p className="xf-chat-header__eyebrow">AI-XFORCE · COMMUNICATION</p>
   <h1 className="xf-chat-header__title">Chat</h1>
   <p className="xf-chat-header__description">Tausche dich mit deinen KI-Mitarbeitern und Teams aus.</p>
  </div>
  <img className="xf-chat-header__art" src={animate?"/images/xforce-chat-flow.svg":"/images/xforce-chat-flow-static.svg"}
   alt="" aria-hidden="true" draggable={false} width={650} height={128} data-animate={animate}/>
 </header>;
}
