import { test } from "node:test";
import assert from "node:assert/strict";
import { redundancyLevels, minutesIn, runTimes, mmIn, loadIn, pctIn, tierIn, matchRows, specDraft, worse } from "../public/lib/specmatch.js";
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
  assert.deepEqual(tierIn("TIA-942 Rated 3 (design)"), { level: 3, kind: "design" });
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
  assert.match(d.note, /VITRO Beta 10 minutes \(below\)/);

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
