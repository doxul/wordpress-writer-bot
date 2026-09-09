-- Fast name pool for canonical grouping: distinct multi-word person keys with
-- a GIN index so containment lookups are indexed instead of scanning 90k rows.
CREATE TABLE IF NOT EXISTS public.name_audit_key_pool (
  job_id uuid NOT NULL REFERENCES public.name_audit_jobs(id) ON DELETE CASCADE,
  person_key text NOT NULL,
  toks text[] NOT NULL,
  n integer NOT NULL,
  PRIMARY KEY (job_id, person_key)
);

GRANT SELECT ON public.name_audit_key_pool TO authenticated;
GRANT ALL ON public.name_audit_key_pool TO service_role;

ALTER TABLE public.name_audit_key_pool ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "read name audit key pool" ON public.name_audit_key_pool;
CREATE POLICY "read name audit key pool" ON public.name_audit_key_pool
  FOR SELECT TO authenticated USING (true);

CREATE INDEX IF NOT EXISTS name_audit_key_pool_toks_idx
  ON public.name_audit_key_pool USING gin (toks);
CREATE INDEX IF NOT EXISTS name_audit_key_pool_job_key_idx
  ON public.name_audit_key_pool (job_id, person_key);

-- Fill the pool in resumable chunks.
CREATE OR REPLACE FUNCTION public.name_audit_build_pool(
  p_job_id uuid, p_after_key text, p_limit integer DEFAULT 5000
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_count int; v_last text;
BEGIN
  WITH keys AS (
    SELECT DISTINCT person_key
    FROM name_audit_slug_keys
    WHERE job_id = p_job_id AND person_key LIKE '% %'
      AND person_key > coalesce(p_after_key, '')
    ORDER BY person_key
    LIMIT p_limit
  ), ins AS (
    INSERT INTO name_audit_key_pool (job_id, person_key, toks, n)
    SELECT p_job_id, person_key, string_to_array(person_key, ' '),
           cardinality(string_to_array(person_key, ' '))
    FROM keys
    ON CONFLICT (job_id, person_key) DO NOTHING
    RETURNING person_key
  )
  SELECT count(*), max(person_key) INTO v_count, v_last FROM ins;

  IF v_last IS NULL THEN
    SELECT max(person_key) INTO v_last FROM (
      SELECT DISTINCT person_key FROM name_audit_slug_keys
      WHERE job_id = p_job_id AND person_key LIKE '% %'
        AND person_key > coalesce(p_after_key, '')
      ORDER BY person_key LIMIT p_limit) q;
  END IF;

  RETURN jsonb_build_object('inserted', coalesce(v_count, 0), 'last_key', v_last);
END;
$$;

-- Canonicalise using the indexed pool.
CREATE OR REPLACE FUNCTION public.name_audit_canonicalize_chunk(
  p_job_id uuid, p_after_key text, p_limit integer DEFAULT 500
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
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
     AND name_audit_is_subseq(k.toks, p.toks)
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
$$;
