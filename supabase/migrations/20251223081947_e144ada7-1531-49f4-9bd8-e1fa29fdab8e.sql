-- Add site_id column to topics table to associate topics with WordPress sites
ALTER TABLE public.topics ADD COLUMN site_id uuid REFERENCES public.wordpress_sites(id) ON DELETE SET NULL;

-- Create an index for faster lookups
CREATE INDEX idx_topics_site_id ON public.topics(site_id);