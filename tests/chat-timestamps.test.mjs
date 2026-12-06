import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
const ui = readFileSync(new URL("../src/components/chat-panel.tsx", import.meta.url), "utf8");

test("Chat displays persisted timestamps for both message roles and local day boundaries", () => {
  assert.ok(ui.includes('new Intl.DateTimeFormat("de-DE", { dateStyle: "long" })'));
  assert.ok(ui.includes('new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit" })'));
  assert.ok(ui.includes('chatDay(item.createdAt) !== chatDay(messages[index - 1].createdAt)'));
  assert.ok(ui.includes('<time dateTime={item.createdAt} title={chatFullDate.format(new Date(item.createdAt))}'));
  assert.ok(ui.includes('Number.isNaN(date.getTime())'));
  assert.ok(!ui.includes('timeZone: "UTC"'));
});
