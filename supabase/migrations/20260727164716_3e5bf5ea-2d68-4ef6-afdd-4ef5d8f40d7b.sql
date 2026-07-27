
-- 1. Replace USING (true) / WITH CHECK (true) with auth.uid() IS NOT NULL for INSERT/UPDATE/DELETE
DO $$
DECLARE
  tbl text;
  tables text[] := ARRAY[
    'wordpress_sites','posts','topics','content_templates','ai_settings',
    'bulk_generation_jobs','processed_rss_items','cleanup_jobs',
    'wp_slug_cache','wp_slug_sync_jobs'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can insert" ON public.%I', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can update" ON public.%I', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can delete" ON public.%I', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can insert %s" ON public.%I', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can update %s" ON public.%I', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can delete %s" ON public.%I', tbl, tbl);

    EXECUTE format(
      'CREATE POLICY "Authenticated users can insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL)',
      tbl
    );
    EXECUTE format(
      'CREATE POLICY "Authenticated users can update" ON public.%I FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL)',
      tbl
    );
    EXECUTE format(
      'CREATE POLICY "Authenticated users can delete" ON public.%I FOR DELETE TO authenticated USING (auth.uid() IS NOT NULL)',
      tbl
    );
  END LOOP;
END $$;

-- 2. Move pg_net extension out of public (drop + recreate in a dedicated schema).
CREATE SCHEMA IF NOT EXISTS extensions;
DROP EXTENSION IF EXISTS pg_net;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- 3. Revoke EXECUTE on SECURITY DEFINER functions from anon; keep authenticated + service_role.
REVOKE EXECUTE ON FUNCTION public.increment_bulk_job_tokens(uuid, integer, integer, integer) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.delete_topics_matching_slug_cache(uuid) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_remaining_topic_counts() FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.delete_all_topics_for_site(uuid) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.increment_bulk_job_tokens(uuid, integer, integer, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_topics_matching_slug_cache(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_remaining_topic_counts() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_all_topics_for_site(uuid) TO authenticated, service_role;

-- 4. Storage policies — restrict API listing/reads to authenticated. Public URLs still work
-- because the buckets are marked public (served through the storage CDN, which does not consult RLS).
DROP POLICY IF EXISTS "Anyone can read template images" ON storage.objects;
DROP POLICY IF EXISTS "Public can read featured templates" ON storage.objects;
DROP POLICY IF EXISTS "Public read post-images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload featured templates" ON storage.objects;

CREATE POLICY "Authenticated read template images"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'template-images');

CREATE POLICY "Authenticated read featured templates"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'featured-templates');

CREATE POLICY "Authenticated read post-images"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'post-images');

CREATE POLICY "Authenticated upload featured templates"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'featured-templates');
