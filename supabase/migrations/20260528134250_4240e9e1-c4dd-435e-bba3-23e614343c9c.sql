UPDATE public.posts SET ai_provider = 'mistral' WHERE ai_provider = 'perplexity';
UPDATE public.bulk_generation_jobs SET ai_provider = 'mistral' WHERE ai_provider = 'perplexity';

ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_ai_provider_check;
ALTER TABLE public.posts ADD CONSTRAINT posts_ai_provider_check
  CHECK (ai_provider = ANY (ARRAY['mistral','gemini','claude','deepseek','lovable-ai','openai']));