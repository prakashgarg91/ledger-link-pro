// Working-paper style Excel export for the GST reconciliation.
import ExcelJS from "exceljs";
import { CATEGORY_LABELS, type GstCategory, type GstResult, type ReconLine } from "./gst";

const MONEY = '#,##0.00;(#,##0.00);"-"';
const HEADERS = [
  "GSTIN", "Invoice No", "Supplier", "Invoice Date (2B)", "Invoice Date (PR)", "Date Diff (days)",
  "Taxable (2B)", "Taxable (PR)", "Taxable Diff",
  "IGST (2B)", "IGST (PR)", "IGST Diff",
  "CGST (2B)", "CGST (PR)", "CGST Diff",
  "SGST (2B)", "SGST (PR)", "SGST Diff",
  "Total Tax (2B)", "Total Tax (PR)", "Tax Diff",
  "2B Lines", "PR Lines", "Remark", "Note",
];

function fmtDate(ms: number | null): string {
  if (ms == null) return "";
  const d = new Date(ms);
  return `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${d.getFullYear()}`;
}

function lineToRow(l: ReconLine): (string | number)[] {
  return [
    l.gstin, l.invoiceNo, l.party, fmtDate(l.dateA), fmtDate(l.dateB), l.dateDiff ?? "",
    l.a?.taxable ?? 0, l.b?.taxable ?? 0, l.variance.taxable,
    l.a?.igst ?? 0, l.b?.igst ?? 0, l.variance.igst,
    l.a?.cgst ?? 0, l.b?.cgst ?? 0, l.variance.cgst,
    l.a?.sgst ?? 0, l.b?.sgst ?? 0, l.variance.sgst,
    l.a?.totalTax ?? 0, l.b?.totalTax ?? 0, l.variance.totalTax,
    l.aLines, l.bLines, l.reason, l.note ?? "",
  ];
}

const SHEETS: { name: string; cats: GstCategory[] }[] = [
  { name: "Matched", cats: ["matched_exact", "matched_tolerance", "manual"] },
  { name: "Mismatched", cats: ["mismatched"] },
  { name: "Only in 2B", cats: ["only_a"] },
  { name: "Only in Purchase Reg", cats: ["only_b"] },
];

export async function exportGstWorkbook(
  result: GstResult,
  meta: { name: string; fileA?: string; fileB?: string; period?: string; tolerance?: string },
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "ReconX";
  wb.created = new Date();

  // ---- Summary ----
  const s = wb.addWorksheet("Summary");
  s.columns = [{ width: 34 }, { width: 14 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 18 }];
  const title = s.addRow([meta.name]);
  title.font = { name: "Arial", size: 14, bold: true };
  s.addRow([`GSTR-2B vs Purchase Register${meta.period ? ` — ${meta.period}` : ""}`]).font = { name: "Arial", italic: true };
  s.addRow([`GSTR-2B file: ${meta.fileA ?? "—"}`]);
  s.addRow([`Purchase Register file: ${meta.fileB ?? "—"}`]);
  s.addRow([`Tolerance: ${meta.tolerance ?? "—"}`]);
  s.addRow([`Generated: ${new Date().toLocaleString("en-IN")}`]);
  s.addRow([]);

  const head = s.addRow(["Category", "Invoices", "Taxable (2B)", "Taxable (PR)", "Total Tax (2B)", "Total Tax (PR)"]);
  head.font = { name: "Arial", bold: true };
  head.eachCell((c) => {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EEF7" } };
    c.border = { bottom: { style: "thin" } };
  });
  const order: GstCategory[] = ["matched_exact", "matched_tolerance", "manual", "mismatched", "only_a", "only_b"];
  for (const cat of order) {
    const c = result.stats.byCategory[cat];
    const row = s.addRow([CATEGORY_LABELS[cat], c.count, c.taxableA, c.taxableB, c.taxA, c.taxB]);
    row.getCell(1).font = { name: "Arial" };
    [3, 4, 5, 6].forEach((i) => (row.getCell(i).numFmt = MONEY));
  }
  const t = result.stats.totals;
  const totalRow = s.addRow(["Total", t.invoicesA + t.invoicesB, t.taxableA, t.taxableB, t.taxA, t.taxB]);
  totalRow.font = { name: "Arial", bold: true };
  totalRow.eachCell((c) => (c.border = { top: { style: "thin" }, bottom: { style: "double" } }));
  [3, 4, 5, 6].forEach((i) => (totalRow.getCell(i).numFmt = MONEY));
  s.addRow([]);
  const diff = s.addRow(["Net difference (2B − PR)", "", t.taxableA - t.taxableB, "", t.taxA - t.taxB, ""]);
  diff.font = { name: "Arial", bold: true };
  diff.getCell(3).numFmt = MONEY;
  diff.getCell(5).numFmt = MONEY;

  // ---- Detail sheets ----
  for (const def of SHEETS) {
    const ws = wb.addWorksheet(def.name);
    const hr = ws.addRow(HEADERS);
    hr.font = { name: "Arial", bold: true, color: { argb: "FFFFFFFF" } };
    hr.eachCell((c) => {
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF334155" } };
      c.alignment = { wrapText: true, vertical: "middle", horizontal: "center" };
    });
    ws.views = [{ state: "frozen", ySplit: 1 }];
    const rows = result.lines.filter((l) => def.cats.includes(l.category));
    for (const l of rows) {
      const r = ws.addRow(lineToRow(l));
      r.font = { name: "Arial", size: 10 };
      for (let i = 7; i <= 21; i++) r.getCell(i).numFmt = MONEY;
    }
    ws.columns.forEach((col, i) => {
      col.width = i === 0 ? 20 : i === 1 ? 18 : i === 2 ? 26 : i >= 23 ? 44 : 13;
    });
    if (rows.length > 0) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: HEADERS.length } };
    else ws.addRow(["No records in this category"]).font = { name: "Arial", italic: true };
  }

  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${meta.name.replace(/[\\/:*?"<>|]/g, "-")}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}
