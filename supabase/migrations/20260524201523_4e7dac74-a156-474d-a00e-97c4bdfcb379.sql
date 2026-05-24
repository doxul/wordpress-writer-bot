ALTER TABLE public.content_templates DROP CONSTRAINT IF EXISTS content_templates_type_check;
ALTER TABLE public.content_templates ADD CONSTRAINT content_templates_type_check
CHECK (type = ANY (ARRAY['listicle','howto','review','comparison','article','recipe','infolist','joke']));