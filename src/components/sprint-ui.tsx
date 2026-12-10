"use client";
import { useEffect, useRef } from "react";
import type { SprintOrder, SprintRole, SprintRow, SprintStatus } from "@/lib/sprint-policy";
import { statusLabel } from "@/lib/sprint-policy";
import "./sprints.css";

export type SprintListRow = SprintRow & { teamName: string | null; members: string[] };
export type SprintListData = { version: 1; rows: SprintListRow[]; viewer: { personId: string; role: SprintRole }; teams: { id: string; name: string; members: number }[] };
export type SprintDetailData = { version: 1; order: SprintOrder; canAct: boolean; teamName: string | null; members: { id: string; name: string }[]; blocked?: string[]; overdue?: string[]; resumed?: boolean };

export class SprintApiError extends Error { constructor(public readonly status: number, message: string) { super(message); } }

/** Ein Aufruf je Klick; Schreibvorgänge werden nie automatisch wiederholt. */
export async function sprintApi<T>(query: string, body?: object): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/api/workforce/sprints" + query, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" } : { cache: "no-store" });
  } catch { throw new SprintApiError(0, body ? "Sprint-Aktion nicht bestätigt. Bitte den Stand neu laden und prüfen." : "Team-Sprints nicht erreichbar."); }
  let data: { version?: unknown; error?: unknown } | null = null;
  try { data = await response.json(); } catch { /* unten */ }
  if (!response.ok || data?.version !== 1) throw new SprintApiError(response.status, typeof data?.error === "string" ? data.error : "Team-Sprints nicht erreichbar.");
  return data as T;
}

/** Nachladen bei Rückkehr in den sichtbaren Tab und – nur solange etwas läuft – begrenztes Polling. */
export function useSprintSync(load: () => void, { active, intervalMs, maxPolls }: { active: boolean; intervalMs: number; maxPolls: number }) {
  const last = useRef(0), polls = useRef(0), loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    const run = () => { last.current = Date.now(); loadRef.current(); };
    const onVisible = () => { if (document.visibilityState === "visible" && Date.now() - last.current > 15000) { polls.current = 0; run(); } };
    document.addEventListener("visibilitychange", onVisible);
    const timer = active ? window.setInterval(() => {
      if (document.visibilityState === "visible" && polls.current < maxPolls) { polls.current++; run(); }
    }, intervalMs) : 0;
    return () => { document.removeEventListener("visibilitychange", onVisible); if (timer) window.clearInterval(timer); };
  }, [active, intervalMs, maxPolls]);
  return () => { polls.current = 0; last.current = Date.now(); };
}

export const initials = (s: string) => s.trim().split(/\s+/).slice(0, 2).map(x => x[0]?.toUpperCase()).join("") || "–";
export const when = (v: string | null | undefined) => v ? new Date(v).toLocaleString("de-DE", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "–";
export const pct = (a: number, b: number | null) => !b ? 0 : Math.max(0, Math.min(100, Math.round(a / b * 100)));

export function StatusPill({ status, dark = false }: { status: SprintStatus; dark?: boolean }) {
  return <span className="sprint-pill" data-status={status} data-dark={dark}>{status === "stopped" ? "■" : "●"} {statusLabel[status]}</span>;
}
export function Meter({ value, tone = "run" }: { value: number; tone?: "done" | "run" | "warn" }) {
  return <span className="sprint-meter" data-tone={tone}><span style={{ width: value + "%" }} /></span>;
}
export function Avatars({ names, size = "md" }: { names: string[]; size?: "sm" | "md" }) {
  return <span className="sprint-avatars" data-size={size}>{names.slice(0, 6).map((n, i) => <span key={n} className="sprint-avatar" data-tone={i % 4} title={n}>{initials(n)}</span>)}</span>;
}
