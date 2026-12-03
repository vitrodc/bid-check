import { test } from "node:test";
import assert from "node:assert/strict";
import { restrictedFile } from "../public/lib/evidencepolicy.js";

test("budget, projection and capacity files are never evidence", () => {
  assert.ok(restrictedFile("Plans/VM2/VM2 Load Demand Projection r2 (004).xlsx"));
  assert.ok(restrictedFile("Budget/2018 DKS Budget DO NOT USE THE VALUES.xlsx"));
  assert.ok(restrictedFile("Certifications/ePLDT Capacity Certification.pdf"));
  assert.ok(!restrictedFile("Plans/VC2/EP1-04 GF Busduct Layout Path B.pdf"));
  assert.ok(!restrictedFile("Certifications/TIA 942 Rated 3 Facility Certification VITRO Clark.pdf"));
});
