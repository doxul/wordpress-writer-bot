
-- Slugify helper that mirrors the edge function slugify exactly
CREATE OR REPLACE FUNCTION public.topic_slugify(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT trim(both '-' from
    regexp_replace(
      regexp_replace(
        translate(lower(coalesce(p_name, '')), '''’‘ʼ', ''),
        '[^a-z0-9]+', '-', 'g'
      ),
      '(^-+|-+$)', '', 'g'
    )
  );
$$;

-- Per-site totals + remaining (topics whose slugified name is NOT in wp_slug_cache for that site)
CREATE OR REPLACE FUNCTION public.get_remaining_topic_counts()
RETURNS TABLE(site_id uuid, total bigint, remaining bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    t.site_id,
    COUNT(*)::bigint AS total,
    COUNT(*) FILTER (
      WHERE NOT EXISTS (
        SELECT 1 FROM public.wp_slug_cache s
        WHERE s.site_id = t.site_id
          AND s.slug = public.topic_slugify(t.name)
      )
    )::bigint AS remaining
  FROM public.topics t
  WHERE t.site_id IS NOT NULL
  GROUP BY t.site_id;
$$;

GRANT EXECUTE ON FUNCTION public.get_remaining_topic_counts() TO authenticated;

-- Delete topics for a site whose slug is already in wp_slug_cache; returns count deleted
CREATE OR REPLACE FUNCTION public.delete_topics_matching_slug_cache(p_site_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted integer;
BEGIN
  WITH del AS (
    DELETE FROM public.topics t
    WHERE t.site_id = p_site_id
      AND EXISTS (
        SELECT 1 FROM public.wp_slug_cache s
        WHERE s.site_id = p_site_id
          AND s.slug = public.topic_slugify(t.name)
      )
    RETURNING 1
  )
  SELECT COUNT(*) INTO v_deleted FROM del;
  RETURN v_deleted;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_topics_matching_slug_cache(uuid) TO authenticated;
