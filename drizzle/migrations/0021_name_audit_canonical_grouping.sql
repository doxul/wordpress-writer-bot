-- Canonical-person grouping for the name audit -------------------------------

ALTER TABLE public.name_audit_slug_keys
  ADD COLUMN IF NOT EXISTS canonical_key text,
  ADD COLUMN IF NOT EXISTS canonical_name text;

CREATE INDEX IF NOT EXISTS name_audit_slug_keys_canon_idx
  ON public.name_audit_slug_keys (job_id, canonical_key);

CREATE TABLE IF NOT EXISTS public.name_audit_aliases (
  job_id uuid NOT NULL REFERENCES public.name_audit_jobs(id) ON DELETE CASCADE,
  person_key text NOT NULL,
  canonical_key text NOT NULL,
  canonical_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (job_id, person_key)
);

GRANT SELECT ON public.name_audit_aliases TO authenticated;
GRANT ALL ON public.name_audit_aliases TO service_role;
ALTER TABLE public.name_audit_aliases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "read name audit aliases" ON public.name_audit_aliases;
CREATE POLICY "read name audit aliases" ON public.name_audit_aliases
  FOR SELECT TO authenticated USING (true);

-- Ordered containment: are all of p_short's tokens present in p_long, in order?
CREATE OR REPLACE FUNCTION public.name_audit_is_subseq(p_short text[], p_long text[])
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $function$
DECLARE i int := 1; j int := 1; ls int; ll int;
BEGIN
  IF p_short IS NULL OR p_long IS NULL THEN RETURN false; END IF;
  ls := coalesce(array_length(p_short, 1), 0);
  ll := coalesce(array_length(p_long, 1), 0);
  IF ls = 0 OR ll < ls THEN RETURN false; END IF;
  WHILE i <= ls LOOP
    WHILE j <= ll AND p_long[j] <> p_short[i] LOOP j := j + 1; END LOOP;
    IF j > ll THEN RETURN false; END IF;
    i := i + 1; j := j + 1;
  END LOOP;
  RETURN true;
END;
$function$;

-- Stage A grouping: wider filler list, plus blocked words that mark a slug as a
-- DIFFERENT keyword (relatives, estate, works) so it never joins a person group.
CREATE OR REPLACE FUNCTION public.name_audit_group_chunk(p_job_id uuid, p_site_id uuid, p_after_slug text, p_limit integer DEFAULT 5000)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

-- Single-token names are the stage-name/nickname candidates worth an alias lookup.
CREATE OR REPLACE FUNCTION public.name_audit_single_token_keys(p_job_id uuid, p_after_key text, p_limit integer DEFAULT 200)
RETURNS TABLE(person_key text)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT DISTINCT s.person_key
  FROM name_audit_slug_keys s
  WHERE s.job_id = p_job_id
    AND s.person_key <> ''
    AND s.person_key NOT LIKE '% %'
    AND s.person_key > coalesce(p_after_key, '')
  ORDER BY 1
  LIMIT p_limit;
$function$;

-- Resolve each name to a canonical person: alias (encyclopedia redirect) first,
-- otherwise the single longer name that fully contains it, in order.
CREATE OR REPLACE FUNCTION public.name_audit_canonicalize_chunk(p_job_id uuid, p_after_key text, p_limit integer DEFAULT 2000)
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
  ), pool AS (
    SELECT DISTINCT person_key AS pk, string_to_array(person_key, ' ') AS toks
    FROM name_audit_slug_keys
    WHERE job_id = p_job_id AND person_key <> '' AND person_key LIKE '% %'
  ), m AS (
    SELECT k.person_key, p.pk, cardinality(p.toks) AS n
    FROM k JOIN pool p
      ON cardinality(p.toks) > cardinality(k.toks)
     AND p.toks @> k.toks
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
$function$;

-- Collapse alias/containment chains (A -> B -> C becomes A -> C).
CREATE OR REPLACE FUNCTION public.name_audit_canonical_collapse(p_job_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_count int;
BEGIN
  WITH map AS (
    SELECT DISTINCT ON (s.canonical_key) s.canonical_key AS src, t.canonical_key AS target
    FROM name_audit_slug_keys s
    JOIN name_audit_slug_keys t
      ON t.job_id = p_job_id AND t.person_key = s.canonical_key
    WHERE s.job_id = p_job_id
      AND s.canonical_key IS NOT NULL
      AND t.canonical_key IS NOT NULL
      AND t.canonical_key <> s.canonical_key
  ), upd AS (
    UPDATE name_audit_slug_keys t
       SET canonical_key = map.target
      FROM map
     WHERE t.job_id = p_job_id AND t.canonical_key = map.src
    RETURNING 1
  )
  SELECT count(*) INTO v_count FROM upd;
  RETURN coalesce(v_count, 0);
END;
$function$;

-- Duplicate findings now group on the canonical person, not the literal name.
CREATE OR REPLACE FUNCTION public.name_audit_dupes_chunk(p_job_id uuid, p_site_id uuid, p_after_key text, p_limit integer DEFAULT 500)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_site_url text; v_findings int; v_last text; v_groups int;
BEGIN
  SELECT rtrim(site_url, '/') INTO v_site_url FROM wordpress_sites WHERE id = p_site_id;

  WITH rows_src AS (
    SELECT slug, wp_post_id, status,
           coalesce(nullif(canonical_key, ''), person_key) AS gkey,
           canonical_name
    FROM name_audit_slug_keys
    WHERE job_id = p_job_id AND person_key <> ''
  ), grp AS (
    SELECT gkey, count(*) AS c, min(slug) AS first_slug,
           max(canonical_name) AS canon_name,
           jsonb_agg(jsonb_build_object(
             'slug', slug,
             'url', CASE WHEN wp_post_id IS NOT NULL
                         THEN v_site_url || '/?p=' || wp_post_id
                         ELSE v_site_url || '/' || slug || '/' END,
             'status', status)) AS members
    FROM rows_src
    WHERE gkey > coalesce(p_after_key, '')
    GROUP BY gkey
    HAVING count(*) > 1
    ORDER BY gkey
    LIMIT p_limit
  ), ins AS (
    INSERT INTO name_audit_findings (job_id, site_id, group_key, finding_type, slug, wp_post_id,
      title, post_url, suggested_name, confidence, evidence, group_members)
    SELECT p_job_id, p_site_id, g.gkey, 'duplicate_variant', t.slug, t.wp_post_id,
      initcap(replace(t.slug, '-', ' ')),
      CASE WHEN t.wp_post_id IS NOT NULL
           THEN v_site_url || '/?p=' || t.wp_post_id
           ELSE v_site_url || '/' || t.slug || '/' END,
      coalesce(
        nullif(g.canon_name, ''),
        regexp_replace(initcap(replace(g.first_slug, '-', ' ')), '\s+(Net Worth|Biography|Bio|Wiki)$', '')
      ),
      'high',
      g.c || ' posts refer to the same person ("' || g.gkey || '")',
      g.members
    FROM grp g
    JOIN rows_src t ON t.gkey = g.gkey
    RETURNING group_key
  )
  SELECT count(*), max(group_key), count(DISTINCT group_key) INTO v_findings, v_last, v_groups FROM ins;

  IF v_last IS NULL THEN
    SELECT max(gkey) INTO v_last FROM (
      SELECT coalesce(nullif(canonical_key, ''), person_key) AS gkey
      FROM name_audit_slug_keys
      WHERE job_id = p_job_id AND person_key <> ''
        AND coalesce(nullif(canonical_key, ''), person_key) > coalesce(p_after_key, '')
      GROUP BY 1 ORDER BY 1 LIMIT p_limit) q;
  END IF;

  RETURN jsonb_build_object('findings', coalesce(v_findings, 0), 'groups', coalesce(v_groups, 0), 'last_key', v_last);
END;
$function$;