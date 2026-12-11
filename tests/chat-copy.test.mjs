import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
const ui = readFileSync(new URL("../src/components/chat-panel.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");

test("Chat messages offer a copy button in the header next to the time", () => {
  assert.ok(ui.includes("navigator.clipboard.writeText(text)"));
  assert.ok(ui.includes('{item.content.trim() && <ChatCopyButton text={item.content} />}'));
  assert.ok(ui.includes('aria-label="Nachricht kopieren"'));
  assert.ok(ui.includes('setTimeout(() => setState("idle"), 2000)'));
  assert.match(ui, /<span className="chat-sender-meta">\s*\{item\.content\.trim\(\)[\s\S]*?<time dateTime=\{item\.createdAt\}/);
});

test("Copy button stays hidden until hover or focus and remains reachable on touch devices", () => {
  assert.ok(css.includes(".chat-copy{") && css.includes("opacity:0"));
  assert.ok(css.includes(".chat-bubble:hover .chat-copy,.chat-bubble:focus-within .chat-copy"));
  assert.ok(css.includes("@media(hover:none){.chat-copy{opacity:.7}}"));
});
