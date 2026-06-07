import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ArrowLeft, Upload, Play, Download, FileSpreadsheet, CheckCircle2, AlertTriangle, XCircle, HelpCircle } from "lucide-react";
import { toast } from "sonner";
import { parseFile } from "@/lib/parse";
import { runEngine, suggestRole, type ColumnMap, type EngineResult, type FieldRole, type FieldType, type RawRow, type Tolerances } from "@/lib/engine";
import * as XLSX from "xlsx";

export const Route = createFileRoute("/_authenticated/reconciliation/$id")({
  component: ReconPage,
});

interface Recon {
  id: string; name: string; profile: string; status: string;
  source_a_label: string | null; source_b_label: string | null;
  config: any; summary: any; workspace_id: string;
}

interface Dataset { id: string; side: "A" | "B"; source_name: string | null; columns: string[]; row_count: number }
interface DBRow { id: string; row_index: number; data: Record<string, unknown> }

const ROLES: { value: FieldRole; label: string }[] = [
  { value: "key", label: "Key (invoice/GSTIN/UTR…)" },
  { value: "amount", label: "Amount (signed)" },
  { value: "debit", label: "Debit (Dr)" },
  { value: "credit", label: "Credit (Cr)" },
  { value: "tax", label: "Tax (GST)" },
  { value: "tds", label: "TDS / TCS" },
  { value: "date", label: "Date" },
  { value: "party", label: "Party / Narration" },
  { value: "ignore", label: "Ignore" },
];
const TYPES: { value: FieldType; label: string }[] = [
  { value: "text", label: "Text" }, { value: "number", label: "Number" }, { value: "date", label: "Date" },
  { value: "gstin", label: "GSTIN" }, { value: "pan", label: "PAN" }, { value: "invoice", label: "Invoice no" },
];

function ReconPage() {
  const { id } = Route.useParams();
  const [recon, setRecon] = useState<Recon | null>(null);
  const [dsA, setDsA] = useState<Dataset | null>(null);
  const [dsB, setDsB] = useState<Dataset | null>(null);
  const [rowsA, setRowsA] = useState<DBRow[]>([]);
  const [rowsB, setRowsB] = useState<DBRow[]>([]);
  const [mapping, setMapping] = useState<Record<"A" | "B", ColumnMap[]>>({ A: [], B: [] });
  const [tolerances, setTolerances] = useState<Tolerances>({ amountAbs: 1, amountPct: 0.5, dateDays: 7, partyFuzzyMin: 0.5 });
  const [result, setResult] = useState<EngineResult | null>(null);
  const [running, setRunning] = useState(false);
  const [tab, setTab] = useState("upload");

  const load = useCallback(async () => {
    const { data: r } = await supabase.from("reconciliations").select("*").eq("id", id).single();
    setRecon(r as Recon);
    if ((r as any)?.config?.tolerances) setTolerances((r as any).config.tolerances);

    const { data: ds } = await supabase.from("datasets").select("*").eq("reconciliation_id", id);
    const a = (ds ?? []).find((d) => d.side === "A") as Dataset | undefined;
    const b = (ds ?? []).find((d) => d.side === "B") as Dataset | undefined;
    setDsA(a ?? null); setDsB(b ?? null);

    const { data: cm } = await supabase.from("column_mappings").select("*").eq("reconciliation_id", id);
    const map: Record<"A" | "B", ColumnMap[]> = { A: [], B: [] };
    (cm ?? []).forEach((m: any) => {
      map[m.side as "A" | "B"].push({ role: m.role, sourceColumn: m.source_column, dataType: m.data_type });
    });
    setMapping(map);

    if (a) { const { data } = await supabase.from("dataset_rows").select("*").eq("dataset_id", a.id).order("row_index"); setRowsA((data ?? []) as DBRow[]); }
    if (b) { const { data } = await supabase.from("dataset_rows").select("*").eq("dataset_id", b.id).order("row_index"); setRowsB((data ?? []) as DBRow[]); }

    if (a && b) setTab("map");
  }, [id]);

  useEffect(() => { load(); }, [load]);

  async function handleUpload(side: "A" | "B", file: File) {
    try {
      toast.loading(`Parsing ${file.name}…`, { id: "upload" });
      const parsed = await parseFile(file);
      // Replace any existing dataset for this side
      await supabase.from("datasets").delete().eq("reconciliation_id", id).eq("side", side);
      const { data: ds, error } = await supabase.from("datasets").insert({
        reconciliation_id: id, side, source_name: parsed.sourceName,
        source_type: parsed.sourceType, columns: parsed.columns, row_count: parsed.rows.length,
      }).select().single();
      if (error) throw error;
      // Insert rows in chunks
      const CHUNK = 500;
      for (let i = 0; i < parsed.rows.length; i += CHUNK) {
        const chunk: any[] = parsed.rows.slice(i, i + CHUNK).map((data, k) => ({
          dataset_id: ds.id, row_index: i + k, data,
        }));
        const { error: rerr } = await supabase.from("dataset_rows").insert(chunk);
        if (rerr) throw rerr;
      }
      // Auto-suggest column mappings
      await supabase.from("column_mappings").delete().eq("reconciliation_id", id).eq("side", side);
      const sugs = parsed.columns.map((c) => ({ col: c, sug: suggestRole(c) })).filter((x) => x.sug);
      if (sugs.length > 0) {
        await supabase.from("column_mappings").insert(sugs.map((s) => ({
          reconciliation_id: id, side, role: s.sug!.role, source_column: s.col, data_type: s.sug!.dataType,
        })));
      }
      toast.success(`Loaded ${parsed.rows.length.toLocaleString()} rows from ${file.name}`, { id: "upload" });
      await load();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to parse file", { id: "upload" });
    }
  }

  async function saveMapping(side: "A" | "B", maps: ColumnMap[]) {
    setMapping((m) => ({ ...m, [side]: maps }));
    await supabase.from("column_mappings").delete().eq("reconciliation_id", id).eq("side", side);
    if (maps.length > 0) {
      await supabase.from("column_mappings").insert(maps.map((m) => ({
        reconciliation_id: id, side, role: m.role, source_column: m.sourceColumn, data_type: m.dataType,
      })));
    }
  }

  function addColumnMap(side: "A" | "B", col: string) {
    const sug = suggestRole(col) ?? { role: "ignore" as FieldRole, dataType: "text" as FieldType };
    const next = [...mapping[side], { sourceColumn: col, role: sug.role, dataType: sug.dataType }];
    saveMapping(side, next);
  }
  function updateColumnMap(side: "A" | "B", idx: number, patch: Partial<ColumnMap>) {
    const next = mapping[side].map((m, i) => i === idx ? { ...m, ...patch } : m);
    saveMapping(side, next);
  }
  function removeColumnMap(side: "A" | "B", idx: number) {
    saveMapping(side, mapping[side].filter((_, i) => i !== idx));
  }

  async function run() {
    if (!dsA || !dsB) return toast.error("Upload both files first");
    setRunning(true);
    try {
      // Load learning rules for this workspace + profile
      const { data: rules } = await supabase.from("recon_rules").select("*")
        .eq("workspace_id", recon!.workspace_id);
      const aRaw: RawRow[] = rowsA.map((r) => ({ id: r.id, rowIndex: r.row_index, data: r.data }));
      const bRaw: RawRow[] = rowsB.map((r) => ({ id: r.id, rowIndex: r.row_index, data: r.data }));
      const res = runEngine(aRaw, bRaw, {
        sideA: { columns: mapping.A },
        sideB: { columns: mapping.B },
        tolerances, enableAggregation: true,
      }, (rules ?? []).map((r: any) => ({ id: r.id, ruleType: r.rule_type, payload: r.payload })));
      setResult(res);

      // Persist summary + matches
      await supabase.from("matches").delete().eq("reconciliation_id", id);
      const matchRows = res.matches.map((m) => ({
        reconciliation_id: id, a_row_ids: m.aIds, b_row_ids: m.bIds,
        status: m.status, confidence: m.confidence, reason: m.reason, diff: m.diff,
      }));
      for (let i = 0; i < matchRows.length; i += 500) {
        await supabase.from("matches").insert(matchRows.slice(i, i + 500));
      }
      await supabase.from("reconciliations").update({
        status: "review", summary: res.stats as any, config: { tolerances } as any,
      }).eq("id", id);
      toast.success("Reconciliation complete");
      setTab("results");
    } catch (e: any) {
      toast.error(e.message ?? "Engine failed");
    } finally {
      setRunning(false);
    }
  }

  function exportXlsx() {
    if (!result) return;
    const wb = XLSX.utils.book_new();
    const rowMapA = new Map(rowsA.map((r) => [r.id, r]));
    const rowMapB = new Map(rowsB.map((r) => [r.id, r]));
    const sections: Record<string, EngineResult["matches"]> = {
      Matched: result.matches.filter((m) => m.status === "matched"),
      Partial: result.matches.filter((m) => m.status === "partial"),
      Suggested: result.matches.filter((m) => m.status === "suggested"),
      OnlyInA: result.matches.filter((m) => m.status === "only_a"),
      OnlyInB: result.matches.filter((m) => m.status === "only_b"),
    };
    for (const [name, rows] of Object.entries(sections)) {
      const out = rows.map((m) => ({
        Status: m.status, Confidence: m.confidence, Reason: m.reason,
        ...flatten(m.aIds.map((i) => rowMapA.get(i)?.data ?? {}), "A_"),
        ...flatten(m.bIds.map((i) => rowMapB.get(i)?.data ?? {}), "B_"),
        AmountDiff: m.diff.amount ?? "", DaysDiff: m.diff.days ?? "",
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(out.length ? out : [{ note: "no rows" }]), name);
    }
    const summary = [
      ["Total in A", result.stats.total_a],
      ["Total in B", result.stats.total_b],
      ["Matched", result.stats.matched],
      ["Partial", result.stats.partial],
      ["Suggested", result.stats.suggested],
      ["Only in A", result.stats.only_a],
      ["Only in B", result.stats.only_b],
      ["Sum A", result.stats.sum_a],
      ["Sum B", result.stats.sum_b],
      ["Difference", result.stats.diff],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Metric", "Value"], ...summary]), "Summary");
    XLSX.writeFile(wb, `${recon?.name ?? "reconciliation"}.xlsx`);
  }

  if (!recon) return <div className="text-center text-muted-foreground py-12">Loading…</div>;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" asChild><Link to="/dashboard"><ArrowLeft className="h-4 w-4 mr-1" />Back</Link></Button>
        <div className="flex-1">
          <h1 className="text-xl font-semibold">{recon.name}</h1>
          <p className="text-xs text-muted-foreground">{recon.profile} · {recon.status}</p>
        </div>
        {result && <Button variant="outline" onClick={exportXlsx}><Download className="h-4 w-4 mr-2" />Export XLSX</Button>}
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="upload">1. Upload</TabsTrigger>
          <TabsTrigger value="map" disabled={!dsA || !dsB}>2. Map columns</TabsTrigger>
          <TabsTrigger value="results" disabled={!result}>3. Results</TabsTrigger>
        </TabsList>

        <TabsContent value="upload" className="space-y-4">
          <div className="grid md:grid-cols-2 gap-4">
            <UploadCard side="A" label={recon.source_a_label ?? "Source A"} ds={dsA} onUpload={(f) => handleUpload("A", f)} />
            <UploadCard side="B" label={recon.source_b_label ?? "Source B"} ds={dsB} onUpload={(f) => handleUpload("B", f)} />
          </div>
          {dsA && dsB && (
            <div className="flex justify-end">
              <Button onClick={() => setTab("map")}>Next: Map columns →</Button>
            </div>
          )}
        </TabsContent>

        <TabsContent value="map" className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-base">Tolerances</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div><Label className="text-xs">Amount ± (₹)</Label><Input type="number" step="0.01" value={tolerances.amountAbs} onChange={(e) => setTolerances({ ...tolerances, amountAbs: Number(e.target.value) })} /></div>
              <div><Label className="text-xs">Amount ± (%)</Label><Input type="number" step="0.1" value={tolerances.amountPct} onChange={(e) => setTolerances({ ...tolerances, amountPct: Number(e.target.value) })} /></div>
              <div><Label className="text-xs">Date ± (days)</Label><Input type="number" value={tolerances.dateDays} onChange={(e) => setTolerances({ ...tolerances, dateDays: Number(e.target.value) })} /></div>
              <div><Label className="text-xs">Party fuzzy min (0..1)</Label><Input type="number" min={0} max={1} step="0.05" value={tolerances.partyFuzzyMin} onChange={(e) => setTolerances({ ...tolerances, partyFuzzyMin: Number(e.target.value) })} /></div>
            </CardContent>
          </Card>

          <div className="grid md:grid-cols-2 gap-4">
            <MappingCard label={recon.source_a_label ?? "Source A"} ds={dsA} maps={mapping.A}
              onAdd={(c) => addColumnMap("A", c)} onUpdate={(i, p) => updateColumnMap("A", i, p)} onRemove={(i) => removeColumnMap("A", i)} />
            <MappingCard label={recon.source_b_label ?? "Source B"} ds={dsB} maps={mapping.B}
              onAdd={(c) => addColumnMap("B", c)} onUpdate={(i, p) => updateColumnMap("B", i, p)} onRemove={(i) => removeColumnMap("B", i)} />
          </div>

          <div className="flex justify-end gap-2">
            <Button onClick={run} disabled={running}>
              <Play className="h-4 w-4 mr-2" />{running ? "Running…" : "Run reconciliation"}
            </Button>
          </div>
        </TabsContent>

        <TabsContent value="results">
          {result && <Results result={result} rowsA={rowsA} rowsB={rowsB} reconId={id} workspaceId={recon.workspace_id} onChange={() => load()} />}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function flatten(rows: Record<string, unknown>[], prefix: string) {
  if (rows.length === 0) return {};
  if (rows.length === 1) return Object.fromEntries(Object.entries(rows[0]).map(([k, v]) => [prefix + k, v]));
  // Aggregate-style: join numeric sum / text concat
  const out: Record<string, unknown> = {};
  for (const r of rows) for (const k of Object.keys(r)) {
    const key = prefix + k;
    if (typeof r[k] === "number") out[key] = ((out[key] as number) ?? 0) + (r[k] as number);
    else out[key] = (out[key] ? out[key] + " | " : "") + String(r[k] ?? "");
  }
  return out;
}

function UploadCard({ side, label, ds, onUpload }: { side: "A" | "B"; label: string; ds: Dataset | null; onUpload: (f: File) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <Card>
      <CardHeader><CardTitle className="text-base flex items-center"><FileSpreadsheet className="h-4 w-4 mr-2 text-primary" />{label} <Badge className="ml-2" variant="outline">Side {side}</Badge></CardTitle></CardHeader>
      <CardContent>
        <input ref={ref} type="file" accept=".xlsx,.xls,.csv,.pdf" hidden onChange={(e) => e.target.files?.[0] && onUpload(e.target.files[0])} />
        {ds ? (
          <div className="space-y-2">
            <div className="text-sm"><strong>{ds.source_name}</strong></div>
            <div className="text-xs text-muted-foreground">{ds.row_count.toLocaleString()} rows · {ds.columns.length} columns</div>
            <div className="flex flex-wrap gap-1">{ds.columns.slice(0, 8).map((c) => <Badge key={c} variant="secondary" className="text-xs">{c}</Badge>)}{ds.columns.length > 8 && <Badge variant="secondary" className="text-xs">+{ds.columns.length - 8} more</Badge>}</div>
            <Button variant="outline" size="sm" onClick={() => ref.current?.click()}>Replace file</Button>
          </div>
        ) : (
          <button onClick={() => ref.current?.click()} className="w-full border-2 border-dashed rounded-lg py-10 text-center hover:bg-accent">
            <Upload className="h-6 w-6 mx-auto mb-2 text-muted-foreground" />
            <div className="text-sm font-medium">Click to upload</div>
            <div className="text-xs text-muted-foreground">.xlsx, .xls, .csv, .pdf</div>
          </button>
        )}
      </CardContent>
    </Card>
  );
}

function MappingCard({ label, ds, maps, onAdd, onUpdate, onRemove }: {
  label: string; ds: Dataset | null; maps: ColumnMap[];
  onAdd: (c: string) => void; onUpdate: (i: number, p: Partial<ColumnMap>) => void; onRemove: (i: number) => void;
}) {
  if (!ds) return null;
  const used = new Set(maps.map((m) => m.sourceColumn));
  const available = ds.columns.filter((c) => !used.has(c));
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">{label}</CardTitle></CardHeader>
      <CardContent className="space-y-2">
        {maps.map((m, i) => (
          <div key={i} className="grid grid-cols-12 gap-2 items-center">
            <div className="col-span-4 text-sm truncate font-mono" title={m.sourceColumn}>{m.sourceColumn}</div>
            <Select value={m.role} onValueChange={(v) => onUpdate(i, { role: v as FieldRole })}>
              <SelectTrigger className="col-span-4 h-8"><SelectValue /></SelectTrigger>
              <SelectContent>{ROLES.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={m.dataType} onValueChange={(v) => onUpdate(i, { dataType: v as FieldType })}>
              <SelectTrigger className="col-span-3 h-8"><SelectValue /></SelectTrigger>
              <SelectContent>{TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
            </Select>
            <Button variant="ghost" size="sm" className="col-span-1 h-8" onClick={() => onRemove(i)}>✕</Button>
          </div>
        ))}
        {available.length > 0 && (
          <Select value="" onValueChange={(v) => v && onAdd(v)}>
            <SelectTrigger className="h-8 mt-2"><SelectValue placeholder="+ Add column…" /></SelectTrigger>
            <SelectContent>{available.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
          </Select>
        )}
      </CardContent>
    </Card>
  );
}

function Results({ result, rowsA, rowsB, reconId, workspaceId, onChange }: {
  result: EngineResult; rowsA: DBRow[]; rowsB: DBRow[]; reconId: string; workspaceId: string; onChange: () => void;
}) {
  const [filter, setFilter] = useState<string>("all");
  const rowMapA = useMemo(() => new Map(rowsA.map((r) => [r.id, r])), [rowsA]);
  const rowMapB = useMemo(() => new Map(rowsB.map((r) => [r.id, r])), [rowsB]);
  const filtered = result.matches.filter((m) => filter === "all" ? true : m.status === filter);

  async function ignoreRow(side: "A" | "B", rowId: string) {
    await supabase.from("recon_rules").insert({
      workspace_id: workspaceId, scope: "workspace", rule_type: side === "A" ? "ignore_a" : "ignore_b",
      payload: { rowId },
    });
    toast.success("Rule saved. Future runs will ignore this row.");
    onChange();
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
        <Stat label="Total A" value={result.stats.total_a} />
        <Stat label="Total B" value={result.stats.total_b} />
        <Stat label="Matched" value={result.stats.matched} icon={<CheckCircle2 className="h-4 w-4 text-green-600" />} />
        <Stat label="Partial" value={result.stats.partial} icon={<AlertTriangle className="h-4 w-4 text-amber-600" />} />
        <Stat label="Only in A" value={result.stats.only_a} icon={<XCircle className="h-4 w-4 text-red-600" />} />
        <Stat label="Only in B" value={result.stats.only_b} icon={<XCircle className="h-4 w-4 text-red-600" />} />
      </div>
      <div className="grid grid-cols-3 gap-2 text-sm">
        <Stat label="Sum A (₹)" value={result.stats.sum_a.toLocaleString()} />
        <Stat label="Sum B (₹)" value={result.stats.sum_b.toLocaleString()} />
        <Stat label="Difference (₹)" value={result.stats.diff.toLocaleString()} />
      </div>

      <div className="flex items-center gap-2">
        <Label className="text-xs">Filter:</Label>
        <Select value={filter} onValueChange={setFilter}>
          <SelectTrigger className="w-48 h-8"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All ({result.matches.length})</SelectItem>
            <SelectItem value="matched">Matched ({result.stats.matched})</SelectItem>
            <SelectItem value="partial">Partial ({result.stats.partial})</SelectItem>
            <SelectItem value="suggested">Suggested ({result.stats.suggested})</SelectItem>
            <SelectItem value="only_a">Only in A ({result.stats.only_a})</SelectItem>
            <SelectItem value="only_b">Only in B ({result.stats.only_b})</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Status</TableHead>
                <TableHead>Side A</TableHead>
                <TableHead>Side B</TableHead>
                <TableHead className="text-right">Amount Δ</TableHead>
                <TableHead className="text-right">Days Δ</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.slice(0, 500).map((m, i) => (
                <TableRow key={i}>
                  <TableCell><StatusBadge status={m.status} /></TableCell>
                  <TableCell className="text-xs max-w-xs"><RowPreview rows={m.aIds.map((id) => rowMapA.get(id)?.data ?? null)} /></TableCell>
                  <TableCell className="text-xs max-w-xs"><RowPreview rows={m.bIds.map((id) => rowMapB.get(id)?.data ?? null)} /></TableCell>
                  <TableCell className="text-right tabular-nums">{m.diff.amount?.toLocaleString() ?? ""}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.diff.days ?? ""}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{m.reason}</TableCell>
                  <TableCell>
                    {m.status === "only_a" && m.aIds[0] && (
                      <Button size="sm" variant="ghost" onClick={() => ignoreRow("A", m.aIds[0])} title="Ignore in future runs">Ignore</Button>
                    )}
                    {m.status === "only_b" && m.bIds[0] && (
                      <Button size="sm" variant="ghost" onClick={() => ignoreRow("B", m.bIds[0])} title="Ignore in future runs">Ignore</Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {filtered.length > 500 && (
            <p className="text-xs text-muted-foreground text-center py-3">Showing first 500 of {filtered.length}. Export to XLSX for the full list.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ label, value, icon }: { label: string; value: any; icon?: React.ReactNode }) {
  return (
    <Card><CardContent className="p-3">
      <div className="text-xs text-muted-foreground flex items-center gap-1">{icon}{label}</div>
      <div className="text-lg font-semibold tabular-nums">{value}</div>
    </CardContent></Card>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { v: any; cls: string; i: React.ReactNode }> = {
    matched: { v: "default", cls: "bg-green-100 text-green-800 border-green-200", i: <CheckCircle2 className="h-3 w-3" /> },
    partial: { v: "secondary", cls: "bg-amber-100 text-amber-800 border-amber-200", i: <AlertTriangle className="h-3 w-3" /> },
    suggested: { v: "secondary", cls: "bg-blue-100 text-blue-800 border-blue-200", i: <HelpCircle className="h-3 w-3" /> },
    only_a: { v: "destructive", cls: "bg-red-100 text-red-800 border-red-200", i: <XCircle className="h-3 w-3" /> },
    only_b: { v: "destructive", cls: "bg-red-100 text-red-800 border-red-200", i: <XCircle className="h-3 w-3" /> },
  };
  const s = map[status] ?? { v: "outline", cls: "", i: null };
  return <Badge variant="outline" className={`${s.cls} gap-1`}>{s.i}{status}</Badge>;
}

function RowPreview({ rows }: { rows: (Record<string, unknown> | null)[] }) {
  if (rows.length === 0 || rows.every((r) => !r)) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="space-y-1">
      {rows.map((r, i) => r && (
        <div key={i} className="font-mono text-[10px] leading-tight truncate">
          {Object.entries(r).slice(0, 4).map(([k, v]) => `${k}: ${String(v ?? "")}`).join(" · ")}
        </div>
      ))}
    </div>
  );
}
