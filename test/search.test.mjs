import { test } from "node:test";
import assert from "node:assert/strict";
import { ftsQuery } from "../src/search.js";

test("quotes terms and makes the last a prefix", () => {
  assert.equal(ftsQuery("TIA-942 rated"), '"TIA-942" "rated"*');
  assert.equal(ftsQuery("ISO/IEC 27001"), '"ISO/IEC" "27001"*');
});
test("neutralises FTS syntax", () => {
  assert.equal(ftsQuery('a" OR NEAR(b) -c *'), '"a" "OR" "NEAR" "b" "c"*');
  assert.equal(ftsQuery("   "), "");
  assert.equal(ftsQuery("**"), "");
});
