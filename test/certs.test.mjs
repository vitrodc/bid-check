import { test } from "node:test";
import assert from "node:assert/strict";
import { detectCertificate, findDates, classify } from "../public/lib/certs.js";

test("ISO 27001 certificate from a certification body", () => {
  const text = `CERTIFICATE This is to certify that VITRO Inc. 222 Nicanor Garcia St, Makati City
  has implemented an Information Security Management System which fulfils the requirements of ISO/IEC 27001:2022
  Certificate No. 12 100 54321 TMS  Effective date: 14.03.2025  Expiry date: 13.03.2028
  TÜV SÜD Management Service GmbH`;
  const c = detectCertificate(text, "Certificates/ISO 27001 Certificate.pdf");
  assert.equal(c.isCertificate, true);
  assert.equal(c.standard, "ISO/IEC 27001");
  assert.equal(c.issuer, "TÜV SÜD");
  assert.equal(c.certNo, "12 100 54321");
  assert.equal(c.issued, "2025-03-14");
  assert.equal(c.expires, "2028-03-13");
});

test("TIA-942 rating and written-out dates", () => {
  const text = `Certificate of Conformity ANSI/TIA-942 Rated-3 Facility  Date of issue: 5 June 2025
  Valid until June 4, 2028  Certification No: EPI-TIA-0099`;
  const c = detectCertificate(text, "TIA/cert.pdf");
  assert.equal(c.standard, "TIA-942");
  assert.equal(c.rating, "Rated-3");
  assert.equal(c.issued, "2025-06-05");
  assert.equal(c.expires, "2028-06-04");
  assert.equal(c.certNo, "EPI-TIA-0099");
});

test("Uptime tier with stage", () => {
  const c = detectCertificate("Uptime Institute certifies Tier III Constructed Facility certification awarded", "x/Uptime.pdf");
  assert.equal(c.rating, "Tier III Constructed Facility");
  assert.equal(c.issuer, "Uptime Institute");
});

test("ambiguous slash dates are reported, not guessed", () => {
  const c = detectCertificate("ISO 9001 certificate. Valid until 05/06/2027. Issued 25/06/2024", "q.pdf");
  assert.equal(c.expires, null);
  assert.deepEqual(c.ambiguousDates, ["05/06/2027"]);
  assert.equal(c.issued, "2024-06-25");
});

test("rejects impossible dates", () => {
  assert.equal(findDates("31 February 2027").length, 0);
  assert.equal(findDates("2027-13-01").length, 0);
});

test("a specification that mentions ISO is not a certificate", () => {
  const c = detectCertificate("Cooling unit data sheet. Manufactured under ISO 9001 quality system.", "Specs/CRAH datasheet.pdf");
  assert.equal(c.isCertificate, false);
  assert.equal(classify("Specs/CRAH datasheet.pdf", "", c), "specification");
  assert.equal(classify("Plans/Floor Plan L2.dwg", "", c), "plan");
  assert.equal(classify("Misc/notes.docx", "", c), "document");
});

test("validity period: first date issued, second expiry", () => {
  const c = detectCertificate("ISO 22301 certificate. Validity: 1 January 2025 until 31 December 2027", "c.pdf");
  assert.equal(c.issued, "2025-01-01");
  assert.equal(c.expires, "2027-12-31");
});
