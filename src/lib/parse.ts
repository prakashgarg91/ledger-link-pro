// Browser file parsing: Excel + CSV via SheetJS; PDF via pdfjs-dist.
import * as XLSX from "xlsx";

export interface ParsedSheet {
  columns: string[];
  rows: Record<string, unknown>[];
  sourceName: string;
  sourceType: string;
}

export async function parseFile(file: File): Promise<ParsedSheet> {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (ext === "pdf" || file.type === "application/pdf") {
    return parsePdf(file);
  }
  return parseSpreadsheet(file);
}

async function parseSpreadsheet(file: File): Promise<ParsedSheet> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array", cellDates: true });
  const sheetName = wb.SheetNames[0];
  const sheet = wb.Sheets[sheetName];
  const json: Record<string, unknown>[] = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: true });
  const columns = json.length > 0 ? Object.keys(json[0]) : [];
  return {
    columns,
    rows: json,
    sourceName: file.name,
    sourceType: file.type || file.name.split(".").pop() || "unknown",
  };
}

// ---------- PDF parsing ----------
// Extract text items with positions, group into rows by Y, split into columns by X gaps.
// Heuristic: first row with the most numeric/short tokens that looks like a header is used as header.

interface PdfItem { str: string; x: number; y: number; w: number; page: number }

async function parsePdf(file: File): Promise<ParsedSheet> {
  // Dynamic import so the heavy lib loads only when needed
  // @ts-ignore - no types shipped for the .mjs build entry
  const pdfjs: any = await import("pdfjs-dist/build/pdf.mjs");
  // Use Vite's URL import pattern for the worker (statically analyzable, no extra round-trip)
  const workerUrl = new URL(
    "../../node_modules/pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).href;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const buf = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data: buf }).promise;
  const items: PdfItem[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    for (const it of tc.items as any[]) {
      const s = (it.str || "").trim();
      if (!s) continue;
      // transform: [a,b,c,d,e,f] -> x=e, y=f
      const t = it.transform;
      items.push({ str: s, x: t[4], y: t[5], w: it.width || s.length * 4, page: p });
    }
  }

  if (items.length === 0) {
    throw new Error("No text found in PDF. If this is a scanned/image PDF, OCR is not enabled yet — please convert to Excel/CSV.");
  }

  // Group into lines per page: same page, |Δy| < 3
  const lines: PdfItem[][] = [];
  const sorted = [...items].sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);
  let cur: PdfItem[] = [];
  let curY = Number.NaN, curPage = -1;
  for (const it of sorted) {
    if (cur.length === 0 || it.page !== curPage || Math.abs(it.y - curY) > 3) {
      if (cur.length) lines.push(cur);
      cur = [it]; curY = it.y; curPage = it.page;
    } else {
      cur.push(it);
    }
  }
  if (cur.length) lines.push(cur);

  // Determine column boundaries by clustering X positions across all lines that have >= 2 tokens
  const xs: number[] = [];
  for (const ln of lines) if (ln.length >= 2) for (const it of ln) xs.push(Math.round(it.x));
  xs.sort((a, b) => a - b);
  const centers: number[] = [];
  let group: number[] = [];
  for (const x of xs) {
    if (group.length === 0 || x - group[group.length - 1] <= 8) group.push(x);
    else { centers.push(avg(group)); group = [x]; }
  }
  if (group.length) centers.push(avg(group));
  // Filter weak clusters: keep centers that appear frequently
  const colCenters = centers.length > 0 ? centers : [0];

  function assignCol(x: number): number {
    let best = 0, bestD = Infinity;
    for (let i = 0; i < colCenters.length; i++) {
      const d = Math.abs(x - colCenters[i]);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  // Build matrix
  const matrix: string[][] = lines.map((ln) => {
    const row: string[] = new Array(colCenters.length).fill("");
    for (const it of ln.sort((a, b) => a.x - b.x)) {
      const c = assignCol(it.x);
      row[c] = row[c] ? row[c] + " " + it.str : it.str;
    }
    return row.map((s) => s.trim());
  });

  // Find header row: the first row where most cells are non-numeric short labels
  let headerIdx = 0;
  for (let i = 0; i < Math.min(matrix.length, 20); i++) {
    const r = matrix[i].filter(Boolean);
    if (r.length < 2) continue;
    const nonNum = r.filter((c) => !/^-?[\d,.\s₹()%-]+$/.test(c)).length;
    if (nonNum / r.length >= 0.6 && r.length >= 2) { headerIdx = i; break; }
  }
  const rawHeader = matrix[headerIdx] ?? [];
  const columns = rawHeader.map((h, i) => h || `col_${i + 1}`);
  // Dedupe
  const seen: Record<string, number> = {};
  const dedupCols = columns.map((c) => {
    const k = c || "col";
    seen[k] = (seen[k] ?? 0) + 1;
    return seen[k] === 1 ? k : `${k}_${seen[k]}`;
  });

  const rows: Record<string, unknown>[] = [];
  for (let i = headerIdx + 1; i < matrix.length; i++) {
    const r = matrix[i];
    if (r.every((c) => !c)) continue;
    const obj: Record<string, unknown> = {};
    for (let c = 0; c < dedupCols.length; c++) obj[dedupCols[c]] = r[c] ?? "";
    rows.push(obj);
  }

  return {
    columns: dedupCols,
    rows,
    sourceName: file.name,
    sourceType: "pdf",
  };
}

function avg(arr: number[]): number {
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}
