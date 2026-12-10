import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

test("Chat displays an accessible AI verification notice outside conditional composer controls", () => {
  const panel = readFileSync(new URL("../src/components/chat-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /<textarea[^>]*aria-describedby="chat-ai-notice[^"]*"/);
  // No visible footer under the composer (Robert, 2026-12-10); the notice stays for screen readers,
  // always rendered after the composer and outside its conditional controls.
  assert.match(panel, /<\/div>\s*<\/div>\s*<p id="chat-ai-notice" className="chat-visually-hidden">\s*KI-generierte Inhalte können fehlerhaft sein\. Prüfe wichtige Informationen und Ergebnisse vor ihrer Verwendung\.\s*<\/p>/);
  assert.doesNotMatch(panel, /chat-dock-foot/);
  assert.equal((panel.match(/id="chat-ai-notice"/g) ?? []).length, 1);
  assert.doesNotMatch(panel, /Gespräche werden im Portal gespeichert|Agenten-Gedächtnis und Team-Ausführung/);
});
