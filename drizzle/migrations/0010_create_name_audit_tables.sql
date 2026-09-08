CREATE TABLE public.name_audit_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  site_id uuid NOT NULL REFERENCES public.wordpress_sites(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending',
  stage text NOT NULL DEFAULT 'grouping',
  total_slugs integer NOT NULL DEFAULT 0,
  distinct_names integer NOT NULL DEFAULT 0,
  groups_found integer NOT NULL DEFAULT 0,
  processed_names integer NOT NULL DEFAULT 0,
  searches_used integer NOT NULL DEFAULT 0,
  findings_count integer NOT NULL DEFAULT 0,
  groups jsonb NOT NULL DEFAULT '[]'::jsonb,
  worker_token uuid,
  lease_expires_at timestamptz,
  heartbeat_at timestamptz,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.name_audit_jobs TO authenticated;
GRANT ALL ON public.name_audit_jobs TO service_role;
ALTER TABLE public.name_audit_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage own name audit jobs" ON public.name_audit_jobs FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TABLE public.name_audit_findings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.name_audit_jobs(id) ON DELETE CASCADE,
  site_id uuid NOT NULL REFERENCES public.wordpress_sites(id) ON DELETE CASCADE,
  group_key text NOT NULL,
  finding_type text NOT NULL,
  slug text NOT NULL,
  wp_post_id integer,
  title text,
  post_url text,
  suggested_name text,
  confidence text NOT NULL DEFAULT 'medium',
  evidence text,
  group_members jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.name_audit_findings TO authenticated;
GRANT ALL ON public.name_audit_findings TO service_role;
ALTER TABLE public.name_audit_findings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage own name audit findings" ON public.name_audit_findings FOR ALL TO authenticated USING (EXISTS (SELECT 1 FROM public.name_audit_jobs j WHERE j.id = job_id AND j.user_id = auth.uid())) WITH CHECK (EXISTS (SELECT 1 FROM public.name_audit_jobs j WHERE j.id = job_id AND j.user_id = auth.uid()));

CREATE INDEX idx_name_audit_findings_job ON public.name_audit_findings(job_id);
CREATE INDEX idx_name_audit_findings_site ON public.name_audit_findings(site_id);
CREATE TRIGGER update_name_audit_jobs_updated_at BEFORE UPDATE ON public.name_audit_jobs FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();