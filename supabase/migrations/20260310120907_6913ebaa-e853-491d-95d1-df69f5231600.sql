
-- Rename gemini columns to claude in ai_settings
ALTER TABLE public.ai_settings RENAME COLUMN gemini_api_key TO claude_api_key;
ALTER TABLE public.ai_settings RENAME COLUMN default_gemini_model TO default_claude_model;

-- Update default value for default_claude_model
ALTER TABLE public.ai_settings ALTER COLUMN default_claude_model SET DEFAULT 'claude-sonnet-4-20250514';

-- Update the posts ai_provider constraint to include claude instead of gemini
ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_ai_provider_check;
ALTER TABLE public.posts ADD CONSTRAINT posts_ai_provider_check CHECK (ai_provider IN ('mistral', 'gemini', 'claude', 'deepseek', 'lovable-ai'));
