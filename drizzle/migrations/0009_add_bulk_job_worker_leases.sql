ALTER TABLE public.bulk_generation_jobs
  ADD COLUMN IF NOT EXISTS worker_token uuid,
  ADD COLUMN IF NOT EXISTS lease_expires_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS heartbeat_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS worker_attempt integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS recovery_count integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_bulk_generation_jobs_expired_lease
  ON public.bulk_generation_jobs (status, lease_expires_at)
  WHERE status IN ('pending', 'running');

CREATE OR REPLACE FUNCTION public.claim_bulk_generation_job(
  p_job_id uuid,
  p_worker_token uuid,
  p_lease_seconds integer DEFAULT 150
)
RETURNS SETOF public.bulk_generation_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  UPDATE public.bulk_generation_jobs AS j
  SET status = 'running',
      worker_token = p_worker_token,
      heartbeat_at = now(),
      lease_expires_at = now() + make_interval(secs => greatest(30, least(p_lease_seconds, 300))),
      worker_attempt = j.worker_attempt + 1,
      error = CASE WHEN j.error LIKE 'Recovering automatically:%' THEN NULL ELSE j.error END,
      updated_at = now()
  WHERE j.id = p_job_id
    AND (
      j.status = 'pending'
      OR (
        j.status = 'running'
        AND (j.lease_expires_at IS NULL OR j.lease_expires_at < now())
      )
    )
  RETURNING j.*;
END;
$$;

CREATE OR REPLACE FUNCTION public.recover_expired_bulk_generation_jobs()
RETURNS TABLE(job_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  UPDATE public.bulk_generation_jobs AS j
  SET status = 'pending',
      worker_token = NULL,
      lease_expires_at = NULL,
      heartbeat_at = now(),
      recovery_count = j.recovery_count + 1,
      current_activity = 'Recovering automatically after an interrupted worker',
      error = NULL,
      updated_at = now()
  WHERE j.status = 'running'
    AND (j.lease_expires_at IS NULL OR j.lease_expires_at < now())
  RETURNING j.id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.claim_bulk_generation_job(uuid, uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.recover_expired_bulk_generation_jobs() TO service_role;
REVOKE ALL ON FUNCTION public.claim_bulk_generation_job(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.recover_expired_bulk_generation_jobs() FROM PUBLIC, anon, authenticated;