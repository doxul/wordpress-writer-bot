## Goal

Enable DeepSeek's automatic **context caching** ($0.028/M input cache-hit rate vs $0.28/M miss on V4 Flash) for bulk runs, by structuring DeepSeek requests so consecutive posts share a ≥1024-token identical prefix. No template wording, no prompt logic, and no output quality changes.

## How DeepSeek caching actually works (important)

- It is **automatic, no opt-in flag**. Just send requests that share the same leading tokens.
- Cache key = exact byte-prefix of the serialized `messages` array, starting from message 0.
- Minimum prefix granularity: 1024 tokens. Below that, nothing is cached.
- TTL is hours, so a bulk job easily stays warm.
- Response includes `usage.prompt_cache_hit_tokens` / `prompt_cache_miss_tokens` — we can verify hits in logs.
- There is **no batch endpoint** for DeepSeek chat. The "$0.0028" mention in the user's question is the cache-hit input rate, not a batch discount.

## Strategy

Inject a long, **byte-for-byte identical** system message at the front of every DeepSeek call within the same provider. The topic and all variable content stay exactly where they are today (in the user message). Result: prefix ≥1024 tokens → every call after the first hits cache.

### The shared system preamble (DeepSeek only)

A static ~1500-token "house style" preamble built once per edge invocation:

- Brand voice rules already implicit in the templates (professional/casual tone, US English, no emojis in headings, etc.).
- Generic anti-hallucination guardrails ("never invent product specs; if unsure omit").
- Generic formatting guardrails ("return only the requested content, no preface, no markdown code fences unless asked, no 'Here is…' intros").
- Generic SEO guardrails ("keep H2/H3 hierarchy intact, no placeholder text like [insert here]").

None of this **changes** what the templates already ask for — it's a restatement that complements them. Because the user's locked templates already enforce these rules in the user-message body, the model behavior won't shift; we're just front-loading constants so the prefix is stable.

### Where it's applied

Only in `callOpenAI`/DeepSeek branch when `currentProvider === 'deepseek'` (lines ~1642–1663 of `supabase/functions/generate-post/index.ts`):

1. If `currentProvider === 'deepseek'`, **prepend** a constant `{ role: 'system', content: DEEPSEEK_CACHE_PREAMBLE }` to `messages` (unless a system message is already present — then merge our preamble in front of the existing system content, still as a single system message, so the prefix stays byte-identical).
2. Do NOT touch Mistral / Claude / OpenAI / Lovable AI branches — they have their own pricing and some are already cheap (Mistral, Gemini).
3. Send everything else unchanged (`temperature`, `response_format`, `model`, user prompt).

### Logging / verification

In the DeepSeek branch, after `recordUsage`, add a `console.log` line that prints:
```
DeepSeek cache: hit=<prompt_cache_hit_tokens> miss=<prompt_cache_miss_tokens> model=<effectiveModel>
```
So after a bulk run we can open edge logs, filter by "DeepSeek cache", and confirm hit rate climbs after post 1.

### Bulk-job behavior

No change needed in `bulk-generate`. Each post still runs in its own `generate-post` invocation, and DeepSeek's cache is **server-side on their end**, shared across all our requests using the same API key — so bulk posts naturally benefit, even across separate edge invocations within a session.

## Quality protection

- Preamble only restates existing template rules in generic language → no override of locked template instructions.
- Recipe-JSON branch already uses `response_format: json_object` and stricter retry prompts; those run after the system preamble and are unaffected.
- Tested by running 1 bulk job (5 posts) with DeepSeek V4 Flash, confirming:
  - Output HTML/JSON structurally identical to current output (spot-check 2 posts).
  - Edge logs show cache hits on posts 2–5.

## Files touched

- `supabase/functions/generate-post/index.ts` — only the DeepSeek branch of `callOpenAI` (~lines 1642–1663). Add one constant and one prepend. ~30 lines total.

## Not touched

- All templates (Listicle, Recipe, Article, Info List, Joke, Fashion News) — prompts, structure, fonts, themes locked.
- All other providers (Mistral, Claude, OpenAI, Lovable AI, Perplexity).
- DB schema, frontend, bulk-generate orchestrator.

## Verification checklist

1. Deploy `generate-post`.
2. Run a 5-post bulk job for browensgifts with DeepSeek V4 Flash.
3. Open `generate-post` edge logs, search "DeepSeek cache":
   - Post 1: `hit=0 miss=~1800`
   - Posts 2–5: `hit≥1500 miss=<variable_part>` → confirms caching works.
4. Spot-check 2 rendered posts on the site for unchanged structure/quality.
5. Compare token cost in DeepSeek dashboard before vs after — should see ~85% drop on input tokens for posts 2+.
