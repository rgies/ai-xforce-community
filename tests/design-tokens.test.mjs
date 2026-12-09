import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const read = (path) => readFileSync(path, "utf8");
const globals = read("src/app/globals.css");
const TOKEN_BLOCK = /^\/\* Design-Tokens[\s\S]*?\n\}\n/;

// Stand bei Einführung der Tokens. Darf nur sinken: wer Literalwerte auf Tokens umstellt, senkt die Zahl.
const LITERAL_COLOR_BASELINE = 1067;

test("design tokens are defined once at the top of globals.css", () => {
  const block = globals.match(TOKEN_BLOCK)?.[0];
  assert.ok(block, "Token-Block fehlt am Anfang von globals.css");
  for (const name of [
    "--color-text", "--color-text-muted", "--color-bg", "--color-surface", "--color-border",
    "--color-primary", "--color-on-primary", "--color-accent", "--color-link", "--color-focus",
    "--color-success", "--color-warning", "--color-danger",
    "--font-sans", "--font-mono", "--text-sm", "--text-base", "--radius-sm", "--radius-md", "--space-3", "--shadow-sm",
  ]) assert.match(block, new RegExp(`${name}:`), `${name} fehlt`);
  assert.match(globals, /:root\{color-scheme:light;font-family:var\(--font-sans\);color:var\(--color-text\)/);
});

test("new styles use tokens instead of additional literal colors", () => {
  const hex = /#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?(?:[0-9a-fA-F]{2})?(?![0-9A-Za-z_-])/g;
  const fn = /\b(?:rgb|hsl)a?\(\s*\d/g;
  let count = 0;
  for (const entry of readdirSync("src", { recursive: true })) {
    if (!/\.(css|tsx)$/.test(entry)) continue;
    let text = read(join("src", entry));
    if (entry.endsWith("globals.css")) text = text.replace(TOKEN_BLOCK, "");
    count += (text.match(hex) ?? []).length + (text.match(fn) ?? []).length;
  }
  assert.ok(count <= LITERAL_COLOR_BASELINE,
    `${count} Farbliterale statt höchstens ${LITERAL_COLOR_BASELINE}: neue Farben über var(--color-…) aus globals.css verwenden.`);
});
