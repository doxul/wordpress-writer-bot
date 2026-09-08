CREATE OR REPLACE FUNCTION public.name_audit_names_chunk(
  p_job_id uuid, p_after_key text, p_start_idx int, p_limit int DEFAULT 3000)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_count int; v_last text;
BEGIN
  WITH keys AS (
    SELECT person_key
    FROM name_audit_slug_keys
    WHERE job_id = p_job_id AND person_key <> '' AND person_key > coalesce(p_after_key, '')
    GROUP BY person_key
    ORDER BY person_key
    LIMIT p_limit
  ), rows AS (
    SELECT k.person_key,
           (p_start_idx + (row_number() OVER (ORDER BY k.person_key))::int - 1) AS idx,
           jsonb_agg(jsonb_build_object('slug', s.slug, 'id', s.wp_post_id, 'status', s.status)) AS members
    FROM keys k
    JOIN name_audit_slug_keys s ON s.job_id = p_job_id AND s.person_key = k.person_key
    GROUP BY k.person_key
  ), ins AS (
    INSERT INTO name_audit_names (job_id, idx, person_key, members)
    SELECT p_job_id, idx, person_key, members FROM rows
    ON CONFLICT (job_id, idx) DO NOTHING
    RETURNING person_key
  )
  SELECT count(*), max(person_key) INTO v_count, v_last FROM ins;

  RETURN jsonb_build_object('inserted', coalesce(v_count,0), 'last_key', v_last);
END;
$$;

CREATE OR REPLACE FUNCTION public.name_audit_dupes_chunk(
  p_job_id uuid, p_site_id uuid, p_after_key text, p_limit int DEFAULT 500)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_site_url text; v_findings int; v_last text; v_groups int;
BEGIN
  SELECT rtrim(site_url,'/') INTO v_site_url FROM wordpress_sites WHERE id = p_site_id;

  WITH grp AS (
    SELECT person_key, count(*) AS c, min(slug) AS first_slug,
           jsonb_agg(jsonb_build_object(
             'slug', slug,
             'url', CASE WHEN wp_post_id IS NOT NULL
                         THEN v_site_url || '/?p=' || wp_post_id
                         ELSE v_site_url || '/' || slug || '/' END,
             'status', status)) AS members
    FROM name_audit_slug_keys
    WHERE job_id = p_job_id AND person_key <> '' AND person_key > coalesce(p_after_key, '')
    GROUP BY person_key
    HAVING count(*) > 1
    ORDER BY person_key
    LIMIT p_limit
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
    FROM grp g
    JOIN name_audit_slug_keys t ON t.job_id = p_job_id AND t.person_key = g.person_key
    RETURNING group_key
  )
  SELECT count(*), max(group_key), count(DISTINCT group_key) INTO v_findings, v_last, v_groups FROM ins;

  IF v_last IS NULL THEN
    SELECT max(person_key) INTO v_last FROM (
      SELECT person_key FROM name_audit_slug_keys
      WHERE job_id = p_job_id AND person_key <> '' AND person_key > coalesce(p_after_key, '')
      GROUP BY person_key ORDER BY person_key LIMIT p_limit) q;
  END IF;

  RETURN jsonb_build_object('findings', coalesce(v_findings,0), 'groups', coalesce(v_groups,0), 'last_key', v_last);
END;
$$;

GRANT EXECUTE ON FUNCTION public.name_audit_names_chunk(uuid, text, int, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.name_audit_dupes_chunk(uuid, uuid, text, int) TO service_role;
DROP FUNCTION IF EXISTS public.name_audit_group_finalize(uuid, uuid);
