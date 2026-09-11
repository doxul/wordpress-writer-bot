DROP FUNCTION IF EXISTS public.name_audit_unmerged_keys_after(uuid, text, integer);

CREATE OR REPLACE FUNCTION public.name_audit_unmerged_keys_after(
  p_job_id uuid, p_after_key text DEFAULT NULL, p_scan integer DEFAULT 2000
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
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
          AND name_audit_is_subseq(k.toks, p.toks)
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
$$;

GRANT EXECUTE ON FUNCTION public.name_audit_unmerged_keys_after(uuid, text, integer) TO authenticated, anon, service_role;