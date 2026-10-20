CREATE INDEX IF NOT EXISTS name_audit_pool_pair_lookup_idx ON public.name_audit_key_pool (job_id, toks) WHERE n = 2;

CREATE OR REPLACE FUNCTION public.name_audit_is_duo(p_job_id uuid, p_toks text[])
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH pairs AS MATERIALIZED (
    SELECT DISTINCT ARRAY[x.token, y.token] AS toks
    FROM unnest(p_toks) AS x(token)
    CROSS JOIN unnest(p_toks) AS y(token)
  ), candidates AS MATERIALIZED (
    SELECT p.person_key, p.toks
    FROM pairs
    JOIN public.name_audit_key_pool p
      ON p.job_id = p_job_id AND p.n = 2 AND p.toks = pairs.toks
  )
  SELECT EXISTS (
    SELECT 1 FROM candidates a JOIN candidates b ON b.person_key <> a.person_key
    WHERE cardinality(ARRAY(SELECT unnest(a.toks) UNION SELECT unnest(b.toks))) = cardinality(p_toks)
  );
$function$;
COMMENT ON FUNCTION public.name_audit_is_duo(uuid, text[]) IS 'Report-only duo protection: indexed exact two-token array probes replace repeated full-pool containment scans; pool arrays are built with n=cardinality(toks). Keeps distinct-key and union-cardinality rules.';