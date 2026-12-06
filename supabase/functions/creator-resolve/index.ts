import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import { resolveCreatorLine } from '../_shared/creator-links.ts';
import { creatorsGetItems } from '../_shared/amazon-creators.ts';

const schema = z.object({ lines: z.array(z.string().min(1).max(4096)).min(1).max(10) });
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'POST required' }, 405);
  try {
    const url = Deno.env.get('SUPABASE_URL');
    const key = Deno.env.get('SUPABASE_ANON_KEY');
    if (!url || !key) return json({ error: 'Service unavailable' }, 503);
    const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
    if (!token) return json({ error: 'Sign in required' }, 401);
    const client = createClient(url, key);
    const { data, error } = await client.auth.getUser(token);
    if (error || !data.user) return json({ error: 'Sign in required' }, 401);
    const body = schema.safeParse(await req.json());
    if (!body.success) return json({ error: 'Send between 1 and 10 non-empty product links per request' }, 400);
    const rows = [];
    // Small waves fit the function limit even when short links are slow.
    for (let i = 0; i < body.data.lines.length; i += 5) {
      rows.push(...await Promise.all(body.data.lines.slice(i, i + 5).map(async (input) => {
        try { return { input, ...await resolveCreatorLine(input) }; }
        catch { return { input, error: 'Could not open short link; use the full Amazon link' }; }
      })));
    }
    const asins = [...new Set(rows.flatMap((r) => r.asin ? [r.asin] : []))];
    const products = await creatorsGetItems(asins, Deno.env.get('AMAZON_PARTNER_TAG') || '');
    return json({ rows: rows.map((row) => {
      const product = products.find((p) => p.asin === row.asin);
      return { ...row, status: row.error ? 'Invalid link' : product?.title && product.imageUrl ? 'Ready' : 'Not found', product };
    }) });
  } catch (error) { return json({ error: error instanceof Error ? error.message : 'Product lookup failed' }, 502); }
});