CREATE TABLE public.creator_post_insertions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, site_id uuid NOT NULL REFERENCES public.wordpress_sites(id), product_id uuid REFERENCES public.creator_campaign_products(id), post_id uuid REFERENCES public.posts(id), wp_post_id integer NOT NULL, post_url text NOT NULL, title text NOT NULL, status text NOT NULL DEFAULT 'ready', original_content text NOT NULL, updated_content text, original_meta jsonb NOT NULL, error text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), CHECK(status IN ('ready','applying','applied','restoring','restored','failed'))
);
GRANT SELECT ON public.creator_post_insertions TO authenticated;
GRANT ALL ON public.creator_post_insertions TO service_role;
ALTER TABLE public.creator_post_insertions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Uploader views insertion backups" ON public.creator_post_insertions FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE UNIQUE INDEX creator_post_active_insertion ON public.creator_post_insertions(site_id,wp_post_id) WHERE status IN ('ready','applying','applied','restoring');
CREATE INDEX creator_insertion_history ON public.creator_post_insertions(user_id,created_at DESC,id);