import { test } from "node:test";
import assert from "node:assert/strict";
import { ocrWorthy } from "../public/lib/ocrpolicy.js";

test("OCR certificates, not plans", () => {
  assert.ok(ocrWorthy("Certifications/2023/scan001.pdf"));
  assert.ok(ocrWorthy("Certifications/Makati 2 - internal Fault Line Certification.pdf"));
  assert.ok(ocrWorthy("ISO Documentation/VITRO Subic/ISO 27001 certificate.pdf"));
  assert.ok(ocrWorthy("Plans/VC2/TIA 942 Rated 3 Certificate.pdf"));
  assert.ok(!ocrWorthy("Plans/Makati DC/RMU CUB.pdf"));
  assert.ok(!ocrWorthy("Plans/DKS/3F layout.pdf"));
  assert.ok(!ocrWorthy("ISO Documentation/VITRO Clark/Procedure manual.pdf"));
});
