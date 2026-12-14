import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import { correctTopicUrl } from '../_shared/topic-url-correction.ts';
import { consolidateTopicUrls, restoreMergedUrl } from '../_shared/topic-url-merge.ts';
const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(250);
const schema = z.union([
  z.object({ action: z.literal('consolidate'), site_id: z.string().uuid(), topic: z.string().min(1).max(500) }),
  z.object({ action: z.literal('restore'), site_id: z.string().uuid(), change_id: z.string().uuid() }),
  z.object({ action: z.undefined().optional(), site_id: z.string().uuid(), old_slug: slug, topic: z.string().min(1).max(500) }),
]);
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  try {
    const url = Deno.env.get('SUPABASE_URL'), anon = Deno.env.get('SUPABASE_ANON_KEY'), service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !anon || !service) throw new Error('Service configuration unavailable');
    const auth = req.headers.get('Authorization');
    if (!auth) return reply({ error: 'Sign in to correct a website URL' }, 401);
    const caller = createClient(url, anon, { global: { headers: { Authorization: auth } } });
    const { data: { user }, error } = await caller.auth.getUser();
    if (error || !user) return reply({ error: 'Please sign in again' }, 401);
    const input = schema.safeParse(await req.json());
    if (!input.success) return reply({ error: 'Invalid website, slug or keyword' }, 400);
    const { data: site, error: siteError } = await caller.from('wordpress_sites').select('id,site_url,username,application_password,niche').eq('id', input.data.site_id).eq('is_connected', true).maybeSingle();
    if (siteError || !site) return reply({ error: 'Website is not available to your session' }, 403);
    if (/net\s*worth|biograph|celebrit/i.test(site.niche || '')) return reply({ changed: false });
    const db = createClient(url, service), d = input.data;
    if (d.action === 'restore') return reply(await restoreMergedUrl(db, site, d.change_id));
    if (d.action === 'consolidate') return reply(await consolidateTopicUrls(db, site, d.topic, 'topics'));
    return reply(await correctTopicUrl(db, site, d.old_slug, d.topic, 'topics'));
  } catch (error) { return reply({ error: error instanceof Error ? error.message : 'URL correction failed' }, 400); }
});
