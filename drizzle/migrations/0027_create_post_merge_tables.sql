CREATE TABLE public.post_merge_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES public.wordpress_sites(id) ON DELETE CASCADE,
  audit_job_id uuid,
  mode text NOT NULL DEFAULT 'test',
  status text NOT NULL DEFAULT 'pending',
  stage text NOT NULL DEFAULT 'staging',
  batch_size integer NOT NULL DEFAULT 100,
  total_groups integer NOT NULL DEFAULT 0,
  total_posts integer NOT NULL DEFAULT 0,
  processed_posts integer NOT NULL DEFAULT 0,
  redirected_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  batches_done integer NOT NULL DEFAULT 0,
  worker_token uuid,
  lease_expires_at timestamptz,
  heartbeat_at timestamptz,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.post_merge_jobs TO authenticated;
GRANT ALL ON public.post_merge_jobs TO service_role;
ALTER TABLE public.post_merge_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated manage post merge jobs" ON public.post_merge_jobs
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE TABLE public.post_merge_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.post_merge_jobs(id) ON DELETE CASCADE,
  group_key text NOT NULL,
  group_index integer NOT NULL DEFAULT 0,
  slug text NOT NULL,
  wp_post_id integer,
  post_url text,
  title text,
  post_status text,
  views integer NOT NULL DEFAULT 0,
  visitors integer NOT NULL DEFAULT 0,
  role text NOT NULL DEFAULT 'loser',
  winner_slug text,
  winner_url text,
  action text NOT NULL DEFAULT 'pending',
  http_status integer,
  error text,
  applied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.post_merge_actions TO authenticated;
GRANT ALL ON public.post_merge_actions TO service_role;
ALTER TABLE public.post_merge_actions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated manage post merge actions" ON public.post_merge_actions
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE INDEX idx_post_merge_actions_job ON public.post_merge_actions(job_id);
CREATE INDEX idx_post_merge_actions_pending ON public.post_merge_actions(job_id, action, group_index);
CREATE INDEX idx_post_merge_jobs_site ON public.post_merge_jobs(site_id, created_at DESC);
