
ALTER TABLE public.ai_settings
  ADD COLUMN IF NOT EXISTS openai_api_keys text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS default_openai_model text DEFAULT 'openai/gpt-5-mini';

ALTER TABLE public.ai_settings DROP CONSTRAINT IF EXISTS ai_settings_default_provider_check;
ALTER TABLE public.ai_settings ADD CONSTRAINT ai_settings_default_provider_check
  CHECK (default_provider = ANY (ARRAY['mistral','gemini','claude','deepseek','lovable-ai','perplexity','openai']));

ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_ai_provider_check;
ALTER TABLE public.posts ADD CONSTRAINT posts_ai_provider_check
  CHECK (ai_provider = ANY (ARRAY['mistral','gemini','claude','deepseek','lovable-ai','perplexity','openai']));
