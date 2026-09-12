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
SET statement_timeout = '45s'
AS $$
  WITH names AS MATERIALIZED (
    SELECT k.person_key, k.toks
    FROM public.name_audit_key_pool k
    WHERE k.job_id = p_job_id
      AND k.n >= 2
      AND cardinality(k.toks) BETWEEN 2 AND 3
      AND (p_after IS NULL OR k.person_key > p_after)
    ORDER BY k.person_key
  ), indexed AS MATERIALIZED (
    SELECT n.person_key, n.toks, u.pos,
           left(n.toks[u.pos], 1) AS odd_initial,
           array_to_string(n.toks[1:u.pos - 1] || n.toks[u.pos + 1:cardinality(n.toks)], ' ') AS rest
    FROM names n
    CROSS JOIN LATERAL generate_subscripts(n.toks, 1) AS u(pos)
  ), candidates AS (
    SELECT DISTINCT a.person_key, a.toks, b.person_key AS alternative
    FROM indexed a
    JOIN indexed b
      ON b.rest = a.rest
     AND b.pos = a.pos
     AND b.odd_initial = a.odd_initial
     AND b.person_key <> a.person_key
     AND abs(length(a.toks[a.pos]) - length(b.toks[b.pos])) <= 2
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
$$;