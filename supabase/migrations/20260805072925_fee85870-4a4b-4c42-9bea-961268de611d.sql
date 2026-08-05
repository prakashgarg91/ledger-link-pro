CREATE TABLE public.mapping_templates (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  profile public.recon_profile NOT NULL DEFAULT 'gstr2b_purchase',
  side text NOT NULL DEFAULT 'A',
  mapping jsonb NOT NULL DEFAULT '{}'::jsonb,
  header_signature text NOT NULL DEFAULT '',
  tolerances jsonb NOT NULL DEFAULT '{}'::jsonb,
  use_count integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.mapping_templates TO authenticated;
GRANT ALL ON public.mapping_templates TO service_role;

ALTER TABLE public.mapping_templates ENABLE ROW LEVEL SECURITY;

CREATE POLICY mapping_templates_member_all ON public.mapping_templates
  FOR ALL TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()))
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));

CREATE INDEX idx_mapping_templates_ws ON public.mapping_templates(workspace_id, profile, side);

CREATE TRIGGER t_mapping_templates_updated
  BEFORE UPDATE ON public.mapping_templates
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();