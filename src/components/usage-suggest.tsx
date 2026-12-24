"use client";
import { useState } from "react";
import { AIGenerateButton } from "@/components/ai-generate-button";
import { UserDialog } from "@/components/user-dialog";
import { creditsUsd, formatCredits, formatUsd, PRESET_LABELS, USAGE_PRESETS, WEEKS_PER_MONTH, type PriceBasis, type UsageProposal } from "@/lib/usage-policy";

/** Vorgabe in Worten → Vorschlag. Übernommen wird nur ins Formular, gespeichert erst mit „Limits speichern“. */
export function UsageSuggest({ onClose, onApply }: { onClose: () => void; onApply: (proposal: UsageProposal) => void }) {
  const [text, setText] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [result, setResult] = useState<{ proposal: UsageProposal; price: PriceBasis } | null>(null);
  async function suggest() {
    if (!text.trim() || busy) return;
    setBusy(true); setError(""); setResult(null);
    try {
      const response = await fetch("/api/usage/suggest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) }), data = await response.json();
      if (!response.ok) throw Error(data.error || "Kein Vorschlag erhalten.");
      setResult(data);
    } catch (e) { setError(e instanceof Error ? e.message : "Kein Vorschlag erhalten."); }
    finally { setBusy(false); }
  }
  const p = result?.proposal, usd = (credits: number) => result ? formatUsd(creditsUsd(credits, result.price)) : "";
  return <UserDialog drawer title="Limits vorschlagen" description="Beschreibe, wer wie viel arbeitet und was es kosten darf." busy={busy} onClose={onClose} onSubmit={() => { if (p) onApply(p); }}
    footer={<><button type="button" className="um-button" disabled={busy} onClick={onClose}>Abbrechen</button><button type="submit" className="um-button um-primary" disabled={!p || busy}>Werte ins Formular übernehmen</button></>}>
    <label className="usage-suggest-text">Deine Vorgabe<textarea rows={5} maxLength={1500} value={text} disabled={busy} onChange={e => setText(e.target.value)}
      placeholder="Zum Beispiel: Wir sind 10 Personen. Zwei arbeiten täglich viel mit KI-Aufträgen und Team-Sprints, die anderen stellen eher Fragen. Mehr als 300 $ im Monat wollen wir nicht ausgeben." /></label>
    <div className="usage-suggest-go"><AIGenerateButton state={busy ? "loading" : error ? "error" : p ? "success" : "idle"} disabled={!text.trim()} onGenerate={() => void suggest()} label="Limits vorschlagen" /><span>{busy ? "Vorgabe wird ausgewertet …" : p ? "Neu vorschlagen" : "Vorschlag erstellen"}</span></div>
    {error && <p className="error" role="alert">{error}</p>}
    {p && <div className="stack" role="status">
      <div className="usage-proposal"><small>Vorschlag</small><strong>Oberlimit {formatCredits(p.installLimit)} Credits je 7 Tage</strong><span>Höchstens etwa {usd(p.installLimit)} je 7 Tage, rund {usd(p.installLimit * WEEKS_PER_MONTH)} im Monat.</span></div>
      {p.note && <p className="usage-note">So verstanden: {p.note}</p>}
      <table className="usage-proposal-table"><thead><tr><th>Preset</th><th>4 Stunden</th><th>7 Tage</th><th>Personen</th></tr></thead>
        <tbody>{USAGE_PRESETS.map(k => <tr key={k}><th scope="row">{PRESET_LABELS[k]}</th><td>{formatCredits(p.presets[k].h4)}<small>bis {usd(p.presets[k].h4)}</small></td><td>{formatCredits(p.presets[k].d7)}<small>bis {usd(p.presets[k].d7)}</small></td><td>{p.people[k]}</td></tr>)}
          {p.people.none > 0 && <tr><th scope="row">{PRESET_LABELS.none}</th><td colSpan={2}>nur das Oberlimit</td><td>{p.people.none}</td></tr>}</tbody></table>
      {p.tight && <p className="usage-hint">Das Budget ist knapp: In 4 Stunden reicht mindestens ein Preset nicht für einen Lauf mit einem großen Modell. Kleinere Modelle oder mehr Budget helfen.</p>}
      <p className="usage-note">Alle Presets zusammen ergeben höchstens {formatCredits(p.userCredits)} Credits je 7 Tage. {p.installLimit > p.userCredits ? `${formatCredits(p.installLimit - p.userCredits)} bleiben für E-Mail, Plugins und Benutzer ohne Limit. ` : ""}Die Presets weist du danach unter Benutzer zu.</p>
    </div>}
  </UserDialog>;
}
