import { test } from "node:test";
import assert from "node:assert/strict";
import { brandLabel, DEFAULT_BRAND_LABEL } from "../src/lib/brand.ts";

test("Brand label is optional runtime configuration with safe fallback", () => {
  assert.equal(brandLabel({}), DEFAULT_BRAND_LABEL);
  assert.equal(brandLabel({ PORTAL_BRAND_LABEL: "  ACME LABS " }), "ACME LABS");
  assert.equal(brandLabel({ PORTAL_BRAND_LABEL: "   " }), DEFAULT_BRAND_LABEL);
  assert.equal(brandLabel({ PORTAL_BRAND_LABEL: "x".repeat(61) }), DEFAULT_BRAND_LABEL);
  assert.equal(brandLabel({ PORTAL_BRAND_LABEL: "A\nB" }), DEFAULT_BRAND_LABEL);
});
