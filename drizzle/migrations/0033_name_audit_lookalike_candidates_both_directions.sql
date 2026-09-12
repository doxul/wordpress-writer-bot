CREATE OR REPLACE FUNCTION public.name_audit_lookalike_candidates(p_job_id uuid, p_after text DEFAULT NULL::text, p_limit integer DEFAULT 200)
 RETURNS TABLE(person_key text, toks text[], alternatives text[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET statement_timeout TO '45s'
AS $function$
  WITH eligible AS MATERIALIZED (
    SELECT k.person_key, k.toks
    FROM public.name_audit_key_pool k
    WHERE k.job_id = p_job_id
      AND k.n >= 2
      AND cardinality(k.toks) BETWEEN 2 AND 3
  ), indexed_all AS MATERIALIZED (
    SELECT e.person_key, e.toks, u.pos,
           left(e.toks[u.pos], 1) AS odd_initial,
           array_to_string(e.toks[1:u.pos - 1] || e.toks[u.pos + 1:cardinality(e.toks)], ' ') AS rest
    FROM eligible e
    CROSS JOIN LATERAL generate_subscripts(e.toks, 1) AS u(pos)
  ), candidates AS (
    SELECT DISTINCT a.person_key, a.toks, b.person_key AS alternative
    FROM indexed_all a
    JOIN indexed_all b
      ON b.rest = a.rest
     AND b.pos = a.pos
     AND b.odd_initial = a.odd_initial
     AND b.person_key <> a.person_key
     AND abs(length(a.toks[a.pos]) - length(b.toks[b.pos])) <= 2
    WHERE p_after IS NULL OR a.person_key > p_after
  ), limited AS (
    SELECT DISTINCT c.person_key, c.toks
    FROM candidates c
    ORDER BY c.person_key
    LIMIT greatest(1, least(coalesce(p_limit, 200), 500))
  )
  SELECT l.person_key, l.toks, array_agg(c.alternative ORDER BY c.alternative) AS alternatives
  FROM limited l
  JOIN candidates c USING (person_key, toks)
  GROUP BY l.person_key, l.toks
  ORDER BY l.person_key;
$function$;