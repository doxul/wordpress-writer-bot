ALTER TABLE public.bulk_generation_jobs
  ADD COLUMN IF NOT EXISTS use_batch boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS batch_phase text;

CREATE TABLE IF NOT EXISTS public.mistral_batch_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  bulk_job_id uuid NOT NULL REFERENCES public.bulk_generation_jobs(id) ON DELETE CASCADE,
  window_start integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'preparing',
  mistral_file_id text,
  mistral_batch_id text,
  model text,
  request_count integer NOT NULL DEFAULT 0,
  returned_count integer NOT NULL DEFAULT 0,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.mistral_batch_jobs TO authenticated;
GRANT ALL ON public.mistral_batch_jobs TO service_role;
ALTER TABLE public.mistral_batch_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can select mistral_batch_jobs" ON public.mistral_batch_jobs;
CREATE POLICY "Authenticated users can select mistral_batch_jobs" ON public.mistral_batch_jobs FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Authenticated users can insert mistral_batch_jobs" ON public.mistral_batch_jobs;
CREATE POLICY "Authenticated users can insert mistral_batch_jobs" ON public.mistral_batch_jobs FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS "Authenticated users can update mistral_batch_jobs" ON public.mistral_batch_jobs;
CREATE POLICY "Authenticated users can update mistral_batch_jobs" ON public.mistral_batch_jobs FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS "Authenticated users can delete mistral_batch_jobs" ON public.mistral_batch_jobs;
CREATE POLICY "Authenticated users can delete mistral_batch_jobs" ON public.mistral_batch_jobs FOR DELETE TO authenticated USING (auth.uid() IS NOT NULL);

DROP TRIGGER IF EXISTS update_mistral_batch_jobs_updated_at ON public.mistral_batch_jobs;
CREATE TRIGGER update_mistral_batch_jobs_updated_at BEFORE UPDATE ON public.mistral_batch_jobs
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.mistral_batch_topics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_job_id uuid NOT NULL REFERENCES public.mistral_batch_jobs(id) ON DELETE CASCADE,
  bulk_job_id uuid NOT NULL REFERENCES public.bulk_generation_jobs(id) ON DELETE CASCADE,
  topic_index integer NOT NULL DEFAULT 0,
  topic_name text NOT NULL,
  topic_keywords text[] NOT NULL DEFAULT '{}'::text[],
  status text NOT NULL DEFAULT 'preparing',
  prepared jsonb,
  prompts jsonb NOT NULL DEFAULT '[]'::jsonb,
  results jsonb NOT NULL DEFAULT '{}'::jsonb,
  prepare_searlo_calls integer NOT NULL DEFAULT 0,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mistral_batch_topics_batch_idx ON public.mistral_batch_topics(batch_job_id);
CREATE INDEX IF NOT EXISTS mistral_batch_jobs_bulk_idx ON public.mistral_batch_jobs(bulk_job_id, status);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.mistral_batch_topics TO authenticated;
GRANT ALL ON public.mistral_batch_topics TO service_role;
ALTER TABLE public.mistral_batch_topics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can select mistral_batch_topics" ON public.mistral_batch_topics;
CREATE POLICY "Authenticated users can select mistral_batch_topics" ON public.mistral_batch_topics FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Authenticated users can insert mistral_batch_topics" ON public.mistral_batch_topics;
CREATE POLICY "Authenticated users can insert mistral_batch_topics" ON public.mistral_batch_topics FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS "Authenticated users can update mistral_batch_topics" ON public.mistral_batch_topics;
CREATE POLICY "Authenticated users can update mistral_batch_topics" ON public.mistral_batch_topics FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS "Authenticated users can delete mistral_batch_topics" ON public.mistral_batch_topics;
CREATE POLICY "Authenticated users can delete mistral_batch_topics" ON public.mistral_batch_topics FOR DELETE TO authenticated USING (auth.uid() IS NOT NULL);

DROP TRIGGER IF EXISTS update_mistral_batch_topics_updated_at ON public.mistral_batch_topics;
CREATE TRIGGER update_mistral_batch_topics_updated_at BEFORE UPDATE ON public.mistral_batch_topics
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();