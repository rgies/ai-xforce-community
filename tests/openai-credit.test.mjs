import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
const out = await build({ entryPoints: ["src/lib/openai-credit-policy.ts"], bundle: true, write: false, platform: "node", format: "esm" });
const c = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

/** Kosten ab 2027-01-01, ein Wert je Tag; `provisional` ergänzt den letzten Tag. */
const costs = (values, { scope = "organization", provisional, budgetUsd = 0 } = {}) => {
  const days = values.map((amountUsd, i) => ({ day: new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10), amountUsd }));
  if (provisional !== undefined) Object.assign(days.at(-1), { amountUsd: null, provisionalUsd: provisional });
  return { version: 1, source: "openai", currency: "USD", scope, budgetUsd, asOf: days.at(-1).day + "T12:00:00.000Z", days };
};
const entry = (balanceUsd, day, spentUsd = 0) => ({ balanceUsd, spentUsd, enteredAt: `2027-01-${day}T10:00:00.000Z` });

test("zieht nur Kosten nach der Eingabe ab, den Eingabetag nicht doppelt", () => {
  const e = c.estimateCredit(costs([4, 4, 5, 2], { provisional: 1 }), entry(100, "02", 3));
  // 02.: 4 − 3 schon enthalten, 03.: 5, 04. vorläufig: 1
  assert.equal(e.remainingUsd, 93);
  assert.equal(c.estimateCredit(costs([4, 2]), entry(50, "02", 3)).remainingUsd, 50, "spätere Korrektur nach unten erhöht das Guthaben nicht");
});
test("Reichweite aus den letzten sieben vollen Tagen, Warnung unter sieben Tagen", () => {
  const spend = [50, 50, 2, 2, 2, 2, 2, 2, 2, 1];
  const ok = c.estimateCredit(costs(spend), entry(20, "10", 1));
  assert.deepEqual([ok.dailyUsd, ok.daysLeft, ok.low], [2, 10, false]);
  assert.equal(c.creditText(ok), "≈ 20,00\u00a0USD · reicht ca. 10 Tage");
  const edge = c.estimateCredit(costs(spend), entry(14, "10", 1));
  assert.deepEqual([edge.daysLeft, edge.low], [7, false]);
  const low = c.estimateCredit(costs(spend), entry(13.99, "10", 1));
  assert.deepEqual([low.daysLeft, low.low], [6, true]);
});
test("ohne Verbrauch keine Reichweite, leer heißt aufgebraucht", () => {
  const idle = c.estimateCredit(costs([0, 0, 0]), entry(10, "03"));
  assert.deepEqual([idle.daysLeft, idle.low], [null, false]);
  const empty = c.estimateCredit(costs([1, 1, 12]), entry(10, "03"));
  assert.deepEqual([empty.daysLeft, empty.low], [0, true]);
  assert.equal(c.creditText(empty), "Vermutlich aufgebraucht");
});
test("Lücken werden ausgewiesen, der laufende Tag zählt nicht als Lücke", () => {
  const e = c.estimateCredit(costs([1, null, 1, null]), entry(10, "01"));
  assert.equal(e.missingDays, 1);
  assert.match(c.creditHint(e), /Für 1 Tag fehlen Kosten/);
});
test("Projektkosten und veraltete Eingaben liefern keinen Betrag", () => {
  assert.equal(c.estimateCredit(costs([1], { scope: "projects" }), entry(10, "01")).state, "projects");
  assert.equal(c.estimateCredit(costs([1]), { balanceUsd: 10, spentUsd: 0, enteredAt: "2026-12-31T23:00:00.000Z" }).state, "expired");
  assert.deepEqual(c.creditNotice(c.estimateCredit(costs([1], { scope: "projects" }), entry(10, "01"))), []);
});
test("Nachricht nur bei knappem Guthaben, mit stabiler Kennung je Eingabe", () => {
  const at = entry(5, "03");
  const first = c.creditNotice(c.estimateCredit(costs([2, 2, 1]), at)), later = c.creditNotice(c.estimateCredit(costs([2, 2, 1, 2]), at));
  assert.equal(first.length, 1);
  assert.equal(first[0].id, later[0].id);
  assert.match(first[0].href, /^\/dashboard\/workforce#ki-anbieter$/);
  assert.notEqual(first[0].id, c.creditNotice(c.estimateCredit(costs([2, 2, 1]), { ...at, enteredAt: "2027-01-03T11:00:00.000Z" }))[0].id);
  assert.deepEqual(c.creditNotice(c.estimateCredit(costs([2, 2, 1]), entry(500, "03"))), []);
  assert.deepEqual(c.creditNotice(null), []);
});
test("Eingabe: Komma oder Punkt, keine mehrdeutigen Tausender", () => {
  for (const [text, value] of [["84,20", 84.2], ["84.2", 84.2], [" 0 ", 0], ["1234,50", 1234.5]]) assert.equal(c.parseCreditInput(text), value);
  for (const text of ["", "1.234", "1.234,50", "-5", "abc", "1e3", "9999999"]) assert.equal(c.parseCreditInput(text), null, text);
  assert.deepEqual(c.parseCreditRequest({ balanceUsd: null }), { balanceUsd: null });
  for (const bad of [null, [], {}, { balanceUsd: "5" }, { balanceUsd: -1 }, { balanceUsd: 1.234 }, { balanceUsd: NaN }, { balanceUsd: 1, x: 1 }]) assert.equal(c.parseCreditRequest(bad), null);
});
test("beim Eintragen gilt der schon gemeldete Tagesverbrauch", () => {
  assert.equal(c.spentOnDay(costs([1, 2], { provisional: 1.5 }), "2027-01-02T10:00:00.000Z"), 1.5);
  assert.equal(c.spentOnDay(costs([1]), "2027-01-02T10:00:00.000Z"), 0);
  assert.equal(c.spentOnDay(null, "2027-01-02T10:00:00.000Z"), 0);
});
test("nur Administratoren lesen und schreiben; ohne Eingabe kein Kostenabruf", () => {
  const route = readFileSync("src/app/api/workforce/openai-credit/route.ts", "utf8"), server = readFileSync("src/lib/openai-credit.ts", "utf8");
  assert.match(route, /GET[\s\S]{0,90}guardWorkforceRequest\(request,\{system:true\}\)/);
  assert.match(route, /PUT[\s\S]{0,90}guardWorkforceRequest\(request,\{system:true,write:true\}\)/);
  assert.match(server, /if\(!entry\)return \[\];\s+return creditNotice/);
  assert.match(readFileSync("src/lib/inbox-server.ts", "utf8"), /isSystemAdministrator\(user\.role\) \? readCreditNotice/);
});
test("Monatsbudget rechnet mit vorläufigem oder offenem Tag, ältere Lücken bleiben unbekannt", () => {
  const b = c.monthBudget(costs([10, 10, null], { budgetUsd: 100, provisional: 5 }));
  assert.deepEqual([b.spentUsd, b.remainingUsd, b.percent, b.estimated], [25, 75, 25, true]);
  assert.deepEqual([c.monthBudget(costs([10, null], { budgetUsd: 100 })).remainingUsd, c.monthBudget(costs([null], { budgetUsd: 100 })).remainingUsd], [90, 100]);
  assert.equal(c.monthBudget(costs([10, null, 1], { budgetUsd: 100 })), null);
  assert.equal(c.monthBudget(costs([10])), null);
});
test("Balken zeigt die Grenze, die zuerst erreicht wird", () => {
  const first = (values, budgetUsd, balance) => { const k = costs(values, { budgetUsd }); return c.firstLimit(k, balance === null ? null : c.estimateCredit(k, entry(balance, String(values.length).padStart(2, "0"), values.at(-1)))); };
  const ten = Array(10).fill(5); // 50 USD bis 10.01., 5 USD je Tag, noch 21,5 Tage bis Monatsende
  assert.equal(first(ten, 120, 30), "credit", "Guthaben ist kleiner");
  assert.equal(first(ten, 120, 200), "budget", "70 USD Budget reichen 14 Tage, vor dem Monatswechsel");
  assert.equal(first(ten, 200, 300), "credit", "150 USD Budget reichen über den Monatswechsel, danach beginnt es neu");
  assert.equal(first(ten, 50, 300), "budget", "Budget ist schon ausgeschöpft");
  assert.equal(first(Array(10).fill(0), 20, 30), "budget", "ohne Verbrauch zählt der kleinere Rest");
  assert.equal(first(ten, 120, null), "budget");
  assert.equal(first(ten, 0, 30), "credit");
  assert.equal(first(ten, 0, null), null);
  assert.equal(c.firstLimit(costs(ten, { budgetUsd: 120, scope: "projects" }), { state: "projects", enteredAt: "" }), "budget");
});
test("Anteil des Guthabens bezieht sich auf den eingetragenen Stand", () => {
  assert.equal(c.creditPercent(c.estimateCredit(costs([1, 1, 5]), entry(20, "03"))), 25);
  assert.equal(c.creditPercent(c.estimateCredit(costs([1, 1, 5]), entry(0, "03"))), 100);
});
