/** AI-XForce Generate Button v1.1 (Design: AI-XForce-Generate-Button-v1.1): kontrollierter KI-Button, führt selbst keine Requests aus. */
"use client";
import type { CSSProperties } from "react";
import "./ai-generate-button.css";

export type AIGenerateState = "idle" | "loading" | "success" | "error";
type Props = {
  state?: AIGenerateState;
  onGenerate: () => void;
  disabled?: boolean;
  size?: number;
  label?: string;
};
const descriptions = {
  idle: "KI-Vorschlag erstellen",
  loading: "KI erstellt einen Vorschlag …",
  success: "Vorschlag erstellt – erneut generieren",
  error: "Generierung fehlgeschlagen – erneut versuchen",
};
export function AIGenerateButton({
  state = "idle", onGenerate, disabled = false, size = 42, label,
}: Props) {
  const busy = state === "loading";
  const accessibleName = state === "idle" && label ? label : descriptions[state];
  return (
    <span className="xforce-generate"
      style={{ "--xfg-size": size + "px" } as CSSProperties}>
      <button type="button" className="xfg-button" data-state={state}
        disabled={disabled} aria-disabled={busy || disabled} aria-busy={busy}
        aria-label={accessibleName} title={accessibleName}
        onClick={() => { if (!busy && !disabled) onGenerate(); }}>
        <svg className="xfg-ring" viewBox="0 0 40 40" fill="none" aria-hidden="true">
          <circle cx="20" cy="20" r="18" stroke="currentColor" strokeOpacity=".16" strokeWidth="1.5"/>
          <path d="M20 2a18 18 0 0 1 18 18" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/>
        </svg>
        <svg className="xfg-glyph" viewBox="0 0 28 28" fill="none" stroke="currentColor"
          strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path className="xfg-doc" d="M13 4.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2V15"/>
          <path className="xfg-line" d="M9 10.5h5"/>
          <path className="xfg-line" d="M9 15h8"/>
          <path className="xfg-line" d="M9 19h8"/>
          <path className="xfg-idle-ki" d="M8.5 11.5v9M13.5 11.5l-5 4.5 5 4.5M17.5 12.5v8" strokeWidth="1.85"/>
          <g className="xfg-star">
            <path d="M20 2.5c0 3.8 1.7 5.5 5.5 5.5-3.8 0-5.5 1.7-5.5 5.5C20 9.7 18.3 8 14.5 8 18.3 8 20 6.3 20 2.5Z" fill="currentColor" fillOpacity=".14"/>
            <path d="M25 14v4m-2-2h4" strokeWidth="1.25"/>
          </g>
          <path className="xfg-check" d="m16 8 3.5 3.5 6-7" strokeWidth="2"/>
          <g className="xfg-error-mark"><path d="M21 3.5v6"/><circle cx="21" cy="12.5" r=".7" fill="currentColor"/></g>
        </svg>
      </button>
      <span className="xfg-sr-only" role="status" aria-live="polite">
        {state === "idle" ? "" : descriptions[state]}
      </span>
    </span>
  );
}
export default AIGenerateButton;
