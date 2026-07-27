
-- Storage: drop broad SELECT policies on public buckets (fixes public bucket listing + anonymous read access)
DROP POLICY IF EXISTS "Authenticated read post-images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated read template images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated read featured templates" ON storage.objects;

-- Storage: tighten write policies to exclude anonymous sessions
DROP POLICY IF EXISTS "Authenticated write post-images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated update post-images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated delete post-images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload template images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can update template images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can delete template images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated upload featured templates" ON storage.objects;

CREATE POLICY "Non-anon write post-images"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'post-images' AND coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
CREATE POLICY "Non-anon update post-images"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'post-images' AND coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
CREATE POLICY "Non-anon delete post-images"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'post-images' AND coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);

CREATE POLICY "Non-anon upload template images"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'template-images' AND coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
CREATE POLICY "Non-anon update template images"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'template-images' AND coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
CREATE POLICY "Non-anon delete template images"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'template-images' AND coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);

CREATE POLICY "Non-anon upload featured templates"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'featured-templates' AND coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);

-- SECURITY DEFINER function hardening
REVOKE EXECUTE ON FUNCTION public.increment_bulk_job_tokens(uuid, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_bulk_job_tokens(uuid, integer, integer, integer) TO service_role;

ALTER FUNCTION public.delete_topics_matching_slug_cache(uuid) SECURITY INVOKER;
ALTER FUNCTION public.delete_all_topics_for_site(uuid) SECURITY INVOKER;
ALTER FUNCTION public.get_remaining_topic_counts() SECURITY INVOKER;
