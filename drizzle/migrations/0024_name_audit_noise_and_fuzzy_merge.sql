-- 1) Single-edit (Damerau-Levenshtein <= 1) test used to merge spelling variants.
CREATE OR REPLACE FUNCTION public.name_audit_is_edit1(a text, b text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  la int := length(a);
  lb int := length(b);
  i int := 1;
  j int;
BEGIN
  IF a = b THEN RETURN false; END IF;
  IF abs(la - lb) > 1 THEN RETURN false; END IF;
  IF la = lb THEN
    -- one substitution, or one adjacent transposition
    j := 0;
    FOR i IN 1..la LOOP
      IF substr(a, i, 1) <> substr(b, i, 1) THEN j := j + 1; END IF;
    END LOOP;
    IF j = 1 THEN RETURN true; END IF;
    IF j = 2 THEN
      FOR i IN 1..la - 1 LOOP
        IF substr(a, i, 1) <> substr(b, i, 1) THEN
          RETURN substr(a, i, 1) = substr(b, i + 1, 1)
             AND substr(a, i + 1, 1) = substr(b, i, 1)
             AND substr(a, i + 2) = substr(b, i + 2);
        END IF;
      END LOOP;
    END IF;
    RETURN false;
  END IF;
  -- one insertion / deletion
  IF la > lb THEN
    FOR i IN 1..la LOOP
      IF substr(a, 1, i - 1) || substr(a, i + 1) = b THEN RETURN true; END IF;
    END LOOP;
  ELSE
    FOR i IN 1..lb LOOP
      IF substr(b, 1, i - 1) || substr(b, i + 1) = a THEN RETURN true; END IF;
    END LOOP;
  END IF;
  RETURN false;
END;
$$;

-- 2) Merge one-letter spelling variants of the same name into one group.
CREATE OR REPLACE FUNCTION public.name_audit_fuzzy_merge(p_job_id uuid, p_after_key text, p_limit integer DEFAULT 500)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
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
        WHERE length(x.a) > 3 AND length(y.b) > 3 AND name_audit_is_edit1(x.a, y.b)
      )
  ), agg AS (
    -- ambiguous keys (more than one variant candidate) are left alone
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

  SELECT max(person_key) INTO v_last FROM (
    SELECT person_key FROM name_audit_key_pool
    WHERE job_id = p_job_id AND person_key > coalesce(p_after_key, '')
    ORDER BY person_key LIMIT p_limit) q;

  RETURN jsonb_build_object('updated', coalesce(v_upd, 0), 'last_key', v_last);
END;
$$;

-- 3) Grouping: strip the measured leftover noise words so name variations
--    like "Jordan Belfort Peak" reduce to the person's name.
CREATE OR REPLACE FUNCTION public.name_audit_group_chunk(p_job_id uuid, p_site_id uuid, p_after_slug text, p_limit integer DEFAULT 5000)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_count int;
  v_last text;
  v_filler text[] := ARRAY['net','worth','networth','biography','bio','birthday','age','height',
    'weight','wiki','wikipedia','career','salary','income','earnings','wealth','fortune',
    'comedian','actor','actress','singer','rapper','author','model','football','basketball',
    'the','a','an','of','and','is','his','her','in','us','usa','uk','jr','sr','now','today',
    'girlfriend','boyfriend','dating','married','wife','husband',
    'lifestyle','instagram','twitter',
    'was','were','are','be','been','still','currently','real','how','much','who','what','when',
    'why','did','does','do','has','have','had','news','latest','update','updated','total',
    'american','british','canadian','australian','indian','famous','star','celebrity',
    'current','peak','then','highest','lowest','estimated','final','young','younger','older',
    'early','late','recent','forbes','rich','richest','money','value','vs','versus','much',
    '2010','2011','2012','2013','2014','2015','2016','2017',
    '2018','2019','2020','2021','2022','2023','2024','2025','2026'];
  v_blocked text[] := ARRAY['estate','mother','mom','mum','father','dad','sister','brother',
    'daughter','son','sons','daughters','kids','children','child','family','parents','siblings',
    'cousin','nephew','niece','grandmother','grandfather','grandma','grandpa','widow','widower',
    'heir','heirs','inheritance','will','foundation','charity','house','houses','mansion','home',
    'car','cars','funeral','grave','death','died','die','dead','killer','murder','murderer',
    'shooting','trial','lawsuit','album','albums','movie','movies','film','films','song','songs',
    'tour','concert','book','books','show','series','episode','game','games','company','brand'];
BEGIN
  WITH src AS (
    SELECT slug, wp_post_id, status
    FROM wp_slug_cache
    WHERE site_id = p_site_id AND slug > coalesce(p_after_slug, '')
    ORDER BY slug
    LIMIT p_limit
  ), flags AS (
    SELECT s.slug, s.wp_post_id, s.status,
      EXISTS (
        SELECT 1 FROM regexp_split_to_table(s.slug, '-') AS x
        WHERE lower(regexp_replace(x, '[^a-zA-Z0-9]', '', 'g')) = ANY(v_blocked)
      ) AS blocked
    FROM src s
  ), toks AS (
    SELECT f.slug, t.tok
    FROM flags f
    CROSS JOIN LATERAL (
      SELECT DISTINCT lower(regexp_replace(x, '[^a-zA-Z0-9]', '', 'g')) AS tok
      FROM regexp_split_to_table(f.slug, '-') AS x
    ) t
    WHERE f.blocked = false AND t.tok <> '' AND NOT (t.tok = ANY(v_filler))
  ), keyed AS (
    SELECT slug, array_to_string(array_agg(tok ORDER BY tok), ' ') AS person_key
    FROM toks GROUP BY slug
  ), ins AS (
    INSERT INTO name_audit_slug_keys (job_id, slug, wp_post_id, status, person_key)
    SELECT p_job_id, f.slug, f.wp_post_id, f.status,
           CASE WHEN f.blocked THEN '' ELSE coalesce(k.person_key, '') END
    FROM flags f LEFT JOIN keyed k ON k.slug = f.slug
    ON CONFLICT (job_id, slug) DO NOTHING
    RETURNING slug
  )
  SELECT count(*), max(slug) INTO v_count, v_last FROM ins;

  IF v_last IS NULL THEN
    SELECT max(slug) INTO v_last
    FROM (SELECT slug FROM wp_slug_cache
          WHERE site_id = p_site_id AND slug > coalesce(p_after_slug, '')
          ORDER BY slug LIMIT p_limit) q;
  END IF;

  RETURN jsonb_build_object('inserted', coalesce(v_count, 0), 'last_slug', v_last);
END;
$$;

GRANT EXECUTE ON FUNCTION public.name_audit_fuzzy_merge(uuid, text, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.name_audit_is_edit1(text, text) TO authenticated, service_role;
