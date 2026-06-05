// Browser file parsing: Excel + CSV via SheetJS.
import * as XLSX from "xlsx";

export interface ParsedSheet {
  columns: string[];
  rows: Record<string, unknown>[];
  sourceName: string;
  sourceType: string;
}

export async function parseFile(file: File): Promise<ParsedSheet> {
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
