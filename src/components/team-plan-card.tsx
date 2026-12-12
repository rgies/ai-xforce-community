"use client";
import { ChatMarkdown } from "@/components/chat-markdown";
import { canApproveTeam, canReviseTeam, isTeamBusy, type TeamRun, type TeamStatus } from "@/lib/team-contract";
const labels:Record<TeamStatus,string>={planning:"Planung läuft",draft:"Wartet auf Freigabe",approved:"Freigegeben",running:"Team arbeitet",completed:"Abgeschlossen",failed:"Planung fehlgeschlagen",blocked:"Blockiert",uncertain:"Status unklar"};
export function TeamPlanCard({run,teamName,disabled,onApprove,onRevise}:{run:TeamRun;teamName:string;disabled:boolean;onApprove:()=>void;onRevise:()=>void}){
  const done=run.results.filter(r=>r.status==="done").length,steps=run.plan?.steps??[];
  const completed=run.status==="completed";
  const finalResult=completed?run.results.find(r=>r.step===steps.length):undefined;
  const description=<>
    <p className="team-plan-goal">{run.goal}</p>
    {!!run.plan?.attachmentNames?.length&&<p className="team-plan-note">📎 Unterlagen dieses Plans: {run.plan.attachmentNames.join(" · ")}</p>}
    {run.plan?.teamMission&&<details className="team-plan-disclosure"><summary>Team-Mission dieses Plans</summary><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{run.plan.teamMission}</p></details>}
    {run.plan&&<div className="team-plan-lead"><div className="team-plan-lead-avatar" aria-hidden="true">{run.plan.leaderName.slice(0,1).toUpperCase()}</div><div><span className="eyebrow">DYNAMISCHE TEAMLEITUNG</span><strong>{run.plan.leaderName}</strong><p>{run.plan.leaderReason}</p></div></div>}
  </>;
  const progress=steps.length>0&&<>
      <div className="team-plan-progress"><span>{done} / {steps.length} Schritte abgeschlossen</span><span>{new Set(steps.map(s=>s.agentId)).size} KI-Mitarbeitende</span></div>
      <progress className="team-plan-meter" value={done} max={steps.length} aria-label="Team-Fortschritt"/>
  </>;
  const stepDetails=steps.length>0&&
      <ol className="team-plan-steps">
        {steps.map(s=>{
          const result=run.results.find(r=>r.step===s.step);
          const working=run.status==="running"&&run.currentStep===s.step&&!result;
          const state=result?.status??(working?"working":run.status==="uncertain"&&run.currentStep===s.step?"uncertain":"pending");
          const statusText=state==="done"?"Erledigt":state==="blocked"?"Blockiert":state==="uncertain"?"Unklar":state==="working"?"Arbeitet":"Offen";
          return <li key={s.step} className={"team-step "+state}>
            <span className="team-step-number">{state==="done"?"✓":s.step}</span>
            <div className="team-step-content"><div className="team-step-title"><strong>{s.title}</strong><span>{statusText}</span></div>
              <p className="team-step-agent">{s.agentName}{s.dependsOn.length?" · nach Schritt "+s.dependsOn.join(", "):""}{s.useAttachments?" · 📎 mit Originalunterlagen":""}</p>
              <p>{s.instruction}</p><p className="team-step-deliverable"><b>Ergebnis:</b> {s.deliverable}</p>
              {result&&!(completed&&s.step===steps.length)&&<details className="team-step-result" open={s.step===steps.length||result.status!=="done"?true:undefined}><summary>{s.step===steps.length?"Konsolidiertes Ergebnis":"Arbeitsergebnis"}</summary><ChatMarkdown text={result.output||"Kein bestätigtes Ergebnis."}/></details>}
            </div>
          </li>;
        })}
      </ol>;
  return <article className="team-plan" aria-label="Team Execution Plan">
    <div className="team-plan-header">
      <div className="team-plan-icon" aria-hidden="true">✦</div>
      <div className="team-plan-title"><div className="eyebrow">TEAM EXECUTION PLAN · V{run.revision} · @{teamName}</div><h2>{run.plan?.title||"Team-Auftrag"}</h2></div>
      <span className={"team-plan-status "+run.status}>{labels[run.status]}</span>
    </div>
    {completed ? <>
      {run.plan&&<p className="team-plan-compact-lead">Dynamische Teamleitung: <strong>{run.plan.leaderName}</strong></p>}
      {progress}
      <ol className="team-plan-checklist" aria-label="Abgeschlossene Schritte">
        {steps.map(s=><li key={s.step}><span aria-hidden="true">✓</span><strong>{s.title}</strong><small>{s.agentName}</small></li>)}
      </ol>
      <details className="team-plan-disclosure"><summary>Plan und Einzelergebnisse anzeigen</summary>
        <div className="team-plan-detail-body">{description}{stepDetails}</div>
      </details>
      {finalResult&&<details className="team-plan-disclosure team-plan-final"><summary>Konsolidiertes Ergebnis anzeigen</summary>
        <ChatMarkdown text={finalResult.output||"Kein bestätigtes Ergebnis."}/>
      </details>}
    </> : <>{description}{progress}{stepDetails}</>}

    {isTeamBusy(run)&&<p className="team-plan-note" role="status">Die Ausführung wird von n8n verwaltet. Du kannst den Chat wechseln oder den Browser schließen.</p>}
    {run.status==="uncertain"&&<p className="team-plan-note">Der letzte Schritt ist nicht bestätigt. Keine automatische Wiederholung; bitte Ausführung in n8n prüfen.</p>}
    {run.status==="blocked"&&<p className="team-plan-note">Der Plan wurde an einer Blockade gestoppt. Weitere Schritte werden nicht automatisch gestartet.</p>}
    {run.status==="failed"&&<p className="team-plan-note">Die Planung ist fehlgeschlagen. Es wurden keine Agenten gestartet; du kannst den Plan erneut anpassen.</p>}
    {(canApproveTeam(run)||canReviseTeam(run))&&<div className="team-plan-actions">
      {canApproveTeam(run)&&<button type="button" className="team-plan-approve" disabled={disabled} onClick={onApprove}>▶ Plan V{run.revision} freigeben &amp; starten</button>}
      {canReviseTeam(run)&&<button type="button" className="secondary" disabled={disabled} onClick={onRevise}>Plan anpassen</button>}
    </div>}
  </article>;
}
