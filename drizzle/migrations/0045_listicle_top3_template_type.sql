ALTER TABLE public.content_templates DROP CONSTRAINT content_templates_type_check;
ALTER TABLE public.content_templates ADD CONSTRAINT content_templates_type_check CHECK (type = ANY (ARRAY['listicle','listicle_top3','howto','review','comparison','article','recipe','infolist','joke','fashion_news']));
INSERT INTO public.content_templates (user_id, name, type, item_count, include_images, include_affiliate_links, tone, description, intro_prompt, product_prompt, conclusion_prompt, theme_color, font_family)
SELECT user_id, 'Listicle Template with 3 Best Products', 'listicle_top3', item_count, include_images, include_affiliate_links, tone, description, intro_prompt, product_prompt, conclusion_prompt, theme_color, font_family
FROM public.content_templates WHERE id = '93dbd971-0b3d-4b88-b710-6be761ff8880'
AND NOT EXISTS (SELECT 1 FROM public.content_templates WHERE type = 'listicle_top3');