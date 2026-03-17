
-- Create storage bucket for featured image templates
INSERT INTO storage.buckets (id, name, public) VALUES ('featured-templates', 'featured-templates', true);

-- Allow public read access
CREATE POLICY "Public can read featured templates"
ON storage.objects FOR SELECT
USING (bucket_id = 'featured-templates');

-- Allow authenticated users to upload
CREATE POLICY "Authenticated users can upload featured templates"
ON storage.objects FOR INSERT
WITH CHECK (bucket_id = 'featured-templates' AND auth.role() = 'authenticated');
