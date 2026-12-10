import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// Überlagernde Bereiche (Drawer, Dialoge, Panels, Lightbox, Vollbild) dürfen das Mausrad an ihrem
// Scrollende nicht an die Seite darunter weiterreichen (Scroll Chaining). Siehe docs/architecture.md.
const OVERLAY = /\.[\w-]*(drawer|dialog|panel|lightbox|expanded|modal|overlay|sheet|confirm)(-scroll|-viewport|-body)?(?![\w-])[^,]*$/;

test("overlay scroll containers keep wheel scrolling inside (overscroll-behavior:contain)", () => {
  const missing = [];
  for (const entry of readdirSync("src", { recursive: true })) {
    if (!String(entry).endsWith(".css")) continue;
    const css = readFileSync(join("src", String(entry)), "utf8");
    for (const [, selectors, body] of css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
      if (!/overflow(-y)?:\s*(auto|scroll)/.test(body) || /overscroll-behavior/.test(body)) continue;
      for (const sel of selectors.split(",").map(s => s.trim())) {
        if (OVERLAY.test(sel) && !/::|:hover|:focus/.test(sel)) missing.push(`${entry}: ${sel}`);
      }
    }
  }
  assert.deepEqual(missing, [], "overscroll-behavior:contain fehlt");
});
