-- Stages a revert job: every loser that was made private by an applied merge run
-- is queued to be set back to the status recorded before the merge.
CREATE OR REPLACE FUNCTION public.post_merge_stage_revert(p_site_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_job uuid;
  v_count integer;
BEGIN
  INSERT INTO public.post_merge_jobs (site_id, mode, status, stage, batch_size, total_groups, total_posts)
  VALUES (p_site_id, 'revert', 'pending', 'staging', 100, 0, 0)
  RETURNING id INTO v_job;

  INSERT INTO public.post_merge_actions (
    job_id, group_key, group_index, slug, wp_post_id, post_url, title,
    post_status, views, visitors, role, winner_slug, winner_url, action
  )
  SELECT v_job, a.group_key, a.group_index, a.slug, a.wp_post_id, a.post_url, a.title,
         a.post_status, a.views, a.visitors, 'loser', a.winner_slug, a.winner_url, 'pending'
  FROM public.post_merge_actions a
  JOIN public.post_merge_jobs j ON j.id = a.job_id
  WHERE j.site_id = p_site_id
    AND j.mode <> 'revert'
    AND a.role = 'loser'
    AND a.action = 'redirected'
    AND a.wp_post_id IS NOT NULL
    AND coalesce(a.post_status, '') NOT IN ('', 'private');

  SELECT count(*) INTO v_count FROM public.post_merge_actions WHERE job_id = v_job;

  UPDATE public.post_merge_jobs
     SET total_posts = v_count,
         total_groups = (SELECT count(DISTINCT group_key) FROM public.post_merge_actions WHERE job_id = v_job)
   WHERE id = v_job;

  RETURN v_job;
END;
$$;

GRANT EXECUTE ON FUNCTION public.post_merge_stage_revert(uuid) TO authenticated, service_role;
