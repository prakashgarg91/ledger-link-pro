// Universal reconciliation engine — rule-based + fuzzy, with learning rules.
// Pure functions, framework-free. Used both client-side (preview) and server-side.

export type FieldRole =
  | "key"        // composite key piece (invoice no, GSTIN, ref no, UTR, cheque)
  | "amount"    // signed monetary amount (positive = inflow on this side)
  | "debit"     // ledger debit column (separate Dr column)
  | "credit"    // ledger credit column (separate Cr column)
  | "tax"
  | "tds"       // TDS amount (used for TDS reconciliation)
  | "date"
  | "party"     // counterparty / narration (fuzzy text)
  | "ignore";

export type FieldType = "text" | "number" | "date" | "gstin" | "pan" | "invoice";

export interface ColumnMap {
  role: FieldRole;
  sourceColumn: string;
  dataType: FieldType;
}

export interface SideConfig {
  columns: ColumnMap[];
  signFlip?: boolean;            // for party ledger: B is Cr where A is Dr
  amountColumnsSummed?: boolean; // if multiple amount columns
}

export interface Tolerances {
  amountAbs: number;     // ₹
  amountPct: number;     // 0.5 = 0.5%
  dateDays: number;
  partyFuzzyMin: number; // 0..1 similarity
}

export interface EngineConfig {
  sideA: SideConfig;
  sideB: SideConfig;
  tolerances: Tolerances;
  enableAggregation?: boolean;
}

export interface RawRow {
  id: string;
  rowIndex: number;
  data: Record<string, unknown>;
}

export interface NormalizedRow {
  id: string;
  rowIndex: number;
  raw: Record<string, unknown>;
  key: string;           // composite normalized key (may be empty)
  keyParts: string[];
  amount: number;
  date: number | null;   // ms
  party: string;
  taxes: number;
}

export type MatchStatus = "matched" | "partial" | "suggested" | "only_a" | "only_b";

export interface EngineMatch {
  status: MatchStatus;
  confidence: number;
  reason: string;
  aIds: string[];
  bIds: string[];
  diff: { amount?: number; days?: number; partySim?: number };
}

export interface LearnedRule {
  id: string;
  ruleType: "alias" | "ignore_a" | "ignore_b" | "force_match";
  payload: Record<string, unknown>;
}

// ---------- Normalizers ----------

const STRIP_SYM = /[\s\-_/\\.,#:;()]/g;

export function normInvoice(v: unknown): string {
  if (v == null) return "";
  return String(v).toUpperCase().replace(STRIP_SYM, "").replace(/^0+/, "");
}
export function normGstin(v: unknown): string {
  return v == null ? "" : String(v).toUpperCase().replace(/\s/g, "");
}
export function normPan(v: unknown): string {
  return v == null ? "" : String(v).toUpperCase().replace(/\s/g, "");
}
export function normText(v: unknown): string {
  return v == null ? "" : String(v).toLowerCase().replace(/\s+/g, " ").trim();
}
export function normNumber(v: unknown): number {
  if (v == null || v === "") return 0;
  if (typeof v === "number") return v;
  const s = String(v).replace(/[₹$,\s]/g, "").replace(/\((.*)\)/, "-$1");
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}
export function normDate(v: unknown): number | null {
  if (v == null || v === "") return null;
  if (v instanceof Date) return v.getTime();
  if (typeof v === "number") {
    // Excel serial date (days since 1899-12-30)
    if (v > 20000 && v < 80000) {
      const ms = Math.round((v - 25569) * 86400 * 1000);
      return ms;
    }
    return v;
  }
  const s = String(v).trim();
  // Indian formats first: dd/mm/yyyy, dd-mm-yyyy, dd.mm.yy — Date.parse would read these as mm/dd
  const m = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/);
  if (m) {
    const [, d, mo, y] = m;
    let yr = Number(y);
    if (yr < 100) yr += 2000;
    const dt = new Date(yr, Number(mo) - 1, Number(d));
    return dt.getTime();
  }
  // dd-MMM-yyyy (01-Apr-2025) and ISO / other parseable formats
  const isoTry = Date.parse(s);
  if (!Number.isNaN(isoTry)) return isoTry;
  return null;
}

function fieldNorm(value: unknown, type: FieldType): string {
  switch (type) {
    case "gstin": return normGstin(value);
    case "pan": return normPan(value);
    case "invoice": return normInvoice(value);
    case "number": return String(normNumber(value));
    case "date": { const n = normDate(value); return n == null ? "" : String(n); }
    default: return normText(value);
  }
}

// Levenshtein similarity 0..1
export function similarity(a: string, b: string): number {
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  if (a === b) return 1;
  const m = a.length, n = b.length;
  const dp: number[] = new Array(n + 1);
  for (let j = 0; j <= n; j++) dp[j] = j;
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      dp[j] = a.charCodeAt(i - 1) === b.charCodeAt(j - 1)
        ? prev
        : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return 1 - dp[n] / Math.max(m, n);
}

// ---------- Normalize a side ----------

export function normalizeRows(rows: RawRow[], side: SideConfig): NormalizedRow[] {
  const keyCols = side.columns.filter((c) => c.role === "key");
  const amountCols = side.columns.filter((c) => c.role === "amount");
  const debitCols = side.columns.filter((c) => c.role === "debit");
  const creditCols = side.columns.filter((c) => c.role === "credit");
  const taxCols = side.columns.filter((c) => c.role === "tax" || c.role === "tds");
  const dateCol = side.columns.find((c) => c.role === "date");
  const partyCol = side.columns.find((c) => c.role === "party");

  return rows.map((r) => {
    const keyParts = keyCols.map((c) => fieldNorm(r.data[c.sourceColumn], c.dataType)).filter(Boolean);
    // Signed amount: explicit amount cols + (credit - debit). Lets Dr↔Cr opposite-sign match work.
    const amtSum = amountCols.reduce((s, c) => s + normNumber(r.data[c.sourceColumn]), 0);
    const drSum = debitCols.reduce((s, c) => s + normNumber(r.data[c.sourceColumn]), 0);
    const crSum = creditCols.reduce((s, c) => s + normNumber(r.data[c.sourceColumn]), 0);
    let amount = amtSum + crSum - drSum;
    if (side.signFlip) amount = -amount;
    const taxes = taxCols.reduce((s, c) => s + normNumber(r.data[c.sourceColumn]), 0);
    const date = dateCol ? normDate(r.data[dateCol.sourceColumn]) : null;
    const party = partyCol ? normText(r.data[partyCol.sourceColumn]) : "";
    return {
      id: r.id,
      rowIndex: r.rowIndex,
      raw: r.data,
      key: keyParts.join("|"),
      keyParts,
      amount: Math.round(amount * 100) / 100,
      date,
      party,
      taxes: Math.round(taxes * 100) / 100,
    };
  });
}

// ---------- Match passes ----------

// Returns { ok, opposite } — opposite=true means amounts match in magnitude but opposite sign
// (Dr↔Cr, DN↔CN, payment↔receipt across two ledgers).
function amountMatch(a: number, b: number, t: Tolerances): { ok: boolean; opposite: boolean } {
  const same = Math.abs(a - b);
  const opp = Math.abs(a + b);
  const base = Math.max(Math.abs(a), Math.abs(b), 1);
  const okSame = same <= t.amountAbs || (same / base) * 100 <= t.amountPct;
  const okOpp = opp <= t.amountAbs || (opp / base) * 100 <= t.amountPct;
  if (okSame && same <= opp) return { ok: true, opposite: false };
  if (okOpp) return { ok: true, opposite: true };
  if (okSame) return { ok: true, opposite: false };
  return { ok: false, opposite: false };
}
function amountClose(a: number, b: number, t: Tolerances): boolean {
  return amountMatch(a, b, t).ok;
}
function dateClose(a: number | null, b: number | null, t: Tolerances): boolean {
  if (a == null || b == null) return true; // missing dates are not a blocker
  return Math.abs(a - b) <= t.dateDays * 86400000;
}

export interface EngineResult {
  matches: EngineMatch[];
  stats: {
    total_a: number; total_b: number;
    matched: number; partial: number; suggested: number;
    only_a: number; only_b: number;
    sum_a: number; sum_b: number; diff: number;
  };
}

export function runEngine(
  aRows: RawRow[],
  bRows: RawRow[],
  cfg: EngineConfig,
  rules: LearnedRule[] = [],
): EngineResult {
  const A = normalizeRows(aRows, cfg.sideA);
  const B = normalizeRows(bRows, cfg.sideB);

  const ignoreA = new Set<string>();
  const ignoreB = new Set<string>();
  const forced: Array<[string, string]> = [];
  const aliases = new Map<string, string>(); // alias key -> canonical key

  for (const r of rules) {
    if (r.ruleType === "ignore_a" && r.payload.rowId) ignoreA.add(String(r.payload.rowId));
    if (r.ruleType === "ignore_b" && r.payload.rowId) ignoreB.add(String(r.payload.rowId));
    if (r.ruleType === "force_match" && r.payload.aId && r.payload.bId)
      forced.push([String(r.payload.aId), String(r.payload.bId)]);
    if (r.ruleType === "alias" && r.payload.from && r.payload.to)
      aliases.set(String(r.payload.from), String(r.payload.to));
  }

  // Apply aliases to keys
  const applyAlias = (k: string) => aliases.get(k) ?? k;
  A.forEach((r) => (r.key = applyAlias(r.key)));
  B.forEach((r) => (r.key = applyAlias(r.key)));

  const usedA = new Set<string>();
  const usedB = new Set<string>();
  const matches: EngineMatch[] = [];

  // P0: forced matches
  for (const [aid, bid] of forced) {
    const ar = A.find((r) => r.id === aid);
    const br = B.find((r) => r.id === bid);
    if (ar && br && !usedA.has(aid) && !usedB.has(bid)) {
      usedA.add(aid); usedB.add(bid);
      matches.push({
        status: "matched", confidence: 100, reason: "Forced match (rule)",
        aIds: [aid], bIds: [bid],
        diff: { amount: ar.amount - br.amount, days: ar.date && br.date ? Math.round((ar.date - br.date) / 86400000) : undefined },
      });
    }
  }

  // P1: exact key + amount equal
  const indexBKey = new Map<string, NormalizedRow[]>();
  for (const r of B) {
    if (!r.key) continue;
    const arr = indexBKey.get(r.key) ?? [];
    arr.push(r); indexBKey.set(r.key, arr);
  }
  for (const a of A) {
    if (usedA.has(a.id) || !a.key) continue;
    const cands = indexBKey.get(a.key);
    if (!cands) continue;
    const exact = cands.find((b) => !usedB.has(b.id) && (Math.abs(a.amount - b.amount) < 0.01 || Math.abs(a.amount + b.amount) < 0.01));
    if (exact) {
      const opp = Math.abs(a.amount + exact.amount) < Math.abs(a.amount - exact.amount);
      usedA.add(a.id); usedB.add(exact.id);
      matches.push({
        status: "matched", confidence: 100,
        reason: opp ? "Exact key + opposite-sign amount (Dr↔Cr / DN↔CN / payment↔receipt)" : "Exact key + amount",
        aIds: [a.id], bIds: [exact.id],
        diff: { amount: 0, days: a.date && exact.date ? Math.round((a.date - exact.date) / 86400000) : undefined },
      });
    }
  }

  // P2: key match + amount within tolerance (same or opposite sign)
  for (const a of A) {
    if (usedA.has(a.id) || !a.key) continue;
    const cands = (indexBKey.get(a.key) ?? []).filter((b) => !usedB.has(b.id));
    let best: { b: NormalizedRow; opposite: boolean } | null = null;
    for (const b of cands) {
      const m = amountMatch(a.amount, b.amount, cfg.tolerances);
      if (m.ok) { best = { b, opposite: m.opposite }; break; }
    }
    if (best) {
      usedA.add(a.id); usedB.add(best.b.id);
      const days = a.date && best.b.date ? Math.round((a.date - best.b.date) / 86400000) : undefined;
      const diffAmt = best.opposite ? a.amount + best.b.amount : a.amount - best.b.amount;
      matches.push({
        status: "partial", confidence: 85,
        reason: best.opposite ? "Key + opposite-sign amount within tolerance" : "Key match, amount within tolerance",
        aIds: [a.id], bIds: [best.b.id],
        diff: { amount: Math.round(diffAmt * 100) / 100, days },
      });
    }
  }

  // P3: amount + date + fuzzy party (same or opposite sign)
  for (const a of A) {
    if (usedA.has(a.id)) continue;
    let best: { b: NormalizedRow; sim: number; opposite: boolean } | null = null;
    for (const b of B) {
      if (usedB.has(b.id)) continue;
      const am = amountMatch(a.amount, b.amount, cfg.tolerances);
      if (!am.ok) continue;
      if (!dateClose(a.date, b.date, cfg.tolerances)) continue;
      const sim = a.party && b.party ? similarity(a.party, b.party) : 0.5;
      if (sim < cfg.tolerances.partyFuzzyMin) continue;
      if (!best || sim > best.sim) best = { b, sim, opposite: am.opposite };
    }
    if (best) {
      usedA.add(a.id); usedB.add(best.b.id);
      const days = a.date && best.b.date ? Math.round((a.date - best.b.date) / 86400000) : undefined;
      const status: MatchStatus = best.sim > 0.85 ? "partial" : "suggested";
      const diffAmt = best.opposite ? a.amount + best.b.amount : a.amount - best.b.amount;
      matches.push({
        status, confidence: Math.round(60 + best.sim * 30),
        reason: `${best.opposite ? "Opposite-sign amount" : "Amount"}+date match, party similarity ${(best.sim * 100).toFixed(0)}%`,
        aIds: [a.id], bIds: [best.b.id],
        diff: { amount: Math.round(diffAmt * 100) / 100, days, partySim: best.sim },
      });
    }
  }

  // P4: aggregation (many-to-one on A, sum equals B amount within tolerance, same date bucket if present)
  if (cfg.enableAggregation) {
    const remainingA = A.filter((a) => !usedA.has(a.id));
    for (const b of B) {
      if (usedB.has(b.id)) continue;
      const cands = remainingA.filter((a) => !usedA.has(a.id) && dateClose(a.date, b.date, cfg.tolerances) && (!a.party || !b.party || similarity(a.party, b.party) >= cfg.tolerances.partyFuzzyMin - 0.1));
      // Greedy pair search up to 4 items
      for (let n = 2; n <= 4; n++) {
        const combo = pickSumCombo(cands, n, b.amount, cfg.tolerances);
        if (combo) {
          combo.forEach((a) => usedA.add(a.id));
          usedB.add(b.id);
          const sum = combo.reduce((s, a) => s + a.amount, 0);
          matches.push({
            status: "partial", confidence: 75, reason: `${combo.length}-to-1 aggregation match`,
            aIds: combo.map((a) => a.id), bIds: [b.id],
            diff: { amount: Math.round((sum - b.amount) * 100) / 100 },
          });
          break;
        }
      }
    }
  }

  // Remainders
  for (const a of A) {
    if (usedA.has(a.id) || ignoreA.has(a.id)) continue;
    matches.push({ status: "only_a", confidence: 0, reason: "No match in B", aIds: [a.id], bIds: [], diff: {} });
  }
  for (const b of B) {
    if (usedB.has(b.id) || ignoreB.has(b.id)) continue;
    matches.push({ status: "only_b", confidence: 0, reason: "No match in A", aIds: [], bIds: [b.id], diff: {} });
  }

  // Stats
  const sumA = A.reduce((s, r) => s + r.amount, 0);
  const sumB = B.reduce((s, r) => s + r.amount, 0);
  const stats = {
    total_a: A.length, total_b: B.length,
    matched: matches.filter((m) => m.status === "matched").length,
    partial: matches.filter((m) => m.status === "partial").length,
    suggested: matches.filter((m) => m.status === "suggested").length,
    only_a: matches.filter((m) => m.status === "only_a").length,
    only_b: matches.filter((m) => m.status === "only_b").length,
    sum_a: Math.round(sumA * 100) / 100,
    sum_b: Math.round(sumB * 100) / 100,
    diff: Math.round((sumA - sumB) * 100) / 100,
  };
  return { matches, stats };
}

function pickSumCombo(rows: NormalizedRow[], n: number, target: number, t: Tolerances): NormalizedRow[] | null {
  // Limit search space
  const pool = rows.slice(0, 60);
  if (pool.length < n) return null;
  const result: NormalizedRow[] = [];
  const search = (start: number, picked: NormalizedRow[], sum: number): NormalizedRow[] | null => {
    if (picked.length === n) {
      return amountClose(sum, target, t) ? [...picked] : null;
    }
    for (let i = start; i < pool.length; i++) {
      picked.push(pool[i]);
      const r = search(i + 1, picked, sum + pool[i].amount);
      if (r) return r;
      picked.pop();
    }
    return null;
  };
  return search(0, result, 0);
}

// ---------- Auto-suggest column roles by header name ----------

export function suggestRole(header: string): { role: FieldRole; dataType: FieldType } | null {
  const h = header.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!h) return null;
  if (/gstin/.test(h)) return { role: "key", dataType: "gstin" };
  if (/^pan$|panno|pannumber/.test(h)) return { role: "key", dataType: "pan" };
  // Date first — "voucher date" should not be a key
  if (/^date$|date$|dt$|dated|^period/.test(h)) return { role: "date", dataType: "date" };
  // Explicit Dr / Cr columns
  if (/^dr$|^debit$|debitamount|debitamt|withdrawal|paid|outflow|^dr_amt/.test(h)) return { role: "debit", dataType: "number" };
  if (/^cr$|^credit$|creditamount|creditamt|deposit|received|inflow|^cr_amt/.test(h)) return { role: "credit", dataType: "number" };
  // TDS / TCS
  if (/^tds$|tdsamount|tdsamt|taxdeducted/.test(h)) return { role: "tds", dataType: "number" };
  if (/^tcs$/.test(h)) return { role: "tds", dataType: "number" };
  if (/(cgst|sgst|igst|utgst|^tax$|taxamount|gstamount)/.test(h)) return { role: "tax", dataType: "number" };
  // Key-ish identifiers
  if (/(invoice|bill|voucher|^doc|^ref|chq|cheque|^utr$|trxn|^txn|transaction).*(no|num|number|id)?/.test(h) || /^invno$|^billno$|^refno$|^utr$|^vchno$/.test(h))
    return { role: "key", dataType: "invoice" };
  // Generic amount fallbacks
  if (/(taxableamount|taxablevalue|invoicevalue|totalvalue|grandtotal|nettotal|netamount|^amount$|^amt$|^total$|^value$)/.test(h))
    return { role: "amount", dataType: "number" };
  if (/(party|vendor|customer|supplier|^name$|narration|particulars|description|details)/.test(h))
    return { role: "party", dataType: "text" };
  return null;
}
