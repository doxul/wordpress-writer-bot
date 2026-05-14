
ALTER TABLE public.content_templates
  ADD COLUMN IF NOT EXISTS rss_feeds jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS rewrite_prompt text;

CREATE TABLE IF NOT EXISTS public.processed_rss_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  template_id uuid,
  item_guid text NOT NULL,
  item_url text,
  source_name text,
  processed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, template_id, item_guid)
);

ALTER TABLE public.processed_rss_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can select processed_rss_items"
  ON public.processed_rss_items FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert processed_rss_items"
  ON public.processed_rss_items FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update processed_rss_items"
  ON public.processed_rss_items FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Authenticated users can delete processed_rss_items"
  ON public.processed_rss_items FOR DELETE TO authenticated USING (true);

CREATE INDEX IF NOT EXISTS idx_processed_rss_items_template
  ON public.processed_rss_items (user_id, template_id);
