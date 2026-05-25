## Goal

Stop the shared Mistral cache preamble from diluting your custom product prompt on `ministral-3b-latest`, while keeping the cache discount.

## Change

**`supabase/functions/generate-post/index.ts`** — in the batched product description path (around line 906–916), append a "HARD LIMITS" tail to the user message. The tail is auto-derived from the user's `productPromptTemplate` so it works for every site, not just your current Browens prompt:

- Regex-scan the template for `N words`, `N-M sentences`, `N paragraphs`.
- Re-state whatever it finds at the **end** of the user message (small models weight the tail strongest).
- If nothing is found, append a generic "follow the DESCRIPTION RULES exactly" reminder.

For your current Browens prompt this would produce:

```
HARD LIMITS (these override any general style guidance): max 75 words total per product (stop writing when you hit this number); 4-5 sentences per product; exactly 2 paragraphs per product. Follow the DESCRIPTION RULES in the system message exactly for every product.
```

## What stays the same

- Your custom product prompt: untouched.
- The locked listicle template/layout: untouched.
- The cache preamble: untouched — cache hit rate stays ~70–90%.
- All other Mistral call sites (recipe, intro, conclusion, joke, etc.): untouched.

## Verification

After deploy: generate one Browens listicle and check 3–4 product descriptions for ≤75 words / 4–5 sentences / 2 paragraphs. Confirm `Batched product call` log still shows a `Mistral cache [...]` hit-rate line in the 70–90% range.
