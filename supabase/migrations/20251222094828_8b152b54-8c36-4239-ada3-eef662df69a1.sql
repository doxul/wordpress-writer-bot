-- Drop existing restrictive policies and replace with anonymous-user-friendly policies
-- WordPress Sites
DROP POLICY IF EXISTS "Users can view their own sites" ON public.wordpress_sites;
DROP POLICY IF EXISTS "Users can create their own sites" ON public.wordpress_sites;
DROP POLICY IF EXISTS "Users can update their own sites" ON public.wordpress_sites;
DROP POLICY IF EXISTS "Users can delete their own sites" ON public.wordpress_sites;

CREATE POLICY "Users can view their own sites" ON public.wordpress_sites
FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own sites" ON public.wordpress_sites
FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own sites" ON public.wordpress_sites
FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own sites" ON public.wordpress_sites
FOR DELETE USING (auth.uid() = user_id);

-- Content Templates
DROP POLICY IF EXISTS "Users can view their own templates" ON public.content_templates;
DROP POLICY IF EXISTS "Users can create their own templates" ON public.content_templates;
DROP POLICY IF EXISTS "Users can update their own templates" ON public.content_templates;
DROP POLICY IF EXISTS "Users can delete their own templates" ON public.content_templates;

CREATE POLICY "Users can view their own templates" ON public.content_templates
FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own templates" ON public.content_templates
FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own templates" ON public.content_templates
FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own templates" ON public.content_templates
FOR DELETE USING (auth.uid() = user_id);

-- Posts
DROP POLICY IF EXISTS "Users can view their own posts" ON public.posts;
DROP POLICY IF EXISTS "Users can create their own posts" ON public.posts;
DROP POLICY IF EXISTS "Users can update their own posts" ON public.posts;
DROP POLICY IF EXISTS "Users can delete their own posts" ON public.posts;

CREATE POLICY "Users can view their own posts" ON public.posts
FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own posts" ON public.posts
FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own posts" ON public.posts
FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own posts" ON public.posts
FOR DELETE USING (auth.uid() = user_id);

-- AI Settings
DROP POLICY IF EXISTS "Users can view their own settings" ON public.ai_settings;
DROP POLICY IF EXISTS "Users can create their own settings" ON public.ai_settings;
DROP POLICY IF EXISTS "Users can update their own settings" ON public.ai_settings;

CREATE POLICY "Users can view their own settings" ON public.ai_settings
FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own settings" ON public.ai_settings
FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own settings" ON public.ai_settings
FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own settings" ON public.ai_settings
FOR DELETE USING (auth.uid() = user_id);