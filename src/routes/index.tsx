import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { FileSpreadsheet, CheckCircle2, Layers, Sparkles, Lock } from "lucide-react";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "ReconX — Universal Auto-Reconciliation for Accounts & Finance" },
      { name: "description", content: "Reconcile any two datasets — ledgers, GSTR-2B, GSTR-1, 26AS, AIS, bank statements — in seconds. Built for CA firms and finance teams." },
      { property: "og:title", content: "ReconX — Universal Auto-Reconciliation" },
      { property: "og:description", content: "Upload any two files, map columns, and reconcile. Learns your rules over time." },
    ],
  }),
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (data.user) throw redirect({ to: "/_authenticated" as any });
  },
  component: Landing,
});

function Landing() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-background to-muted">
      <header className="container mx-auto px-4 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2 font-semibold text-lg">
          <FileSpreadsheet className="h-6 w-6 text-primary" />ReconX
        </div>
        <Button asChild><Link to="/auth">Get started</Link></Button>
      </header>
      <main className="container mx-auto px-4 py-16 text-center">
        <h1 className="text-4xl md:text-6xl font-bold tracking-tight max-w-4xl mx-auto">
          Reconcile <span className="text-primary">anything</span> against anything.
        </h1>
        <p className="mt-6 text-lg text-muted-foreground max-w-2xl mx-auto">
          Ledger vs ledger, GSTR-2B vs purchase, GSTR-1 vs sales, 26AS / AIS vs books, bank vs cash book —
          one universal engine that learns from every reconciliation you do.
        </p>
        <div className="mt-8 flex justify-center gap-3">
          <Button size="lg" asChild><Link to="/auth">Start reconciling free</Link></Button>
        </div>

        <div className="grid md:grid-cols-3 gap-6 mt-20 text-left">
          <Feature icon={<Layers />} title="Any 2 datasets, any columns" desc="Excel, CSV, JSON. Map columns once; we auto-suggest the rest." />
          <Feature icon={<Sparkles />} title="Rules that evolve" desc="Every manual decision becomes a reusable rule. Next month's recon is faster." />
          <Feature icon={<Lock />} title="Workspaces for CA firms" desc="Clients, role-based access, audit log. Each workspace's data is isolated." />
        </div>

        <div className="mt-20 grid sm:grid-cols-2 md:grid-cols-4 gap-3 max-w-3xl mx-auto text-left text-sm">
          {["GSTR-2B vs Purchase", "GSTR-1 vs Sales", "26AS vs Books", "AIS vs Books", "Bank vs Cash Book", "Party Ledger Recon", "Universal Excel ↔ Excel", "Auto column suggestions"].map((t) => (
            <div key={t} className="flex items-center gap-2 p-3 bg-card rounded border"><CheckCircle2 className="h-4 w-4 text-green-600" />{t}</div>
          ))}
        </div>
      </main>
      <footer className="text-center text-xs text-muted-foreground py-8">ReconX · Built for accountants and finance teams.</footer>
    </div>
  );
}

function Feature({ icon, title, desc }: { icon: React.ReactNode; title: string; desc: string }) {
  return (
    <div className="bg-card border rounded-lg p-6">
      <div className="h-10 w-10 rounded-md bg-primary/10 text-primary flex items-center justify-center mb-4">{icon}</div>
      <h3 className="font-semibold mb-1">{title}</h3>
      <p className="text-sm text-muted-foreground">{desc}</p>
    </div>
  );
}
