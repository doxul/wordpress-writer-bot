-- Add prompt template columns to content_templates table
ALTER TABLE public.content_templates
ADD COLUMN intro_prompt text,
ADD COLUMN product_prompt text,
ADD COLUMN description text;