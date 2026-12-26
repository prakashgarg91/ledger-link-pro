import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  ArrowLeft, Upload, Play, Download, FileSpreadsheet, Save, Search, Link2, Loader2, History, CheckCircle2, AlertTriangle, FileWarning,
} from "lucide-react";
import { toast } from "sonner";
import { parseFile, type ParsedSheet } from "@/lib/parse";
import { pickSheet } from "@/lib/sheets";
import {
  CATEGORY_LABELS, DEFAULT_TOLERANCES, GST_FIELDS, groupKeyOf, headerSignature, runGstRecon, suggestGstMapping,
  type GstCategory, type GstMapping, type GstResult, type GstTolerances, type ManualPair, type ReconLine,
} from "@/lib/gst";
import { exportGstWorkbook } from "@/lib/gst-export";

export const Route = createFileRoute("/_authenticated/gst")({
  component: GstReconPage,
  head: () => ({
    meta: [
      { title: "GSTR-2B vs Purchase Register Reconciliation | ReconX" },
      { name: "description", content: "Upload GSTR-2B and your purchase register, auto-map columns, and get a matched / mismatched / missing invoice report with an Excel working paper." },
      { property: "og:title", content: "GSTR-2B vs Purchase Register Reconciliation | ReconX" },
      { property: "og:description", content: "Reconcile GSTR-2B against your purchase register in under two minutes and export a clean Excel working paper." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

interface SideState {
  parsed: ParsedSheet | null;
  mapping: GstMapping;
}
interface TemplateRow {
  id: string; name: string; side: string; mapping: any; header_signature: string; tolerances: any; use_count: number;
}
interface RunRow {
  id: string; name: string; created_at: string; summary: any; config: any;
}

const NONE = "__none__";
// Saved templates also carry the sheet name they came from; it is not a column.
const fieldsOf = (saved: any): GstMapping => {
  const { _sheet, ...fields } = saved ?? {};
  return fields as GstMapping;
};
const inr = (n: number) =>
  n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDate = (ms: number | null) => {
  if (ms == null) return "—";
  const d = new Date(ms);
  return `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${d.getFullYear()}`;
};

const CAT_ORDER: GstCategory[] = ["matched_exact", "matched_tolerance", "manual", "mismatched", "only_a", "only_b"];

function GstReconPage() {
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [name, setName] = useState(() => {
    const d = new Date();
    return `GSTR-2B vs Purchase — ${d.toLocaleString("en-IN", { month: "short", year: "numeric" })}`;
  });
  const [A, setA] = useState<SideState>({ parsed: null, mapping: {} });
  const [B, setB] = useState<SideState>({ parsed: null, mapping: {} });
  const [tol, setTol] = useState<GstTolerances>(DEFAULT_TOLERANCES);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [result, setResult] = useState<GstResult | null>(null);
  const [manual, setManual] = useState<ManualPair[]>([]);
  const [running, setRunning] = useState(false);
  const [tab, setTab] = useState("upload");

  const loadMeta = useCallback(async () => {
    const { data: ws } = await supabase.from("workspaces").select("id").order("created_at").limit(1);
    const wsId = ws?.[0]?.id ?? null;
    setWorkspaceId(wsId);
    if (!wsId) return;
    const [{ data: tpl }, { data: rr }] = await Promise.all([
      supabase.from("mapping_templates").select("*").eq("workspace_id", wsId).order("use_count", { ascending: false }),
      supabase.from("reconciliations").select("id,name,created_at,summary,config")
        .eq("workspace_id", wsId).eq("profile", "gstr2b_purchase").order("created_at", { ascending: false }).limit(10),
    ]);
    setTemplates((tpl ?? []) as TemplateRow[]);
    setRuns((rr ?? []) as RunRow[]);
  }, []);

  useEffect(() => { loadMeta(); }, [loadMeta]);

  async function handleFile(side: "A" | "B", file: File) {
    const toastId = `up-${side}`;
    try {
      toast.loading(`Parsing ${file.name}…`, { id: toastId });
      const file_ = await parseFile(file);
      const saved = templates.filter((t) => t.side === side).map((t) => ({
        signature: t.header_signature, sheetName: t.mapping?._sheet as string | undefined,
      }));
      const picked = file_.sheets
        ? pickSheet(file_.sheets, saved, headerSignature, (c) => Object.keys(suggestGstMapping(c)).length)
        : undefined;
      const parsed: ParsedSheet = picked ? { ...picked, sheets: file_.sheets } : file_;
      if (parsed.rows.length === 0) throw new Error("No data rows found after removing blank/heading rows.");
      await loadSheet(side, parsed, toastId);
    } catch (e: any) {
      toast.error(e?.message ?? "Could not read this file", { id: toastId });
    }
  }

  async function loadSheet(side: "A" | "B", parsed: ParsedSheet, toastId: string) {
    const sig = headerSignature(parsed.columns);
    const sameHeaders = templates.filter((t) => t.side === side && t.header_signature === sig);
    const tpl = sameHeaders.find((t) => t.mapping?._sheet === parsed.sheetName) ?? sameHeaders[0];
    let mapping: GstMapping = suggestGstMapping(parsed.columns);
    if (tpl) {
      mapping = { ...mapping, ...fieldsOf(tpl.mapping) };
      if (tpl.tolerances && typeof tpl.tolerances.amountAbs === "number") setTol(tpl.tolerances as GstTolerances);
      await supabase.from("mapping_templates").update({ use_count: tpl.use_count + 1 }).eq("id", tpl.id);
      toast.success(`Applied saved template "${tpl.name}"`, { id: toastId });
    } else {
      const hit = Object.keys(mapping).length;
      toast.success(`${parsed.rows.length.toLocaleString("en-IN")} rows · auto-mapped ${hit} field(s)`, { id: toastId });
    }
    const setter = side === "A" ? setA : setB;
    setter({ parsed, mapping });
    setResult(null);
    setManual([]);
  }

  function changeSheet(side: "A" | "B", sheetName: string) {
    const sheets = (side === "A" ? A : B).parsed?.sheets;
    const next = sheets?.find((s) => s.sheetName === sheetName);
    if (next) void loadSheet(side, { ...next, sheets }, `up-${side}`);
  }

  function setMap(side: "A" | "B", field: string, col: string | null) {
    const setter = side === "A" ? setA : setB;
    setter((s) => {
      const m = { ...s.mapping };
      if (col) (m as any)[field] = col;
      else delete (m as any)[field];
      return { ...s, mapping: m };
    });
    setResult(null);
  }

  const missingRequired = useMemo(() => {
    const req = GST_FIELDS.filter((f) => f.required).map((f) => f.key);
    const miss: string[] = [];
    for (const side of ["A", "B"] as const) {
      const st = side === "A" ? A : B;
      if (!st.parsed) continue;
      for (const r of req) if (!st.mapping[r]) miss.push(`${side === "A" ? "GSTR-2B" : "Purchase Register"} → ${GST_FIELDS.find((f) => f.key === r)!.label}`);
    }
    return miss;
  }, [A, B]);

  async function saveTemplate(side: "A" | "B") {
    const st = side === "A" ? A : B;
    if (!st.parsed || !workspaceId) return;
    const label = side === "A" ? "GSTR-2B" : "Purchase Register";
    const tplName = window.prompt(`Template name for this ${label} layout`, `${label} layout`);
    if (!tplName) return;
    const { error } = await supabase.from("mapping_templates").insert({
      workspace_id: workspaceId, name: tplName, profile: "gstr2b_purchase", side,
      mapping: { ...st.mapping, _sheet: st.parsed.sheetName } as any, header_signature: headerSignature(st.parsed.columns), tolerances: tol as any,
    });
    if (error) return toast.error(error.message);
    toast.success("Template saved — it will auto-apply next month");
    loadMeta();
  }

  async function applyTemplate(side: "A" | "B", tplId: string) {
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    const setter = side === "A" ? setA : setB;
    setter((s) => ({ ...s, mapping: fieldsOf(tpl.mapping) }));
    if (tpl.tolerances && typeof tpl.tolerances.amountAbs === "number") setTol(tpl.tolerances as GstTolerances);
    setResult(null);
    toast.success(`Applied "${tpl.name}"`);
  }

  const compute = useCallback((manualPairs: ManualPair[]) => {
    if (!A.parsed || !B.parsed) return null;
    const toRows = (p: ParsedSheet, prefix: string) =>
      p.rows.map((data, i) => ({ id: `${prefix}${i}`, rowIndex: i, data }));
    return runGstRecon(toRows(A.parsed, "a"), toRows(B.parsed, "b"), A.mapping, B.mapping, tol, manualPairs);
  }, [A, B, tol]);

  async function run() {
    if (!A.parsed || !B.parsed) return toast.error("Upload both files first");
    if (missingRequired.length) return toast.error(`Map required fields: ${missingRequired.join(", ")}`);
    setRunning(true);
    try {
      const res = compute(manual);
      if (!res) return;
      setResult(res);
      setTab("results");
      if (workspaceId) {
        await supabase.from("reconciliations").insert({
          workspace_id: workspaceId, name, profile: "gstr2b_purchase", status: "review",
          source_a_label: "GSTR-2B", source_b_label: "Purchase Register",
          config: {
            tolerances: tol, mappingA: A.mapping, mappingB: B.mapping,
            fileA: { name: A.parsed.sourceName, type: A.parsed.sourceType, rows: A.parsed.rows.length, columns: A.parsed.columns },
            fileB: { name: B.parsed.sourceName, type: B.parsed.sourceType, rows: B.parsed.rows.length, columns: B.parsed.columns },
          } as any,
          summary: res.stats as any,
        });
        loadMeta();
      }
      toast.success("Reconciliation complete");
    } catch (e: any) {
      toast.error(e?.message ?? "Reconciliation failed");
    } finally {
      setRunning(false);
    }
  }

  function addManual(aLine: ReconLine, bLine: ReconLine, note: string) {
    const pair: ManualPair = {
      aKey: groupKeyOf(aLine.gstin, aLine.invoiceNo),
      bKey: groupKeyOf(bLine.gstin, bLine.invoiceNo),
      note: note || "Manually matched",
    };
    const next = [...manual, pair];
    setManual(next);
    const res = compute(next);
    if (res) setResult(res);
    toast.success("Marked as matched");
  }

  const stats = result?.stats;

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3 flex-wrap">
        <Button variant="ghost" size="sm" asChild><Link to="/dashboard"><ArrowLeft className="h-4 w-4 mr-1" />Dashboard</Link></Button>
        <div className="flex-1 min-w-[240px]">
          <h1 className="text-xl font-semibold">GSTR-2B vs Purchase Register</h1>
          <p className="text-xs text-muted-foreground">Upload → confirm mapping → reconcile → download working paper.</p>
        </div>
        {result && (
          <Button variant="outline" onClick={() => exportGstWorkbook(result, {
            name, fileA: A.parsed?.sourceName, fileB: B.parsed?.sourceName,
            tolerance: `±₹${tol.amountAbs} or ${tol.amountPct}%, date ±${tol.dateDays}d`,
          })}>
            <Download className="h-4 w-4 mr-2" />Export Excel
          </Button>
        )}
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="upload">1. Upload</TabsTrigger>
          <TabsTrigger value="map" disabled={!A.parsed || !B.parsed}>2. Map &amp; tolerance</TabsTrigger>
          <TabsTrigger value="results" disabled={!result}>3. Results</TabsTrigger>
          <TabsTrigger value="history"><History className="h-3.5 w-3.5 mr-1.5" />History</TabsTrigger>
        </TabsList>

        {/* ---------- Upload ---------- */}
        <TabsContent value="upload" className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Reconciliation name</CardTitle>
            </CardHeader>
            <CardContent>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </CardContent>
          </Card>
          <div className="grid md:grid-cols-2 gap-4">
            <UploadSlot label="GSTR-2B" hint="Downloaded 2B in Excel/CSV" state={A} onFile={(f) => handleFile("A", f)} />
            <UploadSlot label="Purchase Register" hint="Your books / tally export" state={B} onFile={(f) => handleFile("B", f)} />
          </div>
          {A.parsed && B.parsed && (
            <div className="flex justify-end">
              <Button onClick={() => setTab("map")}>Next: confirm mapping →</Button>
            </div>
          )}
        </TabsContent>

        {/* ---------- Mapping ---------- */}
        <TabsContent value="map" className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Match tolerance</CardTitle>
              <CardDescription>Applied to taxable value and each tax component.</CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <Label className="text-xs">Amount ± (₹)</Label>
                <Input type="number" step="0.01" min="0" value={tol.amountAbs}
                  onChange={(e) => { setTol({ ...tol, amountAbs: Number(e.target.value) }); setResult(null); }} />
              </div>
              <div>
                <Label className="text-xs">or Amount ± (%)</Label>
                <Input type="number" step="0.1" min="0" value={tol.amountPct}
                  onChange={(e) => { setTol({ ...tol, amountPct: Number(e.target.value) }); setResult(null); }} />
              </div>
              <div>
                <Label className="text-xs">Invoice date ± (days)</Label>
                <Input type="number" step="1" min="0" value={tol.dateDays}
                  onChange={(e) => { setTol({ ...tol, dateDays: Number(e.target.value) }); setResult(null); }} />
              </div>
            </CardContent>
          </Card>

          <div className="grid lg:grid-cols-2 gap-4">
            <MapCard side="A" label="GSTR-2B" state={A} templates={templates.filter((t) => t.side === "A")}
              onChange={(f, c) => setMap("A", f, c)} onSave={() => saveTemplate("A")} onSheet={(n) => changeSheet("A", n)} onApply={(id) => applyTemplate("A", id)} />
            <MapCard side="B" label="Purchase Register" state={B} templates={templates.filter((t) => t.side === "B")}
              onChange={(f, c) => setMap("B", f, c)} onSave={() => saveTemplate("B")} onSheet={(n) => changeSheet("B", n)} onApply={(id) => applyTemplate("B", id)} />
          </div>

          {missingRequired.length > 0 && (
            <div className="flex items-start gap-2 text-sm text-destructive">
              <FileWarning className="h-4 w-4 mt-0.5 shrink-0" />
              <span>Still to map: {missingRequired.join(", ")}</span>
            </div>
          )}
          <div className="flex justify-end">
            <Button onClick={run} disabled={running || missingRequired.length > 0}>
              {running ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Play className="h-4 w-4 mr-2" />}
              Reconcile
            </Button>
          </div>
        </TabsContent>

        {/* ---------- Results ---------- */}
        <TabsContent value="results" className="space-y-4">
          {stats && result && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
                {CAT_ORDER.map((c) => {
                  const s = stats.byCategory[c];
                  if (c === "manual" && s.count === 0) return null;
                  return (
                    <Card key={c}>
                      <CardContent className="pt-4">
                        <div className="text-xs text-muted-foreground">{CATEGORY_LABELS[c]}</div>
                        <div className="text-2xl font-semibold tabular-nums">{s.count}</div>
                        <div className="text-[11px] text-muted-foreground tabular-nums mt-1">
                          Tax ₹{inr(c === "only_b" ? s.taxB : s.taxA)}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>

              <Card>
                <CardContent className="pt-4 grid sm:grid-cols-4 gap-4 text-sm">
                  <Stat label="GSTR-2B rows / invoices" value={`${stats.totals.rowsA} / ${stats.totals.invoicesA}`} />
                  <Stat label="Purchase rows / invoices" value={`${stats.totals.rowsB} / ${stats.totals.invoicesB}`} />
                  <Stat label="Total tax — 2B vs PR" value={`₹${inr(stats.totals.taxA)} / ₹${inr(stats.totals.taxB)}`} />
                  <Stat label="Net tax difference" value={`₹${inr(stats.totals.taxA - stats.totals.taxB)}`} />
                </CardContent>
              </Card>

              <ResultTables result={result} onManualMatch={addManual} />
            </>
          )}
        </TabsContent>

        {/* ---------- History ---------- */}
        <TabsContent value="history" className="space-y-3">
          {runs.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">No saved runs yet.</p>
          ) : runs.map((r) => (
            <Card key={r.id}>
              <CardContent className="pt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                <div className="min-w-[200px] flex-1">
                  <div className="font-medium">{r.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {new Date(r.created_at).toLocaleString("en-IN")} · {r.config?.fileA?.name ?? "—"} vs {r.config?.fileB?.name ?? "—"}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {CAT_ORDER.filter((c) => (r.summary?.byCategory?.[c]?.count ?? 0) > 0).map((c) => (
                    <Badge key={c} variant="secondary">{CATEGORY_LABELS[c]}: {r.summary.byCategory[c].count}</Badge>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-medium tabular-nums">{value}</div>
    </div>
  );
}

function UploadSlot({ label, hint, state, onFile }: { label: string; hint: string; state: SideState; onFile: (f: File) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const p = state.parsed;
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2"><FileSpreadsheet className="h-4 w-4" />{label}</CardTitle>
        <CardDescription>{hint} · .xlsx, .xls, .csv</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <input ref={ref} type="file" accept=".xlsx,.xls,.csv,text/csv" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.currentTarget.value = ""; }} />
        <Button variant={p ? "outline" : "default"} className="w-full" onClick={() => ref.current?.click()}>
          <Upload className="h-4 w-4 mr-2" />{p ? "Replace file" : `Upload ${label}`}
        </Button>
        {p && (
          <>
            <div className="text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{p.sourceName}</span> · {p.rows.length.toLocaleString("en-IN")} rows · {p.columns.length} columns
            </div>
            <div className="border rounded-md overflow-auto max-h-64">
              <Table>
                <TableHeader>
                  <TableRow>{p.columns.slice(0, 8).map((c) => <TableHead key={c} className="whitespace-nowrap text-xs">{c}</TableHead>)}</TableRow>
                </TableHeader>
                <TableBody>
                  {p.rows.slice(0, 5).map((r, i) => (
                    <TableRow key={i}>
                      {p.columns.slice(0, 8).map((c) => (
                        <TableCell key={c} className="text-xs whitespace-nowrap max-w-[160px] truncate">{String(r[c] ?? "")}</TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function MapCard({
  side, label, state, templates, onChange, onSave, onApply, onSheet,
}: {
  onSheet: (sheetName: string) => void;
  side: "A" | "B"; label: string; state: SideState; templates: TemplateRow[];
  onChange: (field: string, col: string | null) => void; onSave: () => void; onApply: (id: string) => void;
}) {
  const cols = state.parsed?.columns ?? [];
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{label} columns</CardTitle>
        <CardDescription>{state.parsed?.sourceName}</CardDescription>
        <div className="flex flex-wrap gap-2 pt-2">
          {(state.parsed?.sheets?.length ?? 0) > 1 && (
            <Select value={state.parsed?.sheetName} onValueChange={onSheet}>
              <SelectTrigger className="h-8 w-56 text-xs" aria-label={`${label} sheet`}><SelectValue placeholder="Sheet" /></SelectTrigger>
              <SelectContent>
                {state.parsed!.sheets!.map((s) => (
                  <SelectItem key={s.sheetName} value={s.sheetName!}>{s.sheetName} ({s.rows.length.toLocaleString("en-IN")} rows)</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {templates.length > 0 && (
            <Select onValueChange={onApply}>
              <SelectTrigger className="h-8 w-48 text-xs"><SelectValue placeholder="Apply template…" /></SelectTrigger>
              <SelectContent>{templates.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
            </Select>
          )}
          <Button size="sm" variant="outline" className="h-8" onClick={onSave}><Save className="h-3.5 w-3.5 mr-1.5" />Save as template</Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        {GST_FIELDS.map((f) => (
          <div key={f.key} className="grid grid-cols-[1fr_1.2fr] items-center gap-3">
            <div className="text-sm">
              {f.label}
              {f.required && <span className="text-destructive"> *</span>}
              {f.hint && <div className="text-[11px] text-muted-foreground">{f.hint}</div>}
            </div>
            <Select value={state.mapping[f.key] ?? NONE} onValueChange={(v) => onChange(f.key, v === NONE ? null : v)}>
              <SelectTrigger className={`h-9 ${f.required && !state.mapping[f.key] ? "border-destructive" : ""}`}>
                <SelectValue placeholder="Not mapped" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>— Not mapped —</SelectItem>
                {cols.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function ResultTables({ result, onManualMatch }: { result: GstResult; onManualMatch: (a: ReconLine, b: ReconLine, note: string) => void }) {
  const [cat, setCat] = useState<GstCategory>("mismatched");
  const [q, setQ] = useState("");
  const [pairA, setPairA] = useState<ReconLine | null>(null);
  const [pairB, setPairB] = useState<string>("");
  const [note, setNote] = useState("");

  const onlyB = result.lines.filter((l) => l.category === "only_b");
  const lines = useMemo(() => {
    const term = q.trim().toLowerCase();
    return result.lines.filter((l) => {
      if (l.category !== cat) return false;
      if (!term) return true;
      return `${l.gstin} ${l.invoiceNo} ${l.party}`.toLowerCase().includes(term);
    });
  }, [result, cat, q]);

  return (
    <Card>
      <CardHeader className="pb-3 gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {CAT_ORDER.map((c) => {
            const n = result.stats.byCategory[c].count;
            if (c === "manual" && n === 0) return null;
            return (
              <Button key={c} size="sm" variant={cat === c ? "default" : "outline"} onClick={() => setCat(c)}>
                {CATEGORY_LABELS[c]} <Badge variant="secondary" className="ml-2">{n}</Badge>
              </Button>
            );
          })}
        </div>
        <div className="relative max-w-sm">
          <Search className="h-4 w-4 absolute left-3 top-2.5 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search GSTIN, invoice no, supplier…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </CardHeader>
      <CardContent>
        <div className="border rounded-md overflow-auto max-h-[560px]">
          <Table>
            <TableHeader className="sticky top-0 bg-background z-10">
              <TableRow>
                <TableHead className="text-xs">GSTIN</TableHead>
                <TableHead className="text-xs">Invoice no</TableHead>
                <TableHead className="text-xs">Supplier</TableHead>
                <TableHead className="text-xs">Date 2B</TableHead>
                <TableHead className="text-xs">Date PR</TableHead>
                <TableHead className="text-xs text-right">Taxable 2B</TableHead>
                <TableHead className="text-xs text-right">Taxable PR</TableHead>
                <TableHead className="text-xs text-right">Tax 2B</TableHead>
                <TableHead className="text-xs text-right">Tax PR</TableHead>
                <TableHead className="text-xs text-right">Variance</TableHead>
                <TableHead className="text-xs">Remark</TableHead>
                {cat === "only_a" && <TableHead className="text-xs">Action</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.length === 0 && (
                <TableRow><TableCell colSpan={12} className="text-center text-sm text-muted-foreground py-8">Nothing in this category.</TableCell></TableRow>
              )}
              {lines.slice(0, 500).map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="font-mono text-xs whitespace-nowrap">{l.gstin || "—"}</TableCell>
                  <TableCell className="text-xs whitespace-nowrap">{l.invoiceNo || "—"}</TableCell>
                  <TableCell className="text-xs max-w-[180px] truncate">{l.party || "—"}</TableCell>
                  <TableCell className="text-xs whitespace-nowrap">{fmtDate(l.dateA)}</TableCell>
                  <TableCell className="text-xs whitespace-nowrap">{fmtDate(l.dateB)}</TableCell>
                  <TableCell className="text-xs text-right tabular-nums">{l.a ? inr(l.a.taxable) : "—"}</TableCell>
                  <TableCell className="text-xs text-right tabular-nums">{l.b ? inr(l.b.taxable) : "—"}</TableCell>
                  <TableCell className="text-xs text-right tabular-nums">{l.a ? inr(l.a.totalTax) : "—"}</TableCell>
                  <TableCell className="text-xs text-right tabular-nums">{l.b ? inr(l.b.totalTax) : "—"}</TableCell>
                  <TableCell className={`text-xs text-right tabular-nums ${Math.abs(l.variance.totalTax) > 0.005 ? "text-destructive font-medium" : ""}`}>
                    {l.a && l.b ? inr(l.variance.totalTax) : "—"}
                  </TableCell>
                  <TableCell className="text-xs max-w-[280px]">
                    {l.reason}
                    {l.note && <div className="text-[11px] text-muted-foreground">Note: {l.note}</div>}
                  </TableCell>
                  {cat === "only_a" && (
                    <TableCell>
                      <Button size="sm" variant="outline" className="h-7 text-xs"
                        onClick={() => { setPairA(l); setPairB(""); setNote(""); }}>
                        <Link2 className="h-3.5 w-3.5 mr-1" />Match
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {lines.length > 500 && (
          <p className="text-xs text-muted-foreground mt-2">Showing first 500 of {lines.length} — export to Excel for the full list.</p>
        )}
      </CardContent>

      <Dialog open={!!pairA} onOpenChange={(o) => !o && setPairA(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Manually match invoice</DialogTitle>
            <DialogDescription>
              Pair this GSTR-2B invoice with a Purchase Register entry the engine could not link.
            </DialogDescription>
          </DialogHeader>
          {pairA && (
            <div className="space-y-3 text-sm">
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground">GSTR-2B</div>
                <div className="font-mono text-xs">{pairA.gstin}</div>
                <div>{pairA.invoiceNo} · Taxable ₹{inr(pairA.a?.taxable ?? 0)} · Tax ₹{inr(pairA.a?.totalTax ?? 0)}</div>
              </div>
              <div>
                <Label className="text-xs">Purchase Register entry</Label>
                <Select value={pairB} onValueChange={setPairB}>
                  <SelectTrigger><SelectValue placeholder="Select an unmatched purchase entry" /></SelectTrigger>
                  <SelectContent className="max-h-72">
                    {onlyB.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {(l.invoiceNo || "—")} · {l.gstin || "no GSTIN"} · ₹{inr(l.b?.taxable ?? 0)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Reason / note</Label>
                <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. invoice booked under different series in books" />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPairA(null)}>Cancel</Button>
            <Button disabled={!pairB} onClick={() => {
              const b = onlyB.find((l) => l.id === pairB);
              if (pairA && b) onManualMatch(pairA, b, note);
              setPairA(null);
            }}>Mark as matched</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
