ALTER TABLE public.name_audit_names
  ADD COLUMN IF NOT EXISTS claimed_at timestamptz,
  ADD COLUMN IF NOT EXISTS claimed_by text,
  ADD COLUMN IF NOT EXISTS done_at timestamptz;

CREATE INDEX IF NOT EXISTS name_audit_names_claim_idx
  ON public.name_audit_names (job_id, done_at, claimed_at);

CREATE OR REPLACE FUNCTION public.name_audit_claim_batch(
  p_job_id uuid, p_worker text, p_limit integer, p_stale_seconds integer DEFAULT 180
)
RETURNS TABLE(idx integer, person_key text, members jsonb)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT n.job_id, n.idx
    FROM public.name_audit_names n
    WHERE n.job_id = p_job_id
      AND n.done_at IS NULL
      AND (n.claimed_at IS NULL OR n.claimed_at < now() - make_interval(secs => p_stale_seconds))
    ORDER BY n.idx
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.name_audit_names t
     SET claimed_at = now(), claimed_by = p_worker
    FROM picked
   WHERE t.job_id = picked.job_id AND t.idx = picked.idx
  RETURNING t.idx, t.person_key, t.members;
END;
$$;

CREATE OR REPLACE FUNCTION public.name_audit_mark_done(p_job_id uuid, p_idxs integer[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_count integer;
BEGIN
  UPDATE public.name_audit_names
     SET done_at = now()
   WHERE job_id = p_job_id AND idx = ANY(p_idxs) AND done_at IS NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.name_audit_progress(p_job_id uuid)
RETURNS TABLE(done bigint, remaining bigint)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT count(*) FILTER (WHERE done_at IS NOT NULL),
         count(*) FILTER (WHERE done_at IS NULL)
  FROM public.name_audit_names WHERE job_id = p_job_id;
$$;

GRANT EXECUTE ON FUNCTION public.name_audit_claim_batch(uuid, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.name_audit_mark_done(uuid, integer[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.name_audit_progress(uuid) TO service_role, authenticated;