-- A 3-token key is a "duo" when its tokens split into two person keys that both
-- exist on the site (logan paul + jake paul => logan jake paul). Duo keys stand
-- alone: they must never absorb the individual people's keys.
CREATE OR REPLACE FUNCTION public.name_audit_is_duo(p_job_id uuid, p_toks text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.name_audit_key_pool a
    JOIN public.name_audit_key_pool b
      ON b.job_id = a.job_id
     AND b.person_key <> a.person_key
     AND b.n = 2
    WHERE a.job_id = p_job_id
      AND a.n = 2
      AND a.toks <@ p_toks
      AND b.toks <@ p_toks
      AND cardinality(ARRAY(SELECT unnest(a.toks) UNION SELECT unnest(b.toks))) = cardinality(p_toks)
  );
$$;

CREATE OR REPLACE FUNCTION public.name_audit_canonicalize_chunk(p_job_id uuid, p_after_key text, p_limit integer DEFAULT 500)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_count int; v_last text;
BEGIN
  WITH keys AS (
    SELECT DISTINCT person_key
    FROM name_audit_slug_keys
    WHERE job_id = p_job_id AND person_key <> '' AND person_key > coalesce(p_after_key, '')
    ORDER BY person_key
    LIMIT p_limit
  ), k AS (
    SELECT person_key, string_to_array(person_key, ' ') AS toks FROM keys
  ), m AS (
    SELECT k.person_key, p.person_key AS pk, p.n
    FROM k
    JOIN name_audit_key_pool p
      ON p.job_id = p_job_id
     AND p.toks @> k.toks
     AND p.n > cardinality(k.toks)
     AND p.n <= 3
     AND name_audit_is_subseq(k.toks, p.toks)
     AND NOT name_audit_is_duo(p_job_id, p.toks)
  ), agg AS (
    SELECT person_key, count(*) AS c, (array_agg(pk ORDER BY n, pk))[1] AS best
    FROM m GROUP BY person_key
  ), al AS (
    SELECT person_key, canonical_key, canonical_name
    FROM name_audit_aliases WHERE job_id = p_job_id
  ), res AS (
    SELECT k.person_key,
      coalesce(
        al.canonical_key,
        CASE
          WHEN agg.best IS NULL THEN NULL
          WHEN cardinality(k.toks) = 1 AND agg.c > 1 THEN NULL
          ELSE agg.best
        END,
        k.person_key
      ) AS ckey,
      al.canonical_name
    FROM k
    LEFT JOIN al ON al.person_key = k.person_key
    LEFT JOIN agg ON agg.person_key = k.person_key
  ), upd AS (
    UPDATE name_audit_slug_keys t
       SET canonical_key = res.ckey,
           canonical_name = coalesce(res.canonical_name, t.canonical_name)
      FROM res
     WHERE t.job_id = p_job_id AND t.person_key = res.person_key
    RETURNING res.person_key
  )
  SELECT count(*), max(person_key) INTO v_count, v_last FROM upd;

  IF v_last IS NULL THEN
    SELECT max(person_key) INTO v_last FROM (
      SELECT DISTINCT person_key FROM name_audit_slug_keys
      WHERE job_id = p_job_id AND person_key <> '' AND person_key > coalesce(p_after_key, '')
      ORDER BY person_key LIMIT p_limit) q;
  END IF;

  RETURN jsonb_build_object('updated', coalesce(v_count, 0), 'last_key', v_last);
END;
$function$;

CREATE OR REPLACE FUNCTION public.name_audit_canonicalize_keys(p_job_id uuid, p_keys text[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_count int;
BEGIN
  WITH k AS (
    SELECT DISTINCT person_key, string_to_array(person_key, ' ') AS toks
    FROM name_audit_slug_keys
    WHERE job_id = p_job_id AND person_key = ANY(p_keys)
  ), m AS (
    SELECT k.person_key, p.person_key AS pk, p.n
    FROM k
    JOIN name_audit_key_pool p
      ON p.job_id = p_job_id
     AND p.toks @> k.toks
     AND p.n > cardinality(k.toks)
     AND p.n <= 3
     AND name_audit_is_subseq(k.toks, p.toks)
     AND NOT name_audit_is_duo(p_job_id, p.toks)
  ), agg AS (
    SELECT person_key, count(*) AS c, (array_agg(pk ORDER BY n, pk))[1] AS best
    FROM m GROUP BY person_key
  ), res AS (
    SELECT k.person_key,
      CASE
        WHEN agg.best IS NULL THEN NULL
        WHEN cardinality(k.toks) = 1 AND agg.c > 1 THEN NULL
        ELSE agg.best
      END AS ckey
    FROM k LEFT JOIN agg ON agg.person_key = k.person_key
  ), upd AS (
    UPDATE name_audit_slug_keys t
       SET canonical_key = res.ckey
      FROM res
     WHERE t.job_id = p_job_id
       AND t.person_key = res.person_key
       AND res.ckey IS NOT NULL
       AND res.ckey <> coalesce(nullif(t.canonical_key, ''), t.person_key)
    RETURNING 1
  )
  SELECT count(*) INTO v_count FROM upd;
  RETURN coalesce(v_count, 0);
END;
$function$;

CREATE OR REPLACE FUNCTION public.name_audit_unmerged_keys_after(p_job_id uuid, p_after_key text DEFAULT NULL::text, p_scan integer DEFAULT 2000)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_keys text[];
  v_last text;
BEGIN
  WITH k AS (
    SELECT DISTINCT s.person_key, string_to_array(s.person_key, ' ') AS toks
    FROM name_audit_slug_keys s
    WHERE s.job_id = p_job_id AND s.person_key <> ''
      AND (p_after_key IS NULL OR s.person_key > p_after_key)
      AND coalesce(nullif(s.canonical_key, ''), s.person_key) = s.person_key
    ORDER BY s.person_key
    LIMIT p_scan
  ), m AS (
    SELECT k.person_key
    FROM k
    WHERE cardinality(k.toks) >= 2
      AND EXISTS (
        SELECT 1 FROM name_audit_key_pool p
        WHERE p.job_id = p_job_id
          AND p.toks @> k.toks
          AND p.n > cardinality(k.toks)
          AND p.n <= 3
          AND name_audit_is_subseq(k.toks, p.toks)
          AND NOT name_audit_is_duo(p_job_id, p.toks)
      )
  )
  SELECT array_agg(m.person_key), (SELECT max(k2.person_key) FROM k k2)
  INTO v_keys, v_last
  FROM m;

  RETURN jsonb_build_object(
    'keys', coalesce(to_jsonb(v_keys), '[]'::jsonb),
    'last_key', v_last
  );
END;
$function$;

-- Same-first-letter requirement: "hogan"/"logan" are two different surnames,
-- not a typo of each other.
CREATE OR REPLACE FUNCTION public.name_audit_fuzzy_merge(p_job_id uuid, p_after_key text, p_limit integer DEFAULT 500)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_upd int; v_last text;
BEGIN
  WITH keys AS (
    SELECT person_key, toks, n
    FROM name_audit_key_pool
    WHERE job_id = p_job_id AND person_key > coalesce(p_after_key, '')
    ORDER BY person_key
    LIMIT p_limit
  ), cand AS (
    SELECT k.person_key, p.person_key AS pk
    FROM keys k
    JOIN name_audit_key_pool p
      ON p.job_id = p_job_id
     AND p.n = k.n
     AND p.person_key <> k.person_key
     AND p.toks && k.toks
    WHERE cardinality(ARRAY(SELECT unnest(k.toks) INTERSECT SELECT unnest(p.toks))) = k.n - 1
      AND EXISTS (
        SELECT 1
        FROM unnest(ARRAY(SELECT unnest(k.toks) EXCEPT SELECT unnest(p.toks))) AS x(a),
             unnest(ARRAY(SELECT unnest(p.toks) EXCEPT SELECT unnest(k.toks))) AS y(b)
        WHERE length(x.a) > 3 AND length(y.b) > 3
          AND substr(x.a, 1, 1) = substr(y.b, 1, 1)
          AND name_audit_is_edit1(x.a, y.b)
      )
  ), agg AS (
    SELECT person_key, count(*) AS c, min(pk) AS pk FROM cand GROUP BY person_key
  ), pair AS (
    SELECT a.person_key AS lk, a.pk AS rk,
      (SELECT count(*) FROM name_audit_slug_keys s
        WHERE s.job_id = p_job_id AND s.person_key = a.person_key) AS ln,
      (SELECT count(*) FROM name_audit_slug_keys s
        WHERE s.job_id = p_job_id AND s.person_key = a.pk) AS rn
    FROM agg a WHERE a.c = 1
  ), win AS (
    SELECT lk,
      CASE WHEN rn > ln OR (rn = ln AND rk < lk) THEN rk ELSE lk END AS winner
    FROM pair
  ), upd AS (
    UPDATE name_audit_slug_keys t
       SET canonical_key = w.winner
      FROM win w
     WHERE t.job_id = p_job_id
       AND t.person_key = w.lk
       AND w.winner <> coalesce(nullif(t.canonical_key, ''), t.person_key)
    RETURNING t.person_key
  )
  SELECT count(*), max(person_key) INTO v_upd, v_last FROM upd;

  IF v_last IS NULL THEN
    SELECT max(person_key) INTO v_last FROM (
      SELECT person_key FROM name_audit_key_pool
      WHERE job_id = p_job_id AND person_key > coalesce(p_after_key, '')
      ORDER BY person_key LIMIT p_limit) q;
  END IF;

  RETURN jsonb_build_object('updated', coalesce(v_upd, 0), 'last_key', v_last);
END;
$function$;