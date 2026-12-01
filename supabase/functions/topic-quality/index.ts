import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { streamResponse, GatewayError } from 'npm:@lovable.dev/ai-gateway@0.1.21';
import type {} from '../_shared/ai-gateway/models.d.ts';
import { z } from 'npm:zod@3';
import { applyRules, keepsMeaning, normalizeKey, type RuleResult } from './topic-rules.ts';

const Body = z.object({
  siteId: z.string().uuid(),
  lines: z.array(z.string().max(300)).max(150).default([]),
  niche: z.string().max(200).optional(),
  nicheNotes: z.string().max(1000).optional(),
  suggestNiche: z.boolean().optional(),
});

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

async function ask(prompt: string): Promise<string> {
  const stream = await streamResponse({
    model: 'openai/gpt-6-astra',
    input: [{ role: 'user', content: prompt }],
    reasoning: { effort: 'low' },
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
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  try {
    if (suggestNiche) {
      const { data } = await db.from('wp_slug_cache').select('slug').eq('site_id', siteId).limit(60);
      const titles = (data ?? []).map((r) => String(r.slug).replace(/-/g, ' ')).join('\n');
      if (!titles) return json({ niche: '' });
      const out = await ask(`These are post titles from one website:\n${titles}\n\nIn 1-4 words, what is this site's niche (e.g. "gifts", "recipes", "celebrity net worth")? Reply with only the niche.`);
      return json({ niche: out.trim().replace(/^["']|["'.]$/g, '').slice(0, 60) });
    }

    const niche = (parsed.data.niche ?? '').trim();
    const ruled: RuleResult[] = applyRules(lines);
    const pending = ruled.map((r, i) => ({ r, i })).filter(({ r }) => r.verdict !== 'removed');

    if (niche && pending.length) {
      const list = pending.map(({ r }, n) => `${n + 1}. ${r.cleaned}`).join('\n');
      const prompt = `You review blog keyword ideas for a website whose niche is "${niche}".${nicheNotes ? ` Notes: ${nicheNotes}` : ''}
For each numbered keyword decide:
- "niche": true if a post on this topic fits the niche.
- "sense": true if it is a sensible, natural English search phrase.
- "fix": a corrected version ONLY if it has spelling/grammar errors (same meaning, same intent, no new words), else "".
- "reason": when niche or sense is false, one of: off-niche, nonsense, local/store-only, news headline, game/in-game item, brand store, other.
${/gift/i.test(niche) ? 'Gift posts are filled from Amazon products, so news headlines, local delivery/stores, in-game items and video game characters are not a fit.\n' : ''}Reply with ONLY a JSON array, one object per keyword in order: [{"n":1,"niche":true,"sense":true,"fix":"","reason":""}]

${list}`;
      const arr = parseJson(await ask(prompt));
      if (Array.isArray(arr)) {
        for (const item of arr as Array<Record<string, unknown>>) {
          const n = Number(item?.n) - 1;
          const p = pending[n];
          if (!p || typeof item !== 'object') continue;
          const r = p.r;
          if (item.niche === false || item.sense === false) {
            r.verdict = 'removed';
            r.reason = String(item.reason || (item.niche === false ? 'off-niche' : 'nonsense')).slice(0, 40);
            continue;
          }
          const fix = typeof item.fix === 'string' ? item.fix.trim().toLowerCase() : '';
          if (fix && fix !== r.cleaned) {
            if (keepsMeaning(r.cleaned, fix)) { r.cleaned = fix; r.verdict = 'fixed'; r.reason = 'grammar/spelling'; }
            else { r.verdict = 'removed'; r.reason = 'nonsense'; }
          }
        }
      } else {
        for (const { r } of pending) if (r.verdict === 'keep') r.reason = 'not AI-checked';
      }
    }

    // Final dedupe within this chunk after AI fixes.
    const seen = new Set<string>();
    for (const r of ruled) {
      if (r.verdict === 'removed') continue;
      const k = normalizeKey(r.cleaned);
      if (seen.has(k)) { r.verdict = 'removed'; r.reason = 'duplicate after fixing'; } else seen.add(k);
    }
    return json({ results: ruled });
  } catch (e) {
    const msg = e instanceof GatewayError ? `${e.code}: ${e.message}` : String(e);
    console.error('topic-quality failed', msg);
    // Rules-only fallback so nothing is silently removed by a failed AI call.
    return json({ results: applyRules(lines).map((r) => r.verdict === 'removed' ? r : { ...r, reason: 'not AI-checked' }), aiError: msg });
  }
});
