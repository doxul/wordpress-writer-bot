CREATE TABLE public.post_traffic_stats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES public.wordpress_sites(id) ON DELETE CASCADE,
  slug text NOT NULL,
  wp_post_id integer,
  ia_views integer NOT NULL DEFAULT 0,
  ia_visitors integer NOT NULL DEFAULT 0,
  ga_views integer NOT NULL DEFAULT 0,
  window_days integer NOT NULL DEFAULT 90,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (site_id, slug)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.post_traffic_stats TO authenticated;
GRANT ALL ON public.post_traffic_stats TO service_role;
ALTER TABLE public.post_traffic_stats ENABLE ROW LEVEL SECURITY;
CREATE POLICY "authenticated can read traffic" ON public.post_traffic_stats FOR SELECT TO authenticated USING (true);
CREATE POLICY "authenticated can write traffic" ON public.post_traffic_stats FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE INDEX idx_post_traffic_site_post ON public.post_traffic_stats(site_id, wp_post_id);

CREATE TABLE public.post_traffic_sync_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES public.wordpress_sites(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending',
  stage text NOT NULL DEFAULT 'independent_analytics',
  window_days integer NOT NULL DEFAULT 90,
  start_date date,
  end_date date,
  ia_page integer NOT NULL DEFAULT 1,
  ia_rows integer NOT NULL DEFAULT 0,
  ia_available boolean,
  ia_note text,
  ga_offset integer NOT NULL DEFAULT 0,
  ga_rows integer NOT NULL DEFAULT 0,
  ga_available boolean,
  ga_note text,
  error text,
  heartbeat_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.post_traffic_sync_jobs TO authenticated;
GRANT ALL ON public.post_traffic_sync_jobs TO service_role;
ALTER TABLE public.post_traffic_sync_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "authenticated can read traffic jobs" ON public.post_traffic_sync_jobs FOR SELECT TO authenticated USING (true);
CREATE POLICY "authenticated can write traffic jobs" ON public.post_traffic_sync_jobs FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE TRIGGER update_post_traffic_sync_jobs_updated_at BEFORE UPDATE ON public.post_traffic_sync_jobs FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();