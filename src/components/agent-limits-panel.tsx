"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { shouldAutoSync } from "@/lib/config-auto-sync";
import { MAX_ITERATIONS, MIN_ITERATIONS, validIterations } from "@/lib/agent-limits";

type View = { maxIterations: number | null; connectionRevision: string };

/** Laufzeitlimit der gemeinsamen Runtime. Der Wert liegt in n8n; das Portal pflegt ihn nur über die Fassade. */
export function AgentLimitsPanel() {
  const [base, setBase] = useState<View | null>(null), [draft, setDraft] = useState("");
  const [unsupported, setUnsupported] = useState(""), [loading, setLoading] = useState(true), [saving, setSaving] = useState(false);
  const [error, setError] = useState(""), [message, setMessage] = useState("");
  const lastAttempt = useRef(0), sequence = useRef(0), blocked = useRef(true);
  const value = /^\d+$/.test(draft) ? Number(draft) : NaN;
  const dirty = !!base && draft !== (base.maxIterations === null ? "" : String(base.maxIterations));
  blocked.current = dirty || loading || saving;

  const load = useCallback(async () => {
    const seq = ++sequence.current; lastAttempt.current = Date.now(); setLoading(true); setError("");
    try {
      const res = await fetch("/api/workforce/agent-limits", { cache: "no-store" }), data = await res.json();
      if (seq !== sequence.current) return;
      if (res.status === 404) { setUnsupported(data.error || "Die verbundene n8n-Fassade unterstützt Agentenlimits noch nicht."); setBase(null); return; }
      if (!res.ok) throw Error(data.error || "Agentenlimits nicht verfügbar.");
      if ((data.maxIterations !== null && !validIterations(data.maxIterations)) || typeof data.connectionRevision !== "string") throw Error("Agentenlimits nicht eindeutig verfügbar.");
      setUnsupported(""); setBase(data); setDraft(data.maxIterations === null ? "" : String(data.maxIterations));
    } catch (e) { if (seq === sequence.current) setError(e instanceof Error ? e.message : "Agentenlimits nicht verfügbar."); }
    finally { if (seq === sequence.current) setLoading(false); }
  }, []);
  useEffect(() => {
    void load();
    const onVisible = () => { if (shouldAutoSync({ now: Date.now(), lastAttempt: lastAttempt.current, visible: document.visibilityState === "visible", blocked: blocked.current })) void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { ++sequence.current; document.removeEventListener("visibilitychange", onVisible); };
  }, [load]);

  async function save() {
    if (!base || !dirty || !validIterations(value) || saving) return;
    setSaving(true); setError(""); setMessage("");
    try {
      const res = await fetch("/api/workforce/agent-limits", { method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connectionRevision: base.connectionRevision, expected: { maxIterations: base.maxIterations }, changes: { maxIterations: value } }) });
      const data = await res.json();
      if (!res.ok) throw Error(data.error || "Speichern nicht bestätigt.");
      if (data.maxIterations !== value) throw Error("Speichern nicht eindeutig bestätigt. Bitte Stand prüfen.");
      setBase(data); setDraft(String(data.maxIterations)); setMessage("Agentenlimit gespeichert. Gilt ab dem nächsten Auftrag."); lastAttempt.current = Date.now();
    } catch (e) { setError(e instanceof Error ? e.message : "Speichern nicht eindeutig bestätigt."); }
    finally { setSaving(false); }
  }

  return <section className="panel stack">
    <h2>Agentenausführung</h2>
    <p className="muted">Höchstzahl der Arbeitsschritte, die ein KI-Mitarbeiter der gemeinsamen Runtime pro Auftrag ausführen darf. Ein Arbeitsschritt ist eine Runde aus Überlegen und Werkzeugaufrufen. Ist das Limit erreicht, bricht der Auftrag ab. Höhere Werte erlauben umfangreichere Aufträge, können aber mehr kosten. Der Wert wird in n8n gespeichert und gilt auch ohne Portal.</p>
    {unsupported && <p role="status" className="muted">{unsupported}</p>}
    {loading && !base && !unsupported && <p role="status" className="muted">Agentenlimits werden gelesen…</p>}
    {base && <form className="stack" onSubmit={e => { e.preventDefault(); void save(); }}>
      <div className="form-grid">
        <label>Max. Arbeitsschritte pro Auftrag
          <input type="number" inputMode="numeric" min={MIN_ITERATIONS} max={MAX_ITERATIONS} step={1} value={draft} disabled={saving}
            placeholder="Standard der Runtime" aria-invalid={dirty && !validIterations(value)}
            onChange={e => { setDraft(e.target.value); setMessage(""); }} />
          <small className="muted">{base.maxIterations === null ? "Aktuell: Standard der Runtime" : `Aktuell: ${base.maxIterations}`} · erlaubt {MIN_ITERATIONS}–{MAX_ITERATIONS}</small>
        </label>
      </div>
      {dirty && !validIterations(value) && <p role="alert" className="error">Bitte eine ganze Zahl von {MIN_ITERATIONS} bis {MAX_ITERATIONS} eingeben.</p>}
      <div className="actions">
        <button type="submit" disabled={saving || !dirty || !validIterations(value)}>{saving ? "Speichert…" : "Agentenlimit speichern"}</button>
        <button type="button" className="secondary" disabled={saving || !dirty} onClick={() => { setDraft(base.maxIterations === null ? "" : String(base.maxIterations)); setMessage(""); }}>Änderungen verwerfen</button>
      </div>
    </form>}
    {error && <p role="alert" className="error">{error}</p>}
    {error && <button type="button" className="secondary" disabled={loading || saving} onClick={() => void load()}>Stand prüfen</button>}
    {message && <p role="status" className="success">{message}</p>}
  </section>;
}
