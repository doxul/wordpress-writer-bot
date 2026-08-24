CREATE TABLE public.blockify_jobs (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL,
  site_id uuid NOT NULL REFERENCES public.wordpress_sites(id) ON DELETE CASCADE,
  dry_run boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending',
  current_page integer NOT NULL DEFAULT 1,
  total_count integer NOT NULL DEFAULT 0,
  processed_count integer NOT NULL DEFAULT 0,
  converted_count integer NOT NULL DEFAULT 0,
  skipped_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  blocks_before bigint NOT NULL DEFAULT 0,
  blocks_after bigint NOT NULL DEFAULT 0,
  failed_posts jsonb NOT NULL DEFAULT '[]'::jsonb,
  current_activity text,
  error text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.blockify_jobs TO authenticated;
GRANT ALL ON public.blockify_jobs TO service_role;

ALTER TABLE public.blockify_jobs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can select blockify_jobs"
  ON public.blockify_jobs FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert blockify_jobs"
  ON public.blockify_jobs FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Authenticated users can update blockify_jobs"
  ON public.blockify_jobs FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Authenticated users can delete blockify_jobs"
  ON public.blockify_jobs FOR DELETE TO authenticated USING (auth.uid() IS NOT NULL);

CREATE TRIGGER update_blockify_jobs_updated_at
  BEFORE UPDATE ON public.blockify_jobs
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();