"use client";
import { formatReset, PRESET_LABELS, WARN_PERCENT, type UsageMeter, type UsagePreset } from "@/lib/usage-policy";
import "./usage.css";

export function UsageBar({ percent, label }: { percent: number; label: string }) {
  return <div className={"usage-bar" + (percent >= 100 ? " full" : percent >= WARN_PERCENT ? " warn" : "")} role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
    <i style={{ width: percent + "%" }} /></div>;
}
export function UsageBadge({ preset }: { preset: UsagePreset }) {
  return <span className={"usage-badge" + (preset === "none" ? " none" : "")}>{PRESET_LABELS[preset]}</span>;
}
export function UsageMeterView({ label, meter, note }: { label: string; meter: UsageMeter; note?: string }) {
  return <div><div className="usage-meter-top"><span>{label}</span><strong>{meter.percent}&nbsp;%</strong></div>
    <UsageBar percent={meter.percent} label={"Verbrauch " + label} />
    <p className="usage-note">{note ?? (meter.resetsAt ? "Wieder frei " + formatReset(meter.resetsAt) : "Startet mit deiner nächsten Anfrage")}</p></div>;
}
