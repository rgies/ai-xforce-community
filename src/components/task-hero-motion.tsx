"use client";
import {useHeroMotionVisibility} from "./use-hero-motion-visibility";

/** Decorative animation, intentionally unrelated to real execution counts. */
export function TaskHeroMotion({enabled=true}:{enabled?:boolean}){
 const {ref,visible}=useHeroMotionVisibility();
 return <figure ref={ref} className="task-hero-motion" data-animate={enabled&&visible} aria-hidden="true">
  <svg viewBox="0 0 430 230" fill="none">
   <g stroke="#86add8" opacity=".10">{Array.from({length:7},(_,i)=><path key={i} d={"M22 "+(28+i*29)+"H408"}/>)}{Array.from({length:13},(_,i)=><path key={i} d={"M"+(35+i*30)+" 18V202"}/>)}</g>
   <path d="M92 106H151M279 106H338" stroke="#90b9e8" strokeWidth="1.5" strokeDasharray="4 5" opacity=".65"/>
   <path d="M106 68Q145 19 214 19T323 68M106 144Q145 193 214 193T323 144" stroke="#83aad9" strokeOpacity=".2"/>
   <g transform="translate(24 66)">
    <rect x="14" y="-8" width="56" height="72" rx="8" fill="#284866" stroke="#749ac1" strokeOpacity=".55"/>
    <rect x="7" y="-3" width="56" height="72" rx="8" fill="#294965" stroke="#90b9e5" strokeOpacity=".65"/>
    <rect width="56" height="72" rx="8" fill="#345674" stroke="#accded" strokeOpacity=".8"/>
    <rect x="10" y="12" width="12" height="12" rx="2" stroke="#9fc6ec"/>
    <path d="M29 15H45M29 21H40M11 35H45M11 43H39M11 51H32" stroke="#a9cbea" strokeLinecap="round" strokeWidth="2" opacity=".8"/>
    <circle cx="45" cy="61" r="3" fill="#e9a365"/>
   </g>
   <g>
    <circle cx="215" cy="106" r="63" stroke="#6e9ac6" strokeOpacity=".22"/>
    <circle cx="215" cy="106" r="53" fill="#274668" stroke="#769dc7" strokeOpacity=".55"/>
    <g className="task-motion-core"><circle cx="215" cy="106" r="62" stroke="#e9a365" strokeWidth="1.8" strokeDasharray="34 355" strokeLinecap="round"/><circle cx="215" cy="44" r="3.5" fill="#ffc48b"/><circle cx="215" cy="168" r="3.5" fill="#9cc8ff"/></g>
    <circle cx="215" cy="106" r="41" stroke="#9cc8ff" strokeOpacity=".3" strokeDasharray="2 6"/>
    <rect x="193" y="78" width="44" height="56" rx="7" fill="#193853" stroke="#c3ddf9" strokeOpacity=".9"/>
    <rect x="204" y="72" width="22" height="12" rx="4" fill="#335b7e" stroke="#c3ddf9" strokeOpacity=".85"/>
    <path d="M201 94l3 3 6-7M215 94h13M201 106l3 3 6-7M215 106h13M201 118h8M215 118h13" stroke="#d7eaff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"/>
    <circle cx="250" cy="138" r="4" fill="#f3b16c"/>
   </g>
   <g transform="translate(345 72)">
    <rect x="8" y="-7" width="53" height="69" rx="8" fill="#25495d" stroke="#709da9" strokeOpacity=".6"/>
    <rect width="53" height="69" rx="8" fill="#2d5869" stroke="#9cd8cc" strokeOpacity=".85"/>
    <g className="task-motion-check"><circle cx="26.5" cy="24" r="14" fill="#65c5ad" fillOpacity=".15" stroke="#83d7c0"/><path d="M19 24l5 5 10-12" stroke="#baf4e1" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"/></g>
    <path d="M11 48H42M11 56H34" stroke="#aadbd5" strokeOpacity=".7" strokeLinecap="round" strokeWidth="2"/>
   </g>
   <g className="task-motion-card"><rect x="91" y="99" width="18" height="14" rx="3" fill="#dca56d" stroke="#ffd19e"/><path d="M96 104h8M96 108h5" stroke="#714b30" strokeWidth="1.2" strokeLinecap="round"/></g>
   <g className="task-motion-card task-motion-out"><rect x="274" y="99" width="18" height="14" rx="3" fill="#72bda9" stroke="#c3f1e0"/><path d="M279 106l3 3 5-6" stroke="#244d4b" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></g>
   <g fontSize="10" fontWeight="600" letterSpacing="1.4" textAnchor="middle" fill="#bad0e6"><text x="54" y="177">AUFTRAG</text><text x="215" y="188">BEARBEITUNG</text><text x="371" y="177">ERGEBNIS</text></g>
  </svg>
  <figcaption>Symbolischer Aufgabenfluss</figcaption>
 </figure>;
}
