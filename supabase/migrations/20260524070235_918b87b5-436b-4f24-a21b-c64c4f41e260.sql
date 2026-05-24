ALTER TABLE public.bulk_generation_jobs
  ADD COLUMN IF NOT EXISTS prompt_tokens bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS completion_tokens bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_tokens bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ai_calls_count integer NOT NULL DEFAULT 0;

ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS prompt_tokens integer,
  ADD COLUMN IF NOT EXISTS completion_tokens integer;

CREATE OR REPLACE FUNCTION public.increment_bulk_job_tokens(
  p_job_id uuid,
  p_prompt_tokens integer,
  p_completion_tokens integer,
  p_calls integer
) RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.bulk_generation_jobs
  SET prompt_tokens = prompt_tokens + COALESCE(p_prompt_tokens, 0),
      completion_tokens = completion_tokens + COALESCE(p_completion_tokens, 0),
      total_tokens = total_tokens + COALESCE(p_prompt_tokens, 0) + COALESCE(p_completion_tokens, 0),
      ai_calls_count = ai_calls_count + COALESCE(p_calls, 0)
  WHERE id = p_job_id;
$$;