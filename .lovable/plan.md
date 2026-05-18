# Reduce Mistral cost on Listicle generation

## Current cost shape (per 10-product Listicle post)

```
intro            1 call    mistral-large-2512
product × 10    10 calls   mistral-large-2512   ← 91% of spend
title rewrite    folded into product call (already optimized)
TOTAL          ~11 Mistral Large calls / post
```

For the last bulk (1,516 completed posts): **~16,700 Mistral Large requests**, of which ~15,200 are product-description calls.

## Optimization (two stacked wins, both safe)

### 1. Batch all 10 product descriptions into ONE call

Replace the per-product loop (`mapWithConcurrency(finalProducts, 4, generateProductContentCombined)`) with a single batched call that returns descriptions + rewritten titles for all 10 products in one response, separated by a delimiter.

- **Calls per post: 11 → 2** (1 intro + 1 batched products).
- **Latency: faster** — no more 4-wide concurrency waterfall, no Mistral 429 retries.
- **Quality: unchanged** — same prompt template per product, just concatenated. Model handles 10 short sections easily within Mistral Large's 128k context.
- **Safety net:** if parse fails (wrong count of sections), fall back to the existing per-product path automatically.

### 2. Downgrade product calls from `mistral-large-2512` to `mistral-small-latest`

Product descriptions are short, formulaic, and constrained by the user's prompt template. Mistral Small handles this well and costs **~8–10× less**. Keep `mistral-large-2512` for the intro (where prose quality matters more).

- **Cost per product batch: ~10× cheaper.**
- **Speed: same or faster** (Small has lower latency).
- **Quality: spot-check on a few posts before rolling out; revert per-template if needed.**

### Combined impact

```
Before:  11 Large calls / post
After:    1 Large (intro) + 1 Small (batched products) = 2 calls / post
```

Estimated Mistral spend reduction on Listicle bulks: **~85–90%**, with equal or better throughput.

## Implementation

1. **New helper** `generateProductsBatched(products, topic, productPromptTemplate)` in `supabase/functions/generate-post/index.ts`:
   - Builds one prompt enumerating all 10 products with the filled per-product prompt
   - Asks model to output `===PRODUCT 1===\n[desc]\n---TITLE---\n[title]\n===PRODUCT 2===…`
   - Parses, validates count + min description length, returns array
   - On parse failure or any product below `MIN_DESC_LEN`, falls back to existing `generateProductContentCombined` for the missing items only (not full restart)

2. **New `generateWithAI` overload** to accept an optional `modelOverride` so the batched product call uses `mistral-small-latest` while intro stays on the user-selected model.

3. **Wire into listicle path** (around line 5275): replace the `mapWithConcurrency(... generateProductContentCombined ...)` block with `generateProductsBatched(...)`. Keep the same parallel `Promise.all([intro, productsBatched, featuredImage])` structure.

4. **Feature-flag via env var** `LISTICLE_BATCH_MODE=1` so it can be toggled off instantly if a regression appears in production. Default ON.

5. **Logging**: log "batched mode used" vs "fallback per-product used" + count of products needing fallback, so we can watch quality in the next bulk.

## Out of scope (intentionally)

- No changes to template prompts, layout, or output HTML.
- No changes to Article / Recipe / Joke / Fashion News / Info List pipelines.
- No changes to the paused bulk job; the optimization applies to **future** generations only.

## Expected outcome

- Mistral monthly bill on Listicle work: **~80–90% lower**.
- Listicle post latency: **same or ~20% faster** (1 batched call beats 10 throttled calls).
- Output quality: **unchanged** (same prompt, output validated per product, automatic fallback if anything looks off).
