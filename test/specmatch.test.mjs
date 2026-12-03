import { test } from "node:test";
import assert from "node:assert/strict";
import { redundancyLevels, minutesIn, runTimes, mmIn, loadIn, pctIn, rangesIn, tierIn, matchRows, specDraft, worse, showValue } from "../public/lib/specmatch.js";
import { readSpecSheet } from "../public/lib/specsheet.js";
import { sampleWorkbook } from "./specsheet.test.mjs";

test("parsers", () => {
  assert.deepEqual(redundancyLevels("N (Shared load)").map((x) => x.name), ["N"]);
  assert.deepEqual(redundancyLevels("2(N+1) UPS, N+1 chillers").map((x) => x.name), ["N+1", "2N+1"]);
  assert.deepEqual(redundancyLevels("Not less than N+1.").map((x) => x.name), ["N+1"]);
  assert.deepEqual(redundancyLevels("N/A"), []);
  assert.deepEqual(minutesIn("15min (Full load)"), [15]);
  assert.deepEqual(minutesIn("72 hours"), [4320]);
  assert.deepEqual(runTimes("fuel for at least 24 hours and tested every 30 days"), [1440]);
  assert.deepEqual(mmIn("750mm"), [750]);
  assert.deepEqual(mmIn("0.6 m"), [600]);
  assert.deepEqual(loadIn("2,200 kg/Sqm (450psf)"), [2200, 2197]);
  assert.deepEqual(loadIn("Not less than 1t/m2."), [1000]);
  assert.deepEqual(loadIn("12 kN/m2"), [1224]);
  assert.deepEqual(pctIn("99.982%"), [99.982]);
  assert.deepEqual(tierIn("Tier III Certified Constructed Facility"), { level: 3, kind: "certified" });
  assert.deepEqual(tierIn("Rated 3 Design Certified"), { level: 3, kind: "design" });
  assert.deepEqual(tierIn("Tier III equivalent"), { level: 3, kind: "equivalent" });
  assert.deepEqual(pctIn("0.99990000000000001"), [99.99]);
  assert.deepEqual(rangesIn("23degC +/-2"), [[21, 25]]);
  assert.deepEqual(rangesIn("50%+/-10%"), [[40, 60]]);
  assert.deepEqual(minutesIn("Yes (6 months)"), [259200]);
  assert.deepEqual(minutesIn("at least six (6) months"), [259200]);
  assert.equal(worse("comply", "clarify"), "clarify");
});

test("matches clauses to rows and drafts clear-cut answers", async () => {
  const g = await readSpecSheet(await sampleWorkbook());
  const ups = "The UPS shall be in N+1 configuration with at least 10 minutes of backup at full load.";
  assert.ok(matchRows(ups, g).some((r) => r.label.includes("UPS")));
  let d = specDraft(ups, g, ["VITRO Alpha"], "Specs.xlsx");
  assert.equal(d.status, "comply");
  assert.match(d.note, /N\+1.*VITRO Alpha 2N/);
  assert.match(d.note, /10 minutes; VITRO Alpha 15 minutes/);
  d = specDraft(ups.replace("10 minutes", "15 minutes"), g, ["VITRO Alpha", "VITRO Beta"], "Specs.xlsx");
  assert.equal(d.status, "not-comply"); // Beta has 10 min
  assert.match(d.note, /VITRO Beta 10 minutes \(does not meet\)/);

  d = specDraft("Raised floor of at least 600 mm height.", g, ["VITRO Alpha"]);
  assert.equal(d.status, "comply");
  d = specDraft("Raised floor of at least 600 mm height.", g, ["VITRO Beta"]);
  assert.equal(d.status, "not-comply");
  d = specDraft("Floor loading capacity of not less than 1,500 kg/m2.", g, ["VITRO Alpha"]);
  assert.equal(d.status, "comply");
  d = specDraft("Power availability of 99.999% uptime.", g, ["VITRO Beta"]);
  assert.equal(d.status, "not-comply");
  // generator duration with "no data" for one site: not clear-cut
  assert.equal(specDraft("Generator with fuel for 24 hours of operation.", g, ["VITRO Beta"]), null);
  // no figure in the clause: nothing to compare
  assert.equal(specDraft("The facility shall have a UPS.", g, ["VITRO Alpha"]), null);
  // no sites chosen
  assert.equal(specDraft(ups, g, []), null);
});

test("capacity rows never match", async () => {
  const g = await readSpecSheet(await sampleWorkbook());
  assert.ok(!matchRows("The bidder shall provide 50 racks of capacity.", g).some((r) => /999|Ultimate/.test(JSON.stringify(r))));
});

/* A grid shaped like the real table's rows used by the capability rules. */
const grid = {
  sites: ["VITRO A", "VITRO B"],
  rows: [
    { label: ["#REF!", "TIA-942", "Certification for design standard of data center."], values: { "VITRO A": "Rated 3 Facility Certified", "VITRO B": "Rated 3 Design Certified" } },
    { label: ["#REF!", "The Uptime Institute", "Certification for reliability."], values: { "VITRO A": "Tier III equivalent", "VITRO B": "Tier III equivalent" } },
    { label: ["3.1.6 Fire detection and Suppression System", "25", "Fire suppression system"], values: { "VITRO A": "NOVEC1230 clean agent suppression system", "VITRO B": "Pre-action sprinkler" } },
    { label: ["Other Common Utilities", "#REF!", "Staging room"], values: { "VITRO A": "Yes", "VITRO B": "Not Available" } },
    { label: ["Rack & Cage Lineup", "37", "Private cage", "Available"], values: { "VITRO A": "Optional", "VITRO B": "Yes" } },
    { label: ["Certification", "#REF!", "ISO27001"], values: { "VITRO A": "Yes", "VITRO B": "No" } },
    { label: ["Internet Connectivity", "#REF!", "Local ISP", "PLDT"], values: { "VITRO A": "Yes", "VITRO B": "Yes" } },
    { label: ["Internet Connectivity", "#REF!", "Local ISP", "Globe"], values: { "VITRO A": "Yes", "VITRO B": "-" } },
    { label: ["Internet Connectivity", "#REF!", "Local ISP", "Converge"], values: { "VITRO A": "Yes", "VITRO B": "-" } },
  ],
};
const st = (text, sites, o) => (specDraft(text, grid, sites, "T", o) || {}).status || null;

test("capability rules", () => {
  const cm = "The proposed solution must be concurrently maintainable, allowing any component to be shut down for maintenance.";
  assert.equal(st(cm, ["VITRO A"]), "comply");
  assert.equal(st(cm, ["VITRO B"]), "comply"); // design certified counts
  assert.equal(st("The facility must be fault tolerant.", ["VITRO A"]), "not-comply");
  assert.equal(st("Uptime Institute Tier III facility.", ["VITRO A"]), "clarify"); // only the Uptime row: equivalent
  assert.equal(st("Must have direct peering agreements with Tier 1 and Tier 2 ISPs.", ["VITRO A"]), null);
  assert.equal(st("Gas-based fire suppression system at the server farm.", ["VITRO A"]), "comply");
  assert.equal(st("Gas-based fire suppression system at the server farm.", ["VITRO B"]), null); // sprinkler: unclear, no draft
  assert.equal(st("Must have a quarantine and staging area within the facility.", ["VITRO A", "VITRO B"]), "not-comply");
  assert.equal(st("The bidder shall supply and install a fully enclosed security cage.", ["VITRO A"]), "clarify");
  assert.equal(st("Carrier agnostic with a minimum of three major telco players.", ["VITRO A"]), "comply");
  assert.equal(st("Carrier agnostic with a minimum of three major telco players.", ["VITRO B"]), "not-comply");
  assert.equal(st("Must be ISO 27001 certified.", ["VITRO B"], { standards: ["ISO/IEC 27001"] }), "not-comply");
  assert.equal(st("The manufacturer must be ISO 27001 certified.", ["VITRO B"], { standards: ["ISO/IEC 27001"] }), null);
  assert.equal(st("Cold aisle temperature status and alerts", ["VITRO A"]), null);
  assert.equal(showValue("0.99990000000000001"), "99.99%");
  assert.equal(showValue("n Email"), "Email");
});

test("a shortfall stated on a different basis drafts Clarify", async () => {
  const g = await readSpecSheet(await sampleWorkbook());
  // Beta: "10min. (full load)"; the clause asks for 15 minutes at the client's IT load
  const d = specDraft("UPS with 15 minutes back-up for IT load (client rack).", g, ["VITRO Beta"]);
  assert.equal(d.status, "clarify");
  // same shortfall, clause without a load basis: Not comply
  assert.equal(specDraft("UPS with at least 15 minutes back-up.", g, ["VITRO Beta"]).status, "not-comply");
});
