import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { streamResponse, GatewayError } from 'npm:@lovable.dev/ai-gateway@0.1.21';
import type {} from '../_shared/ai-gateway/models.d.ts';
import { z } from 'npm:zod@3';
import { applyRules } from './topic-rules.ts';
import { applyAiReviews, qualityPrompt, QUALITY_FORMAT } from './topic-decisions.ts';

const Body = z.object({
  siteId: z.string().uuid(),
  lines: z.array(z.string().max(300)).max(150).default([]),
  niche: z.string().max(200).optional(),
  nicheNotes: z.string().max(1000).optional(),
  suggestNiche: z.boolean().optional(),
});

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

async function ask(prompt: string, structured = false): Promise<string> {
  const stream = await streamResponse({
    model: 'openai/gpt-6-astra',
    input: [{ role: 'user', content: prompt }],
    reasoning: { effort: 'low' },
    ...(structured ? { text: { format: QUALITY_FORMAT } } : {}),
  });
  let text = '';
  for await (const ev of stream) {
    if (ev.type === 'response.output_text.delta') text += ev.delta;
  }
  return text;
}

function parseJson(text: string): unknown {
  const m = text.match(/[\[{][\s\S]*[\]}]/);
  try { return m ? JSON.parse(m[0]) : null; } catch { return null; }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400);
  const { siteId, lines, nicheNotes, suggestNiche } = parsed.data;
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) return json({ error: 'Service configuration unavailable' }, 500);
  const db = createClient(url, serviceKey);
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Sign in to review topics' }, 401);
  const { data: auth, error: authError } = await db.auth.getUser(token);
  if (authError || !auth.user) return json({ error: 'Sign in to review topics' }, 401);

  try {
    if (suggestNiche) {
      const { data } = await db.from('wp_slug_cache').select('slug').eq('site_id', siteId).limit(60);
      const titles = (data ?? []).map((r) => String(r.slug).replace(/-/g, ' ')).join('\n');
      if (!titles) return json({ niche: '' });
      const out = await ask(`These are post titles from one website:\n${titles}\n\nIn 1-4 words, what is this site's niche (e.g. "gifts", "recipes", "celebrity net worth")? Reply with only the niche.`);
      return json({ niche: out.trim().replace(/^["']|["'.]$/g, '').slice(0, 60) });
    }

    const niche = (parsed.data.niche ?? '').trim();
    const ruled = applyRules(lines, niche);
    const pending = ruled.map((r, i) => ({ r, i })).filter(({ r }) => r.verdict !== 'removed');

    if (niche && pending.length) {
      const prompt = qualityPrompt(niche, nicheNotes ?? '', pending.map(({ r }) => r.cleaned));
      const reviewed = applyAiReviews(ruled, parseJson(await ask(prompt, true)), niche);
      return json({ results: reviewed.results, ...(reviewed.incomplete ? { aiError: 'Some AI decisions were incomplete; originals kept' } : {}) });
    }
    for (const { r } of pending) r.reason = 'not AI-checked: site niche missing';
    return json({ results: ruled });
  } catch (e) {
    const msg = e instanceof GatewayError ? `${e.code}: ${e.message}` : String(e);
    console.error('topic-quality failed', msg);
    // Rules-only fallback so nothing is silently removed by a failed AI call.
    return json({ results: applyRules(lines, parsed.data.niche).map((r) => r.verdict === 'removed' ? r : { ...r, reason: 'not AI-checked' }), aiError: msg });
  }
});
