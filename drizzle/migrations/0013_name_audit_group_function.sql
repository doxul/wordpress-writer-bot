CREATE OR REPLACE FUNCTION public.name_audit_group(p_job_id uuid, p_site_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_site_url text;
  v_total int;
  v_names int;
  v_groups int;
  v_findings int;
  v_filler text[] := ARRAY['net','worth','networth','biography','bio','birthday','age','height',
    'weight','wiki','wikipedia','career','salary','income','earnings','wealth','fortune',
    'comedian','actor','actress','singer','rapper','author','model','football','basketball',
    'the','a','an','of','and','is','his','her','in','us','usa','uk','jr','sr','now','today',
    'girlfriend','boyfriend','dating','married','wife','husband','death','died','cause',
    'house','cars','lifestyle','instagram','twitter'];
BEGIN
  SELECT rtrim(site_url,'/') INTO v_site_url FROM wordpress_sites WHERE id = p_site_id;

  CREATE TEMP TABLE tmp_na ON COMMIT DROP AS
  WITH src AS (
    SELECT slug, wp_post_id, status FROM wp_slug_cache WHERE site_id = p_site_id
  ), toks AS (
    SELECT s.slug, s.wp_post_id, s.status, t.tok
    FROM src s
    CROSS JOIN LATERAL (
      SELECT DISTINCT lower(regexp_replace(x, '[^a-zA-Z0-9]', '', 'g')) AS tok
      FROM regexp_split_to_table(s.slug, '-') AS x
    ) t
    WHERE t.tok <> '' AND NOT (t.tok = ANY(v_filler))
  )
  SELECT slug, wp_post_id, status,
         array_to_string(array_agg(tok ORDER BY tok), ' ') AS person_key
  FROM toks
  GROUP BY slug, wp_post_id, status;

  SELECT count(*) INTO v_total FROM tmp_na;

  DELETE FROM name_audit_names WHERE job_id = p_job_id;

  INSERT INTO name_audit_names (job_id, idx, person_key, members)
  SELECT p_job_id,
         (row_number() OVER (ORDER BY person_key))::int - 1,
         person_key,
         jsonb_agg(jsonb_build_object('slug', slug, 'id', wp_post_id, 'status', status))
  FROM tmp_na
  WHERE person_key <> ''
  GROUP BY person_key;

  SELECT count(*) INTO v_names FROM name_audit_names WHERE job_id = p_job_id;

  WITH grp AS (
    SELECT person_key, count(*) AS c,
           jsonb_agg(jsonb_build_object(
             'slug', slug,
             'url', CASE WHEN wp_post_id IS NOT NULL
                         THEN v_site_url || '/?p=' || wp_post_id
                         ELSE v_site_url || '/' || slug || '/' END,
             'status', status)) AS members,
           min(slug) AS first_slug
    FROM tmp_na
    WHERE person_key <> ''
    GROUP BY person_key
    HAVING count(*) > 1
  ), ins AS (
    INSERT INTO name_audit_findings (job_id, site_id, group_key, finding_type, slug, wp_post_id,
      title, post_url, suggested_name, confidence, evidence, group_members)
    SELECT p_job_id, p_site_id, g.person_key, 'duplicate_variant', t.slug, t.wp_post_id,
      initcap(replace(t.slug, '-', ' ')),
      CASE WHEN t.wp_post_id IS NOT NULL
           THEN v_site_url || '/?p=' || t.wp_post_id
           ELSE v_site_url || '/' || t.slug || '/' END,
      regexp_replace(initcap(replace(g.first_slug, '-', ' ')), '\s+(Net Worth|Biography|Bio|Wiki)$', ''),
      'high',
      g.c || ' posts share the same person key "' || g.person_key || '"',
      g.members
    FROM grp g JOIN tmp_na t ON t.person_key = g.person_key
    RETURNING 1
  )
  SELECT count(*) INTO v_findings FROM ins;

  SELECT count(*) INTO v_groups FROM (
    SELECT person_key FROM tmp_na WHERE person_key <> '' GROUP BY person_key HAVING count(*) > 1
  ) q;

  RETURN jsonb_build_object('total_slugs', v_total, 'distinct_names', v_names,
                            'groups_found', v_groups, 'findings', v_findings);
END;
$$;

GRANT EXECUTE ON FUNCTION public.name_audit_group(uuid, uuid) TO service_role;
