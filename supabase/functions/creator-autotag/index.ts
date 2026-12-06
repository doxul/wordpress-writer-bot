import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import { CREATOR_TAG_MODEL, parseTagReply, ruleTags, tagPrompt } from '../_shared/creator-tags.ts';

const schema = z.object({ ids: z.array(z.string().uuid()).min(1).max(25), force: z.boolean().optional() });
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

async function llama(prompt: string): Promise<string | null> {
  const key = Deno.env.get('DEEPINFRA_API_KEY');
  if (!key) return null;
  try {
    const res = await fetch('https://api.deepinfra.com/v1/openai/chat/completions', {
      method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: CREATOR_TAG_MODEL, temperature: 0, max_tokens: 250, messages: [{ role: 'user', content: prompt }] }),
    });
    if (!res.ok) return null;
    return (await res.json())?.choices?.[0]?.message?.content ?? null;
  } catch { return null; }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'POST required' }, 405);
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Sign in required' }, 401);
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: u, error: ue } = await sb.auth.getUser(token);
  if (ue || !u.user) return json({ error: 'Sign in required' }, 401);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400);
  // RLS-scoped client: only products the caller can see are tagged.
  const { data: rows, error } = await sb.from('creator_campaign_products').select('id,title,category,features,tags_source').in('id', parsed.data.ids);
  if (error) return json({ error: error.message }, 500);
  const results = await Promise.all((rows || []).map(async (p: any) => {
    if (p.tags_source === 'manual' && !parsed.data.force) return { id: p.id, source: 'manual', skipped: true };
    const reply = await llama(tagPrompt(p));
    let tags = reply ? parseTagReply(reply) : null; let source = 'ai';
    if (!tags) { tags = ruleTags(p.title || '', p.category || ''); source = 'rules'; }
    const { error: ce } = await sb.from('creator_campaign_products').update({ ...tags, tags_source: source, tagged_at: new Date().toISOString() }).eq('id', p.id);
    return { id: p.id, source, ...tags, error: ce?.message };
  }));
  return json({ results });
});
