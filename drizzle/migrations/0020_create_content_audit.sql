CREATE TABLE public.content_audit_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  site_id uuid NOT NULL REFERENCES public.wordpress_sites(id),
  status text NOT NULL DEFAULT 'pending',
  stage text NOT NULL DEFAULT 'staging',
  total_posts integer NOT NULL DEFAULT 0,
  processed_posts integer NOT NULL DEFAULT 0,
  searches_used integer NOT NULL DEFAULT 0,
  findings_count integer NOT NULL DEFAULT 0,
  last_slug text,
  worker_token uuid,
  lease_expires_at timestamptz,
  heartbeat_at timestamptz DEFAULT now(),
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.content_audit_jobs TO authenticated;
GRANT ALL ON public.content_audit_jobs TO service_role;
ALTER TABLE public.content_audit_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "content audit jobs readable" ON public.content_audit_jobs FOR SELECT TO authenticated USING (true);
CREATE POLICY "content audit jobs writable" ON public.content_audit_jobs FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "content audit jobs updatable" ON public.content_audit_jobs FOR UPDATE TO authenticated USING (true);
CREATE POLICY "content audit jobs deletable" ON public.content_audit_jobs FOR DELETE TO authenticated USING (true);

CREATE TABLE public.content_audit_posts (
  job_id uuid NOT NULL REFERENCES public.content_audit_jobs(id) ON DELETE CASCADE,
  idx integer NOT NULL,
  slug text NOT NULL,
  wp_post_id integer,
  status text,
  claimed_at timestamptz,
  claimed_by text,
  done_at timestamptz,
  PRIMARY KEY (job_id, idx)
);
CREATE INDEX content_audit_posts_pending_idx ON public.content_audit_posts (job_id, done_at, claimed_at);
GRANT SELECT ON public.content_audit_posts TO authenticated;
GRANT ALL ON public.content_audit_posts TO service_role;
ALTER TABLE public.content_audit_posts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "content audit posts readable" ON public.content_audit_posts FOR SELECT TO authenticated USING (true);

CREATE TABLE public.content_audit_findings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.content_audit_jobs(id) ON DELETE CASCADE,
  site_id uuid NOT NULL REFERENCES public.wordpress_sites(id),
  slug text NOT NULL,
  wp_post_id integer,
  title text,
  post_url text,
  verdict text NOT NULL,
  confidence text NOT NULL DEFAULT 'medium',
  missing text,
  evidence text,
  grounding_ratio numeric,
  research_score integer,
  body_chars integer,
  post_status text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX content_audit_findings_job_idx ON public.content_audit_findings (job_id, verdict);
GRANT SELECT, DELETE ON public.content_audit_findings TO authenticated;
GRANT ALL ON public.content_audit_findings TO service_role;
ALTER TABLE public.content_audit_findings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "content audit findings readable" ON public.content_audit_findings FOR SELECT TO authenticated USING (true);

CREATE TRIGGER update_content_audit_jobs_updated_at BEFORE UPDATE ON public.content_audit_jobs
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.content_audit_stage_chunk(p_job_id uuid, p_site_id uuid, p_after_slug text, p_start_idx integer, p_limit integer DEFAULT 5000)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_count int; v_last text;
BEGIN
  WITH src AS (
    SELECT slug, wp_post_id, status
    FROM wp_slug_cache
    WHERE site_id = p_site_id AND slug > coalesce(p_after_slug, '')
    ORDER BY slug
    LIMIT p_limit
  ), numbered AS (
    SELECT slug, wp_post_id, status,
           (p_start_idx + (row_number() OVER (ORDER BY slug))::int - 1) AS idx
    FROM src
  ), ins AS (
    INSERT INTO content_audit_posts (job_id, idx, slug, wp_post_id, status)
    SELECT p_job_id, idx, slug, wp_post_id, status FROM numbered
    ON CONFLICT (job_id, idx) DO NOTHING
    RETURNING slug
  )
  SELECT count(*), max(slug) INTO v_count, v_last FROM ins;

  IF v_last IS NULL THEN
    SELECT max(slug) INTO v_last FROM (
      SELECT slug FROM wp_slug_cache
      WHERE site_id = p_site_id AND slug > coalesce(p_after_slug, '')
      ORDER BY slug LIMIT p_limit) q;
  END IF;

  RETURN jsonb_build_object('inserted', coalesce(v_count,0), 'last_slug', v_last);
END;
$function$;

CREATE OR REPLACE FUNCTION public.content_audit_claim_batch(p_job_id uuid, p_worker text, p_limit integer, p_stale_seconds integer DEFAULT 240)
RETURNS TABLE(idx integer, slug text, wp_post_id integer, status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT p.job_id, p.idx
    FROM public.content_audit_posts p
    WHERE p.job_id = p_job_id
      AND p.done_at IS NULL
      AND (p.claimed_at IS NULL OR p.claimed_at < now() - make_interval(secs => p_stale_seconds))
    ORDER BY p.idx
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.content_audit_posts t
     SET claimed_at = now(), claimed_by = p_worker
    FROM picked
   WHERE t.job_id = picked.job_id AND t.idx = picked.idx
  RETURNING t.idx, t.slug, t.wp_post_id, t.status;
END;
$function$;

CREATE OR REPLACE FUNCTION public.content_audit_mark_done(p_job_id uuid, p_idxs integer[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_count integer;
BEGIN
  UPDATE public.content_audit_posts
     SET done_at = now()
   WHERE job_id = p_job_id AND idx = ANY(p_idxs) AND done_at IS NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

CREATE OR REPLACE FUNCTION public.content_audit_bump(p_job_id uuid, p_searches integer, p_processed integer, p_findings integer)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  UPDATE public.content_audit_jobs
     SET searches_used = searches_used + COALESCE(p_searches, 0),
         processed_posts = processed_posts + COALESCE(p_processed, 0),
         findings_count = findings_count + COALESCE(p_findings, 0),
         heartbeat_at = now(),
         updated_at = now()
   WHERE id = p_job_id;
$function$;

CREATE OR REPLACE FUNCTION public.content_audit_progress(p_job_id uuid)
RETURNS TABLE(done bigint, remaining bigint)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT count(*) FILTER (WHERE done_at IS NOT NULL),
         count(*) FILTER (WHERE done_at IS NULL)
  FROM public.content_audit_posts WHERE job_id = p_job_id;
$function$;
