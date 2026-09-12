CREATE OR REPLACE FUNCTION public.name_audit_dupes_chunk(p_job_id uuid, p_site_id uuid, p_after_key text, p_limit integer DEFAULT 400)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_site_url text; v_findings int; v_last text; v_groups int;
BEGIN
  SELECT rtrim(site_url, '/') INTO v_site_url FROM wordpress_sites WHERE id = p_site_id;

  WITH rows_src AS (
    SELECT slug, wp_post_id, status, person_key,
           coalesce(nullif(canonical_key, ''), person_key) AS gkey,
           canonical_name
    FROM name_audit_slug_keys
    WHERE job_id = p_job_id AND person_key <> ''
  ), grp AS (
    SELECT gkey, count(*) AS c,
           (array_agg(slug ORDER BY cardinality(string_to_array(person_key, ' ')) DESC, length(slug), slug))[1] AS best_slug,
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
      CASE
        WHEN g.gkey LIKE 'amount:%' THEN
          '$' || to_char((split_part(split_part(g.gkey, ':', 2), ' ', 1))::numeric, 'FM999,999,999,999')
          || CASE WHEN position(' ' IN split_part(g.gkey, ':', 2)) > 0
                  THEN ' (' || replace(substr(split_part(g.gkey, ':', 2), position(' ' IN split_part(g.gkey, ':', 2)) + 1), '-', ' ') || ')'
                  ELSE '' END
        ELSE coalesce(
          nullif(g.canon_name, ''),
          regexp_replace(initcap(replace(g.best_slug, '-', ' ')),
            '\s+(Net Worth|Biography|Bio|Wiki|Today Net Worth)$', '')
        )
      END,
      'high',
      CASE WHEN g.gkey LIKE 'amount:%'
           THEN g.c || ' posts are about the same money figure ("' || g.gkey || '")'
           ELSE g.c || ' posts refer to the same person ("' || g.gkey || '")' END,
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