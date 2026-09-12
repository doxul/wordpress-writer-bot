CREATE OR REPLACE FUNCTION public.name_audit_mark_couples(
  p_job_id uuid,
  p_site_id uuid,
  p_site_url text,
  p_after_slug text DEFAULT NULL,
  p_limit integer DEFAULT 3000
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_last text;
  v_marked int := 0;
  v_filler text[] := ARRAY['net','worth','networth','biography','bio','birthday','age','height',
    'weight','wiki','wikipedia','career','salary','income','earnings','wealth','fortune',
    'the','a','an','of','and','is','his','her','in','us','usa','uk','now','today',
    'was','were','are','be','been','still','currently','real','how','much','who','what','when',
    'why','did','does','do','has','have','had','news','latest','update','updated','total',
    'current','peak','then','highest','lowest','estimated','final','vs','versus',
    '2010','2011','2012','2013','2014','2015','2016','2017',
    '2018','2019','2020','2021','2022','2023','2024','2025','2026'];
  -- Words that mean the other half of the name is a show, brand, job or place,
  -- not a second person. Such pages keep the existing rules.
  v_nonperson text[] := ARRAY['shark','tank','fox','cnn','nbc','abc','cbs','hbo','netflix','hulu',
    'ceo','cfo','founder','owner','llc','inc','ltd','company','corp','group','brand','store','shop',
    'show','tv','series','season','episode','movie','film','tour','band','records','music','album',
    'podcast','channel','youtube','tiktok','instagram','twitter','facebook','media','magazine',
    'radio','sports','league','nfl','nba','mlb','nhl','ufc','wwe','team','club','university',
    'college','school','hospital','church','bank','realty','estate','property','restaurant',
    'kitchen','farms','farm','socks','head','strips','boom','catch','deadliest','bush','alaskan',
    'edition','boys','girls','wives','housewives','love','luxury','county','city','island','beach'];
BEGIN
  WITH src AS (
    SELECT k.slug, k.wp_post_id, k.status, k.person_key
    FROM name_audit_slug_keys k
    WHERE k.job_id = p_job_id AND k.slug > coalesce(p_after_slug, '')
    ORDER BY k.slug
    LIMIT p_limit
  ), ord AS (
    SELECT s.slug, t.tok, min(t.ord) AS ord
    FROM src s
    CROSS JOIN LATERAL (
      SELECT lower(regexp_replace(x, '[^a-zA-Z0-9]', '', 'g')) AS tok, o AS ord
      FROM regexp_split_to_table(s.slug, '-') WITH ORDINALITY AS r(x, o)
    ) t
    WHERE s.person_key <> ''
      AND t.tok <> ''
      AND NOT (t.tok = ANY(v_filler))
      AND t.tok !~ '^[0-9]+$'
    GROUP BY s.slug, t.tok
  ), arr AS (
    SELECT slug, array_agg(tok ORDER BY ord) AS toks
    FROM ord GROUP BY slug
  ), quads AS (
    SELECT a.slug, a.toks,
      (SELECT array_to_string(array_agg(t ORDER BY t), ' ') FROM unnest(a.toks[1:2]) t) AS key_a,
      (SELECT array_to_string(array_agg(t ORDER BY t), ' ') FROM unnest(a.toks[3:4]) t) AS key_b,
      initcap(a.toks[1] || ' ' || a.toks[2]) AS name_a,
      initcap(a.toks[3] || ' ' || a.toks[4]) AS name_b
    FROM arr a
    WHERE array_length(a.toks, 1) = 4
      AND NOT EXISTS (SELECT 1 FROM unnest(a.toks) t WHERE t !~ '^[a-z]{3,}$' OR t = ANY(v_nonperson))
  ), couples AS (
    SELECT q.*
    FROM quads q
    WHERE EXISTS (
        SELECT 1 FROM name_audit_slug_keys x
        WHERE x.job_id = p_job_id AND x.person_key = q.key_a AND x.slug <> q.slug
      )
      AND EXISTS (
        SELECT 1 FROM name_audit_slug_keys y
        WHERE y.job_id = p_job_id AND y.person_key = q.key_b AND y.slug <> q.slug
      )
  ), members AS (
    SELECT c.slug,
      coalesce(jsonb_agg(jsonb_build_object(
        'slug', m.slug,
        'wp_post_id', m.wp_post_id,
        'status', m.status,
        'post_url', CASE WHEN m.wp_post_id IS NOT NULL
                         THEN p_site_url || '/?p=' || m.wp_post_id
                         ELSE p_site_url || '/' || m.slug || '/' END
      )) FILTER (WHERE m.slug IS NOT NULL), '[]'::jsonb) AS group_members
    FROM couples c
    LEFT JOIN name_audit_slug_keys m
      ON m.job_id = p_job_id AND m.slug <> c.slug
     AND m.person_key IN (c.key_a, c.key_b)
    GROUP BY c.slug
  ), fnd AS (
    INSERT INTO name_audit_findings (
      job_id, site_id, group_key, finding_type, slug, wp_post_id, title, post_url,
      suggested_name, confidence, evidence, group_members
    )
    SELECT p_job_id, p_site_id, 'couple:' || c.key_a || ' + ' || c.key_b, 'couple',
      c.slug, k.wp_post_id,
      initcap(replace(c.slug, '-', ' ')),
      CASE WHEN k.wp_post_id IS NOT NULL THEN p_site_url || '/?p=' || k.wp_post_id
           ELSE p_site_url || '/' || c.slug || '/' END,
      c.name_a || ' & ' || c.name_b, 'high',
      'Couple page: both ' || c.name_a || ' and ' || c.name_b || ' have their own post on this site. Left alone.',
      coalesce(m.group_members, '[]'::jsonb)
    FROM couples c
    JOIN name_audit_slug_keys k ON k.job_id = p_job_id AND k.slug = c.slug
    LEFT JOIN members m ON m.slug = c.slug
    RETURNING slug
  ), upd AS (
    UPDATE name_audit_slug_keys k
    SET person_key = '', canonical_key = NULL, canonical_name = NULL
    WHERE k.job_id = p_job_id AND k.slug IN (SELECT slug FROM couples)
    RETURNING k.slug
  )
  SELECT count(*) INTO v_marked FROM upd;

  SELECT max(slug) INTO v_last
  FROM (SELECT slug FROM name_audit_slug_keys
        WHERE job_id = p_job_id AND slug > coalesce(p_after_slug, '')
        ORDER BY slug LIMIT p_limit) q;

  RETURN jsonb_build_object('marked', coalesce(v_marked, 0), 'last_slug', v_last);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.name_audit_mark_couples(uuid, uuid, text, text, integer) TO authenticated, service_role;