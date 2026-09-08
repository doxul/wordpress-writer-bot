CREATE TABLE IF NOT EXISTS public.name_audit_slug_keys (
  job_id uuid NOT NULL REFERENCES public.name_audit_jobs(id) ON DELETE CASCADE,
  slug text NOT NULL,
  wp_post_id integer,
  status text,
  person_key text NOT NULL,
  PRIMARY KEY (job_id, slug)
);
CREATE INDEX IF NOT EXISTS name_audit_slug_keys_key_idx ON public.name_audit_slug_keys(job_id, person_key);

GRANT SELECT ON public.name_audit_slug_keys TO authenticated;
GRANT ALL ON public.name_audit_slug_keys TO service_role;
ALTER TABLE public.name_audit_slug_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated can read audit slug keys"
ON public.name_audit_slug_keys FOR SELECT TO authenticated USING (true);

-- Tokenize one chunk of slugs into the staging table.
CREATE OR REPLACE FUNCTION public.name_audit_group_chunk(
  p_job_id uuid, p_site_id uuid, p_after_slug text, p_limit int DEFAULT 5000)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_count int;
  v_last text;
  v_filler text[] := ARRAY['net','worth','networth','biography','bio','birthday','age','height',
    'weight','wiki','wikipedia','career','salary','income','earnings','wealth','fortune',
    'comedian','actor','actress','singer','rapper','author','model','football','basketball',
    'the','a','an','of','and','is','his','her','in','us','usa','uk','jr','sr','now','today',
    'girlfriend','boyfriend','dating','married','wife','husband','death','died','cause',
    'house','cars','lifestyle','instagram','twitter'];
BEGIN
  WITH src AS (
    SELECT slug, wp_post_id, status
    FROM wp_slug_cache
    WHERE site_id = p_site_id AND slug > coalesce(p_after_slug, '')
    ORDER BY slug
    LIMIT p_limit
  ), toks AS (
    SELECT s.slug, s.wp_post_id, s.status, t.tok
    FROM src s
    CROSS JOIN LATERAL (
      SELECT DISTINCT lower(regexp_replace(x, '[^a-zA-Z0-9]', '', 'g')) AS tok
      FROM regexp_split_to_table(s.slug, '-') AS x
    ) t
    WHERE t.tok <> '' AND NOT (t.tok = ANY(v_filler))
  ), keyed AS (
    SELECT slug, wp_post_id, status,
           array_to_string(array_agg(tok ORDER BY tok), ' ') AS person_key
    FROM toks GROUP BY slug, wp_post_id, status
  ), ins AS (
    INSERT INTO name_audit_slug_keys (job_id, slug, wp_post_id, status, person_key)
    SELECT p_job_id, slug, wp_post_id, status, person_key FROM keyed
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

  RETURN jsonb_build_object('inserted', v_count, 'last_slug', v_last);
END;
$$;

-- Build the name queue and duplicate findings from the staging table.
CREATE OR REPLACE FUNCTION public.name_audit_group_finalize(p_job_id uuid, p_site_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_site_url text;
  v_total int;
  v_names int;
  v_groups int;
  v_findings int;
BEGIN
  SELECT rtrim(site_url,'/') INTO v_site_url FROM wordpress_sites WHERE id = p_site_id;
  SELECT count(*) INTO v_total FROM name_audit_slug_keys WHERE job_id = p_job_id;

  DELETE FROM name_audit_names WHERE job_id = p_job_id;

  INSERT INTO name_audit_names (job_id, idx, person_key, members)
  SELECT p_job_id,
         (row_number() OVER (ORDER BY person_key))::int - 1,
         person_key,
         jsonb_agg(jsonb_build_object('slug', slug, 'id', wp_post_id, 'status', status))
  FROM name_audit_slug_keys
  WHERE job_id = p_job_id AND person_key <> ''
  GROUP BY person_key;

  SELECT count(*) INTO v_names FROM name_audit_names WHERE job_id = p_job_id;

  WITH grp AS (
    SELECT person_key, count(*) AS c, min(slug) AS first_slug,
           jsonb_agg(jsonb_build_object(
             'slug', slug,
             'url', CASE WHEN wp_post_id IS NOT NULL
                         THEN v_site_url || '/?p=' || wp_post_id
                         ELSE v_site_url || '/' || slug || '/' END,
             'status', status)) AS members
    FROM name_audit_slug_keys
    WHERE job_id = p_job_id AND person_key <> ''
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
    FROM grp g
    JOIN name_audit_slug_keys t ON t.job_id = p_job_id AND t.person_key = g.person_key
    RETURNING 1
  )
  SELECT count(*) INTO v_findings FROM ins;

  SELECT count(*) INTO v_groups FROM (
    SELECT person_key FROM name_audit_slug_keys
    WHERE job_id = p_job_id AND person_key <> ''
    GROUP BY person_key HAVING count(*) > 1) q;

  RETURN jsonb_build_object('total_slugs', v_total, 'distinct_names', v_names,
                            'groups_found', v_groups, 'findings', v_findings);
END;
$$;

GRANT EXECUTE ON FUNCTION public.name_audit_group_chunk(uuid, uuid, text, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.name_audit_group_finalize(uuid, uuid) TO service_role;
DROP FUNCTION IF EXISTS public.name_audit_group(uuid, uuid);
