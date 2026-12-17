import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// OpenAI-Preisparser aus der Kernvorlage: die Kontextgrenze muss in allen bekannten Formulierungen erkannt werden,
// sonst verwirft der Parser alle OpenAI-Preise und Einzelkosten bleiben leer.
const wf = JSON.parse(readFileSync(new URL("../n8n/workflows/model-pricing-resolve.json", import.meta.url), "utf8"));
const code = wf.nodes.find((n) => n.name === "Parse Official Prices").parameters.jsCode;
const parse = new Function(code.slice(0, code.indexOf("\nfunction parseAnthropicPrices")) + "\nreturn parseOfficialPrices;")();

const table = [
  "### Standard pricing data",
  "| Model | Short context input | Short context output | Short context cached input | Short context 30m write | Short context 12h write | Long context input | Long context output | Long context cached input | Long context 30m write | Long context 12h write |",
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  "| gpt-6.1-terra | $1.00 | $5.00 | $0.05 | $1.25 | $2.50 | $2.00 | $7.50 | $0.10 | $2.50 | $5.00 |",
  "",
  "| Model | Input | Output | Cached input |",
  "| --- | --- | --- | --- |",
  "| gpt-4o-mini | $0.15 | $0.60 | $0.075 |",
].join("\n");
const page = (sentence) => "# Pricing\n\n" + sentence + "\n\n" + table + "\n";

test("context threshold: old, previous and current OpenAI wording", () => {
  for (const sentence of [
    "Short context: ≤ 272K input tokens. Long context: > 272K input tokens.",
    "Use **Short** for up to 272,000 input tokens. Above that, use **Long** where available.",
    "For models and service tiers with **Long** rates, use **Short** for requests with up to 272,000 input tokens, including cached input. Above 272,000 input tokens, Long rates apply to all input and output tokens in that request.",
  ]) {
    const { rows } = parse(page(sentence), "u", "t");
    const terra = rows.find((r) => r.model === "gpt-6.1-terra");
    assert.equal(terra.context_threshold, 272000, sentence);
    assert.deepEqual([terra.input_usd, terra.output_usd, terra.long_input_usd, terra.long_output_usd], [1, 5, 2, 7.5]);
    assert.ok(rows.some((r) => r.model === "gpt-4o-mini"));
  }
});

test("context threshold: contradicting numbers stay undetermined", () => {
  assert.throws(() => parse(page("use **Short** for requests with up to 272,000 input tokens. Above 200,000 input tokens, Long rates apply."), "u", "t"), /Kontextgrenze/);
});
