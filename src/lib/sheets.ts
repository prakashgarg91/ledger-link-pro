// Which sheet of a workbook to load first. The user can always change it.

export interface SheetInfo {
  sheetName?: string;
  columns: string[];
  rows: unknown[];
}

/**
 * Order of preference: the sheet a saved template was made from (same name and
 * headers), any sheet with a saved template's headers, then the sheet whose
 * headers map to the most fields (more rows breaks a tie).
 */
export function pickSheet<T extends SheetInfo>(
  sheets: T[],
  saved: { signature: string; sheetName?: string }[],
  signatureOf: (columns: string[]) => string,
  mappedFields: (columns: string[]) => number,
): T | undefined {
  for (const t of saved) {
    const hit = sheets.find((s) => s.sheetName === t.sheetName && signatureOf(s.columns) === t.signature);
    if (hit) return hit;
  }
  for (const t of saved) {
    const hit = sheets.find((s) => signatureOf(s.columns) === t.signature);
    if (hit) return hit;
  }
  return [...sheets].sort(
    (a, b) => mappedFields(b.columns) - mappedFields(a.columns) || b.rows.length - a.rows.length,
  )[0];
}
