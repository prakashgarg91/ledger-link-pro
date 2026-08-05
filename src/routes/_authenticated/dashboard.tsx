import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Users, FileSpreadsheet, ChevronRight, Building2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: Dashboard,
});

interface Workspace { id: string; name: string; owner_id: string }
interface Client { id: string; name: string; gstin: string | null; workspace_id: string }
interface Recon { id: string; name: string; profile: string; status: string; client_id: string | null; updated_at: string }

const PROFILES: Record<string, string> = {
  universal: "Universal (any 2 files)",
  party_ledger: "Party Ledger vs Counterparty",
  bank_cashbook: "Bank vs Cash Book",
  gstr2b_purchase: "GSTR-2B vs Purchase",
  gstr1_sales: "GSTR-1 vs Sales",
  tds26as_books: "26AS vs Books",
  ais_books: "AIS vs Books",
};

function Dashboard() {
  const navigate = useNavigate();
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWs, setActiveWs] = useState<string | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [recons, setRecons] = useState<Recon[]>([]);
  const [loading, setLoading] = useState(true);

  async function loadAll() {
    setLoading(true);
    const { data: ws } = await supabase.from("workspaces").select("*").order("created_at");
    setWorkspaces(ws ?? []);
    const ws0 = activeWs ?? ws?.[0]?.id ?? null;
    setActiveWs(ws0);
    if (ws0) {
      const [{ data: cl }, { data: rc }] = await Promise.all([
        supabase.from("clients").select("*").eq("workspace_id", ws0).order("name"),
        supabase.from("reconciliations").select("*").eq("workspace_id", ws0).order("updated_at", { ascending: false }),
      ]);
      setClients(cl ?? []);
      setRecons(rc ?? []);
    }
    setLoading(false);
  }

  useEffect(() => { loadAll(); /* eslint-disable-next-line */ }, [activeWs]);

  // Create client
  const [clientName, setClientName] = useState("");
  const [clientGstin, setClientGstin] = useState("");
  const [clientOpen, setClientOpen] = useState(false);
  async function createClient() {
    if (!clientName.trim() || !activeWs) return;
    const { error } = await supabase.from("clients").insert({ workspace_id: activeWs, name: clientName.trim(), gstin: clientGstin.trim() || null });
    if (error) return toast.error(error.message);
    setClientName(""); setClientGstin(""); setClientOpen(false);
    toast.success("Client added");
    loadAll();
  }

  // Create reconciliation
  const [reconName, setReconName] = useState("");
  const [reconProfile, setReconProfile] = useState("universal");
  const [reconClient, setReconClient] = useState<string>("none");
  const [reconOpen, setReconOpen] = useState(false);
  async function createRecon() {
    if (!reconName.trim() || !activeWs) return;
    const { data, error } = await supabase
      .from("reconciliations")
      .insert({
        workspace_id: activeWs,
        client_id: reconClient === "none" ? null : reconClient,
        name: reconName.trim(),
        profile: reconProfile as any,
        status: "draft",
      })
      .select().single();
    if (error) return toast.error(error.message);
    setReconOpen(false); setReconName("");
    navigate({ to: "/reconciliation/$id", params: { id: data.id } });
  }

  if (loading) return <div className="text-center py-12 text-muted-foreground">Loading…</div>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold">Reconciliations</h1>
          <p className="text-sm text-muted-foreground">Upload two datasets, map columns, and reconcile in seconds.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" asChild>
            <Link to="/gst"><FileSpreadsheet className="h-4 w-4 mr-2" />GSTR-2B vs Purchase</Link>
          </Button>
          {workspaces.length > 1 && (
            <Select value={activeWs ?? undefined} onValueChange={setActiveWs}>
              <SelectTrigger className="w-56"><Building2 className="h-4 w-4 mr-2" /><SelectValue /></SelectTrigger>
              <SelectContent>
                {workspaces.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <Dialog open={reconOpen} onOpenChange={setReconOpen}>
            <DialogTrigger asChild><Button><Plus className="h-4 w-4 mr-2" />New Reconciliation</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>New reconciliation</DialogTitle>
                <DialogDescription>Pick a profile. You'll upload files on the next screen.</DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <div><Label>Name</Label><Input value={reconName} onChange={(e) => setReconName(e.target.value)} placeholder="e.g. April 2025 — Vendor ABC" /></div>
                <div>
                  <Label>Profile</Label>
                  <Select value={reconProfile} onValueChange={setReconProfile}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {Object.entries(PROFILES).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Client (optional)</Label>
                  <Select value={reconClient} onValueChange={setReconClient}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">— No client —</SelectItem>
                      {clients.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <DialogFooter><Button onClick={createRecon}>Create</Button></DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="grid md:grid-cols-3 gap-4">
        <Card className="md:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between">
            <div><CardTitle className="text-base">Recent reconciliations</CardTitle></div>
          </CardHeader>
          <CardContent>
            {recons.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">No reconciliations yet. Click "New Reconciliation" to start.</p>
            ) : (
              <div className="divide-y">
                {recons.map((r) => (
                  <Link key={r.id} to="/reconciliation/$id" params={{ id: r.id }}
                    className="flex items-center justify-between py-3 hover:bg-accent rounded px-2 -mx-2">
                    <div className="min-w-0">
                      <div className="font-medium truncate">{r.name}</div>
                      <div className="text-xs text-muted-foreground">{PROFILES[r.profile] ?? r.profile}</div>
                    </div>
                    <div className="flex items-center gap-3">
                      <Badge variant={r.status === "completed" ? "default" : "secondary"}>{r.status}</Badge>
                      <ChevronRight className="h-4 w-4 text-muted-foreground" />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base flex items-center"><Users className="h-4 w-4 mr-2" />Clients</CardTitle>
            <Dialog open={clientOpen} onOpenChange={setClientOpen}>
              <DialogTrigger asChild><Button size="sm" variant="outline"><Plus className="h-4 w-4" /></Button></DialogTrigger>
              <DialogContent>
                <DialogHeader><DialogTitle>Add client</DialogTitle></DialogHeader>
                <div className="space-y-3">
                  <div><Label>Name</Label><Input value={clientName} onChange={(e) => setClientName(e.target.value)} /></div>
                  <div><Label>GSTIN (optional)</Label><Input value={clientGstin} onChange={(e) => setClientGstin(e.target.value)} /></div>
                </div>
                <DialogFooter><Button onClick={createClient}>Add</Button></DialogFooter>
              </DialogContent>
            </Dialog>
          </CardHeader>
          <CardContent>
            {clients.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-4">No clients yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {clients.map((c) => <li key={c.id} className="flex items-center justify-between">
                  <span className="truncate">{c.name}</span>
                  {c.gstin && <span className="text-xs text-muted-foreground font-mono">{c.gstin}</span>}
                </li>)}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
