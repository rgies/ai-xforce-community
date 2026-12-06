import type {CSSProperties} from "react";
import {ignitionPoints} from "@/lib/dashboard-galaxy-policy";

/** Symbolic, deterministic loading graphic: no dummy teams, requests or timers. */
export function GalaxyIgnition({loading,count,multi,graphHeight}:{loading:boolean;count:number;multi:boolean;graphHeight:number}){
  const cy=multi?146:140;
  return <div className={"mc-ignition "+(loading?"mc-ignition-loading":"mc-ignition-resolve")} aria-hidden={!loading} role={loading?"status":undefined}>
    <svg viewBox={"0 0 350 "+graphHeight} aria-hidden="true">
      <g className="mc-ignition-orbits" style={{transformOrigin:"175px "+cy+"px"}}>
        <circle cx="175" cy={cy} r="83" fill="none" stroke="#90b5d5" strokeOpacity=".2" strokeDasharray="2 7"/>
        <circle cx="175" cy={cy} r="65" fill="none" stroke="#ed9a50" strokeOpacity=".55" strokeDasharray="38 18 2 15"/>
        <circle cx="175" cy={cy} r="104" fill="none" stroke="#7ca4c7" strokeOpacity=".15"/>
        <circle cx="240" cy={cy} r="3" fill="#ffc48b"/>
      </g>
      <circle cx="175" cy={cy} r="53" fill="#ed943f" fillOpacity=".06" stroke="#e9a363" strokeOpacity=".18"/>
      {ignitionPoints(count,multi).map((point,i)=><circle key={i} className="mc-ignition-particle" cx={point.x} cy={point.y} r={i%4===0?3.5:2.6} fill={i%3===0?"#ffe4bf":"#f5a657"} style={{"--ix":point.dx+"px","--iy":point.dy+"px","--ir":point.visible?1.6:.4,"--io":point.visible?.9:0,"--phase":i*.085+"s"} as CSSProperties}/>)}
      <text x="175" y={cy+126} textAnchor="middle" fill="#eab184" fontSize="9" letterSpacing="2">XFORCE IGNITION</text>
    </svg>
    {loading&&<span className="mc-live-legend">Deine Workforce wird geladen …</span>}
  </div>;
}
