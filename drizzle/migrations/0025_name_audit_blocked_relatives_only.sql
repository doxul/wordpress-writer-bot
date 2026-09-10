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
    'current','peak','then','highest','lowest','estimated','final','young','younger','older',
    'early','late','recent','forbes','rich','richest','money','value','vs','versus','much',
    '2010','2011','2012','2013','2014','2015','2016','2017',
    '2018','2019','2020','2021','2022','2023','2024','2025','2026'];
  -- Only relatives and money/legacy words make a slug a DIFFERENT keyword.
  -- Property, death/legal and works/business words now group as duplicates.
  v_blocked text[] := ARRAY['mother','mom','mum','father','dad','sister','brother',
    'daughter','son','sons','daughters','kids','children','child','family','parents','siblings',
    'cousin','nephew','niece','grandmother','grandfather','grandma','grandpa','widow','widower',
    'estate','heir','heirs','inheritance','will','foundation','charity'];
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