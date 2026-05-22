# Reduce Mistral input-token cost on product batches

Four changes, all inside `supabase/functions/generate-post/index.ts`, scoped to the **batched product generation path** (around lines 787–822) and the Mistral API call (around line 1579). Nothing touches template HTML, user prompts, output structure, or any other generation path (intro / conclusion / bio / heading / article / joke / fashion / recipe stay exactly as they are).

The goal is to shrink the *input* sent to ministral-3b-latest per product-batch call. Output content and quality stay identical because the same per-product instructions still reach the model — they just aren't repeated 10 times.

---

## 1. De-duplicate the product template (lift it out of the loop)

**Where:** `buildBatchedProductPrompt` area, lines 787–822.

**Today:** for each of the 10 products we emit the *fully filled* `productPromptTemplate` plus the 7-line `TITLE_TASK` block. That's ~10× repetition of the same instructions.

**Change:** restructure `batchedPrompt` so the per-product instruction block appears **once** at the top, then each product entry contains only its identifier and Amazon title:

```
GLOBAL DESCRIPTION RULES (apply to every product below):
<filled productPromptTemplate with {{PRODUCT_TITLE}} replaced by the literal token __PRODUCT_TITLE__ and {{TOPIC}} replaced by the real topic>

GLOBAL TITLE RULES (apply to every product below):
<the existing TITLE_TASK paragraph, once>

OUTPUT FORMAT: <existing strict format block, unchanged>

Topic: <topic>

Products:
===PRODUCT 1===
AMAZON_TITLE: <title 1>
===PRODUCT 2===
AMAZON_TITLE: <title 2>
...
```

The "wherever you see __PRODUCT_TITLE__ in the rules, substitute this product's AMAZON_TITLE" instruction is added once at the top of the GLOBAL DESCRIPTION RULES block. ministral-3b handles this substitution reliably at temp 0.3.

The existing parser (which looks for `===PRODUCT N===`, `---TITLE---`, `===END===`) is unchanged because the output format block is untouched.

**Expected reduction:** ~50–65% of input tokens on the batched call.

## 2. Move TITLE_TASK out of the per-product loop

Already covered structurally by step 1 (TITLE rules go in the global block once). Calling this out explicitly so the diff is reviewable: the `TITLE_TASK:` text currently at lines 800–801 is **removed from the per-product section** and the same wording is inserted **once** in the GLOBAL TITLE RULES block above.

**Expected additional reduction:** ~15% (already counted inside step 1's total once both are applied together).

## 3. Truncate Amazon titles before sending

**Where:** inside `buildBatchedProductPrompt`, when building each product entry; also in the per-product fallback path `fallbackOne` so behavior is consistent.

**Change:** add a small helper

```ts
function compactAmazonTitle(t: string, maxChars = 90, maxWords = 14): string {
  const cleaned = (t || '').replace(/\s+/g, ' ').trim();
  const words = cleaned.split(' ').slice(0, maxWords).join(' ');
  return words.length > maxChars ? words.slice(0, maxChars).trimEnd() + '…' : words;
}
```

Apply it to `p.title` only when building the prompt going to Mistral. The *original* `p.title` is still used everywhere else (WP card, product link text, anchor, etc.) — we only shorten the *copy that the LLM sees*. Amazon SEO-junk titles ("2024 Newest Premium Quality 100% Cotton Ultra-Soft…") get clipped to the meaningful brand+product portion that ministral-3b actually needs to rewrite.

Falls back gracefully on short titles (returns them unchanged).

**Expected reduction:** ~10–15% additional input tokens.

## 4. Cache the static system block via a `system` message

**Where:** `generateWithAI` Mistral branch, lines 1571–1604, and the call site that uses `batchedPrompt` (line 827).

**Change A — generateWithAI signature:** add an optional `systemPrompt?: string` parameter. When present, build messages as:

```ts
const messages = systemPrompt
  ? [{ role: 'system', content: systemPrompt }, { role: 'user', content: prompt }]
  : [{ role: 'user', content: prompt }];
```

Pass it through every provider branch the same way it already passes `messages`. No behavior change when `systemPrompt` is omitted, so all other call sites (intro, conclusion, bio, etc.) are unaffected.

**Change B — batched product call:** split `batchedPrompt` into two pieces and send them separately:
- `systemPrompt` = the GLOBAL DESCRIPTION RULES + GLOBAL TITLE RULES + OUTPUT FORMAT block from step 1 (everything that's identical across products and across topics in the same job).
- `userPrompt` = `Topic: ... \n\n Products: \n ===PRODUCT 1=== ... ===PRODUCT 10===`.

Mistral applies **automatic prompt-prefix caching** on identical leading content across requests in the same workspace; sending the constant rules as the system message maximizes cache hits across the batches in a single bulk run (50+ topics in a job all share the same system block → ~50% discount on those cached input tokens after the first hit).

No retry/backoff logic changes. No model change. No output-parsing change.

**Expected reduction:** ~30–50% on the *input* portion of every batched call after the first one in a bulk job.

---

## Combined expected impact

Per listicle post (10 products), batched call input tokens go roughly from ~9k → ~2.5k uncached, and ~1.3k effective with caching across a bulk run. Output tokens unchanged. Net: **roughly 65–80% reduction in Mistral spend per listicle**, same speed (smaller prompts are actually faster TTFT), same content and structure.

---

## Files changed

- `supabase/functions/generate-post/index.ts` — only:
  - new `compactAmazonTitle` helper (top of file, near other helpers)
  - rewritten `buildBatchedProductPrompt` body (lines ~787–822) to emit GLOBAL blocks + compact per-product entries, and to return `{ systemPrompt, userPrompt }` instead of one string
  - call site at line ~827 updated to pass both to `generateWithAI`
  - `generateWithAI` signature gains optional `systemPrompt` param; threaded into the `messages` array in every provider branch

## Files NOT changed

- Listicle template HTML, prompts, or `{topic}` placeholders (locked).
- Intro / conclusion / bio / heading / article / recipe / joke / fashion / infolist generation paths.
- `bulk-generate`, `publish-post`, `repair-empty-listicles`.
- Amazon search logic, throttle backoff, LISTICLE-EMPTY guard.
- DB schema.

## Verification

1. Run a 1-topic listicle → confirm WP post still publishes with 10 real products, 2-paragraph descriptions, rewritten short titles starting with brand name.
2. Compare edge function logs: `Batched product call` prompt length should drop from ~6–12k chars to ~2–3k chars.
3. Run a 5-topic bulk job → confirm second-onwards calls show faster latency (cache hits) and identical output shape.
4. Spot-check Mistral usage dashboard the day after a bulk run → input-token count on `ministral-3b-latest` should be ~60–80% lower vs. an equivalent prior run.
