"use client";
import {useHeroMotionVisibility} from "./use-hero-motion-visibility";

/** A symbolic conversation, never an indicator of actual agent activity. */
export function ChatHeroMotion(){
 const {ref,visible}=useHeroMotionVisibility();
 return <figure ref={ref} className="chat-hero-motion" data-animate={visible} aria-hidden="true">
  <svg viewBox="0 0 430 214" fill="none">
   <g stroke="#86add8" opacity=".10">{Array.from({length:6},(_,i)=><path key={i} d={"M22 "+(22+i*31)+"H408"}/>)}{Array.from({length:13},(_,i)=><path key={i} d={"M"+(35+i*30)+" 18V185"}/>)}</g>
   <path d="M92 76H166M264 126H338" stroke="#90b9e8" strokeWidth="1.5" strokeDasharray="4 5" opacity=".65"/>
   <path d="M107 48Q150 12 215 12T323 48M107 151Q150 185 215 185T323 151" stroke="#83aad9" strokeOpacity=".2"/>
   <g transform="translate(22 46)">
    <rect x="7" y="-6" width="70" height="62" rx="12" fill="#284866" stroke="#749ac1" strokeOpacity=".45"/>
    <path d="M12 0H60Q70 0 70 10V42Q70 52 60 52H25L11 63V52H10Q0 52 0 42V10Q0 0 12 0Z" fill="#345674" stroke="#b1d3f4" strokeOpacity=".85"/>
    <circle cx="17" cy="16" r="5" fill="#e9a365"/><path d="M29 16H56M12 29H56M12 37H44" stroke="#c3ddf9" strokeLinecap="round" strokeWidth="2" opacity=".85"/>
   </g>
   <g>
    <circle cx="215" cy="101" r="63" stroke="#6e9ac6" strokeOpacity=".22"/>
    <circle cx="215" cy="101" r="53" fill="#274668" stroke="#769dc7" strokeOpacity=".55"/>
    <g className="chat-motion-orbit"><circle cx="215" cy="101" r="62" stroke="#e9a365" strokeWidth="1.8" strokeDasharray="34 355" strokeLinecap="round"/><circle cx="215" cy="39" r="3.5" fill="#ffc48b"/><circle cx="215" cy="163" r="3.5" fill="#9cc8ff"/></g>
    <circle cx="215" cy="101" r="41" stroke="#9cc8ff" strokeOpacity=".3" strokeDasharray="2 6"/>
    <g stroke="#d7eaff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
     <path d="M193 82H220Q225 82 225 87V101Q225 106 220 106H204L194 114V106H193Q188 106 188 101V87Q188 82 193 82Z" fill="#193853"/>
     <path d="M213 107H235Q241 107 241 112V124Q241 129 235 129H233V136L223 129H213Q208 129 208 124V112Q208 107 213 107Z" fill="#335b7e"/>
     <path d="M196 91H217M196 97H211"/>
    </g>
    <g fill="#e9a365"><circle cx="216" cy="118" r="2" className="chat-motion-dot"/><circle cx="224" cy="118" r="2" className="chat-motion-dot"/><circle cx="232" cy="118" r="2" className="chat-motion-dot"/></g>
   </g>
   <g transform="translate(338 96)">
    <rect x="7" y="-6" width="70" height="57" rx="12" fill="#25495d" stroke="#709da9" strokeOpacity=".45"/>
    <path d="M10 0H60Q70 0 70 10V41Q70 51 60 51H59V62L45 51H10Q0 51 0 41V10Q0 0 10 0Z" fill="#2d5869" stroke="#9cd8cc" strokeOpacity=".85"/>
    <path d="M12 16H56M12 26H56M12 36H42" stroke="#baf4e1" strokeLinecap="round" strokeWidth="2" opacity=".85"/>
   </g>
   <g className="chat-motion-packet chat-motion-in"><rect x="94" y="69" width="19" height="14" rx="3" fill="#dca56d" stroke="#ffd19e"/><path d="M99 74h9M99 78h5" stroke="#714b30" strokeWidth="1.2" strokeLinecap="round"/></g>
   <g className="chat-motion-packet chat-motion-out"><rect x="265" y="119" width="19" height="14" rx="3" fill="#72bda9" stroke="#c3f1e0"/><path d="M270 124h9M270 128h5" stroke="#244d4b" strokeWidth="1.2" strokeLinecap="round"/></g>
   <g fontSize="10" fontWeight="600" letterSpacing="1.4" textAnchor="middle" fill="#bad0e6"><text x="57" y="153">ANFRAGE</text><text x="215" y="192">KI-DIALOG</text><text x="373" y="177">ANTWORT</text></g>
  </svg>
  <figcaption>Symbolischer Nachrichtenfluss</figcaption>
 </figure>;
}
