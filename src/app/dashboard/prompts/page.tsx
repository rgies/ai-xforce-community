import { getAuth } from "@/lib/auth";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { PromptManager } from "@/components/prompt-manager";
export const dynamic="force-dynamic";
export default async function PromptsPage(){
  const session=await getAuth().api.getSession({headers:await headers()});
  if(!session)redirect("/login");
  if(!String(session.user.role??"user").split(",").includes("admin"))notFound();
  return <section className="stack"><div className="eyebrow">ADMINISTRATION · WORKFORCE</div><h1>System Prompts</h1>
    <div className="prompt-hero">
      <div className="prompt-hero-copy">
        <div className="prompt-hero-kicker">EINE GEMEINSAME BASIS. INDIVIDUELLE EXPERTISE.</div>
        <h2>Das Betriebssystem deiner AI-Workforce</h2>
        <p>Der Master Prompt gibt deinen KI-Mitarbeitern ein gemeinsames Verständnis davon, wie sie denken, entscheiden, kommunizieren und Aufgaben ausführen. Er definiert verbindliche Regeln für Qualität, Zusammenarbeit, Datenschutz und den Einsatz von Tools.</p>
        <p>Jeder angebundene Agent verbindet diese gemeinsame Grundlage mit seiner eigenen Rolle und Expertise. Veröffentlichte Änderungen werden beim nächsten Prompt-Abruf wirksam.</p><p>Weitere von der angebundenen Workforce unterstützte Prompts, etwa für das Company Brain, können über dieselbe Versionsverwaltung gepflegt werden.</p>
      </div>
      <svg className="prompt-hero-art" viewBox="0 0 300 190" role="img" aria-label="Ein gemeinsamer Master Prompt verbindet drei individuelle KI-Agenten.">
        <defs><linearGradient id="promptCore" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#f9a45b"/><stop offset="1" stopColor="#ec7616"/></linearGradient></defs>
        <g fill="none" stroke="#7e99b8" strokeWidth="1.4" opacity=".65"><circle cx="150" cy="66" r="48"/><circle cx="150" cy="66" r="57" strokeDasharray="2 7"/><path d="M150 104v20M150 124H50v17M150 124v17M150 124h100v17" strokeLinejoin="round"/></g>
        <rect x="119" y="31" width="62" height="70" rx="15" fill="url(#promptCore)"/>
        <g stroke="#fff" strokeWidth="2.8" fill="none" strokeLinecap="round"><path d="M135 48h30M135 58h22M135 68h30M135 78h18"/></g>
        <text x="150" y="18" fill="#f5f8fc" fontSize="10" fontWeight="700" textAnchor="middle" letterSpacing="1.2">MASTER PROMPT</text>
        {[50,150,250].map(x=><g key={x}><rect x={x-22} y="141" width="44" height="35" rx="10" fill="#223e58" stroke="#7793ac"/><rect x={x-13} y="150" width="26" height="18" rx="5" fill="none" stroke="#dbe7f4" strokeWidth="1.5"/><circle cx={x-5} cy="157" r="2" fill="#f2a15b"/><circle cx={x+5} cy="157" r="2" fill="#f2a15b"/><path d={`M${x-4} 163h8`} stroke="#dbe7f4" strokeLinecap="round"/></g>)}
      </svg>
    </div>
    <PromptManager/></section>;
}
