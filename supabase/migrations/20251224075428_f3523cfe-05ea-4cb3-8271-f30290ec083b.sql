-- Add content_prompt column to content_templates for article-type templates
ALTER TABLE public.content_templates 
ADD COLUMN IF NOT EXISTS content_prompt TEXT;