## Why those listicles only have 7–8 products

Verified live counts (count of `class="amztitle"` blocks):

- `best-products-for-clogged-pores` → 7
- `best-foundation-makeup-for-older-skin` → 8
- `best-lotion-for-cracked-feet` → 8

`itemCount` is 10 for the Listicle template, and 10 unique Amazon candidates are selected before generation. Products go missing in **two places** inside `supabase/functions/generate-post/index.ts`:

### Layer 1 — Amazon candidate attrition (line 5411–5413)

```ts
finalProducts = deduplicateProducts(finalProducts)
  .filter(p => !!p.imageUrl && /\/dp\//i.test(p.detailPageUrl || ''))
  .slice(0, itemCount);
```

If fewer than 10 unique Amazon results have BOTH an image AND a `/dp/` URL, the post starts with <10. For narrow niches ("clogged pores", "cracked feet") this is plausible — log line at 5416 already warns when this happens.

### Layer 2 — Batched AI parse attrition (line 5440)

```ts
const keptResults = sortedResults.filter(r => !r.skipped && r.product && r.productDescription && r.displayTitle);
```

A product is dropped here whenever `generateProductsBatched` returns `skipped: true` or empty description/title. That happens when:

1. `ministral-3b-2512` (the cheap model the current job uses) **truncates the tail** of the 10-product batched output — late `===PRODUCT N===` blocks are missing, so the parser flags those indices for per-product fallback.
2. The per-product fallback (`fallbackOne` → `generateProductContentCombined` → optional description-only retry) returns empty when Mistral is rate-limited. We see Mistral 429s in the current job's logs (`Rate limits exceeded` retries on topics 1152 and 1156), so under load the fallback can come back empty and the product is silently dropped.
3. A parsed description is shorter than `MIN_DESC_LEN = 40` and the retry also comes back short.

End result: 1–3 products silently disappear → posts render with 7, 8, or 9 cards instead of 10.

### Bonus bug spotted (must fix regardless)

Lines 5441–5447 have a **duplicated `const skippedCount` block with a missing closing brace**:

```ts
const skippedCount = sortedResults.length - keptResults.length;
if (skippedCount > 0) {
  console.warn(`Dropped ${skippedCount}...`);
const skippedCount = sortedResults.length - keptResults.length;  // ← duplicate redeclare
if (skippedCount > 0) {
  console.warn(`Dropped ${skippedCount}...`);
}
```

This is a TypeScript compile error. The currently-running edge function is an older deployed version; the next deploy would fail without this being fixed.

## Proposed fix

Edit only `supabase/functions/generate-post/index.ts`. **No template, prompt, layout, or DB changes.**

### Fix 1 — Clean up the duplicated `skippedCount` block (lines 5441–5447)

Reduce to a single declaration + single warn:

```ts
const skippedCount = sortedResults.length - keptResults.length;
if (skippedCount > 0) {
  console.warn(`Dropped ${skippedCount} product(s) with unusable AI descriptions; rendering ${keptResults.length}.`);
}
```

### Fix 2 — Reserve spare Amazon candidates and refill on drop

In the candidate selection block (lines 5401–5413), keep up to `itemCount + 5` spares instead of slicing to exactly `itemCount`:

- Select `itemCount` primary products as today.
- Stash up to 5 extra real-product candidates in a `sparePool` array (same image + `/dp/` filters).

After `generateProductsBatched` returns (around line 5440), for every `r.skipped` slot, pop the next spare from `sparePool` and run a single per-product fallback call (`fallbackOne`) on it. If that also fails, leave the slot empty and accept the lower count (same as today).

This recovers nearly all 7-8-out-of-10 posts because the spare candidates we already fetched will succeed at the per-product fallback rate (~95%+).

### Fix 3 — Make `generateProductsBatched` more resilient to model truncation

When `ministral-3b-2512` truncates the batched output, the parser ends up with fewer blocks than `products.length`. Currently those tail indices are pushed to `needsFallback` and re-run individually. That works, but under Mistral 429s the fallback also fails. Two small changes:

- In the batched call (`generateProductsBatched`), if `blocks.length < products.length * 0.7`, log it and skip directly to running `fallbackOne` for **all** products with higher concurrency (still cheaper than re-batching).
- In `fallbackOne`, on a rate-limit error specifically, sleep 8s and retry once before returning `{ skipped: true }`. This piggybacks on the existing rate-limit handling we already have in the bulk-generate caller.

### What this does NOT change

- Prompt text, template structure, locked listicle layout — all untouched.
- Cost profile: still 1 batched Mistral Small call + intro on the job model. Spare-pool refill only fires when something is missing, at most ~3 extra small calls per post.
- The current paused job will benefit automatically when resumed after the deploy.

## Files to edit

- `supabase/functions/generate-post/index.ts` — fixes 1, 2, 3 (one file, ~40 lines changed total)
