
# ReconX — Universal Auto-Reconciliation Platform

A web app for accountants and CA firms to reconcile any two datasets (Excel, CSV, PDF, scanned image) with a smart, rules-evolving engine, plus pre-built workflows for the most common Indian accounts/finance reconciliations.

## Goals

- One engine that reconciles **any two tables with N columns** over any period.
- Pre-built profiles for **GSTR-2B vs Purchase**, **GSTR-1 vs Sales**, **26AS/AIS vs Books**, **Bank vs Cash Book**, **Party Ledger vs Counterparty Ledger**.
- **Workspaces → Clients → Reconciliations** with role-based access and audit trail.
- **Learns over time**: every manual match/ignore/rule edit is saved as a reusable rule that improves the next run for the same client / counterparty / profile.
- Accept **PDF + scanned images** day one via OCR + AI vision extraction.

## v1 Scope (selected)

1. Universal 2-file reconciliation engine
2. Party / Vendor / Customer ledger reconciliation
3. GST modules: GSTR-2B vs Purchase, GSTR-1 vs Sales
4. Bank reconciliation (BRS)
5. 26AS / AIS vs Books
6. PDF + Image OCR ingestion
7. Workspaces, clients, roles, audit log

## User Flow

```text
Sign in → Workspace → Client → New Reconciliation
   │
   ├─ Pick profile (Universal / GST-2B / GSTR-1 / 26AS / AIS / Bank / Party Ledger)
   ├─ Upload Source A  (xlsx/csv/pdf/png/jpg)        ─┐
   ├─ Upload Source B  (xlsx/csv/pdf/png/jpg)        ─┤→ Parse + OCR + table extract
   │                                                  │   → Preview parsed tables
   ├─ Column Mapper (auto-suggested, editable)       ─┘
   │     • Key fields, Amount fields, Date field, Tax fields
   │     • Tolerances (amount ±, date ± days, % variance)
   │     • Apply saved client rules (auto-loaded)
   │
   ├─ Run Engine
   │     1. Normalize (trim, case, GSTIN, invoice no, dates, signs)
   │     2. Exact key match
   │     3. Tolerance match (amount/date/round-off)
   │     4. Fuzzy match (Levenshtein on narration/party)
   │     5. Many-to-one / one-to-many aggregation
   │     6. Apply learned rules (alias map, ignore list, force-match)
   │
   ├─ Results dashboard
   │     • Matched | Partially matched | Only in A | Only in B | Suggested
   │     • Click a row → see why; accept / reject / create rule
   │     • Bulk actions, notes, attach evidence
   │
   └─ Export: XLSX (multi-sheet), PDF report, summary, journal entries
         + Save reconciliation snapshot to client history
```

## Modules (built on the same engine)

| Profile | Source A | Source B | Key fields | Tolerances | Extra |
|---|---|---|---|---|---|
| Universal | Any | Any | User-mapped | User-set | — |
| GSTR-2B vs Purchase | 2B JSON/Excel | Purchase ledger | GSTIN + Inv No + Inv Date | ₹ ±, date ±, tax split | ITC eligibility, RCM flag |
| GSTR-1 vs Sales | GSTR-1 export | Sales ledger | GSTIN + Inv No | ₹ ±, taxable + tax | B2B/B2C split |
| 26AS vs Books | 26AS PDF/Excel | TDS/Income ledger | TAN + Section + Period | ₹ ±, quarter bucket | Carry-forward |
| AIS vs Books | AIS PDF | Income ledger | PAN + Info code | ₹ ±, FY bucket | Feedback codes |
| Bank vs Cash Book | Bank PDF/CSV | Cash book | Date + Amount + Ref | date ±, ₹ exact | UTR/Cheque |
| Party Ledger | Our ledger | Counterparty ledger | Date + Inv/Ref + Amount | date ±, ₹ ±, sign flip | Opening bal reconcile |

## Matching Engine (rule-based, evolving)

1. **Normalizers** (per field type): GSTIN, PAN, invoice no (strip /, -, leading 0), date parsing, amount sign convention (Dr/Cr).
2. **Match passes** in order:
   - P1 Exact composite key
   - P2 Key match + amount within tolerance
   - P3 Amount + date(±N) within tolerance + fuzzy party
   - P4 Aggregation match (sum of N rows in A == 1 row in B and vice versa)
   - P5 Apply learned rules (alias, ignore, forced pair)
3. **Confidence score** per match (0–100).
4. **Learning**: every user decision creates a `recon_rule` row (scope: global / client / counterparty). Next run auto-applies.

No external AI in v1. Architecture leaves a clean hook to add AI-assisted mapping/extraction later.

## Workspaces, Clients, Roles

- **Workspace** (CA firm) → **Members** (Owner / Admin / Manager / Staff / Read-only)
- **Clients** owned by workspace; members assigned per client
- **Reconciliations** belong to a client; full **audit log** of who did what
- Files stored privately per workspace

## File Ingestion

- **Excel/CSV**: SheetJS in browser for preview, server parse for canonical store
- **PDF (text)**: pdfjs/pdf-parse on server
- **PDF (scanned) + Images**: Tesseract OCR on server function; table reconstruction heuristic; user can correct in the column mapper
- All parsed data normalized into a generic `dataset_rows` JSONB shape so the engine is format-agnostic

## Tech / Architecture (technical section)

- **Stack**: TanStack Start (already scaffolded), TailwindCSS, shadcn/ui, TanStack Query.
- **Backend**: Lovable Cloud (Supabase) — Auth (email + Google), Postgres with RLS, Storage for uploaded files.
- **Server logic**: `createServerFn` for parsing, OCR, engine runs, exports. Heavy parsing runs server-side; results streamed back as JSON.
- **Engine**: TypeScript module, pure functions, fully unit-testable; reused by all profiles via a profile config object.
- **Roles**: separate `user_roles` (workspace-scoped) + `client_members` table; `has_role()` / `has_client_access()` SECURITY DEFINER functions used in RLS.
- **Schema (high level)**:
  - `workspaces`, `workspace_members(role)`
  - `clients`, `client_members(role)`
  - `reconciliations(client_id, profile, status, period_from, period_to)`
  - `datasets(reconciliation_id, side A/B, source_file_id, parsed_schema)`
  - `dataset_rows(dataset_id, row_index, data jsonb)`
  - `column_mappings(reconciliation_id, side, role, source_column)`
  - `matches(reconciliation_id, a_row_id, b_row_id, status, confidence, reason)`
  - `recon_rules(scope, scope_id, profile, rule_type, payload jsonb)` ← learning store
  - `audit_log(workspace_id, actor_id, entity, action, meta)`
  - `files(workspace_id, path, mime, size, uploaded_by)`
- **OCR**: Tesseract.js in a server function (workerd-compatible WASM). PDFs converted page→image via pdfjs raster, then OCR.
- **Exports**: XLSX via `exceljs`, PDF via `pdf-lib`.

## What's NOT in v1 (parking lot)

- AI-assisted column mapping & exception explanation (engine hook left in place)
- Realtime collaboration on the same reconciliation
- Direct Tally / Zoho Books / QuickBooks integrations
- Scheduled auto-pulls of GSTR data from GSTN portal
- E-invoice IRN reconciliation, ITC-04, GSTR-3B vs 2B/1
- Mobile apps

## Build Order

1. Enable Lovable Cloud + auth (email + Google) + asks profile question
2. Workspaces, clients, roles, audit log, RLS
3. File upload + Excel/CSV parse + preview
4. Column mapper UI + tolerance controls
5. Core engine (passes P1–P4) + results UI (matched/unmatched/partial)
6. Learning store + P5 + per-client rule library
7. PDF text + OCR ingestion
8. Profile presets: Bank, Party Ledger, GSTR-2B, GSTR-1, 26AS, AIS
9. Exports (XLSX + PDF) + reconciliation snapshot/history
10. Polish: dashboard, search, audit log viewer

This is a large product; v1 will land the universal engine, workspaces, and the Bank + Party Ledger profiles end-to-end, with the GST/26AS/AIS profiles following in the same code path.
