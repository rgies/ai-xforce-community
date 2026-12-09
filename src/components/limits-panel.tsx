"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { shouldAutoSync } from "@/lib/config-auto-sync";
import { LIMIT_KINDS, LIMIT_LABELS, MAX_LIMIT, parsePortalLimits, sameLimits, validLimit, type LimitKind, type PortalLimits } from "@/lib/portal-limits-policy";

type Usage = Record<LimitKind, number | null>;
type Draft = Record<LimitKind, string>;
const toDraft = (limits: PortalLimits): Draft => Object.fromEntries(LIMIT_KINDS.map(k => [k, String(limits[k])])) as Draft;
function fromDraft(draft: Draft): PortalLimits | null {
  try { return parsePortalLimits(Object.fromEntries(LIMIT_KINDS.map(k => [k, /^\d+$/.test(draft[k]) ? Number(draft[k]) : NaN]))); } catch { return null; }
}

export function LimitsPanel() {
  const [base, setBase] = useState<PortalLimits | null>(null), [defaults, setDefaults] = useState<PortalLimits | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null), [draft, setDraft] = useState<Draft | null>(null);
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false);
  const [error, setError] = useState(""), [message, setMessage] = useState("");
  const lastAttempt = useRef(0), sequence = useRef(0), blocked = useRef(true);
  const parsed = draft ? fromDraft(draft) : null;
  const dirty = !!(base && draft && (!parsed || !sameLimits(base, parsed)));
  blocked.current = dirty || loading || saving;

  const load = useCallback(async () => {
    const seq = ++sequence.current; lastAttempt.current = Date.now(); setLoading(true); setError("");
    try {
      const res = await fetch("/api/limits", { cache: "no-store" }), data = await res.json();
      if (!res.ok) throw Error(data.error || "Limits nicht verfügbar.");
      const limits = parsePortalLimits(data.limits), standard = parsePortalLimits(data.defaults);
      if (seq !== sequence.current) return;
      setBase(limits); setDefaults(standard); setUsage(data.usage as Usage); setDraft(toDraft(limits));
    } catch (e) { if (seq === sequence.current) setError(e instanceof Error ? e.message : "Limits nicht verfügbar."); }
    finally { if (seq === sequence.current) setLoading(false); }
  }, []);
  useEffect(() => {
    void load();
    const onVisible = () => { if (shouldAutoSync({ now: Date.now(), lastAttempt: lastAttempt.current, visible: document.visibilityState === "visible", blocked: blocked.current })) void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { ++sequence.current; document.removeEventListener("visibilitychange", onVisible); };
  }, [load]);

  async function save() {
    if (!base || !parsed || !dirty || saving) return;
    setSaving(true); setError(""); setMessage("");
    try {
      const res = await fetch("/api/limits", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expected: base, changes: parsed }) });
      const data = await res.json();
      if (!res.ok) throw Error(data.error || "Speichern nicht bestätigt.");
      const saved = parsePortalLimits(data.limits);
      if (!sameLimits(saved, parsed)) throw Error("Speichern nicht eindeutig bestätigt. Bitte Stand prüfen.");
      setBase(saved); setDraft(toDraft(saved)); setMessage("Limits gespeichert."); lastAttempt.current = Date.now();
    } catch (e) { setError(e instanceof Error ? e.message : "Speichern nicht eindeutig bestätigt."); }
    finally { setSaving(false); }
  }

  return <section className="panel stack">
    <h2>Limits der Installation</h2>
    <p className="muted">Höchstanzahl, die im Portal angelegt werden darf. Ist ein Limit erreicht, sperrt das Portal weitere Anlagen; Bestehendes bleibt unverändert. Direkt in n8n Angelegtes zählt mit, wird aber nicht blockiert.</p>
    {loading && !base && <p role="status" className="muted">Limits werden gelesen…</p>}
    {draft && defaults && <form className="stack" onSubmit={e => { e.preventDefault(); void save(); }}>
      <div className="form-grid">{LIMIT_KINDS.map(kind => {
        const value = draft[kind], current = usage?.[kind] ?? null, limit = Number(value);
        const over = current !== null && /^\d+$/.test(value) && current > limit;
        return <label key={kind}>{LIMIT_LABELS[kind]}
          <input type="number" inputMode="numeric" min={0} max={MAX_LIMIT} step={1} required value={value} disabled={saving}
            aria-invalid={!/^\d+$/.test(value) || !validLimit(limit)}
            onChange={e => { setDraft({ ...draft, [kind]: e.target.value }); setMessage(""); }} />
          <small className="muted">Aktuell: {current === null ? "nicht verfügbar" : current} · Standard: {defaults[kind]}{over ? " · bereits über dem Limit" : ""}</small>
        </label>;
      })}</div>
      {dirty && !parsed && <p role="alert" className="error">Bitte ganze Zahlen von 0 bis 10.000 eingeben.</p>}
      <div className="actions">
        <button type="submit" disabled={saving || !dirty || !parsed}>{saving ? "Speichert…" : "Limits speichern"}</button>
        <button type="button" className="secondary" disabled={saving || sameLimits(parsed ?? defaults, defaults) && !!parsed} onClick={() => { setDraft(toDraft(defaults)); setMessage(""); }}>Standardwerte einsetzen</button>
        <button type="button" className="secondary" disabled={saving || !dirty} onClick={() => { if (base) setDraft(toDraft(base)); setMessage(""); }}>Änderungen verwerfen</button>
      </div>
    </form>}
    {error && <p role="alert" className="error">{error}</p>}
    {error && <button type="button" className="secondary" disabled={loading || saving} onClick={() => void load()}>Stand prüfen</button>}
    {message && <p role="status" className="success">{message}</p>}
  </section>;
}
