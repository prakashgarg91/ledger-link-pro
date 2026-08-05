// GSTR-2B vs Purchase Register reconciliation core.
// Generic field-mapping + grouping + tolerance matching, framework-free.

import { normDate, normGstin, normInvoice, normNumber, normText } from "./engine";

export type GstField =
  | "gstin"
  | "invoice_no"
  | "invoice_date"
  | "taxable"
  | "igst"
  | "cgst"
  | "sgst"
  | "cess"
  | "total_tax"
  | "invoice_value"
  | "party";

export type GstSide = "A" | "B"; // A = GSTR-2B, B = Purchase Register

export interface GstFieldDef {
  key: GstField;
  label: string;
  kind: "text" | "date" | "number";
  required?: boolean;
  hint?: string;
}

export const GST_FIELDS: GstFieldDef[] = [
  { key: "gstin", label: "GSTIN of supplier", kind: "text", required: true, hint: "Primary match key" },
  { key: "invoice_no", label: "Invoice / Document number", kind: "text", required: true, hint: "Primary match key" },
  { key: "invoice_date", label: "Invoice date", kind: "date" },
  { key: "taxable", label: "Taxable value", kind: "number", required: true },
  { key: "igst", label: "IGST", kind: "number" },
  { key: "cgst", label: "CGST", kind: "number" },
  { key: "sgst", label: "SGST / UTGST", kind: "number" },
  { key: "cess", label: "Cess", kind: "number" },
  { key: "total_tax", label: "Total tax", kind: "number", hint: "Auto-computed if left blank" },
  { key: "invoice_value", label: "Invoice value (total)", kind: "number" },
  { key: "party", label: "Supplier name", kind: "text" },
];

export type GstMapping = Partial<Record<GstField, string>>;

export interface GstTolerances {
  amountAbs: number; // ₹
  amountPct: number; // %
  dateDays: number;  // ± days
}

export const DEFAULT_TOLERANCES: GstTolerances = { amountAbs: 1, amountPct: 1, dateDays: 0 };

// ---------- Auto-suggest mapping from headers ----------

const RULES: { field: GstField; re: RegExp }[] = [
  { field: "gstin", re: /(gstin|gstno|gstnumber|suppliergst|vendorgst|partygst)/ },
  { field: "invoice_date", re: /(invoicedate|billdate|documentdate|docdate|dateofinvoice|^date$|voucherdate|^dt$)/ },
  { field: "invoice_no", re: /(invoiceno|invoicenumber|invoicenum|billno|billnumber|documentno|documentnumber|docno|voucherno|^inv$|^invno$|^invoice$|^billref)/ },
  { field: "taxable", re: /(taxablevalue|taxableamount|taxableamt|assessablevalue|basicvalue|basicamount|netvalue|netamount|^taxable$)/ },
  { field: "igst", re: /(integratedtax|^igst|igstamount|igstamt|igstpaid)/ },
  { field: "cgst", re: /(centraltax|^cgst|cgstamount|cgstamt)/ },
  { field: "sgst", re: /(stateutterritorytax|stateut|statetax|^sgst|sgstamount|sgstamt|^utgst)/ },
  { field: "cess", re: /(^cess|cessamount|cessamt)/ },
  { field: "total_tax", re: /(totaltax|taxamount|totalgst|gstamount|^tax$)/ },
  { field: "invoice_value", re: /(invoicevalue|totalinvoicevalue|grandtotal|totalamount|billamount|totalvalue|^amount$|^total$)/ },
  { field: "party", re: /(tradename|legalname|suppliername|vendorname|partyname|particulars|^supplier$|^vendor$|^party$|^name$)/ },
];

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

export function suggestGstMapping(columns: string[]): GstMapping {
  const map: GstMapping = {};
  for (const col of columns) {
    const h = norm(col);
    if (!h) continue;
    for (const r of RULES) {
      if (map[r.field]) continue;
      if (r.re.test(h)) { map[r.field] = col; break; }
    }
  }
  return map;
}

export function headerSignature(columns: string[]): string {
  return columns.map(norm).filter(Boolean).sort().join("|");
}

// ---------- Normalization ----------

export interface GstValues {
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  totalTax: number;
  invoiceValue: number;
}

export interface GstRow {
  id: string;
  rowIndex: number;
  raw: Record<string, unknown>;
  gstin: string;
  invoiceNo: string;
  invoiceNoRaw: string;
  date: number | null;
  party: string;
  vals: GstValues;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export const ZERO_VALS: GstValues = { taxable: 0, igst: 0, cgst: 0, sgst: 0, cess: 0, totalTax: 0, invoiceValue: 0 };

function pick(raw: Record<string, unknown>, map: GstMapping, f: GstField): unknown {
  const col = map[f];
  return col ? raw[col] : undefined;
}

export function normalizeGstRows(
  rows: { id: string; rowIndex: number; data: Record<string, unknown> }[],
  map: GstMapping,
): GstRow[] {
  return rows.map((r) => {
    const igst = normNumber(pick(r.data, map, "igst"));
    const cgst = normNumber(pick(r.data, map, "cgst"));
    const sgst = normNumber(pick(r.data, map, "sgst"));
    const cess = normNumber(pick(r.data, map, "cess"));
    const mappedTotal = map.total_tax ? normNumber(pick(r.data, map, "total_tax")) : 0;
    const totalTax = map.total_tax && mappedTotal !== 0 ? mappedTotal : igst + cgst + sgst + cess;
    const invRaw = String(pick(r.data, map, "invoice_no") ?? "").trim();
    return {
      id: r.id,
      rowIndex: r.rowIndex,
      raw: r.data,
      gstin: normGstin(pick(r.data, map, "gstin")),
      invoiceNo: normInvoice(invRaw),
      invoiceNoRaw: invRaw,
      date: normDate(pick(r.data, map, "invoice_date")),
      party: normText(pick(r.data, map, "party")),
      vals: {
        taxable: r2(normNumber(pick(r.data, map, "taxable"))),
        igst: r2(igst), cgst: r2(cgst), sgst: r2(sgst), cess: r2(cess),
        totalTax: r2(totalTax),
        invoiceValue: r2(normNumber(pick(r.data, map, "invoice_value"))),
      },
    };
  });
}

// ---------- Grouping (handles many-to-one / one-to-many on same invoice) ----------

export interface GstGroup {
  key: string;
  gstin: string;
  invoiceNo: string;
  invoiceNoRaw: string;
  party: string;
  date: number | null;
  vals: GstValues;
  rowIds: string[];
  lineCount: number;
}

function addVals(a: GstValues, b: GstValues): GstValues {
  return {
    taxable: r2(a.taxable + b.taxable),
    igst: r2(a.igst + b.igst),
    cgst: r2(a.cgst + b.cgst),
    sgst: r2(a.sgst + b.sgst),
    cess: r2(a.cess + b.cess),
    totalTax: r2(a.totalTax + b.totalTax),
    invoiceValue: r2(a.invoiceValue + b.invoiceValue),
  };
}

export function diffVals(a: GstValues, b: GstValues): GstValues {
  return {
    taxable: r2(a.taxable - b.taxable),
    igst: r2(a.igst - b.igst),
    cgst: r2(a.cgst - b.cgst),
    sgst: r2(a.sgst - b.sgst),
    cess: r2(a.cess - b.cess),
    totalTax: r2(a.totalTax - b.totalTax),
    invoiceValue: r2(a.invoiceValue - b.invoiceValue),
  };
}

export function groupRows(rows: GstRow[]): { groups: GstGroup[]; unkeyed: GstRow[] } {
  const byKey = new Map<string, GstGroup>();
  const unkeyed: GstRow[] = [];
  for (const r of rows) {
    if (!r.invoiceNo && !r.gstin) { unkeyed.push(r); continue; }
    const key = `${r.gstin}|${r.invoiceNo}`;
    const g = byKey.get(key);
    if (!g) {
      byKey.set(key, {
        key, gstin: r.gstin, invoiceNo: r.invoiceNo, invoiceNoRaw: r.invoiceNoRaw,
        party: r.party, date: r.date, vals: { ...r.vals }, rowIds: [r.id], lineCount: 1,
      });
    } else {
      g.vals = addVals(g.vals, r.vals);
      g.rowIds.push(r.id);
      g.lineCount++;
      if (g.date == null) g.date = r.date;
      if (!g.party) g.party = r.party;
    }
  }
  return { groups: [...byKey.values()], unkeyed };
}

// ---------- Matching ----------

export type GstCategory =
  | "matched_exact"
  | "matched_tolerance"
  | "mismatched"
  | "only_a"
  | "only_b"
  | "manual";

export const CATEGORY_LABELS: Record<GstCategory, string> = {
  matched_exact: "Matched (exact)",
  matched_tolerance: "Matched (within tolerance)",
  mismatched: "Mismatched",
  only_a: "Only in GSTR-2B",
  only_b: "Only in Purchase Register",
  manual: "Manually matched",
};

export interface ReconLine {
  id: string;
  category: GstCategory;
  gstin: string;
  invoiceNo: string;
  party: string;
  dateA: number | null;
  dateB: number | null;
  dateDiff: number | null;
  a: GstValues | null;
  b: GstValues | null;
  variance: GstValues; // A − B
  aRowIds: string[];
  bRowIds: string[];
  aLines: number;
  bLines: number;
  reason: string;
  note?: string;
}

export interface GstStats {
  byCategory: Record<GstCategory, { count: number; taxableA: number; taxableB: number; taxA: number; taxB: number }>;
  totals: { rowsA: number; rowsB: number; invoicesA: number; invoicesB: number; taxableA: number; taxableB: number; taxA: number; taxB: number };
}

export interface GstResult {
  lines: ReconLine[];
  stats: GstStats;
}

function withinTol(a: number, b: number, t: GstTolerances): boolean {
  const d = Math.abs(a - b);
  if (d < 0.005) return true;
  if (d <= t.amountAbs) return true;
  const base = Math.max(Math.abs(a), Math.abs(b));
  return base > 0 && (d / base) * 100 <= t.amountPct;
}

function valsWithinTol(a: GstValues, b: GstValues, t: GstTolerances): boolean {
  return (["taxable", "igst", "cgst", "sgst", "cess", "totalTax"] as const).every((k) => withinTol(a[k], b[k], t));
}
function valsExact(a: GstValues, b: GstValues): boolean {
  return (["taxable", "igst", "cgst", "sgst", "cess", "totalTax"] as const).every((k) => Math.abs(a[k] - b[k]) < 0.005);
}

function dayDiff(a: number | null, b: number | null): number | null {
  if (a == null || b == null) return null;
  return Math.round((a - b) / 86400000);
}

function emptyStats(): GstStats {
  const blank = () => ({ count: 0, taxableA: 0, taxableB: 0, taxA: 0, taxB: 0 });
  return {
    byCategory: {
      matched_exact: blank(), matched_tolerance: blank(), mismatched: blank(),
      only_a: blank(), only_b: blank(), manual: blank(),
    },
    totals: { rowsA: 0, rowsB: 0, invoicesA: 0, invoicesB: 0, taxableA: 0, taxableB: 0, taxA: 0, taxB: 0 },
  };
}

export interface ManualPair { aKey: string; bKey: string; note?: string }

export function runGstRecon(
  rowsA: { id: string; rowIndex: number; data: Record<string, unknown> }[],
  rowsB: { id: string; rowIndex: number; data: Record<string, unknown> }[],
  mapA: GstMapping,
  mapB: GstMapping,
  tol: GstTolerances,
  manual: ManualPair[] = [],
): GstResult {
  const A = normalizeGstRows(rowsA, mapA);
  const B = normalizeGstRows(rowsB, mapB);
  const { groups: gA, unkeyed: uA } = groupRows(A);
  const { groups: gB, unkeyed: uB } = groupRows(B);

  const mapAByKey = new Map(gA.map((g) => [g.key, g]));
  const mapBByKey = new Map(gB.map((g) => [g.key, g]));
  const usedA = new Set<string>();
  const usedB = new Set<string>();
  const lines: ReconLine[] = [];
  let seq = 0;
  const nid = () => `l${++seq}`;

  const makePair = (a: GstGroup, b: GstGroup, category: GstCategory, reason: string, note?: string): ReconLine => ({
    id: nid(),
    category,
    gstin: a.gstin || b.gstin,
    invoiceNo: a.invoiceNoRaw || b.invoiceNoRaw,
    party: a.party || b.party,
    dateA: a.date, dateB: b.date, dateDiff: dayDiff(a.date, b.date),
    a: a.vals, b: b.vals, variance: diffVals(a.vals, b.vals),
    aRowIds: a.rowIds, bRowIds: b.rowIds,
    aLines: a.lineCount, bLines: b.lineCount,
    reason, note,
  });

  // P0 — user-forced manual matches
  for (const m of manual) {
    const a = mapAByKey.get(m.aKey), b = mapBByKey.get(m.bKey);
    if (!a || !b || usedA.has(a.key) || usedB.has(b.key)) continue;
    usedA.add(a.key); usedB.add(b.key);
    lines.push(makePair(a, b, "manual", "Manually matched by user", m.note));
  }

  // P1 — GSTIN + invoice number
  for (const a of gA) {
    if (usedA.has(a.key)) continue;
    const b = mapBByKey.get(a.key);
    if (!b || usedB.has(b.key)) continue;
    usedA.add(a.key); usedB.add(b.key);
    const dd = dayDiff(a.date, b.date);
    const dateOk = dd == null || Math.abs(dd) <= tol.dateDays;
    const exact = valsExact(a.vals, b.vals) && (dd == null || dd === 0);
    const near = valsWithinTol(a.vals, b.vals, tol);
    const grouped = a.lineCount > 1 || b.lineCount > 1;
    const groupNote = grouped ? ` (${a.lineCount}↔${b.lineCount} lines netted)` : "";
    if (exact && dateOk) {
      lines.push(makePair(a, b, "matched_exact", "GSTIN + invoice no + all values identical" + groupNote));
    } else if (near && dateOk) {
      lines.push(makePair(a, b, "matched_tolerance", "GSTIN + invoice no; values within tolerance" + groupNote));
    } else {
      const why: string[] = [];
      if (!near) why.push("value difference beyond tolerance");
      if (!dateOk) why.push(`invoice date differs by ${dd} day(s)`);
      lines.push(makePair(a, b, "mismatched", `GSTIN + invoice no matched but ${why.join(" and ")}` + groupNote));
    }
  }

  // P2 — same GSTIN, values match, invoice number differs (typo / series variance)
  const leftA = gA.filter((g) => !usedA.has(g.key));
  const leftB = gB.filter((g) => !usedB.has(g.key));
  for (const a of leftA) {
    if (usedA.has(a.key) || !a.gstin) continue;
    const cand = leftB.find(
      (b) => !usedB.has(b.key) && b.gstin === a.gstin && valsWithinTol(a.vals, b.vals, tol) &&
        (dayDiff(a.date, b.date) == null || Math.abs(dayDiff(a.date, b.date)!) <= Math.max(tol.dateDays, 7)),
    );
    if (!cand) continue;
    usedA.add(a.key); usedB.add(cand.key);
    lines.push(makePair(a, cand, "mismatched",
      `Same GSTIN and values, invoice no differs: "${a.invoiceNoRaw}" vs "${cand.invoiceNoRaw}"`));
  }

  // P3 — same invoice number + values, GSTIN differs
  for (const a of gA) {
    if (usedA.has(a.key) || !a.invoiceNo) continue;
    const cand = gB.find(
      (b) => !usedB.has(b.key) && b.invoiceNo === a.invoiceNo && b.gstin !== a.gstin && valsWithinTol(a.vals, b.vals, tol),
    );
    if (!cand) continue;
    usedA.add(a.key); usedB.add(cand.key);
    lines.push(makePair(a, cand, "mismatched",
      `Same invoice no and values, GSTIN differs: ${a.gstin || "(blank)"} vs ${cand.gstin || "(blank)"}`));
  }

  // Remainders
  const only = (g: GstGroup, side: GstSide): ReconLine => ({
    id: nid(),
    category: side === "A" ? "only_a" : "only_b",
    gstin: g.gstin, invoiceNo: g.invoiceNoRaw, party: g.party,
    dateA: side === "A" ? g.date : null,
    dateB: side === "B" ? g.date : null,
    dateDiff: null,
    a: side === "A" ? g.vals : null,
    b: side === "B" ? g.vals : null,
    variance: side === "A" ? g.vals : diffVals(ZERO_VALS, g.vals),
    aRowIds: side === "A" ? g.rowIds : [],
    bRowIds: side === "B" ? g.rowIds : [],
    aLines: side === "A" ? g.lineCount : 0,
    bLines: side === "B" ? g.lineCount : 0,
    reason: side === "A" ? "Not found in Purchase Register" : "Not found in GSTR-2B",
  });
  for (const a of gA) if (!usedA.has(a.key)) lines.push(only(a, "A"));
  for (const b of gB) if (!usedB.has(b.key)) lines.push(only(b, "B"));

  // Rows with no usable key at all — surface as only_* so nothing is silently dropped
  for (const r of uA) lines.push(only({ key: `u:${r.id}`, gstin: r.gstin, invoiceNo: r.invoiceNo, invoiceNoRaw: r.invoiceNoRaw, party: r.party, date: r.date, vals: r.vals, rowIds: [r.id], lineCount: 1 }, "A"));
  for (const r of uB) lines.push(only({ key: `u:${r.id}`, gstin: r.gstin, invoiceNo: r.invoiceNo, invoiceNoRaw: r.invoiceNoRaw, party: r.party, date: r.date, vals: r.vals, rowIds: [r.id], lineCount: 1 }, "B"));

  // Stats
  const stats = emptyStats();
  for (const l of lines) {
    const c = stats.byCategory[l.category];
    c.count++;
    c.taxableA += l.a?.taxable ?? 0;
    c.taxableB += l.b?.taxable ?? 0;
    c.taxA += l.a?.totalTax ?? 0;
    c.taxB += l.b?.totalTax ?? 0;
  }
  for (const k of Object.keys(stats.byCategory) as GstCategory[]) {
    const c = stats.byCategory[k];
    c.taxableA = r2(c.taxableA); c.taxableB = r2(c.taxableB);
    c.taxA = r2(c.taxA); c.taxB = r2(c.taxB);
  }
  stats.totals = {
    rowsA: A.length, rowsB: B.length,
    invoicesA: gA.length + uA.length, invoicesB: gB.length + uB.length,
    taxableA: r2(A.reduce((s, r) => s + r.vals.taxable, 0)),
    taxableB: r2(B.reduce((s, r) => s + r.vals.taxable, 0)),
    taxA: r2(A.reduce((s, r) => s + r.vals.totalTax, 0)),
    taxB: r2(B.reduce((s, r) => s + r.vals.totalTax, 0)),
  };

  return { lines, stats };
}

// Group keys available for manual pairing (used by the UI)
export function groupKeyOf(gstin: string, invoiceNo: string): string {
  return `${normGstin(gstin)}|${normInvoice(invoiceNo)}`;
}
