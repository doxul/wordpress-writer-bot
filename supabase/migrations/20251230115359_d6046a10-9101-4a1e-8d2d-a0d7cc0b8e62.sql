-- Add amazon_affiliate_tag column to wordpress_sites table
ALTER TABLE public.wordpress_sites 
ADD COLUMN amazon_affiliate_tag text;