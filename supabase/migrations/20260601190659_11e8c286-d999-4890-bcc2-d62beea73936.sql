ALTER TABLE public.topics ADD COLUMN IF NOT EXISTS is_skip boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_topics_is_skip ON public.topics(is_skip) WHERE is_skip = true;