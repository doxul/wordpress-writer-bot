## Goal

Give Mistral calls the same prompt-cache discount we already get on DeepSeek so the two currently paused bulk jobs (running on `ministral-3b-latest`) pay the cached input-token rate on every call after the first.

## Why this works

Mistral's `api.mistral.ai/v1/chat/completions` automatically caches identical message prefixes across calls on the same API key. The cache fires when the serialized `messages` array starts with a long, byte-exact identical block. We already do this for DeepSeek via `withDeepSeekCachePreamble()` — we just need the Mistral equivalent.

Within a bulk job:
- Every call uses the same template (so the per-template preamble is stable)
- Every call uses the same global house-rules preamble
- Only the user message (topic / product list) varies

So prepending two stable `system` blocks makes the cached portion the dominant share of input tokens. On `ministral-3b-latest` this typically cuts input-token spend by 70–90% on calls after the first.

## Changes

### 1. `supabase/functions/generate-post/index.ts` — add Mistral cache helpers

Mirror the existing DeepSeek block:

- `MISTRAL_CACHE_PREAMBLE` — reuse the exact same text as `DEEPSEEK_CACHE_PREAMBLE` (same house rules; safe and proven not to alter template output).
- `MISTRAL_TEMPLATE_PREAMBLES` — reuse the same `DEEPSEEK_TEMPLATE_PREAMBLES` map (joke / listicle / recipe / etc.), keyed by `currentTemplateType`.
- `withMistralCachePreamble(messages)` — prepend `{role:"system", content: MISTRAL_CACHE_PREAMBLE}` and, if present, the per-template system block. Identical structure to `withDeepSeekCachePreamble`.
- `logMistralCache(data, model, label)` — reads `usage.prompt_tokens_details.cached_tokens` (Mistral exposes this OpenAI-style) and logs `hit/miss/%` like DeepSeek.

To avoid duplicating large string constants, refactor so DeepSeek and Mistral share the same constants:
- Rename `DEEPSEEK_CACHE_PREAMBLE` → `SHARED_CACHE_PREAMBLE`.
- Rename `DEEPSEEK_TEMPLATE_PREAMBLES` → `SHARED_TEMPLATE_PREAMBLES`.
- Keep `withDeepSeekCachePreamble` and `logDeepSeekCache` working against the renamed constants (no behavior change for DeepSeek).
- Add `withMistralCachePreamble` / `logMistralCache` that use the same constants.

### 2. Apply caching at the two Mistral call sites

- **`generateWithAI`** (the `// Default: Mistral` branch, ~line 1942–1980): wrap `messages` with `withMistralCachePreamble(messages)` before the `fetch`, and call `logMistralCache(data, ...)` after parsing the response.
- **`generateWithAIMessages`** (the `// Default: Mistral` branch, ~line 2050–2057): same treatment.

Do **not** touch the one-off Mistral calls at lines 5067/5163/5864/5942 — those are not part of bulk job flows and won't benefit from caching (different prefixes per call).

### 3. No template, prompt, layout, or DB changes

Locked templates and their prompts are unchanged. The preambles only restate rules templates already enforce, so output is identical.

## Verification

After deploy, the next bulk-job run on `ministral-3b-latest` will log lines like:

```
Mistral cache [generateWithAI] tmpl=listicle: hit=1840 miss=210 (89%) model=ministral-3b-latest
```

The user can resume the two paused jobs and watch the edge function logs to confirm cache-hit rate climbs to ~80–90% after the first few calls.

## Out of scope

- No model swap.
- No changes to the listicle / recipe / joke / article / info-list / fashion-news templates.
- No changes to the cost estimator (it already prices ministral-3b at the un-discounted rate; cache savings appear in the provider invoice, not in `costEstimator.ts`).
