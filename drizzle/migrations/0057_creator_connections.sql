CREATE TABLE public.creator_campaigns (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL,
 name text NOT NULL, brand text NOT NULL DEFAULT '', commission_pct numeric NOT NULL DEFAULT 0 CHECK (commission_pct >= 0 AND commission_pct <= 100),
 starts_at timestamptz NOT NULL DEFAULT now(), ends_at timestamptz NOT NULL,
 site_ids uuid[] NOT NULL DEFAULT '{}', notes text NOT NULL DEFAULT '', archived boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.creator_campaigns TO authenticated;
GRANT ALL ON public.creator_campaigns TO service_role;
ALTER TABLE public.creator_campaigns ENABLE ROW LEVEL SECURITY;
CREATE POLICY creator_campaign_owner ON public.creator_campaigns FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE TABLE public.creator_campaign_products (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), campaign_id uuid NOT NULL REFERENCES public.creator_campaigns(id) ON DELETE CASCADE,
 asin text NOT NULL CHECK (asin ~ '^[A-Z0-9]{10}$'), commission_pct numeric CHECK (commission_pct >= 0 AND commission_pct <= 100), ends_at timestamptz,
 audience_tags text[] NOT NULL DEFAULT '{}', keywords text[] NOT NULL DEFAULT '{}', active boolean NOT NULL DEFAULT true,
 title text NOT NULL DEFAULT '', image_url text NOT NULL DEFAULT '', affiliate_url text NOT NULL DEFAULT '', price text NOT NULL DEFAULT '', category text NOT NULL DEFAULT '',
 features text[] NOT NULL DEFAULT '{}', last_fetched_at timestamptz, use_count integer NOT NULL DEFAULT 0, last_used_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(campaign_id, asin)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.creator_campaign_products TO authenticated;
GRANT ALL ON public.creator_campaign_products TO service_role;
ALTER TABLE public.creator_campaign_products ENABLE ROW LEVEL SECURITY;
CREATE POLICY creator_product_owner ON public.creator_campaign_products FOR ALL TO authenticated USING (EXISTS (SELECT 1 FROM public.creator_campaigns c WHERE c.id = campaign_id AND c.user_id = auth.uid())) WITH CHECK (EXISTS (SELECT 1 FROM public.creator_campaigns c WHERE c.id = campaign_id AND c.user_id = auth.uid()));
CREATE TABLE public.creator_product_uses (
 product_id uuid NOT NULL REFERENCES public.creator_campaign_products(id) ON DELETE CASCADE,
 post_id uuid NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(product_id, post_id)
);
GRANT SELECT ON public.creator_product_uses TO authenticated;
GRANT ALL ON public.creator_product_uses TO service_role;
ALTER TABLE public.creator_product_uses ENABLE ROW LEVEL SECURITY;
CREATE POLICY creator_uses_owner ON public.creator_product_uses FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.creator_campaign_products p JOIN public.creator_campaigns c ON c.id = p.campaign_id WHERE p.id = product_id AND c.user_id = auth.uid()));
CREATE OR REPLACE FUNCTION public.creator_count_use() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$ BEGIN UPDATE public.creator_campaign_products SET use_count = use_count + 1, last_used_at = NEW.created_at WHERE id = NEW.product_id; RETURN NEW; END; $$;
REVOKE ALL ON FUNCTION public.creator_count_use() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER creator_use_count AFTER INSERT ON public.creator_product_uses FOR EACH ROW EXECUTE FUNCTION public.creator_count_use();
CREATE INDEX creator_campaign_owner_idx ON public.creator_campaigns(user_id, ends_at);
CREATE INDEX creator_products_campaign_idx ON public.creator_campaign_products(campaign_id);
ALTER TABLE public.bulk_generation_jobs ADD COLUMN prioritize_creator boolean NOT NULL DEFAULT true;