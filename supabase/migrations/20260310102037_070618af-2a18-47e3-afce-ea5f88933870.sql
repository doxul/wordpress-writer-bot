
-- wordpress_sites
DROP POLICY IF EXISTS "Users can view their own sites" ON public.wordpress_sites;
DROP POLICY IF EXISTS "Users can create their own sites" ON public.wordpress_sites;
DROP POLICY IF EXISTS "Users can update their own sites" ON public.wordpress_sites;
DROP POLICY IF EXISTS "Users can delete their own sites" ON public.wordpress_sites;
CREATE POLICY "Authenticated users can select" ON public.wordpress_sites FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON public.wordpress_sites FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON public.wordpress_sites FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Authenticated users can delete" ON public.wordpress_sites FOR DELETE TO authenticated USING (true);

-- posts
DROP POLICY IF EXISTS "Users can view their own posts" ON public.posts;
DROP POLICY IF EXISTS "Users can create their own posts" ON public.posts;
DROP POLICY IF EXISTS "Users can update their own posts" ON public.posts;
DROP POLICY IF EXISTS "Users can delete their own posts" ON public.posts;
CREATE POLICY "Authenticated users can select" ON public.posts FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON public.posts FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON public.posts FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Authenticated users can delete" ON public.posts FOR DELETE TO authenticated USING (true);

-- topics
DROP POLICY IF EXISTS "Users can view their own topics" ON public.topics;
DROP POLICY IF EXISTS "Users can create their own topics" ON public.topics;
DROP POLICY IF EXISTS "Users can update their own topics" ON public.topics;
DROP POLICY IF EXISTS "Users can delete their own topics" ON public.topics;
CREATE POLICY "Authenticated users can select" ON public.topics FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON public.topics FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON public.topics FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Authenticated users can delete" ON public.topics FOR DELETE TO authenticated USING (true);

-- content_templates
DROP POLICY IF EXISTS "Users can view their own templates" ON public.content_templates;
DROP POLICY IF EXISTS "Users can create their own templates" ON public.content_templates;
DROP POLICY IF EXISTS "Users can update their own templates" ON public.content_templates;
DROP POLICY IF EXISTS "Users can delete their own templates" ON public.content_templates;
CREATE POLICY "Authenticated users can select" ON public.content_templates FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON public.content_templates FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON public.content_templates FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Authenticated users can delete" ON public.content_templates FOR DELETE TO authenticated USING (true);

-- ai_settings
DROP POLICY IF EXISTS "Users can view their own settings" ON public.ai_settings;
DROP POLICY IF EXISTS "Users can create their own settings" ON public.ai_settings;
DROP POLICY IF EXISTS "Users can update their own settings" ON public.ai_settings;
DROP POLICY IF EXISTS "Users can delete their own settings" ON public.ai_settings;
CREATE POLICY "Authenticated users can select" ON public.ai_settings FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON public.ai_settings FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON public.ai_settings FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Authenticated users can delete" ON public.ai_settings FOR DELETE TO authenticated USING (true);

-- bulk_generation_jobs
DROP POLICY IF EXISTS "Users can view their own jobs" ON public.bulk_generation_jobs;
DROP POLICY IF EXISTS "Users can create their own jobs" ON public.bulk_generation_jobs;
DROP POLICY IF EXISTS "Users can update their own jobs" ON public.bulk_generation_jobs;
DROP POLICY IF EXISTS "Users can delete their own jobs" ON public.bulk_generation_jobs;
CREATE POLICY "Authenticated users can select" ON public.bulk_generation_jobs FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON public.bulk_generation_jobs FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON public.bulk_generation_jobs FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Authenticated users can delete" ON public.bulk_generation_jobs FOR DELETE TO authenticated USING (true);
