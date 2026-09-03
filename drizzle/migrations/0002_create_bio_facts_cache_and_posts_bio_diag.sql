CREATE TABLE public.bio_facts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_key text NOT NULL,
  subject_name text NOT NULL,
  field text NOT NULL,
  value text NOT NULL,
  source text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (subject_key, field)
);

CREATE INDEX bio_facts_subject_key_idx ON public.bio_facts (subject_key);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.bio_facts TO authenticated;
GRANT ALL ON public.bio_facts TO service_role;

ALTER TABLE public.bio_facts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can select bio_facts"
  ON public.bio_facts FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert bio_facts"
  ON public.bio_facts FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Authenticated users can update bio_facts"
  ON public.bio_facts FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Authenticated users can delete bio_facts"
  ON public.bio_facts FOR DELETE TO authenticated USING (auth.uid() IS NOT NULL);

CREATE TRIGGER update_bio_facts_updated_at
  BEFORE UPDATE ON public.bio_facts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS bio_diag jsonb;