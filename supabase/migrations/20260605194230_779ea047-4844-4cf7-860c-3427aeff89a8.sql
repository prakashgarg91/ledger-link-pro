
-- ENUMS
CREATE TYPE public.workspace_role AS ENUM ('owner','admin','manager','staff','viewer');
CREATE TYPE public.recon_profile AS ENUM ('universal','gstr2b_purchase','gstr1_sales','ais_books','tds26as_books','bank_cashbook','party_ledger');
CREATE TYPE public.recon_status AS ENUM ('draft','mapping','running','review','completed','archived');
CREATE TYPE public.match_status AS ENUM ('matched','partial','suggested','only_a','only_b','ignored','manual');
CREATE TYPE public.rule_scope AS ENUM ('global','workspace','client','counterparty');

-- WORKSPACES
CREATE TABLE public.workspaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workspaces TO authenticated;
GRANT ALL ON public.workspaces TO service_role;
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.workspace_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.workspace_role NOT NULL DEFAULT 'staff',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(workspace_id, user_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workspace_members TO authenticated;
GRANT ALL ON public.workspace_members TO service_role;
ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;

-- Security definer helpers (avoid RLS recursion)
CREATE OR REPLACE FUNCTION public.is_workspace_member(_workspace_id UUID, _user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS(SELECT 1 FROM public.workspace_members WHERE workspace_id=_workspace_id AND user_id=_user_id);
$$;

CREATE OR REPLACE FUNCTION public.workspace_role_of(_workspace_id UUID, _user_id UUID)
RETURNS public.workspace_role LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM public.workspace_members WHERE workspace_id=_workspace_id AND user_id=_user_id;
$$;

CREATE POLICY "workspace_members_select" ON public.workspaces FOR SELECT TO authenticated
  USING (public.is_workspace_member(id, auth.uid()));
CREATE POLICY "workspace_owner_insert" ON public.workspaces FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());
CREATE POLICY "workspace_admin_update" ON public.workspaces FOR UPDATE TO authenticated
  USING (public.workspace_role_of(id, auth.uid()) IN ('owner','admin'));
CREATE POLICY "workspace_owner_delete" ON public.workspaces FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

CREATE POLICY "wm_select" ON public.workspace_members FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "wm_admin_write" ON public.workspace_members FOR ALL TO authenticated
  USING (public.workspace_role_of(workspace_id, auth.uid()) IN ('owner','admin'))
  WITH CHECK (public.workspace_role_of(workspace_id, auth.uid()) IN ('owner','admin'));

-- CLIENTS
CREATE TABLE public.clients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  gstin TEXT,
  pan TEXT,
  notes TEXT,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.clients TO authenticated;
GRANT ALL ON public.clients TO service_role;
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
CREATE POLICY "clients_member_all" ON public.clients FOR ALL TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()))
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));

-- RECONCILIATIONS
CREATE TABLE public.reconciliations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  client_id UUID REFERENCES public.clients(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  profile public.recon_profile NOT NULL DEFAULT 'universal',
  status public.recon_status NOT NULL DEFAULT 'draft',
  period_from DATE,
  period_to DATE,
  source_a_label TEXT DEFAULT 'Source A',
  source_b_label TEXT DEFAULT 'Source B',
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reconciliations TO authenticated;
GRANT ALL ON public.reconciliations TO service_role;
ALTER TABLE public.reconciliations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "recon_member_all" ON public.reconciliations FOR ALL TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()))
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));

-- DATASETS (one per side)
CREATE TABLE public.datasets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reconciliation_id UUID NOT NULL REFERENCES public.reconciliations(id) ON DELETE CASCADE,
  side TEXT NOT NULL CHECK (side IN ('A','B')),
  source_name TEXT,
  source_type TEXT,
  columns JSONB NOT NULL DEFAULT '[]'::jsonb,
  row_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(reconciliation_id, side)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.datasets TO authenticated;
GRANT ALL ON public.datasets TO service_role;
ALTER TABLE public.datasets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "datasets_member_all" ON public.datasets FOR ALL TO authenticated
  USING (EXISTS(SELECT 1 FROM public.reconciliations r WHERE r.id=reconciliation_id AND public.is_workspace_member(r.workspace_id, auth.uid())))
  WITH CHECK (EXISTS(SELECT 1 FROM public.reconciliations r WHERE r.id=reconciliation_id AND public.is_workspace_member(r.workspace_id, auth.uid())));

CREATE TABLE public.dataset_rows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dataset_id UUID NOT NULL REFERENCES public.datasets(id) ON DELETE CASCADE,
  row_index INT NOT NULL,
  data JSONB NOT NULL
);
CREATE INDEX dataset_rows_dataset_idx ON public.dataset_rows(dataset_id, row_index);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.dataset_rows TO authenticated;
GRANT ALL ON public.dataset_rows TO service_role;
ALTER TABLE public.dataset_rows ENABLE ROW LEVEL SECURITY;
CREATE POLICY "dataset_rows_member_all" ON public.dataset_rows FOR ALL TO authenticated
  USING (EXISTS(SELECT 1 FROM public.datasets d JOIN public.reconciliations r ON r.id=d.reconciliation_id WHERE d.id=dataset_id AND public.is_workspace_member(r.workspace_id, auth.uid())))
  WITH CHECK (EXISTS(SELECT 1 FROM public.datasets d JOIN public.reconciliations r ON r.id=d.reconciliation_id WHERE d.id=dataset_id AND public.is_workspace_member(r.workspace_id, auth.uid())));

-- COLUMN MAPPINGS
CREATE TABLE public.column_mappings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reconciliation_id UUID NOT NULL REFERENCES public.reconciliations(id) ON DELETE CASCADE,
  side TEXT NOT NULL CHECK (side IN ('A','B')),
  role TEXT NOT NULL,
  source_column TEXT NOT NULL,
  data_type TEXT NOT NULL DEFAULT 'text',
  options JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE(reconciliation_id, side, role)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.column_mappings TO authenticated;
GRANT ALL ON public.column_mappings TO service_role;
ALTER TABLE public.column_mappings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "cm_member_all" ON public.column_mappings FOR ALL TO authenticated
  USING (EXISTS(SELECT 1 FROM public.reconciliations r WHERE r.id=reconciliation_id AND public.is_workspace_member(r.workspace_id, auth.uid())))
  WITH CHECK (EXISTS(SELECT 1 FROM public.reconciliations r WHERE r.id=reconciliation_id AND public.is_workspace_member(r.workspace_id, auth.uid())));

-- MATCHES
CREATE TABLE public.matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reconciliation_id UUID NOT NULL REFERENCES public.reconciliations(id) ON DELETE CASCADE,
  a_row_ids UUID[] NOT NULL DEFAULT '{}',
  b_row_ids UUID[] NOT NULL DEFAULT '{}',
  status public.match_status NOT NULL,
  confidence INT NOT NULL DEFAULT 0,
  reason TEXT,
  diff JSONB NOT NULL DEFAULT '{}'::jsonb,
  note TEXT,
  decided_by UUID REFERENCES auth.users(id),
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX matches_recon_idx ON public.matches(reconciliation_id, status);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.matches TO authenticated;
GRANT ALL ON public.matches TO service_role;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
CREATE POLICY "matches_member_all" ON public.matches FOR ALL TO authenticated
  USING (EXISTS(SELECT 1 FROM public.reconciliations r WHERE r.id=reconciliation_id AND public.is_workspace_member(r.workspace_id, auth.uid())))
  WITH CHECK (EXISTS(SELECT 1 FROM public.reconciliations r WHERE r.id=reconciliation_id AND public.is_workspace_member(r.workspace_id, auth.uid())));

-- LEARNING RULES
CREATE TABLE public.recon_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  scope public.rule_scope NOT NULL DEFAULT 'workspace',
  scope_id UUID,
  profile public.recon_profile,
  rule_type TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  hits INT NOT NULL DEFAULT 0,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX recon_rules_ws_idx ON public.recon_rules(workspace_id, scope, rule_type);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.recon_rules TO authenticated;
GRANT ALL ON public.recon_rules TO service_role;
ALTER TABLE public.recon_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rules_member_all" ON public.recon_rules FOR ALL TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()))
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));

-- AUDIT LOG
CREATE TABLE public.audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES auth.users(id),
  entity TEXT NOT NULL,
  entity_id UUID,
  action TEXT NOT NULL,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX audit_ws_idx ON public.audit_log(workspace_id, created_at DESC);
GRANT SELECT, INSERT ON public.audit_log TO authenticated;
GRANT ALL ON public.audit_log TO service_role;
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "audit_select" ON public.audit_log FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "audit_insert" ON public.audit_log FOR INSERT TO authenticated
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()) AND actor_id = auth.uid());

-- PROFILES (for displaying user names)
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT,
  email TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "profiles_self_select" ON public.profiles FOR SELECT TO authenticated USING (true);
CREATE POLICY "profiles_self_update" ON public.profiles FOR UPDATE TO authenticated USING (id = auth.uid());

-- Auto-create profile + default workspace on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ws_id UUID;
  display TEXT;
BEGIN
  display := COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email,'@',1));
  INSERT INTO public.profiles(id, display_name, email, avatar_url)
  VALUES (NEW.id, display, NEW.email, NEW.raw_user_meta_data->>'avatar_url');

  INSERT INTO public.workspaces(name, owner_id)
  VALUES (COALESCE(display,'My') || '''s Workspace', NEW.id)
  RETURNING id INTO ws_id;

  INSERT INTO public.workspace_members(workspace_id, user_id, role)
  VALUES (ws_id, NEW.id, 'owner');
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- updated_at trigger
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;

CREATE TRIGGER t_workspaces_updated BEFORE UPDATE ON public.workspaces FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER t_clients_updated BEFORE UPDATE ON public.clients FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER t_recon_updated BEFORE UPDATE ON public.reconciliations FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
