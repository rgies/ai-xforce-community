"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { shouldAutoSync } from "@/lib/config-auto-sync";
import { UsageMeterView } from "@/components/usage-meter";
import {
  creditsUsd, DEFAULT_PRESETS, formatCredits, formatReset, formatUsd, LARGE_RUN_CREDITS, PRESET_LABELS, readCreditInput, USAGE_PRESETS, usagePercent,
  type PriceBasis, type Presets, type UsagePreset, type UsageSettings,
} from "@/lib/usage-policy";

type View = Pick<UsageSettings, "defaultPreset" | "presets" | "revision" | "installLimit" | "installation" | "measuringSince" | "quality"> & { counts: Partial<Record<UsagePreset, number>> | null; price: PriceBasis };
type Draft = { presets: Record<string, { h4: string; d7: string }>; defaultPreset: UsagePreset; installLimit: string };
const DAYS_PER_MONTH = 365.25 / 12;
const draftPresets = (p: Presets): Draft["presets"] => Object.fromEntries(USAGE_PRESETS.map(k => [k, { h4: formatCredits(p[k].h4), d7: formatCredits(p[k].d7) }]));
const toDraft = (v: View): Draft => ({ presets: draftPresets(v.presets), defaultPreset: v.defaultPreset, installLimit: v.installLimit === null ? "" : formatCredits(v.installLimit) });
const same = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);
/** Gültiger Entwurf als Speicherwerte, sonst eine Meldung. */
function readDraft(d: Draft): { value: { presets: Presets; defaultPreset: UsagePreset; installLimit: number | null } } | { error: string } {
  const presets = {} as Presets;
  for (const k of USAGE_PRESETS) {
    const h4 = readCreditInput(d.presets[k].h4), d7 = readCreditInput(d.presets[k].d7);
    if (h4 === null || d7 === null) return { error: `${PRESET_LABELS[k]}: Bitte ganze Zahlen ab 1 eingeben.` };
    if (h4 > d7) return { error: `${PRESET_LABELS[k]}: 4 Stunden dürfen nicht über 7 Tagen liegen.` };
    presets[k] = { h4, d7 };
  }
  const installLimit = d.installLimit.trim() ? readCreditInput(d.installLimit) : null;
  if (d.installLimit.trim() && installLimit === null) return { error: "Oberlimit: Bitte eine ganze Zahl ab 1 eingeben oder leer lassen." };
  return { value: { presets, defaultPreset: d.defaultPreset, installLimit } };
}

export function UsageSettingsPanel() {
  const [base, setBase] = useState<View | null>(null), [draft, setDraft] = useState<Draft | null>(null);
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  const lastAttempt = useRef(0), sequence = useRef(0), blocked = useRef(true);
  const dirty = !!(base && draft && !same(toDraft(base), draft)), parsed = draft ? readDraft(draft) : null;
  blocked.current = dirty || loading || saving;
  const load = useCallback(async () => {
    const seq = ++sequence.current; lastAttempt.current = Date.now(); setLoading(true); setError("");
    try {
      const res = await fetch("/api/usage/settings", { cache: "no-store" }), data = await res.json();
      if (!res.ok) throw Error(data.error || "Verbrauchsdaten nicht verfügbar.");
      if (seq !== sequence.current) return;
      setBase(data as View); setDraft(toDraft(data as View));
    } catch (e) { if (seq === sequence.current) setError(e instanceof Error ? e.message : "Verbrauchsdaten nicht verfügbar."); }
    finally { if (seq === sequence.current) setLoading(false); }
  }, []);
  useEffect(() => {
    void load();
    const onVisible = () => { if (shouldAutoSync({ now: Date.now(), lastAttempt: lastAttempt.current, visible: document.visibilityState === "visible", blocked: blocked.current })) void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { ++sequence.current; document.removeEventListener("visibilitychange", onVisible); };
  }, [load]);
  const edit = (patch: Partial<Draft>) => { if (draft) { setDraft({ ...draft, ...patch }); setMessage(""); } };

  async function save() {
    if (!base || !parsed || !("value" in parsed) || !dirty || saving) return;
    setSaving(true); setError(""); setMessage("");
    try {
      const res = await fetch("/api/usage/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expectedRevision: base.revision, ...parsed.value }) });
      const data = await res.json();
      if (!res.ok) throw Error(data.error || "Speichern nicht bestätigt.");
      await load(); setMessage("Limits gespeichert.");
    } catch (e) { setError(e instanceof Error ? e.message : "Speichern nicht bestätigt. Bitte Stand prüfen."); }
    finally { setSaving(false); }
  }

  const price = base?.price, used = base?.installation ?? null, limit = draft ? readCreditInput(draft.installLimit) : null;
  const cost = (text: string) => { const n = readCreditInput(text); return n === null || !price ? null : <>etwa {formatCredits(n / LARGE_RUN_CREDITS)} große Läufe<br /><strong>bis {formatUsd(creditsUsd(n, price))}</strong></>; };
  return <div className="stack">
    {loading && !base && <p role="status" className="muted">Verbrauch wird gelesen…</p>}
    {base && draft && price && <form className="stack" onSubmit={e => { e.preventDefault(); void save(); }}>
      <section className="panel stack">
        <div className="usage-head"><h2>Betriebsart</h2><span className="usage-badge">Nur messen</span></div>
        <p className="muted">Der Verbrauch wird erfasst und angezeigt, aber niemand wird gesperrt. Gemessen seit {new Date(base.measuringSince).toLocaleDateString("de-DE")}. In den letzten 7 Tagen: {base.quality.measured} Läufe vollständig, {base.quality.partial} teilweise und {base.quality.unavailable} nicht messbar.</p>
      </section>
      <section className="panel usage-install">
        <div className="stack"><h2>Oberlimit der Installation</h2>
          <p className="usage-note">Soll für alle Läufe von KI-Mitarbeitern zusammen gelten, auch für E-Mail, Plugins und Benutzer ohne Limit. Zurzeit nur Anzeige, ohne Sperre und Benachrichtigung.</p>
          <label>Credits je 7 Tage<input inputMode="numeric" value={draft.installLimit} disabled={saving} placeholder="Kein Oberlimit" onChange={e => edit({ installLimit: e.target.value })} />
            <small className="muted">Leer lassen für kein Oberlimit.{limit !== null && <> Höchstens etwa {formatUsd(creditsUsd(limit, price))} je 7 Tage, rund {formatUsd(creditsUsd(limit, price) / 7 * DAYS_PER_MONTH)} im Monat.</>}</small></label></div>
        <div>{!used ? <p className="usage-note">In diesem Zeitraum wurde noch nichts verbraucht.</p> : <>
          {base.installLimit !== null ? <UsageMeterView label="Aktuell verbraucht" meter={{ percent: usagePercent(used.credits, base.installLimit), resetsAt: used.resetsAt }}
            note={`${formatCredits(used.credits)} von ${formatCredits(base.installLimit)} Credits, etwa ${formatUsd(creditsUsd(used.credits, price))}. Neu ${formatReset(used.resetsAt)}.`} />
            : <><div className="usage-meter-top"><span>Aktuell verbraucht</span><strong>{formatCredits(used.credits)}</strong></div><p className="usage-note">Credits, etwa {formatUsd(creditsUsd(used.credits, price))}. Neu {formatReset(used.resetsAt)}.</p></>}
          <div className="usage-row"><span>Benutzer</span><strong>{formatCredits(used.credits - (used.withoutPerson ?? 0))}</strong></div>
          <div className="usage-row"><span>Ohne Person (E-Mail, Plugins)</span><strong>{formatCredits(used.withoutPerson ?? 0)}</strong></div></>}</div>
      </section>
      <section className="panel stack">
        <h2>Presets für Benutzer</h2>
        <p className="usage-note">Budget je Benutzer in Credits. Benutzer sehen nur Prozentwerte. Zuweisen kannst du ein Preset unter Einstellungen → Benutzer.</p>
        <div className="usage-presets">
          {USAGE_PRESETS.map(k => <div key={k} className="usage-preset"><strong>{PRESET_LABELS[k]}</strong>
            {(["h4", "d7"] as const).map(kind => <label key={kind}>{kind === "h4" ? "4 Stunden" : "7 Tage"}
              <input inputMode="numeric" value={draft.presets[k][kind]} disabled={saving} aria-label={`${PRESET_LABELS[k]}, Credits je ${kind === "h4" ? "4 Stunden" : "7 Tage"}`} aria-invalid={readCreditInput(draft.presets[k][kind]) === null}
                onChange={e => edit({ presets: { ...draft.presets, [k]: { ...draft.presets[k], [kind]: e.target.value } } })} />
              <small>{cost(draft.presets[k][kind])}</small></label>)}
            <span className="usage-preset-count">{base.counts ? `${base.counts[k] ?? 0} Benutzer` : ""}</span></div>)}
          <div className="usage-preset"><strong>{PRESET_LABELS.none}</strong><span className="usage-note usage-preset-none">Kein persönliches Limit, nur das Oberlimit der Installation</span><span className="usage-preset-count">{base.counts ? `${base.counts.none ?? 0} Benutzer` : ""}</span></div>
        </div>
        <p className="usage-note">Schätzung: 1.000 Credits kosten etwa {formatUsd(price.usdPer1000)}. {price.source === "invoice"
          ? `Berechnet aus OpenAI-Rechnung und gemessenem Verbrauch an ${price.days} vollen Tagen. Claude und Gemini sind darin nur über ihre Modellstufe angenähert.`
          : "Das ist ein Startwert. Nach sieben gemessenen Tagen wird er aus der OpenAI-Rechnung berechnet, wenn der OpenAI-Admin-Schlüssel eingerichtet ist."}</p>
        <label>Standard für neue Benutzer und alle ohne eigene Zuweisung<select value={draft.defaultPreset} disabled={saving} onChange={e => edit({ defaultPreset: e.target.value as UsagePreset })}>
          {[...USAGE_PRESETS, "none" as const].map(k => <option key={k} value={k}>{PRESET_LABELS[k]}</option>)}</select></label>
        {dirty && parsed && "error" in parsed && <p role="alert" className="error">{parsed.error}</p>}
        <div className="actions">
          <button type="submit" disabled={saving || !dirty || !parsed || "error" in parsed}>{saving ? "Speichert…" : "Limits speichern"}</button>
          <button type="button" className="secondary" disabled={saving} onClick={() => edit({ presets: draftPresets(DEFAULT_PRESETS) })}>Standardwerte einsetzen</button>
          <button type="button" className="secondary" disabled={saving || !dirty} onClick={() => { setDraft(toDraft(base)); setMessage(""); }}>Änderungen verwerfen</button>
        </div>
      </section>
    </form>}
    {error && <p role="alert" className="error">{error}</p>}
    {error && <button type="button" className="secondary" disabled={loading || saving} onClick={() => void load()}>Stand prüfen</button>}
    {message && <p role="status" className="success">{message}</p>}
  </div>;
}
