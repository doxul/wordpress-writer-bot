ALTER TABLE public.content_templates ADD COLUMN custom_top_image_url text DEFAULT NULL;

INSERT INTO storage.buckets (id, name, public) VALUES ('template-images', 'template-images', true) ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Authenticated users can upload template images" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'template-images');

CREATE POLICY "Anyone can read template images" ON storage.objects FOR SELECT USING (bucket_id = 'template-images');

CREATE POLICY "Authenticated users can update template images" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'template-images');

CREATE POLICY "Authenticated users can delete template images" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'template-images');