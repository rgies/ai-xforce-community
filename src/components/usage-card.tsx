"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { UsageBadge, UsageMeterView } from "@/components/usage-meter";
import { shouldAutoSync } from "@/lib/config-auto-sync";
import { WARN_PERCENT, type UsageCardView, type UsageMode } from "@/lib/usage-policy";

/** „Mein Verbrauch“ auf der Übersicht. Ohne Messung in n8n bleibt die Karte weg; ein Fehler zeigt nie 0 %. */
export function UsageCard() {
  const [usage, setUsage] = useState<UsageCardView & { mode: UsageMode } | null>(null), [error, setError] = useState(false);
  const lastAttempt = useRef(0), sequence = useRef(0), loading = useRef(false);
  const load = useCallback(async () => {
    const seq = ++sequence.current; lastAttempt.current = Date.now(); loading.current = true;
    try {
      const response = await fetch("/api/usage", { cache: "no-store" }), data = await response.json();
      if (seq !== sequence.current) return;
      if (!response.ok) throw Error();
      setUsage(data.available ? { ...data.usage as UsageCardView, mode: data.mode as UsageMode } : null); setError(false);
    } catch { if (seq === sequence.current) setError(true); }
    finally { if (seq === sequence.current) loading.current = false; }
  }, []);
  useEffect(() => {
    void load();
    const onVisible = () => { if (shouldAutoSync({ now: Date.now(), lastAttempt: lastAttempt.current, visible: document.visibilityState === "visible", blocked: loading.current })) void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { ++sequence.current; document.removeEventListener("visibilitychange", onVisible); };
  }, [load]);
  if (!usage) return error ? <section className="mc-card usage-card"><div className="usage-head"><h2>Mein Verbrauch</h2></div><p className="usage-note" role="status">Gerade nicht verfügbar.</p></section> : null;
  const top = Math.max(usage.h4?.percent ?? 0, usage.d7?.percent ?? 0);
  return <section className="mc-card usage-card" aria-labelledby="usage-title">
    <div className="usage-head"><h2 id="usage-title">Mein Verbrauch</h2><UsageBadge preset={usage.preset} /></div>
    {usage.h4 && usage.d7 ? <>
      {top >= WARN_PERCENT && <p className="usage-hint" role="status">{usage.mode === "enforce" ? top >= 100 ? "Dein Limit ist erreicht. Neue Anfragen pausieren bis zum Reset, laufende Arbeit wird fertig." : "Dein Limit ist bald erreicht. Bei 100 % pausieren neue Anfragen bis zum Reset."
        : (top >= 100 ? "Dein Limit wäre erreicht." : "Dein Limit ist bald erreicht.") + " Der Verbrauch wird zurzeit nur gemessen, du kannst normal weiterarbeiten."}</p>}
      <div className="usage-meters"><UsageMeterView label="4 Stunden" meter={usage.h4} /><UsageMeterView label="7 Tage" meter={usage.d7} /></div>
      <p className="usage-note">Chats, KI-Aufträge und Team-Sprints, die du startest, zählen zusammen. Neue Läufe erscheinen nach ein bis zwei Minuten.</p>
    </> : <p className="usage-note">Für dich gilt kein persönliches Limit.</p>}
  </section>;
}
