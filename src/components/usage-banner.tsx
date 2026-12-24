"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { INBOX_EVENT } from "@/lib/approval-policy";
import { formatReset, parseBlock, type UsageBlock } from "@/lib/usage-policy";
import "./usage.css";

const REFRESH_MS = 60_000;
/** Steht auf jeder Seite, solange neue Anfragen pausieren. Kommt nach einem Sendeversuch sofort und verschwindet nach dem Reset von selbst. */
export function UsageBanner() {
  const [block, setBlock] = useState<UsageBlock | null>(null);
  const lastAttempt = useRef(0), loading = useRef(false);
  const load = useCallback(async () => {
    if (loading.current) return;
    loading.current = true; lastAttempt.current = Date.now();
    try {
      const response = await fetch("/api/usage", { cache: "no-store" });
      if (response.ok) { const data = await response.json(); setBlock(data.available ? parseBlock(data.block) : null); }
    } catch { /* Stand bleibt unverändert; n8n prüft selbst. */ }
    finally { loading.current = false; }
  }, []);
  useEffect(() => {
    void load();
    const due = () => { if (document.visibilityState === "visible" && Date.now() - lastAttempt.current >= REFRESH_MS) void load(); };
    const now = () => void load(), timer = window.setInterval(due, REFRESH_MS);
    document.addEventListener("visibilitychange", due); window.addEventListener(INBOX_EVENT, now);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", due); window.removeEventListener(INBOX_EVENT, now); };
  }, [load]);
  if (!block) return null;
  return <div className="usage-banner" role="status"><strong>{block.scope === "installation" ? "Oberlimit der Installation erreicht." : "Dein Verbrauchslimit ist erreicht."}</strong>{" "}
    <span>Neue Anfragen sind {formatReset(block.resetsAt)} wieder möglich. KI-Aufträge und Team-Sprints laufen dann von selbst weiter.</span></div>;
}
