CREATE OR REPLACE FUNCTION public.name_audit_lookalike_candidates(
  p_job_id uuid,
  p_after text DEFAULT NULL,
  p_limit integer DEFAULT 200
)
RETURNS TABLE(person_key text, toks text[], alternatives text[])
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH names AS (
    SELECT k.person_key, k.toks
    FROM public.name_audit_key_pool k
    WHERE k.job_id = p_job_id
      AND k.n >= 2
      AND cardinality(k.toks) BETWEEN 2 AND 3
  ), indexed AS (
    SELECT n.person_key, n.toks, u.pos,
           array_to_string(n.toks[1:u.pos - 1] || n.toks[u.pos + 1:cardinality(n.toks)], ' ') AS rest
    FROM names n
    CROSS JOIN LATERAL generate_subscripts(n.toks, 1) AS u(pos)
  ), candidates AS (
    SELECT DISTINCT a.person_key, a.toks, b.person_key AS alternative
    FROM indexed a
    JOIN indexed b
      ON b.rest = a.rest
     AND b.pos = a.pos
     AND b.person_key <> a.person_key
     AND (
       (length(a.toks[a.pos]) <= 6 AND length(b.toks[b.pos]) <= 6)
       OR abs(length(a.toks[a.pos]) - length(b.toks[b.pos])) <= 2
     )
    WHERE p_after IS NULL OR a.person_key > p_after
  )
  SELECT c.person_key, c.toks, array_agg(c.alternative ORDER BY c.alternative) AS alternatives
  FROM candidates c
  GROUP BY c.person_key, c.toks
  ORDER BY c.person_key
  LIMIT greatest(1, least(coalesce(p_limit, 200), 500));
$$;
GRANT EXECUTE ON FUNCTION public.name_audit_lookalike_candidates(uuid, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.name_audit_lookalike_candidates(uuid, text, integer) TO service_role;