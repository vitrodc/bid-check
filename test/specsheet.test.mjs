/* A made-up workbook in the layout of the VITRO Specifications Table. Site names and
   values are invented for the test. */
import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { readSpecSheet } from "../public/lib/specsheet.js";

export async function sampleWorkbook() {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet("Notes").getCell("A1").value = "Read me";
  const ws = wb.addWorksheet("DC Specs");
  ws.getCell("A1").value = "VITRO DC Specs";
  const rows = [
    ["", "", "Data Center name", "", "", "VITRO Alpha", "VITRO Beta"],
    ["General Facilities", "Building", "City", "", "", "Laguna", "Makati"],
    ["", "", "Address", "", "", "Alpha Road, Laguna", "Beta St., Makati City"],
    ["Power Receiving", "Generator", "Configuration", "Redundant configuration of emergency generator.", "Not less than N+1.", "N+1", "N (Shared load)"],
    ["", "", "Duration of continuous operation", "Duration without refill.", "20 hours.", "72 hours", "landlord owned - no data\nePLDT owned - 8 hours"],
    ["", "UPS", "Configuration", "Redundant configuration of UPS.", "", "2N", "N+1"],
    ["", "", "Duration", "Battery time at full load.", "", "15min (Full load)", "10min. (full load)"],
    ["Floor Structure", "", "Height of raised floor structure", "Structure with a certain height.", "Not less than 450 mm.", "750mm", "400 mm"],
    ["", "", "Loading capacity of floor slab", "Maximum loading capacity of floor slab.", "Not less than 1t/m2.", "2,200 kg/Sqm (450psf)", "1,000 kg/sqm (200psf)"],
    ["Security Device", "", "Anti-tailgating system", "Type of anti-tailgating system.", "", "Mantrap", "n\n(Turnstile)"],
    ["Capacity", "", "Rack Capacity (Ultimate)", "", "", "999 Racks", "99 Racks"],
    ["Customer Base", "", "Customerbase Profile", "", "", "Secret mix", "Secret mix"],
    ["Service Level Agreement", "", "Power supply", "Value of power supply availability.", "Power availability is 99.9999% or above.", "99.999%", "99.99%"],
  ];
  rows.forEach((r, i) => r.forEach((v, j) => v && (ws.getCell(3 + i, 1 + j).value = v)));
  ws.mergeCells("A6:A9"); // "Power Receiving" spans the generator and UPS rows
  ws.mergeCells("B6:B7");
  ws.mergeCells("B8:B9");
  return Buffer.from(await wb.xlsx.writeBuffer());
}

test("reads sites and rows from the grid", async () => {
  const r = await readSpecSheet(await sampleWorkbook());
  assert.equal(r.sheet, "DC Specs");
  assert.deepEqual(r.sites, ["VITRO Alpha", "VITRO Beta"]);
  const row = (item) => r.rows.find((x) => x.label.includes(item));
  assert.equal(row("Height of raised floor structure").values["VITRO Alpha"], "750mm");
  assert.equal(row("Height of raised floor structure").benchmark, "Not less than 450 mm.");
  // merged section label carried down to the UPS rows
  const ups = r.rows.filter((x) => x.label.includes("UPS"));
  assert.equal(ups.length, 2);
  assert.ok(ups[0].label.includes("Power Receiving"));
  assert.equal(ups[0].values["VITRO Alpha"], "2N");
  assert.equal(row("Anti-tailgating system").values["VITRO Beta"], "Yes (Turnstile)");
});

test("drops capacity and customer rows", async () => {
  const r = await readSpecSheet(await sampleWorkbook());
  const text = JSON.stringify(r.rows);
  assert.doesNotMatch(text, /999 Racks|Secret mix|Ultimate/);
  assert.equal(r.dropped, 2);
  assert.ok(r.rows.some((x) => x.label.includes("Loading capacity of floor slab")));
});

test("returns null for a workbook without a site header", async () => {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet("S").getCell("A1").value = "nothing here";
  assert.equal(await readSpecSheet(Buffer.from(await wb.xlsx.writeBuffer())), null);
});
