CREATE TABLE public.topic_quality_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  site_id uuid NOT NULL REFERENCES public.wordpress_sites(id) ON DELETE CASCADE,
  mode text NOT NULL DEFAULT 'add',
  rows jsonb NOT NULL DEFAULT '[]'::jsonb,
  kept_count integer NOT NULL DEFAULT 0,
  fixed_count integer NOT NULL DEFAULT 0,
  rejected_count integer NOT NULL DEFAULT 0,
  ai_unchecked integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.topic_quality_reviews TO authenticated;
GRANT ALL ON public.topic_quality_reviews TO service_role;
ALTER TABLE public.topic_quality_reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated users can select" ON public.topic_quality_reviews FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON public.topic_quality_reviews FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Authenticated users can update" ON public.topic_quality_reviews FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Authenticated users can delete" ON public.topic_quality_reviews FOR DELETE TO authenticated USING (auth.uid() IS NOT NULL);
CREATE INDEX topic_quality_reviews_site_created ON public.topic_quality_reviews (site_id, created_at DESC);
CREATE TRIGGER topic_quality_reviews_updated BEFORE UPDATE ON public.topic_quality_reviews FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();