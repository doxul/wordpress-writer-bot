DROP POLICY IF EXISTS creator_campaign_owner ON public.creator_campaigns;
CREATE POLICY creator_campaign_connected_sites ON public.creator_campaigns FOR ALL TO authenticated
USING (auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.wordpress_sites s WHERE cardinality(creator_campaigns.site_ids) = 0 OR s.id = ANY(creator_campaigns.site_ids)))
WITH CHECK (auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.wordpress_sites s WHERE cardinality(creator_campaigns.site_ids) = 0 OR s.id = ANY(creator_campaigns.site_ids)));
DROP POLICY IF EXISTS creator_product_owner ON public.creator_campaign_products;
CREATE POLICY creator_product_connected_sites ON public.creator_campaign_products FOR ALL TO authenticated
USING (EXISTS (SELECT 1 FROM public.creator_campaigns c WHERE c.id = creator_campaign_products.campaign_id))
WITH CHECK (EXISTS (SELECT 1 FROM public.creator_campaigns c WHERE c.id = creator_campaign_products.campaign_id));
DROP POLICY IF EXISTS creator_uses_owner ON public.creator_product_uses;
CREATE POLICY creator_uses_connected_sites ON public.creator_product_uses FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.creator_campaign_products p WHERE p.id = creator_product_uses.product_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.creator_campaigns, public.creator_campaign_products TO authenticated;
GRANT SELECT ON public.creator_product_uses TO authenticated;
GRANT ALL ON public.creator_campaigns, public.creator_campaign_products, public.creator_product_uses TO service_role;
REVOKE ALL ON public.creator_campaigns, public.creator_campaign_products, public.creator_product_uses FROM anon;
ALTER TABLE public.creator_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_campaign_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_product_uses ENABLE ROW LEVEL SECURITY;