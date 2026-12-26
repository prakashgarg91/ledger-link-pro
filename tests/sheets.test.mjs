// Run: npm test  (Node 22.18+ strips the TypeScript types itself)
import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { parseFile } from "../src/lib/parse.ts";
import { pickSheet } from "../src/lib/sheets.ts";

const headers = ["GSTIN of supplier", "Invoice number", "Taxable value"];
const signature = (c) => [...c].sort().join("|");
const mapped = (c) => c.filter((h) => headers.includes(h)).length;

async function workbook() {
  const wb = XLSX.utils.book_new();
  const add = (name, rows) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  add("Read me", [["About", "Note"], ...Array.from({ length: 9 }, (_, i) => [`Line ${i}`, "made-up text"])]);
  add("B2B", [headers, ["22AAAAA0000A1Z5", "INV-1", 100], ["22AAAAA0000A1Z5", "INV-2", 200]]);
  add("Empty", [[]]);
  const bytes = XLSX.write(wb, { type: "array", bookType: "xlsx" });
  return parseFile(new File([bytes], "made-up.xlsx"));
}

test("every non-empty sheet is offered and the invoice sheet is picked", async () => {
  const parsed = await workbook();
  assert.deepEqual(parsed.sheets.map((s) => s.sheetName), ["Read me", "B2B"]);
  const picked = pickSheet(parsed.sheets, [], signature, mapped);
  assert.equal(picked.sheetName, "B2B");
  assert.deepEqual(picked.rows.map((r) => r["Invoice number"]), ["INV-1", "INV-2"]);
});

test("a saved template re-applies the sheet it was made from", async () => {
  const { sheets } = await workbook();
  const saved = [{ signature: signature(sheets[0].columns), sheetName: "Read me" }];
  assert.equal(pickSheet(sheets, saved, signature, mapped).sheetName, "Read me");
});

test("same headers on two sheets: the saved sheet name wins", () => {
  const sheets = ["B2B", "B2B-CDNR"].map((sheetName) => ({ sheetName, columns: headers, rows: [1] }));
  const saved = [{ signature: signature(headers), sheetName: "B2B-CDNR" }];
  assert.equal(pickSheet(sheets, saved, signature, mapped).sheetName, "B2B-CDNR");
});
