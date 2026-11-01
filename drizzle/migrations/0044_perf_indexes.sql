CREATE INDEX IF NOT EXISTS idx_mbt_bulk_status ON public.mistral_batch_topics (bulk_job_id, status);
CREATE INDEX IF NOT EXISTS idx_mbt_batch_bulk_idx ON public.mistral_batch_topics (batch_job_id, bulk_job_id, topic_index, id);
CREATE INDEX IF NOT EXISTS idx_posts_status ON public.posts (status);
CREATE INDEX IF NOT EXISTS idx_posts_created_at ON public.posts (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bulk_jobs_status_created ON public.bulk_generation_jobs (status, created_at DESC);