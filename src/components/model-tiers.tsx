"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { MODEL_TIERS, TIER_LABELS, type ModelTier } from "@/lib/usage-policy";
import "./usage.css";

type State = { revision: number; modelTiers: Record<string, ModelTier>; tierWeights: Record<ModelTier, number> };
/** Modellstufen der Verbrauchsmessung. Ein Klick speichert; ohne Messung in n8n (`state` null) zeigt der Modellkatalog keine Stufen. */
export function useModelTiers() {
  const [state, setState] = useState<State | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const sequence = useRef(0);
  const load = useCallback(async () => {
    const seq = ++sequence.current;
    try { const res = await fetch("/api/usage/settings?view=tiers", { cache: "no-store" }); if (res.ok) { const data = await res.json() as State; if (seq === sequence.current) setState(data); } }
    catch { /* Stufen sind eine Zusatzangabe; der Modellkatalog bleibt nutzbar. */ }
  }, []);
  useEffect(() => { void load(); return () => { ++sequence.current; }; }, [load]);
  async function choose(id: string, tier: ModelTier) {
    const key = id.toLowerCase();
    if (!state || busy || state.modelTiers[key] === tier) return;
    setBusy(true); setError("");
    try {
      const modelTiers = { ...state.modelTiers, [key]: tier };
      const res = await fetch("/api/usage/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expectedRevision: state.revision, modelTiers }) });
      const data = await res.json();
      if (!res.ok) throw Error(data.error || "Speichern nicht bestätigt.");
      setState({ ...state, revision: data.revision, modelTiers });
    } catch (e) { setError(e instanceof Error ? e.message : "Speichern nicht bestätigt."); await load(); }
    finally { setBusy(false); }
  }
  return { state, busy, error, choose };
}
export function ModelTierControl({ id, tiers }: { id: string; tiers: ReturnType<typeof useModelTiers> }) {
  if (!tiers.state) return null;
  const current = tiers.state.modelTiers[id.toLowerCase()];
  return <span className="usage-tier" role="group" aria-label={"Verbrauchsstufe von " + id}>{MODEL_TIERS.map(t =>
    <button key={t} type="button" aria-pressed={current === t} disabled={tiers.busy} onClick={() => void tiers.choose(id, t)}>{TIER_LABELS[t]}</button>)}</span>;
}
