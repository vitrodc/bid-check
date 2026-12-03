/* Synthetic excerpts in the shape of the GPPB Philippine Bidding Documents. No real
   bid documents are kept in this repository. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzePackage, guessRole, slccCheck, deliveryCheck, parseDate, parsePeso } from "../public/lib/analyze.js";
import { pageText } from "../public/lib/pdftext.js";

const BDS = `Bid Data Sheet
ITB Clause 1.1 The Procuring Entity is Sample Agency (SA). The Project title is “Disaster Recovery Facility” The identification number of the Contract is SA-CB-2026-001.
2.2 The source of funding is the General Appropriations Act of 2026.
5.4 The Bidder’s SLCC similar to the contract to be bid should have been completed within Five (5) years prior to the deadline for the submission and receipt of bids.
5.5 Similar Contract: data center colocation services
8.1 Subcontracting is not allowed.
9.1 The Procuring Entity will hold a pre-bid conference for this Project on 2 March 2026 (10:00 a.m.) via Zoom.
12.4 The ABC is One Hundred Million Pesos (Php100,000,000.00). Any bid with a financial component exceeding the ABC shall not be accepted.
15.1 Bids will be valid for one hundred twenty (120) calendar days from the date of the opening of bids.
19 The deadline for the submission of Bids is 16 March 2026 (12 noon).`;
const ITB = `Instructions to Bidders
5.4 The Bidder must have completed, within the period stated in the Invitation to Bid and BDS, a Single Largest Completed Contract (SLCC) that is similar to the procurement project to be bid, and whose value must be equivalent to at least fifty percent (50%) of the ABC, adjusted to current prices.`;
const SCHED = `Section VI. Schedule of Requirements
Delivery of the Goods is required within sixty (60) calendar days from receipt of the Notice to Proceed.`;
const TOR = `Technical Specifications
4.1 Facility
4.1.1 The data center must be TIA-942 Rated-3 certified or equivalent.
4.1.2 The facility must be located at least 50 kilometers from the main site.
4.2 Servers
4.2.1 Each server must have at least 16 cores.`;

const docs = () => [
  { name: "Biddocs.pdf", role: "biddocs", pages: [{ n: 1, text: "Philippine Bidding Documents" }, { n: 17, text: ITB }, { n: 40, text: BDS }, { n: 60, text: SCHED }] },
  { name: "Annex A.pdf", role: "tor", pages: [{ n: 1, text: TOR, ocr: true }] },
];

test("reads Bid Data Sheet facts with their page", () => {
  const { facts } = analyzePackage(docs());
  assert.equal(facts.entity.value, "Sample Agency (SA)");
  assert.equal(facts.title.value, "Disaster Recovery Facility");
  assert.equal(facts.refNo.value, "SA-CB-2026-001");
  assert.equal(facts.abc.value, 100_000_000);
  assert.equal(facts.slccYears.value, 5);
  assert.equal(facts.slccMin.value, 50_000_000);
  assert.equal(facts.subcontracting.value, "Subcontracting is not allowed");
  assert.equal(facts.deadline.value, "16 March 2026 (12 noon)");
  assert.equal(facts.deliveryDays.value, 60);
  assert.equal(facts.entity.page, 40);
  assert.equal(facts.slccPctText.page, 17);
});

test("finds numbered requirements and tags data center items", () => {
  const { requirements } = analyzePackage(docs());
  const byId = Object.fromEntries(requirements.map((r) => [r.id, r]));
  assert.ok(byId["4.1.1"].dc);
  assert.deepEqual(byId["4.1.1"].standards, ["TIA-942"]);
  assert.ok(byId["4.1.2"].categories.includes("location"));
  assert.equal(byId["4.2.1"].dc, false);
  assert.equal(byId["4.1.1"].ocr, true);
});

test("pairs two-column bulletin queries and answers across pages", () => {
  const bulletin = {
    name: "Bid Bulletin No. 1.pdf",
    role: "bulletin",
    pages: [
      { n: 1, text: "", cols: ["Supplemental Bid Bulletin\n1. On item 4.1.1, is Tier III accepted?\n2. May we ask for an extension", "*1. Yes, an equivalent\ncertification is accepted.\n*2. We regret"] },
      { n: 2, text: "", cols: ["of the deadline?\n3. Is 4.1.2 measured by road?", "that we cannot extend.\n3.No changes will be made, please refer to the TS."] },
    ],
  };
  const r = analyzePackage([...docs(), bulletin]);
  const b = Object.fromEntries(r.bulletins.map((x) => [x.n, x]));
  assert.equal(r.bulletins.length, 3);
  assert.match(b[2].question, /extension of the deadline/);
  assert.match(b[2].answer, /cannot extend/);
  assert.equal(b[3].effect, "no-change");
  assert.equal(b[1].effect, "clarifies");
  assert.deepEqual(b[1].refs, ["4.1.1"]);
  const req = r.requirements.find((x) => x.id === "4.1.1");
  assert.deepEqual(req.bulletins, [1]);
});

test("splits a two-column page by the gap between columns", () => {
  const item = (str, x, y, w) => ({ str, transform: [1, 0, 0, 1, x, y], width: w, hasEOL: true });
  const items = [];
  for (let i = 0; i < 12; i++) {
    items.push(item(`question line ${i} with some words`, 40, 700 - i * 14, 220));
    items.push(item(`answer line ${i} with some words`, 330, 700 - i * 14, 220));
  }
  const { cols } = pageText(items, 600);
  assert.ok(cols);
  assert.match(cols[0], /^question line 0/);
  assert.doesNotMatch(cols[0], /answer/);
  assert.match(cols[1], /^answer line 0/);
  const prose = [];
  for (let i = 0; i < 12; i++) prose.push(item(`a long line of running prose that crosses the middle of the page ${i}`, 40, 700 - i * 14, 520));
  assert.equal(pageText(prose, 600).cols, null);
});

test("SLCC check", () => {
  const { facts } = analyzePackage(docs());
  assert.equal(slccCheck(facts, null).status, "not-entered");
  assert.equal(slccCheck(facts, { amount: 60_000_000, completed: "yes", similar: "yes", completedOn: "2023-01-10" }).status, "pass");
  assert.equal(slccCheck(facts, { amount: 40_000_000, completed: "yes", similar: "yes", completedOn: "2023-01-10" }).status, "fail");
  assert.equal(slccCheck(facts, { amount: 60_000_000, completed: "yes", similar: "yes", completedOn: "2020-01-10" }).status, "fail");
  assert.equal(slccCheck(facts, { amount: 60_000_000, completed: "no", similar: "yes", completedOn: "2023-01-10" }).status, "fail");
  assert.equal(slccCheck(facts, { amount: 60_000_000 }).status, "incomplete");
});

test("delivery check", () => {
  const { facts } = analyzePackage(docs());
  assert.equal(deliveryCheck(facts, { type: "off-the-shelf" }).status, "pass");
  assert.equal(deliveryCheck(facts, { type: "custom" }).status, "incomplete");
  assert.equal(deliveryCheck(facts, { type: "custom", leadDays: 90 }).status, "fail");
  assert.equal(deliveryCheck({}, { type: "custom", leadDays: 30 }).status, "incomplete");
});

test("roles, dates and amounts", () => {
  assert.equal(guessRole("Supplemental Bid Bulletin No. 2.pdf", ""), "bulletin");
  assert.equal(guessRole("x.pdf", "Philippine Bidding Documents ... Bid Data Sheet"), "biddocs");
  assert.equal(guessRole("Annex A.pdf", ""), "tor");
  assert.equal(parseDate("23 November 2026 (12 noon)").getDate(), 23);
  assert.equal(parsePeso("Php525,525,000.00"), 525525000);
});

import { isDc } from "../public/lib/analyze.js";
test("data center tagging leaves out IT equipment, SD-WAN and payment clauses", () => {
  assert.ok(isDc("The proposed solution must be concurrently maintainable."));
  assert.ok(isDc("Must include fiber cross connection up to Colocation Rack."));
  assert.ok(!isDc("The SD-WAN solution shall support available incoming, outgoing, and bidirectional bandwidth."));
  assert.ok(!isDc("Milestone 2 (Day 31-120): Hardware/Software delivery to Co-location Facility."));
  assert.ok(!isDc("Must be factory pre-installed with the latest enterprise datacenter edition of the server operating system."));
});
