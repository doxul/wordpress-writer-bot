CREATE OR REPLACE FUNCTION public.name_audit_bump(
  p_job_id uuid, p_searches integer, p_processed integer, p_findings integer
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.name_audit_jobs
     SET searches_used = searches_used + COALESCE(p_searches, 0),
         processed_names = GREATEST(processed_names, COALESCE(p_processed, 0)),
         findings_count = GREATEST(findings_count, COALESCE(p_findings, 0)),
         heartbeat_at = now(),
         updated_at = now()
   WHERE id = p_job_id;
$$;

GRANT EXECUTE ON FUNCTION public.name_audit_bump(uuid, integer, integer, integer) TO service_role;