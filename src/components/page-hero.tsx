import type {ReactNode} from "react";
import "./page-hero.css";
type Motif="team"|"chat"|"knowledge"|"tasks"|"users";
export function PageHero({eyebrow,title,description,motif,children,visual,action}:{eyebrow:string;title:string;description:string;motif:Motif;children?:ReactNode;visual?:ReactNode;action?:ReactNode}){
  const art=visual??<svg className="xf-hero-motif" viewBox="0 0 300 180" aria-hidden="true">
      <g fill="none" stroke="#90b8eb" strokeOpacity=".24"><ellipse cx="150" cy="90" rx="112" ry="64"/><ellipse cx="150" cy="90" rx="85" ry="47" transform="rotate(-32 150 90)"/><ellipse cx="150" cy="90" rx="85" ry="47" transform="rotate(32 150 90)"/><circle cx="150" cy="90" r="44"/><path d="M45 80L150 90 223 42M82 143L150 90 245 116M150 90 110 25"/></g>
      <g fill="#9cc8ff">{[[45,80],[223,42],[82,143],[245,116],[110,25]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r={i%2?3:5}/>)}</g>
      <circle cx="150" cy="90" r="32" fill="#284a70" stroke="#9cc8ff" strokeOpacity=".65"/>
      <g fill="none" stroke="#e1efff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">{motif==="tasks"?<><rect x="138" y="75" width="24" height="31" rx="3"/><rect x="144" y="71" width="12" height="7" rx="2" fill="#284a70"/><path d="M142 84l2 2 3-4M151 85h7M142 92l2 2 3-4M151 93h7M142 100l2 2 3-4M151 101h7"/></>:motif==="chat"?<><path d="M135 77H165V97H150L140 104V97H135Z"/><path d="M142 85H158M142 91H153"/></>:motif==="knowledge"?<><path d="M150 75V105M136 79L150 86 164 79M136 101L150 94 164 101"/><circle cx="136" cy="79" r="3"/><circle cx="164" cy="79" r="3"/><circle cx="136" cy="101" r="3"/><circle cx="164" cy="101" r="3"/></>:motif==="users"?<><circle cx="150" cy="82" r="7"/><path d="M137 104V100Q150 88 163 100V104"/></>:<><circle cx="150" cy="82" r="6"/><path d="M138 103V98Q150 87 162 98V103"/><circle cx="133" cy="85" r="4"/><circle cx="167" cy="85" r="4"/><path d="M123 101V97Q130 91 135 95M177 101V97Q170 91 165 95"/></>}</g>
    </svg>;
  return <section className={(motif==="tasks"?"mc-hero xf-page-hero xf-task-hero":"mc-hero xf-page-hero")+(action?" xf-page-hero-action":"")}>
    <div><div className="mc-eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p>{children}</div>
    {action?<div className="xf-hero-side">{art}{action}</div>:art}
  </section>;
}
