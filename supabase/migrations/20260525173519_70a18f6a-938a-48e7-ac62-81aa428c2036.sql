-- Create public bucket for hot-linked featured images
INSERT INTO storage.buckets (id, name, public)
VALUES ('post-images', 'post-images', true)
ON CONFLICT (id) DO UPDATE SET public = true;

-- Public read access
CREATE POLICY "Public read post-images"
ON storage.objects FOR SELECT
USING (bucket_id = 'post-images');

-- Authenticated upload/update/delete (edge functions use service role anyway)
CREATE POLICY "Authenticated write post-images"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (bucket_id = 'post-images');

CREATE POLICY "Authenticated update post-images"
ON storage.objects FOR UPDATE
TO authenticated
USING (bucket_id = 'post-images');

CREATE POLICY "Authenticated delete post-images"
ON storage.objects FOR DELETE
TO authenticated
USING (bucket_id = 'post-images');

-- Cleanup job tracker
CREATE TABLE public.cleanup_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  site_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  total_count integer NOT NULL DEFAULT 0,
  processed_count integer NOT NULL DEFAULT 0,
  migrated_count integer NOT NULL DEFAULT 0,
  skipped_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  freed_bytes bigint NOT NULL DEFAULT 0,
  current_page integer NOT NULL DEFAULT 1,
  failed_posts jsonb NOT NULL DEFAULT '[]'::jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.cleanup_jobs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can select cleanup_jobs"
ON public.cleanup_jobs FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert cleanup_jobs"
ON public.cleanup_jobs FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update cleanup_jobs"
ON public.cleanup_jobs FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Authenticated users can delete cleanup_jobs"
ON public.cleanup_jobs FOR DELETE TO authenticated USING (true);

CREATE TRIGGER update_cleanup_jobs_updated_at
BEFORE UPDATE ON public.cleanup_jobs
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();