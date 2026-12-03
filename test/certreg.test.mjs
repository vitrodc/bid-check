import { test } from "node:test";
import assert from "node:assert/strict";
import { certGroup, cleanRead } from "../src/worker.js";

const base = { doc_id: 1, text_status: "ok", standard: "ISO/IEC 27001", issuer: "TEST Registrar", cert_no: "IS 123456", issued: "2025-01-10", expires: "2028-01-09", confirmed_at: null };

test("copies with the same number and expiry share a group", () => {
  assert.equal(certGroup(base), certGroup({ ...base, doc_id: 2, cert_no: "IS-123456" }));
  assert.notEqual(certGroup(base), certGroup({ ...base, doc_id: 3, expires: "2031-01-09" }));
  assert.equal(certGroup({ doc_id: 9 }), "doc:9");
  assert.equal(certGroup({ doc_id: 4, standard: "PCI DSS", expires: "2027-05-01" }), certGroup({ doc_id: 5, standard: "PCI DSS", expires: "2027-05-01" }));
});

test("only complete, unambiguous, text-layer reads count as clean", () => {
  assert.equal(cleanRead(base, {}), true);
  assert.equal(cleanRead({ ...base, text_status: "ocr" }, {}), false);
  assert.equal(cleanRead({ ...base, expires: null }, {}), false);
  assert.equal(cleanRead(base, { ambiguousDates: ["05/06/2027"] }), false);
  assert.equal(cleanRead({ ...base, issued: "2029-01-01" }, {}), false);
  assert.equal(cleanRead({ ...base, confirmed_at: 1 }, {}), false);
});
