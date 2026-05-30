
CREATE TABLE public.wp_slug_cache (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  site_id uuid NOT NULL,
  slug text NOT NULL,
  wp_post_id integer,
  status text,
  synced_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT wp_slug_cache_site_slug_unique UNIQUE (site_id, slug)
);

CREATE INDEX idx_wp_slug_cache_site_slug ON public.wp_slug_cache (site_id, slug);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.wp_slug_cache TO authenticated;
GRANT ALL ON public.wp_slug_cache TO service_role;

ALTER TABLE public.wp_slug_cache ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can select wp_slug_cache" ON public.wp_slug_cache FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert wp_slug_cache" ON public.wp_slug_cache FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update wp_slug_cache" ON public.wp_slug_cache FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Authenticated users can delete wp_slug_cache" ON public.wp_slug_cache FOR DELETE TO authenticated USING (true);


CREATE TABLE public.wp_slug_sync_jobs (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL,
  site_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  current_page integer NOT NULL DEFAULT 1,
  per_page integer NOT NULL DEFAULT 100,
  total_synced integer NOT NULL DEFAULT 0,
  total_estimated integer NOT NULL DEFAULT 0,
  error text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.wp_slug_sync_jobs TO authenticated;
GRANT ALL ON public.wp_slug_sync_jobs TO service_role;

ALTER TABLE public.wp_slug_sync_jobs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can select wp_slug_sync_jobs" ON public.wp_slug_sync_jobs FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert wp_slug_sync_jobs" ON public.wp_slug_sync_jobs FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update wp_slug_sync_jobs" ON public.wp_slug_sync_jobs FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Authenticated users can delete wp_slug_sync_jobs" ON public.wp_slug_sync_jobs FOR DELETE TO authenticated USING (true);

CREATE TRIGGER update_wp_slug_sync_jobs_updated_at
BEFORE UPDATE ON public.wp_slug_sync_jobs
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
